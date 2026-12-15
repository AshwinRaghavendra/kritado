package app.kritado.planner;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Each independently authenticated record can be read by index, even after restart.
 * SQLite owns the reference. Saving a draft never copies the original a second time. */
final class AttachmentParts {
    static final int PART=384*1024;
    private static final int IV=12, OVERHEAD=IV+16, RECORD=PART+OVERHEAD;
    private static final String KEY="kritado.attachments.v1";
    private AttachmentParts(){}

    private static File directory(Context app){return new File(app.getNoBackupFilesDir(),"file-parts");}
    private static File path(Context app,String token){
        if(!UUID.fromString(token).toString().equals(token))throw new IllegalArgumentException("Invalid file reference.");
        return new File(directory(app),token);
    }
    private static synchronized SecretKey key(boolean create)throws Exception{
        return DeviceKey.aesGcm(KEY,create);
    }
    private static byte[] aad(String token,long index){
        return (token+"/"+index).getBytes(StandardCharsets.US_ASCII);
    }
    private static long plainSize(long stored){
        long last=stored%RECORD;
        if(stored==0||last>0&&last<=OVERHEAD)throw new IllegalArgumentException("Incomplete file.");
        return stored/RECORD*PART+(last==0?0:last-OVERHEAD);
    }
    private static void seal(OutputStream out,SecretKey key,String token,long index,byte[] part,int n)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key);
        if(cipher.getIV().length!=IV)throw new IOException("Could not protect the file.");
        cipher.updateAAD(aad(token,index));
        out.write(cipher.getIV());
        out.write(cipher.doFinal(part,0,n));
    }
    private static File create(Context app,String token)throws IOException{
        File dest=path(app,token),dir=dest.getParentFile();
        if(!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())throw new IOException("Cannot open file storage.");
        if(!dest.createNewFile())throw new IOException("File is already staged.");
        return dest;
    }
    static int fill(InputStream in,byte[] buffer)throws IOException{
        int used=0;
        while(used<buffer.length){
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            int n=in.read(buffer,used,buffer.length-used);
            if(n==-1)break;
            if(n==0)throw new IOException("Cannot read the selected file.");
            used+=n;
        }
        return used;
    }
    // Some providers omit or misreport SIZE. Use it to choose a path, never to bound a read.
    static JSONObject pick(Context app,InputStream in,long size,String token)throws Exception{
        if(size>Store.FILE_LIMIT)return stage(app,in,token);
        byte[] prefix=new byte[Store.FILE_LIMIT+1];
        int used=fill(in,prefix);
        if(used<=Store.FILE_LIMIT)return new JSONObject().put("content",Base64.encodeToString(prefix,0,used,Base64.NO_WRAP));
        return stage(app,new SequenceInputStream(new ByteArrayInputStream(prefix),in),token);
    }
    static JSONObject stage(Context app,InputStream in,String token)throws Exception{
        File dest=create(app,token);
        try{
            long size=0,index=0;
            SecretKey key=key(true);
            try(FileOutputStream out=new FileOutputStream(dest)){
                byte[] part=new byte[PART];int n;
                while((n=fill(in,part))!=0){
                    seal(out,key,token,index++,part,n);size+=n;
                }
                if(size==0)throw new IOException("The selected file is empty.");
                out.getFD().sync();
            }
            return new JSONObject().put("id",token).put("staged",true).put("byteLength",size);
        }catch(Exception error){dest.delete();throw error;}
    }

    // JS writes sequential frames for recording, sync and protected backups.
    static void append(Context app,JSONObject d)throws Exception{
        String token=d.getString("id"),content=d.getString("content");
        long index=d.getLong("index");
        if(index<0||index>Long.MAX_VALUE/RECORD||content.length()>PART/3*4||!Store.validAttachment(content))
            throw new IllegalArgumentException("Invalid file part.");
        byte[] bytes=Base64.decode(content,Base64.NO_WRAP);
        if(!content.equals(Base64.encodeToString(bytes,Base64.NO_WRAP)))throw new IOException("Invalid file encoding.");
        if(index!=0&&owned(Store.get(app).getReadableDatabase(),token))throw new IOException("This file is already saved.");
        File dest=index==0?create(app,token):path(app,token);
        if(dest.length()!=index*RECORD)throw new IOException("File parts arrived out of order.");
        try(FileOutputStream out=new FileOutputStream(dest,true)){
            seal(out,key(true),token,index,bytes,bytes.length);
            out.getFD().sync();
        }catch(Exception e){dest.delete();throw e;}
    }
    private static boolean owned(SQLiteDatabase db,String token){
        return SyncStore.scalar(db,"SELECT owner FROM file_parts WHERE token=?",token)!=null;
    }
    static void forget(SQLiteDatabase db,String id,Set<String> retired){
        String token=SyncStore.scalar(db,"SELECT token FROM file_parts WHERE owner=?",id);
        if(token!=null){
            retired.add(token);
            db.delete("file_parts","owner=?",new String[]{id});
        }
    }
    static void publish(Context app,SQLiteDatabase db,String id,String token,long size){
        if(size<=0||plainSize(path(app,token).length())!=size)throw new IllegalArgumentException("Incomplete attachment.");
        db.execSQL("INSERT INTO file_parts(owner,token,bytes) VALUES(?,?,?)",new Object[]{id,token,size});
    }
    static void discard(Context app,String token)throws IOException{
        if(!owned(Store.get(app).getReadableDatabase(),token))Files.deleteIfExists(path(app,token).toPath());
    }
    static void prune(Context app,String drafts)throws Exception{
        if(drafts!=null)new org.json.JSONArray(drafts);
        File[] files=directory(app).listFiles();
        if(files==null)return;
        long cutoff=System.currentTimeMillis()-86400000L;
        for(File file:files){
            String token=file.getName();
            if(file.lastModified()>=cutoff||drafts!=null&&drafts.contains(token)||ShareReceipts.retained(app,token))continue;
            discard(app,token);
        }
    }
    static boolean staged(Context app,String id){return path(app,id).isFile();}

    static File pendingSnapshot(Context app,String token)throws IOException{
        if(owned(Store.get(app).getReadableDatabase(),token))throw new IOException("Cannot move a saved attachment.");
        return path(app,token);
    }
    // Recovery adopts a fully verified stage by atomic rename. Reads get a fresh
    // token and fresh nonces, so discarding a restore cannot change the point.
    static long snapshot(Context app,File source,String token,MessageDigest digest,String restore)throws Exception{
        try(RandomAccessFile in=new RandomAccessFile(source,"r")){
            long size=plainSize(in.length());
            SecretKey key=key(false);
            try(FileOutputStream out=restore==null?null:new FileOutputStream(create(app,restore))){
                for(long i=0;i*PART<size;i++){
                    if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                    byte[] bytes=read(in,key,token,i);
                    if(i==0&&(bytes.length<8||!new String(bytes,0,8,StandardCharsets.US_ASCII).equals("{\"v\":3,\"")))
                        throw new IOException("Invalid recovery backup.");
                    digest.update(bytes);
                    if(out!=null)seal(out,key,restore,i,bytes,bytes.length);
                }
                if(out!=null)out.getFD().sync();
            }
            return size;
        }
    }

    private static String token(Context app,String id,boolean draft)throws IOException{
        if(draft)return id;
        String token=SyncStore.scalar(Store.get(app).getReadableDatabase(),"SELECT token FROM file_parts WHERE owner=?",Store.id(id));
        if(token==null)throw new IOException("File is unavailable.");
        return token;
    }
    private static byte[] read(RandomAccessFile in,SecretKey key,String token,long index)throws Exception{
        if(index<0||index>Long.MAX_VALUE/RECORD)throw new IOException("Invalid file part.");
        long offset=index*RECORD;
        int n=(int)Math.min(RECORD,in.length()-offset);
        if(n<=OVERHEAD||offset>=in.length())throw new IOException("Missing file part.");
        byte[] buffer=new byte[n];
        in.seek(offset);in.readFully(buffer);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,buffer,0,IV));
        cipher.updateAAD(aad(token,index));
        return cipher.doFinal(buffer,IV,n-IV);
    }
    static byte[] part(Context app,String id,long index,boolean draft)throws Exception{
        String token=token(app,id,draft);
        try(RandomAccessFile in=new RandomAccessFile(path(app,token),"r")){
            return read(in,key(false),token,index);
        }
    }
    static BitmapFactory.Options imageOptions(byte[] first,int edge,int pixels)throws IOException{
        BitmapFactory.Options options=new BitmapFactory.Options();
        options.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(first,0,first.length,options);
        String type=options.outMimeType;
        if(!("image/png".equals(type)||"image/jpeg".equals(type)||"image/webp".equals(type))||!IncomingShare.validBounds(options))
            throw new IOException("Unsupported image.");
        options.inJustDecodeBounds=false;
        options.inPreferredConfig=Bitmap.Config.ARGB_8888;
        options.inSampleSize=1;
        int width=options.outWidth,height=options.outHeight;
        while(width>edge||height>edge||(long)width*height>pixels){
            options.inSampleSize*=2;
            width=(width+1)/2;
            height=(height+1)/2;
        }
        return options;
    }
    static Bitmap sampleImage(Context app,String id,boolean draft,int edge,int pixels)throws Exception{
        String token=token(app,id,draft);
        try(RandomAccessFile in=new RandomAccessFile(path(app,token),"r")){
            SecretKey key=key(false);
            byte[] first=read(in,key,token,0);
            BitmapFactory.Options options=imageOptions(first,edge,pixels);
            // Feed the decoder one authenticated frame at a time. It never sees a path.
            InputStream stream=new InputStream(){
                ByteArrayInputStream buffer=new ByteArrayInputStream(first);
                long index=1;
                @Override public int read(byte[] bytes,int off,int len)throws IOException{
                    if(len==0)return 0;
                    if(buffer.available()==0){
                        if(in.getFilePointer()==in.length())return -1;
                        try{buffer=new ByteArrayInputStream(AttachmentParts.read(in,key,token,index++));}
                        catch(Exception error){throw new IOException("Unreadable image.",error);}
                    }
                    return buffer.read(bytes,off,len);
                }
                @Override public int read()throws IOException{
                    byte[] value=new byte[1];return read(value,0,1)<0?-1:value[0]&255;
                }
            };
            return BitmapFactory.decodeStream(stream,null,options);
        }
    }
    static String imagePreview(Context app,String id,boolean draft,int edge)throws Exception{
        if(edge!=320&&edge!=1600)throw new IOException("Invalid preview size.");
        Bitmap bitmap=sampleImage(app,id,draft,edge,edge*edge);
        if(bitmap==null)throw new IOException("Preview unavailable.");
        try{
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(Math.max(bitmap.getWidth(),bitmap.getHeight())>edge||!bitmap.compress(Bitmap.CompressFormat.JPEG,86,out))
                throw new IOException("Cannot generate preview.");
            return Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
        }finally{bitmap.recycle();}
    }
    static void export(Context app,String id,boolean draft,OutputStream out)throws Exception{
        String token=token(app,id,draft);
        try(RandomAccessFile in=new RandomAccessFile(path(app,token),"r")){
            long size=plainSize(in.length());
            if(!draft&&!Long.toString(size).equals(SyncStore.scalar(Store.get(app).getReadableDatabase(),
                "SELECT bytes FROM file_parts WHERE owner=? AND token=?",id,token)))throw new IOException("Incomplete attachment.");
            SecretKey key=key(false);
            for(long offset=0;offset<size;offset+=PART){
                if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                out.write(read(in,key,token,offset/PART));
            }
        }
    }
}
