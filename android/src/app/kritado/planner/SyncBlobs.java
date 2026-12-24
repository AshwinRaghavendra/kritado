package app.kritado.planner;

import android.content.Context;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.*;

/** Encrypted K4 transport. The WebView gets only an opaque session handle.
 * Neither a temporary plaintext file nor a whole attachment buffer is needed. */
final class SyncBlobs implements Closeable {
    private static final int PART=AttachmentParts.PART;
    private static final byte[] PREFIX={'K','4','.'};
    private static final String HEX="0123456789abcdef";
    private final Context app;
    private final Map<String,Blob> handles=new HashMap<>();
    private boolean closed;
    SyncBlobs(Context app){this.app=app;}

    private static IOException invalid(){return new IOException("Invalid attachment transfer.");}
    private static String hex(byte[] bytes){
        StringBuilder result=new StringBuilder(bytes.length*2);
        for(byte b:bytes)result.append(HEX.charAt((b&255)>>>4)).append(HEX.charAt(b&15));
        return result.toString();
    }
    private static String digest(byte[] bytes)throws Exception{
        return hex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }
    private static long index(JSONObject d)throws JSONException,IOException{
        Object value=d.get("index");
        if(!(value instanceof Integer||value instanceof Long))throw invalid();
        long index=((Number)value).longValue();
        if(index<0||index>Long.MAX_VALUE/(PART+28))throw invalid();
        return index;
    }
    JSONObject info(JSONObject d)throws Exception{
        long index=index(d);
        String id=d.getString("id");
        boolean draft=d.optBoolean("draft");
        if(draft&&AttachmentParts.stagedSize(app,id)<=index*PART)return null;
        byte[] bytes=AttachmentParts.part(app,id,index,draft);
        return new JSONObject().put("length",bytes.length).put("digest",digest(bytes));
    }

    // Open and immediately unlink. Process death clears every descriptor, even
    // if an upload, download or JS cleanup is interrupted.
    static final class Blob implements Closeable {
        final String body="stream:"+UUID.randomUUID();
        final RandomAccessFile file;
        final String name;
        final boolean upload;
        private volatile int[] positions;
        Blob(Context app,String name,boolean upload)throws IOException{
            this.name=name;
            this.upload=upload;
            File tmp=File.createTempFile("k4-",null,app.getCacheDir());
            file=new RandomAccessFile(tmp,"rw");
            if(!tmp.delete()){file.close();throw invalid();}
        }
        int size()throws IOException{return (int)file.length();}
        // Validate boundaries once. Staging many small files from one group
        // then needs a single seek per selected frame.
        void index()throws IOException{
            int end=size(),at=PREFIX.length,count=0;
            int[] offsets=new int[257];
            while(at<end){
                if(count==256)throw invalid();
                file.seek(at);
                int header=file.readInt(),length=header&0x7fffffff;
                if(header>=0||length<30||length>PART+29||at+4+length>end)throw invalid();
                offsets[count++]=at;
                at+=4+length;
            }
            if(count==0)throw invalid();
            offsets[count]=end;
            positions=Arrays.copyOf(offsets,count+1);
        }
        byte[] frame(int index)throws IOException{
            byte[] encrypted=new byte[positions[index+1]-positions[index]-4];
            file.seek(positions[index]+4);
            file.readFully(encrypted);
            return encrypted;
        }
        synchronized void copyTo(OutputStream out)throws IOException{
            file.seek(0);
            byte[] buffer=new byte[65536];
            int count;
            while((count=file.read(buffer))!=-1)out.write(buffer,0,count);
        }
        @Override public void close()throws IOException{file.close();}
    }
    private synchronized Blob create(String name,boolean upload)throws IOException{
        if(closed||handles.size()>=48)throw invalid();
        Blob blob=new Blob(app,name,upload);
        handles.put(blob.body,blob);
        return blob;
    }
    synchronized void drop(String body)throws IOException{
        Blob blob=handles.remove(body);
        if(blob!=null)blob.close();
    }
    @Override public synchronized void close(){
        closed=true;
        for(Blob blob:handles.values())try{blob.close();}catch(IOException ignored){}
        handles.clear();
    }
    // The HTTP layer has already verified the provider's exact URL and filename.
    // Strip the optional Drive generation and test prefixes for identity checks.
    private static String physical(String filename)throws IOException{
        int start=filename.lastIndexOf("p-");
        if(start<0||!filename.substring(start).matches("p-"+DrivePayload.UUID+"-[a-f0-9]{64}[.]kblob"))throw invalid();
        return filename.substring(start);
    }
    synchronized Blob upload(String body,String filename)throws IOException{
        Blob blob=handles.get(body);
        if(blob==null||!blob.upload||!blob.name.equals(physical(filename)))throw invalid();
        return blob;
    }
    String receive(String filename,InputStream in)throws IOException{
        Blob blob=create(physical(filename),false);
        try{
            for(byte expected:PREFIX)if(in.read()!=expected)throw invalid();
            blob.file.write(PREFIX);
            byte[] buffer=new byte[65536];
            int count;
            while((count=in.read(buffer))!=-1){
                if(count==0||blob.file.getFilePointer()+count>DrivePayload.BLOB_LIMIT)throw invalid();
                blob.file.write(buffer,0,count);
            }
            blob.index();
            return blob.body;
        }catch(IOException|RuntimeException error){drop(blob.body);throw error;}
    }

    private static final class Group {
        final String workspace,name;
        final List<String> keys=new ArrayList<>();
        final SecretKeySpec secret;
        Group(JSONObject d,boolean packing)throws Exception{
            workspace=d.getString("workspace");
            String encoded=d.getString("key");
            if(!workspace.matches(DrivePayload.UUID)||encoded.length()!=44)throw invalid();
            byte[] key=Base64.getDecoder().decode(encoded);
            if(key.length!=32||!Base64.getEncoder().encodeToString(key).equals(encoded))throw invalid();
            secret=new SecretKeySpec(key,"AES");
            JSONArray items=d.getJSONArray(packing?"frames":"keys");
            if(items.length()<1||items.length()>256)throw invalid();
            Set<String> seen=new HashSet<>();
            int budget=DrivePayload.BLOB_LIMIT-PREFIX.length;
            for(int i=0;i<items.length();i++){
                if(packing){
                    long length=items.getJSONObject(i).getLong("length");
                    if(length<1||length>PART||(budget-=(int)length+33)<0)throw invalid();
                }
                String id=packing?items.getJSONObject(i).getString("digest"):items.getString(i);
                if(!id.matches("[0-9a-f]{64}")||!seen.add(id))throw invalid();
                keys.add(id);
            }
            String hash=keys.size()==1?keys.get(0):digest(("Kritado group 7\n"+String.join("\n",keys)).getBytes(StandardCharsets.US_ASCII));
            name="p-"+workspace+"-"+hash+".kblob";
        }
        Cipher cipher(String hash,byte[] sealed)throws Exception{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            if(sealed==null)cipher.init(Cipher.ENCRYPT_MODE,secret);
            else cipher.init(Cipher.DECRYPT_MODE,secret,new GCMParameterSpec(128,sealed,0,12));
            if(cipher.getIV().length!=12)throw invalid();
            cipher.updateAAD(("Kritado 4/"+workspace+"/file3-"+hash+".bin").getBytes(StandardCharsets.US_ASCII));
            return cipher;
        }
    }
    private static byte[] encode(byte[] plain)throws IOException{
        if(plain.length>=4096){
            ByteArrayOutputStream output=new ByteArrayOutputStream();
            output.write(1);
            try(GZIPOutputStream gzip=new GZIPOutputStream(output)){gzip.write(plain);}
            if(output.size()<=plain.length*0.9)return output.toByteArray();
        }
        byte[] frame=new byte[plain.length+1];
        System.arraycopy(plain,0,frame,1,plain.length);
        return frame;
    }
    private static byte[] decode(byte[] frame)throws IOException{
        if(frame.length<2||frame.length>PART+1)throw invalid();
        if(frame[0]==0)return Arrays.copyOfRange(frame,1,frame.length);
        if(frame[0]!=1)throw invalid();
        try(GZIPInputStream gzip=new GZIPInputStream(new ByteArrayInputStream(frame,1,frame.length-1))){
            byte[] clear=new byte[PART];
            int count=AttachmentParts.fill(gzip,clear);
            if(count==0||gzip.read()!=-1)throw invalid();
            return count==PART?clear:Arrays.copyOf(clear,count);
        }
    }

    JSONObject pack(JSONObject d)throws Exception{
        Group group=new Group(d,true);
        JSONArray frames=d.getJSONArray("frames");
        Blob blob=create(group.name,true);
        try{
            MessageDigest checksum=MessageDigest.getInstance("SHA-256");
            blob.file.write(PREFIX);
            checksum.update(PREFIX);
            for(int i=0;i<frames.length();i++){
                JSONObject frame=frames.getJSONObject(i);
                String hash=group.keys.get(i);
                byte[] bytes=AttachmentParts.part(app,frame.getString("id"),index(frame),false);
                if(bytes.length!=frame.getLong("length")||!digest(bytes).equals(hash))throw invalid();
                Cipher cipher=group.cipher(hash,null);
                byte[] encrypted=cipher.doFinal(encode(bytes));
                if(blob.file.getFilePointer()+16+encrypted.length>DrivePayload.BLOB_LIMIT)throw invalid();
                byte[] header=java.nio.ByteBuffer.allocate(16).putInt(0x80000000|(12+encrypted.length)).put(cipher.getIV()).array();
                blob.file.write(header);blob.file.write(encrypted);
                checksum.update(header);checksum.update(encrypted);
            }
            return new JSONObject().put("body",blob.body).put("size",blob.size()).put("sha256Checksum",hex(checksum.digest()));
        }catch(Exception error){drop(blob.body);throw error;}
    }
    private synchronized Blob received(String body,String name)throws IOException{
        Blob blob=handles.get(body);
        if(blob==null||blob.upload||blob.positions==null||!blob.name.equals(name))throw invalid();
        return blob;
    }
    Object read(JSONObject d)throws Exception{
        Group group=new Group(d,false);
        Blob blob=received(d.getString("body"),group.name);
        if(blob.positions.length!=group.keys.size()+1)throw invalid();
        String wanted=d.has("digest")?d.getString("digest"):null;
        if(wanted==null&&(d.has("id")||d.has("index")||d.has("length")))throw invalid();
        byte[] selected=null;
        for(int i=0;i<group.keys.size();i++){
            String hash=group.keys.get(i);
            if(wanted!=null&&!hash.equals(wanted))continue;
            byte[] sealed=blob.frame(i);
            byte[] plain=decode(group.cipher(hash,sealed).doFinal(sealed,12,sealed.length-12));
            if(!digest(plain).equals(hash))throw invalid();
            if(wanted!=null)selected=plain;
        }
        if(wanted==null)return true;
        // The manifest stores a Base64 character count. Only the final frame
        // may be padded by up to two bytes, checked by the caller on return.
        long limit=d.getLong("length");
        if(selected==null||limit<1||limit>PART||selected.length>limit||selected.length<limit-2)throw invalid();
        AttachmentParts.append(app,d.getString("id"),index(d),selected);
        return new JSONObject().put("length",selected.length);
    }

    /** Inspect staged originals before they can be referenced by a saved record. */
    void check(JSONObject d)throws Exception{
        String id=d.getString("id"),mime=d.getString("mime");
        long size=d.getLong("byteLength");
        if(size<=0||size!=AttachmentParts.stagedSize(app,id))throw invalid();
        if(mime.equals("text/plain")){
            try(Reader reader=new InputStreamReader(AttachmentParts.draftStream(app,id),StandardCharsets.UTF_8.newDecoder())){
                char[] chars=new char[8192];
                int count;
                while((count=reader.read(chars))!=-1)for(int i=0;i<count;i++){
                    char c=chars[i];
                    if(c==127||c<32&&c!='\t'&&c!='\n'&&c!='\r')throw invalid();
                }
            }
            return;
        }
        byte[] first=AttachmentParts.part(app,id,0,true);
        switch(mime){
            case "application/pdf":{
                String header=new String(first,0,Math.min(8,first.length),StandardCharsets.US_ASCII);
                if(!header.matches("%PDF-(?:1[.]\\d|2[.]0)"))throw invalid();
                long last=(size-1)/PART;
                byte[] bytes=last==0?first:AttachmentParts.part(app,id,last,true);
                String footer=tail(bytes,1536);
                if(last>0&&bytes.length<1536)footer=tail(last==1?first:AttachmentParts.part(app,id,last-1,true),1536-bytes.length)+footer;
                if(!footer.contains("%%EOF"))throw invalid();
                break;
            }
            case "image/png":case "image/jpeg":case "image/webp":
                if(!mime.equals(AttachmentParts.imageOptions(first,8192,30000000).outMimeType))throw invalid();
                break;
            case "audio/webm":{
                String head=new String(first,0,Math.min(192,first.length),StandardCharsets.ISO_8859_1);
                if(!head.startsWith("\u001aE\u00df\u00a3")||!head.contains("webm"))throw invalid();
                break;
            }
            default:throw invalid();
        }
    }
    private static String tail(byte[] bytes,int max){
        int length=Math.min(max,bytes.length);
        return new String(bytes,bytes.length-length,length,StandardCharsets.US_ASCII);
    }
}
