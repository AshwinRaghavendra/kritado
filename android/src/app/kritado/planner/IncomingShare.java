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
import java.util.UUID;

final class IncomingShare {
    private static final long MAX_STAGED_BYTES=30L*1024*1024;
    private static final int MAX_STAGED_FILES=64;
    private IncomingShare(){}

    static boolean accepts(String type){
        return type!=null&&(type.startsWith("image/")||"application/pdf".equals(type));
    }
    static String readText(Context app,Uri uri) throws IOException{
        if(uri==null||!"content".equals(uri.getScheme())||uri.getAuthority()==null||
            uri.getAuthority().equals(app.getPackageName()+".share")||
            app.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
            throw new IOException("The sharing app must grant read access to the file.");
        try(InputStream in=app.getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            if(in==null)throw new IOException("Could not read the shared file.");
            byte[] buffer=new byte[8192];int count;
            while((count=in.read(buffer))!=-1){
                if(out.size()+count>2*1024*1024)throw new IOException("Share a text file smaller than 2 MB.");
                out.write(buffer,0,count);
            }
            return java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(out.toByteArray())).toString();
        }
    }
    static synchronized JSONObject stage(Context app, Uri uri, String requestedType) throws IOException,JSONException {
        if(uri==null||!"content".equals(uri.getScheme())||uri.getAuthority()==null||
            (app.getPackageName()+".share").equals(uri.getAuthority()))throw new IOException("Share an image or PDF from a file or photo app.");
        if(app.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            !=android.content.pm.PackageManager.PERMISSION_GRANTED)throw new IOException("The sharing app did not grant permission to read this file.");
        File folder=directory(app);
        long retained=0;int count=0;
        File[] files=folder.listFiles();
        if(files==null)throw new IOException("Could not open shared drafts.");
        for(File file:files){
            if(file.getName().endsWith(".bin")){retained+=file.length();count++;}
            if(file.getName().endsWith(".part")&&file.lastModified()<System.currentTimeMillis()-86400000L)file.delete();
        }
        if(count>=MAX_STAGED_FILES||retained>=MAX_STAGED_BYTES)throw new IOException("Save or discard a shared draft to make room for this file.");
        String name=null;
        try(Cursor cursor=app.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(cursor!=null&&cursor.moveToFirst()){
                if(!cursor.isNull(0))name=cursor.getString(0);
                if(!cursor.isNull(1)&&cursor.getLong(1)>Store.FILE_LIMIT)throw new IOException("Shared files must be 5 MB or smaller.");
            }
        }catch(UnsupportedOperationException ignored){} // The stream is still size checked.
        String id=UUID.randomUUID().toString();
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
            String mime=typeOf(temp);
            if(mime==null||("application/pdf".equals(requestedType)!=mime.equals("application/pdf")))
                throw new IOException("Share a PNG, JPEG, WebP, or PDF file.");
            if(!temp.renameTo(file(app,id)))throw new IOException("Could not keep the shared file for this draft.");
            String fallback=mime.equals("application/pdf")?"Shared document.pdf":
                mime.equals("image/jpeg")?"Shared image.jpg":mime.equals("image/webp")?"Shared image.webp":"Shared image.png";
            String clean=name==null?fallback:MainActivity.cleanName(name);
            String suffix=fallback.substring(fallback.lastIndexOf('.'));
            boolean jpg=mime.equals("image/jpeg")&&clean.toLowerCase(java.util.Locale.ROOT).endsWith(".jpeg");
            if(!jpg&&!clean.toLowerCase(java.util.Locale.ROOT).endsWith(suffix))clean=fallback;
            return new JSONObject().put("id",id).put("name",clean).put("mime",mime);
        }finally{if(temp.isFile())temp.delete();}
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
            String mime=typeOf(source);
            if(length<1||length>Store.FILE_LIMIT||mime==null)throw new IOException("The shared file is invalid or too large.");
            byte[] bytes=new byte[(int)length];
            try(DataInputStream in=new DataInputStream(new FileInputStream(source))){
                in.readFully(bytes);
                if(in.read()!=-1)throw new IOException("The shared file changed before it was saved.");
            }
            attachment.remove("incoming");
            attachment.put("name",MainActivity.cleanName(attachment.getString("name")));
            attachment.put("mime",mime);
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
        byte[] bytes=new byte[12];int size=0;
        try(InputStream in=new FileInputStream(file)){
            int n;
            while(size<bytes.length&&(n=in.read(bytes,size,bytes.length-size))!=-1)size+=n;
        }
        if(size>=8&&(bytes[0]&255)==0x89&&bytes[1]=='P'&&bytes[2]=='N'&&bytes[3]=='G'&&bytes[4]==13&&bytes[5]==10&&bytes[6]==26&&bytes[7]==10)return "image/png";
        if(size>=3&&(bytes[0]&255)==0xff&&(bytes[1]&255)==0xd8&&(bytes[2]&255)==0xff)return "image/jpeg";
        String header=new String(bytes,0,size,java.nio.charset.StandardCharsets.ISO_8859_1);
        if(header.startsWith("%PDF-"))return "application/pdf";
        if(size==12&&header.startsWith("RIFF")&&header.substring(8).equals("WEBP"))return "image/webp";
        return null;
    }
}
