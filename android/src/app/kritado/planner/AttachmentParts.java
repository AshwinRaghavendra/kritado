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
 * SQLite maps logical owners to a content digest. The encrypted file keeps its
 * original random token because the token authenticates each frame. */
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
        append(app,token,index,bytes);
    }
    static void append(Context app,String token,long index,byte[] bytes)throws Exception{
        if(index<0||index>Long.MAX_VALUE/RECORD||bytes.length==0||bytes.length>PART)throw new IOException("Invalid file part.");
        if(index!=0&&owned(Store.get(app).getReadableDatabase(),token))throw new IOException("This file is already saved.");
        File dest=index==0?create(app,token):path(app,token);
        if(dest.length()!=index*RECORD)throw new IOException("File parts arrived out of order.");
        try(FileOutputStream out=new FileOutputStream(dest,true)){
            seal(out,key(true),token,index,bytes,bytes.length);
            out.getFD().sync();
        }catch(Exception e){dest.delete();throw e;}
    }
    static void schema(SQLiteDatabase db){
        // Leave legacy tokens and inline data untouched until a confirmed upgrade.
        db.execSQL("CREATE TABLE IF NOT EXISTS file_parts(owner TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,bytes INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS file_objects(hash TEXT PRIMARY KEY NOT NULL,token TEXT UNIQUE NOT NULL,bytes INTEGER NOT NULL CHECK(bytes>0))");
        db.execSQL("CREATE TABLE IF NOT EXISTS file_refs(owner TEXT PRIMARY KEY NOT NULL,hash TEXT NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS file_ref_hash ON file_refs(hash)");
        db.execSQL("CREATE VIEW IF NOT EXISTS saved_files AS SELECT owner,token,bytes,NULL AS hash FROM file_parts UNION ALL SELECT owner,token,bytes,hash FROM file_refs JOIN file_objects USING(hash)");
    }
    private static boolean owned(SQLiteDatabase db,String token){
        return SyncStore.scalar(db,"SELECT token FROM file_parts WHERE token=? UNION ALL SELECT token FROM file_objects WHERE token=?",token,token)!=null;
    }
    static void forget(SQLiteDatabase db,String id,Set<String> retired){
        String token=SyncStore.scalar(db,"SELECT token FROM saved_files WHERE owner=?",id);
        if(token==null)return;
        db.delete("file_parts","owner=?",new String[]{id});
        db.delete("file_refs","owner=?",new String[]{id});
        db.execSQL("DELETE FROM file_objects WHERE token=? AND NOT EXISTS(SELECT 1 FROM file_refs WHERE hash=file_objects.hash)",new Object[]{token});
        retired.add(token);
    }
    static void forgetAll(SQLiteDatabase db,Set<String> retired){
        try(android.database.Cursor files=db.rawQuery("SELECT DISTINCT token FROM saved_files",null)){
            while(files.moveToNext())retired.add(files.getString(0));
        }
        db.delete("file_parts",null,null);
        db.delete("file_refs",null,null);
        db.delete("file_objects",null,null);
    }
    // Read back the authenticated plaintext, including the final frame, before
    // publishing a reference. The digest never enters a backup or sync record.
    private static String scan(Context app,String token,long size,OutputStream out)throws Exception{
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(RandomAccessFile in=new RandomAccessFile(path(app,token),"r")){
            if(size<=0||plainSize(in.length())!=size)throw new IOException("Incomplete attachment.");
            SecretKey key=key(false);
            for(long offset=0;offset<size;offset+=PART){
                if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                byte[] bytes=read(in,key,token,offset/PART);
                digest.update(bytes);
                if(out!=null)out.write(bytes);
            }
        }
        return Base64.encodeToString(digest.digest(),Base64.NO_WRAP);
    }
    static void publish(Context app,SQLiteDatabase db,String id,String token,long size)throws Exception{
        link(app,db,id,token,size,scan(app,token,size,null));
    }
    static void publishInline(Context app,SQLiteDatabase db,String id,String content,Set<String> created)throws Exception{
        if(!Store.validAttachment(content))throw new IOException("Invalid attachment data.");
        byte[] bytes=Base64.decode(content,Base64.NO_WRAP);
        if(!content.equals(Base64.encodeToString(bytes,Base64.NO_WRAP)))throw new IOException("Invalid attachment encoding.");
        String hash=Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes),Base64.NO_WRAP);
        String token=SyncStore.scalar(db,"SELECT token FROM file_objects WHERE hash=?",hash);
        if(token==null){
            token=UUID.randomUUID().toString();
            stage(app,new ByteArrayInputStream(bytes),token);
            created.add(token);
        }
        if(!hash.equals(scan(app,token,bytes.length,null)))throw new IOException("Cannot verify the saved attachment.");
        link(app,db,id,token,bytes.length,hash);
    }
    private static void link(Context app,SQLiteDatabase db,String id,String token,long size,String hash)throws Exception{
        String shared=SyncStore.scalar(db,"SELECT token FROM file_objects WHERE hash=? AND bytes=?",hash,Long.toString(size));
        if(shared==null){
            db.execSQL("INSERT INTO file_objects(hash,token,bytes) VALUES(?,?,?)",new Object[]{hash,token,size});
        }else if(!shared.equals(token)&&!hash.equals(scan(app,shared,size,null))){
            throw new IOException("Cannot verify the shared attachment.");
        }
        db.execSQL("INSERT INTO file_refs(owner,hash) VALUES(?,?)",new Object[]{id,hash});
    }
    static void verifyObjects(Context app,SQLiteDatabase db)throws Exception{
        try(android.database.Cursor objects=db.rawQuery("SELECT token,bytes,hash FROM file_objects",null)){
            while(objects.moveToNext()){
                if(!scan(app,objects.getString(0),objects.getLong(1),null).equals(objects.getString(2)))
                    throw new IOException("Cannot verify the saved attachment.");
            }
        }
    }
    // Keep the small-attachment bridge contract. Streamed records still use
    // filePart, while small reads and legacy backups receive bounded Base64.
    static String inlineContent(Context app,SQLiteDatabase db,String id){
        try(android.database.Cursor rows=db.rawQuery("SELECT token,bytes,hash FROM saved_files WHERE owner=?",new String[]{id})){
            if(!rows.moveToFirst())return null;
            long size=rows.getLong(1);
            if(size<=0||size>Store.FILE_LIMIT)throw new IOException("Invalid attachment size.");
            ByteArrayOutputStream out=new ByteArrayOutputStream((int)size);
            if(!scan(app,rows.getString(0),size,out).equals(rows.getString(2)))throw new IOException("Invalid attachment.");
            return Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
        }catch(Exception error){throw new IllegalArgumentException("Could not verify the saved attachment.",error);}
    }
    static void discardUnused(Context app,Set<String> tokens){
        for(String token:tokens){
            try{discard(app,token);}
            catch(IOException|RuntimeException deferred){
                android.util.Log.w("Kritado","A retired attachment will be cleared on the next cleanup.");
            }
        }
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
        String token=SyncStore.scalar(Store.get(app).getReadableDatabase(),"SELECT token FROM saved_files WHERE owner=?",Store.id(id));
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
    static long stagedSize(Context app,String id)throws IOException{
        File stage=pendingSnapshot(app,id);
        return stage.isFile()?plainSize(stage.length()):0;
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
    static InputStream draftStream(Context app,String token)throws Exception{
        SecretKey key=key(false);
        return stream(new RandomAccessFile(path(app,token),"r"),key,token,new byte[0]);
    }
    private static InputStream stream(RandomAccessFile in,SecretKey key,String token,byte[] first){
        return new InputStream(){
            ByteArrayInputStream buffer=new ByteArrayInputStream(first);
            long index=first.length==0?0:1;
            @Override public int read(byte[] bytes,int off,int len)throws IOException{
                if(len==0)return 0;
                if(buffer.available()==0){
                    if(in.getFilePointer()==in.length())return -1;
                    try{buffer=new ByteArrayInputStream(AttachmentParts.read(in,key,token,index++));}
                    catch(Exception error){throw new IOException("Unreadable attachment.",error);}
                }
                return buffer.read(bytes,off,len);
            }
            @Override public int read()throws IOException{
                byte[] value=new byte[1];return read(value,0,1)<0?-1:value[0]&255;
            }
            @Override public void close()throws IOException{in.close();}
        };
    }
    static Bitmap sampleImage(Context app,String id,boolean draft,int edge,int pixels)throws Exception{
        String token=token(app,id,draft);
        try(RandomAccessFile in=new RandomAccessFile(path(app,token),"r")){
            SecretKey key=key(false);
            byte[] first=read(in,key,token,0);
            BitmapFactory.Options options=imageOptions(first,edge,pixels);
            return BitmapFactory.decodeStream(stream(in,key,token,first),null,options);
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
        if(draft){
            scan(app,id,plainSize(path(app,id).length()),out);
            return;
        }
        try(android.database.Cursor row=Store.get(app).getReadableDatabase().rawQuery(
                "SELECT token,bytes,hash FROM saved_files WHERE owner=?",new String[]{Store.id(id)})){
            if(!row.moveToFirst())throw new IOException("File is unavailable.");
            String hash=scan(app,row.getString(0),row.getLong(1),out);
            if(!row.isNull(2)&&!hash.equals(row.getString(2)))throw new IOException("Cannot verify the exported attachment.");
        }
    }
}
