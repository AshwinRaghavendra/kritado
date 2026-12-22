package app.kritado.planner;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.util.ArrayList;
import java.util.List;

final class IncomingShare {
    private IncomingShare(){}

    static boolean accepts(String type){
        return type!=null&&(type.startsWith("image/")||"application/pdf".equals(type));
    }
    private static boolean externalContent(Context app,Uri uri){
        if(uri==null||!"content".equals(uri.getScheme()))return false;
        String authority=uri.getAuthority();
        if(authority==null||authority.isEmpty())return false;
        // Android can prefix a provider authority with its user/profile ID.
        String provider=authority.substring(authority.lastIndexOf('@')+1);
        return !provider.isEmpty()&&!provider.equalsIgnoreCase(app.getPackageName()+".share");
    }
    static String readText(Context app,Uri uri) throws IOException{return readText(app,uri,2*1024*1024);}
    private static void requireReadAccess(Context app,Uri uri) throws IOException{
        if(!externalContent(app,uri)||
            app.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
            throw new IOException("The sharing app must grant read access to the file.");
    }
    static boolean isCopyDocument(Context app,Uri uri) throws IOException{
        requireReadAccess(app,uri);
        try(Cursor c=app.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            String name=c!=null&&c.moveToFirst()?c.getString(0):null;
            return name!=null&&name.matches("(?i).*\\.kritado(book|entry|list)");
        }
    }
    static String readText(Context app,Uri uri,int limit) throws IOException{
        requireReadAccess(app,uri);
        try(InputStream in=app.getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            if(in==null)throw new IOException("Could not read the shared file.");
            byte[] buffer=new byte[8192];int count;
            while((count=in.read(buffer))!=-1){
                if(out.size()+count>limit)throw new IOException("Share a file up to "+(limit/1024/1024)+" MiB.");
                out.write(buffer,0,count);
            }
            return java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(out.toByteArray())).toString();
        }
    }
    static synchronized void stage(Context app,Uri uri,String requestedType,JSONObject event,MainActivity.ShareConsent consent)throws Exception{
        if(!externalContent(app,uri))throw new IOException("Share an image or PDF from a file or photo app.");
        String id=event.getString("id");
        File target=file(app,id),folder=target.getParentFile();
        if(target.isFile()){
            ShareReceipts.keep(app,event.put("file",describe(target,id,null,requestedType)));
            return;
        }
        if(app.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            !=android.content.pm.PackageManager.PERMISSION_GRANTED)throw new IOException("The sharing app did not grant permission to read this file.");
        String name=null;
        long reportedSize=-1;
        try(Cursor cursor=app.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(cursor!=null&&cursor.moveToFirst()){
                if(!cursor.isNull(0))name=cursor.getString(0);
                if(!cursor.isNull(1))reportedSize=cursor.getLong(1);
            }
        }catch(UnsupportedOperationException ignored){}
        boolean confirm=reportedSize<=0||reportedSize>Store.FILE_LIMIT;
        File storage=app.getNoBackupFilesDir();
        // Unsolicited streams must leave room for the current draft and a workspace write.
        long reserve=confirm?2L*Store.FILE_LIMIT:0;
        long available=storage.getUsableSpace()-reserve;
        if(available<=0||reportedSize>available)throw new IOException("Free up space before copying this file.");
        if(confirm){
            String display=name==null?("application/pdf".equals(requestedType)?"Shared PDF":"Shared image"):
                MainActivity.cleanName(name).replace('\u2028',' ').replace('\u2029',' ');
            consent.request(display,reportedSize);
        }
        JSONObject file;
        try(InputStream source=app.getContentResolver().openInputStream(uri)){
            if(source==null)throw new IOException("The shared file could not be opened.");
            // Other apps can launch this activity directly. Reject unrelated data
            // before copying and never let a provider exceed its advertised size.
            BufferedInputStream in=new BufferedInputStream(source);
            in.mark(12);
            byte[] header=new byte[12];
            String type=AttachmentParts.fill(in,header)==header.length?headerType(header):null;
            if(type==null||"application/pdf".equals(requestedType)!="application/pdf".equals(type))
                throw new IOException("Share a PNG, JPEG, WebP, or PDF file.");
            in.reset();
            final long expected=reportedSize;
            InputStream checked=new FilterInputStream(in){
                long remaining=expected>0?expected:available;
                long untilSpaceCheck=0;
                @Override public int read(byte[] data,int offset,int length)throws IOException{
                    consent.check();
                    if(confirm&&untilSpaceCheck<=0){
                        if(storage.getUsableSpace()<=reserve+AttachmentParts.PART)
                            throw new IOException("Free up space before copying this file.");
                        untilSpaceCheck=AttachmentParts.PART;
                    }
                    // One byte past the declared end detects a false size without reading the rest.
                    int n=super.read(data,offset,remaining<length?(int)remaining+1:length);
                    if(n>remaining||n<0&&expected>0&&remaining!=0)
                        throw new IOException(expected>0?"The shared file changed. Share it again.":"Free up space before copying this file.");
                    if(n>0){remaining-=n;untilSpaceCheck-=n;}
                    return n;
                }
            };
            file=AttachmentParts.pick(app,checked,reportedSize,id);
        }
        if(file.optBoolean("staged")){
            try{
                long size=file.getLong("byteLength");
                byte[] prefix=AttachmentParts.part(app,id,0,true);
                String mime=stagedType(app,id,prefix,size);
                JSONObject descriptor=describe(mime,id,name,requestedType).put("staged",true).put("byteLength",size);
                consent.check();
                ShareReceipts.keep(app,event.put("file",descriptor));
            }catch(Exception failure){AttachmentParts.discard(app,id);throw failure;}
            return;
        }
        consent.check();
        File temp=File.createTempFile("draft-",".part",folder);
        try{
            try(FileOutputStream out=new FileOutputStream(temp)){
                out.write(Base64.decode(file.getString("content"),Base64.NO_WRAP));
                out.getFD().sync();
            }
            event.put("file",describe(temp,id,name,requestedType));
            // Publish the pair together. Never hold this lock while reading another app's stream.
            synchronized(ShareReceipts.class){
                if(!temp.renameTo(target))throw new IOException("Could not keep the shared file for this draft.");
                try{ShareReceipts.keep(app,event);}
                catch(Exception failure){target.delete();throw failure;}
            }
        }finally{if(temp.isFile())temp.delete();}
    }
    private static JSONObject describe(File file,String id,String name,String requestedType) throws IOException,JSONException {
        return describe(typeOf(file),id,name,requestedType);
    }
    private static JSONObject describe(String mime,String id,String name,String requestedType)throws IOException,JSONException{
        if(mime==null||("application/pdf".equals(requestedType)!=mime.equals("application/pdf")))
            throw new IOException("Share a PNG, JPEG, WebP, or PDF file.");
        String fallback=mime.equals("application/pdf")?"Shared document.pdf":
            mime.equals("image/jpeg")?"Shared image.jpg":mime.equals("image/webp")?"Shared image.webp":"Shared image.png";
        String clean=name==null?fallback:MainActivity.cleanName(name);
        String suffix=fallback.substring(fallback.lastIndexOf('.'));
        boolean jpg=mime.equals("image/jpeg")&&clean.toLowerCase(java.util.Locale.ROOT).endsWith(".jpeg");
        if(!jpg&&!clean.toLowerCase(java.util.Locale.ROOT).endsWith(suffix))clean=fallback;
        return new JSONObject().put("id",id).put("name",clean).put("mime",mime);
    }
    static List<String> prepareCommit(Context app,JSONObject request) throws IOException,JSONException {
        List<String> staged=new ArrayList<>();
        JSONArray inserts=request.getJSONArray("upsert");
        for(int i=0;i<inserts.length();i++){
            JSONObject insert=inserts.getJSONObject(i), attachment=insert.getJSONObject("value");
            if(!"attachment".equals(insert.optString("kind"))||!attachment.optBoolean("incoming"))continue;
            String id=attachment.getString("id");
            File source=file(app,id);
            if(!source.isFile())throw new IOException("This shared file is unavailable. Remove it or share it again.");
            long length=source.length();
            JSONObject descriptor=describe(source,id,attachment.getString("name"),attachment.getString("mime"));
            byte[] bytes=new byte[(int)length];
            try(DataInputStream in=new DataInputStream(new FileInputStream(source))){
                in.readFully(bytes);
                if(in.read()!=-1)throw new IOException("The shared file changed before it was saved.");
            }
            attachment.remove("incoming");
            attachment.put("name",descriptor.getString("name"));
            attachment.put("mime",descriptor.getString("mime"));
            attachment.put("content",Base64.encodeToString(bytes,Base64.NO_WRAP));
            staged.add(id);
        }
        return staged;
    }
    static void discard(Context app,String id) throws IOException {
        ShareReceipts.handled(app,id);
        discardFiles(app,id);
    }
    static void discardFiles(Context app,String id) throws IOException {
        AttachmentParts.discard(app,id);
        java.nio.file.Files.deleteIfExists(file(app,id).toPath());
    }
    static java.util.Set<String> replacementSnapshot(Context app,String drafts)throws JSONException{
        new JSONArray(drafts);
        java.util.Set<String> ids=new java.util.HashSet<>();
        synchronized(ShareReceipts.class){
            try{
                // A receipt can arrive while the WebView is staging restore
                // batches. Its file and receipt are published under this lock.
                File[] staged=directory(app).listFiles();
                if(staged==null)throw new IOException("Cannot list shared items.");
                for(File file:staged){
                    String name=file.getName();
                    if(!name.endsWith(".bin"))continue;
                    String id=name.substring(0,name.length()-4);
                    if(!drafts.contains(id)&&!ShareReceipts.retained(app,id))ids.add(id);
                }
            }catch(IOException error){throw new IllegalStateException("Cannot check pending shares.",error);}
        }
        return ids;
    }
    // The deletion queue commits with the replacement. If the process stopped
    // after commit, finish only that exact snapshot before replaying shares.
    static void finishReplacement(Context app,SQLiteDatabase db)throws IOException{
        List<String> ids=new ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT id FROM removed_shares",null)){
            while(c.moveToNext())ids.add(c.getString(0));
        }
        for(String id:ids){
            // Older versions could queue a pending receipt. Cleanup must
            // never acknowledge it or remove the file needed for redelivery.
            synchronized(ShareReceipts.class){
                if(!ShareReceipts.retained(app,id))java.nio.file.Files.deleteIfExists(file(app,id).toPath());
            }
            db.delete("removed_shares","id=?",new String[]{id});
        }
    }
    static synchronized void pruneOrphans(Context app,String drafts)throws IOException,JSONException{
        // Never infer that a missing, locked or damaged draft store means empty.
        if(drafts==null)return;
        new JSONArray(drafts);
        File[] files=directory(app).listFiles();
        if(files==null)return;
        long cutoff=System.currentTimeMillis()-86400000L;
        for(File file:files){
            String name=file.getName();
            if(name.endsWith(".part")&&file.lastModified()<cutoff)file.delete();
            if(!name.endsWith(".bin")||file.lastModified()>=cutoff)continue;
            String id=name.substring(0,name.length()-4);
            if(!drafts.contains(id)&&!ShareReceipts.retained(app,id))file.delete();
        }
    }
    private static File directory(Context app) throws IOException {
        File folder=new File(app.getFilesDir(),"incoming-shares");
        if(!folder.isDirectory()&&!folder.mkdirs())throw new IOException("Could not open shared drafts.");
        return folder;
    }
    private static File file(Context app,String id) throws IOException {
        if(!id.matches("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"))throw new IOException("Invalid shared draft.");
        return new File(directory(app),id+".bin");
    }
    // Recognition is read-only. The share remains recoverable until save or discard.
    static byte[] imageBytes(Context app,String id) throws IOException {
        try(RandomAccessFile input=new RandomAccessFile(file(app,id),"r")){
            long length=input.length();
            if(length<12||length>Store.FILE_LIMIT)throw new IOException("Invalid screenshot.");
            byte[] bytes=new byte[(int)length];
            input.readFully(bytes);
            return bytes;
        }
    }
    private static String stagedType(Context app,String id,byte[] prefix,long size)throws Exception{
        if(prefix.length<12)return null;
        String mime=headerType(prefix);
        if("application/pdf".equals(mime)){
            long end=(size-1)/AttachmentParts.PART;
            byte[] last=AttachmentParts.part(app,id,end,true);
            int n=(int)Math.min(size,1536);
            byte[] tail=new byte[n];
            if(last.length<n){
                byte[] prior=AttachmentParts.part(app,id,end-1,true);
                System.arraycopy(prior,prior.length-n+last.length,tail,0,n-last.length);
            }
            int take=Math.min(last.length,n);
            System.arraycopy(last,last.length-take,tail,n-take,take);
            return new String(tail,java.nio.charset.StandardCharsets.ISO_8859_1).contains("%%EOF")?"application/pdf":null;
        }
        android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds=true;
        android.graphics.BitmapFactory.decodeByteArray(prefix,0,prefix.length,bounds);
        return mime!=null&&mime.equals(bounds.outMimeType)?mime:null;
    }
    private static String headerType(byte[] bytes){
        String header=new String(bytes,0,12,java.nio.charset.StandardCharsets.ISO_8859_1);
        if(header.startsWith("%PDF-")&&header.substring(5,8).matches("1[.][0-9]|2[.]0"))return "application/pdf";
        if(header.startsWith("\u0089PNG\r\n\u001a\n"))return "image/png";
        if((bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255)return "image/jpeg";
        if(header.startsWith("RIFF")&&header.endsWith("WEBP"))return "image/webp";
        return null;
    }
    private static String typeOf(File file) throws IOException {
        String mime;
        try(RandomAccessFile in=new RandomAccessFile(file,"r")){
            long length=in.length();
            if(length<12||length>Store.FILE_LIMIT)return null;
            byte[] bytes=new byte[12];in.readFully(bytes);
            mime=headerType(bytes);
            if(mime==null)return null;
            if(mime.equals("application/pdf")){
                byte[] tail=new byte[(int)Math.min(length,1536)];
                in.seek(length-tail.length);in.readFully(tail);
                return new String(tail,java.nio.charset.StandardCharsets.ISO_8859_1).contains("%%EOF")?"application/pdf":null;
            }
        }
        android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds=true;
        android.graphics.BitmapFactory.decodeFile(file.getPath(),bounds);
        return mime.equals(bounds.outMimeType)&&validBounds(bounds)?mime:null;
    }
    static boolean validBounds(android.graphics.BitmapFactory.Options bounds){
        int width=bounds.outWidth,height=bounds.outHeight;
        return width>0&&height>0&&width<=8192&&height<=8192&&(long)width*height<=30000000L;
    }
}
