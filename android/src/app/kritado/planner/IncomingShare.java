package app.kritado.planner;

import android.content.Context;
import android.database.Cursor;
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
    private static final long MAX_STAGED_BYTES=30L*1024*1024;
    private static final int MAX_STAGED_FILES=64;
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
                if(out.size()+count>limit)throw new IOException("The shared file exceeds the size limit.");
                out.write(buffer,0,count);
            }
            return java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(out.toByteArray())).toString();
        }
    }
    static synchronized JSONObject stage(Context app, Uri uri, String requestedType,String id) throws IOException,JSONException {
        if(!externalContent(app,uri))throw new IOException("Share an image or PDF from a file or photo app.");
        File target=file(app,id),folder=target.getParentFile();
        if(target.isFile())return describe(target,id,null,requestedType);
        if(app.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            !=android.content.pm.PackageManager.PERMISSION_GRANTED)throw new IOException("The sharing app did not grant permission to read this file.");
        String name=null;
        try(Cursor cursor=app.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(cursor!=null&&cursor.moveToFirst()){
                if(!cursor.isNull(0))name=cursor.getString(0);
                if(!cursor.isNull(1)&&cursor.getLong(1)>Store.FILE_LIMIT)throw new IOException("Shared files must be 5 MB or smaller.");
            }
        }catch(UnsupportedOperationException ignored){} // The stream is still size checked.
        long retained=0;int count=0;
        File[] files=folder.listFiles();
        if(files==null)throw new IOException("Could not open shared drafts.");
        for(File file:files){
            if(file.getName().endsWith(".bin")){retained+=file.length();count++;}
            if(file.getName().endsWith(".part")&&file.lastModified()<System.currentTimeMillis()-86400000L)file.delete();
        }
        if(count>=MAX_STAGED_FILES||retained>=MAX_STAGED_BYTES)throw new IOException("Save or discard a shared draft to make room for this file.");
        File temp=File.createTempFile("draft-",".part",folder);
        try{
            int size=0;
            try(InputStream in=app.getContentResolver().openInputStream(uri);OutputStream out=new FileOutputStream(temp)){
                if(in==null)throw new IOException("The shared file could not be opened.");
                byte[] buffer=new byte[32768];int read;
                while((read=in.read(buffer))!=-1){
                    size+=read;
                    if(size>Store.FILE_LIMIT)throw new IOException("Shared files must be 5 MB or smaller.");
                    if(retained+size>MAX_STAGED_BYTES)throw new IOException("Save or discard a shared draft to make room for this file.");
                    out.write(buffer,0,read);
                }
            }
            JSONObject descriptor=describe(temp,id,name,requestedType);
            if(!temp.renameTo(target))throw new IOException("Could not keep the shared file for this draft.");
            return descriptor;
        }finally{if(temp.isFile())temp.delete();}
    }
    private static JSONObject describe(File file,String id,String name,String requestedType) throws IOException,JSONException {
        String mime=typeOf(file);
        if(file.length()>Store.FILE_LIMIT||mime==null||("application/pdf".equals(requestedType)!=mime.equals("application/pdf")))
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
        File file=file(app,id);
        if(file.isFile())file.delete();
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
    private static String typeOf(File file) throws IOException {
        String mime;
        try(RandomAccessFile in=new RandomAccessFile(file,"r")){
            long length=in.length();
            if(length<12||length>Store.FILE_LIMIT)return null;
            byte[] bytes=new byte[12];in.readFully(bytes);
            String header=new String(bytes,java.nio.charset.StandardCharsets.ISO_8859_1);
            if(header.startsWith("%PDF-")){
                if(!header.substring(5,8).matches("1\\.[0-9]|2\\.0"))return null;
                byte[] tail=new byte[(int)Math.min(length,1536)];
                in.seek(length-tail.length);in.readFully(tail);
                return new String(tail,java.nio.charset.StandardCharsets.ISO_8859_1).contains("%%EOF")?"application/pdf":null;
            }
            if(header.startsWith("\u0089PNG\r\n\u001a\n"))mime="image/png";
            else if((bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255)mime="image/jpeg";
            else if(header.startsWith("RIFF")&&header.endsWith("WEBP"))mime="image/webp";
            else return null;
        }
        android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds=true;
        android.graphics.BitmapFactory.decodeFile(file.getPath(),bounds);
        int width=bounds.outWidth,height=bounds.outHeight;
        return mime.equals(bounds.outMimeType)&&width>0&&height>0&&width<=8192&&height<=8192&&(long)width*height<=30000000L?mime:null;
    }
}
