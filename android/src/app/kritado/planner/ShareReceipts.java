package app.kritado.planner;

import android.content.Context;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Keep the incoming description until the WebView confirms a durable draft. */
final class ShareReceipts {
    private static final String KEY="kritado.share-receipt.v1";
    private static final int CAPACITY=16*1024*1024;
    private ShareReceipts(){}

    private static File folder(Context app){return new File(app.getNoBackupFilesDir(),"share-receipts");}
    private static File path(Context app,String id){
        if(!java.util.UUID.fromString(id).toString().equals(id))throw new IllegalArgumentException("Invalid share ID.");
        return new File(folder(app),id);
    }
    static synchronized void keep(Context app,JSONObject event)throws Exception{
        String id=event.getString("id");
        File target=path(app,id),folder=target.getParentFile();
        if(target.isFile())return;
        if(!folder.isDirectory()&&!folder.mkdir())throw new IOException("Cannot keep incoming shares.");
        byte[] data=event.toString().getBytes(StandardCharsets.UTF_8);
        long size=data.length+28;
        File[] prior=pending(app);
        for(File file:prior)size+=file.length();
        if(prior.length>=16||size>CAPACITY)throw new IOException("Review your pending shares, then share this item again.");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm(KEY,true));
        cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
        if(cipher.getIV().length!=12)throw new IOException("Could not protect the shared item.");
        File temp=new File(folder,"writing.tmp");
        try{
            try(FileOutputStream stream=new FileOutputStream(temp)){
                stream.write(cipher.getIV());
                stream.write(cipher.doFinal(data));
                stream.getFD().sync();
            }
            Files.move(temp.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE);
        }finally{Files.deleteIfExists(temp.toPath());}
    }
    static synchronized File[] pending(Context app)throws IOException{
        File folder=folder(app);
        if(!folder.exists())return new File[0];
        File[] files=folder.listFiles(file->file.isFile()&&!file.getName().equals("writing.tmp"));
        if(files==null)throw new IOException("Could not open pending shares.");
        Arrays.sort(files,java.util.Comparator.comparingLong(File::lastModified));
        return files;
    }
    static synchronized JSONObject read(Context app,String id)throws Exception{
        File file=path(app,id);
        if(!file.isFile())return null;
        if(file.length()<28||file.length()>CAPACITY)throw new IOException("Invalid pending share.");
        byte[] data=Files.readAllBytes(file.toPath());
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),new GCMParameterSpec(128,data,0,12));
        cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
        return new JSONObject(new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8));
    }
    static synchronized void handled(Context app,String id)throws IOException{
        Files.deleteIfExists(path(app,id).toPath());
    }
    static boolean retained(Context app,String id){return path(app,id).isFile();}
}
