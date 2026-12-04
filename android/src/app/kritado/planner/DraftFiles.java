package app.kritado.planner;

import android.content.Context;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;

/** Private attachment bytes for unsaved editors. Only an explicit save creates a workspace record. */
final class DraftFiles {
    private static final String KEY="kritado.editing-files.v1";
    private static final int IV=12, OVERHEAD=IV+16;
    private DraftFiles(){}

    private static File directory(Context app){return new File(app.getNoBackupFilesDir(),"draft-files");}
    private static File target(Context app,String id){
        if(!UUID.fromString(id).toString().equals(id))throw new IllegalArgumentException("Invalid draft attachment.");
        return new File(directory(app),id);
    }
    static synchronized void put(Context app,String id,String content) throws Exception {
        File dest=target(app,id),folder=dest.getParentFile();
        if(!Store.validAttachment(content))throw new IllegalArgumentException("Choose an attachment under 5 MB.");
        if(!folder.isDirectory()&&!folder.mkdir())throw new IOException("Cannot open draft storage.");
        File temp=new File(folder,"writing.tmp");
        long size=content.length();
        int count=1;
        File[] files=folder.listFiles();
        if(files==null)throw new IOException("Cannot read draft storage.");
        for(File file:files)if(!file.equals(dest)&&!file.equals(temp)){
            size+=((Math.max(0,file.length()-OVERHEAD)+2)/3)*4;
            count++;
        }
        if(size>40L*1024*1024||count>250)throw new IOException("Saved draft attachments are full.");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm(KEY,true));
        if(cipher.getIV().length!=IV)throw new IOException("Cannot protect the draft attachment.");
        cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
        try{
            try(FileOutputStream stream=new FileOutputStream(temp)){
                stream.write(cipher.getIV());
                stream.write(cipher.doFinal(Base64.decode(content,Base64.NO_WRAP)));
                stream.getFD().sync();
            }
            Files.move(temp.toPath(),dest.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }finally{Files.deleteIfExists(temp.toPath());}
    }
    static synchronized String read(Context app,String id){
        File file=target(app,id);
        if(file.length()<=OVERHEAD||file.length()>Store.FILE_LIMIT+OVERHEAD)throw new IllegalArgumentException("Draft attachment is unavailable.");
        try{
            byte[] encrypted=Files.readAllBytes(file.toPath());
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),new GCMParameterSpec(128,encrypted,0,IV));
            cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
            return Base64.encodeToString(cipher.doFinal(encrypted,IV,encrypted.length-IV),Base64.NO_WRAP);
        }catch(Exception failure){throw new IllegalStateException("Cannot read the protected draft attachment.",failure);}
    }
    static synchronized void remove(Context app,String id) throws IOException {
        Files.deleteIfExists(target(app,id).toPath());
    }
    static synchronized void prune(Context app,String manifest,boolean replaced){
        File[] files=directory(app).listFiles();
        if(files==null)return;
        long cutoff=System.currentTimeMillis()-86400000L;
        for(File file:files)if((replaced||file.lastModified()<cutoff)&&!manifest.contains(file.getName()))file.delete();
    }
}
