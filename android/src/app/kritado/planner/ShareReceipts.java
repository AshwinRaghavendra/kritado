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
    private static boolean locked(Context app){
        return !app.getSystemService(android.os.UserManager.class).isUserUnlocked()
            ||app.getSystemService(android.app.KeyguardManager.class).isDeviceLocked();
    }
    static JSONObject failure(String id,boolean locked)throws org.json.JSONException{
        return new JSONObject().put("event","shareError").put("id",id).put("locked",locked)
            .put("message",locked?"Unlock this device and retry the shared item.":"Could not recover this shared item.");
    }
    static synchronized JSONObject recover(Context app,String id)throws org.json.JSONException{
        File file=path(app,id);
        if(locked(app))return failure(id,true);
        if(Files.notExists(file.toPath()))return null;
        try{
            long length=Files.size(file.toPath());
            if(length<28||length>CAPACITY)return failure(id,false);
            byte[] data=Files.readAllBytes(file.toPath());
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),new GCMParameterSpec(128,data,0,12));
            cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
            JSONObject event=new JSONObject(new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8));
            if(!"sharedContent".equals(event.optString("event"))||!id.equals(event.optString("id"))
                ||event.has("file")&&!id.equals(event.getJSONObject("file").optString("id")))return failure(id,false);
            return event;
        }catch(org.json.JSONException|javax.crypto.BadPaddingException|javax.crypto.IllegalBlockSizeException
            |android.security.keystore.KeyPermanentlyInvalidatedException|DeviceKey.Missing invalid){
            return failure(id,locked(app));
        }catch(Exception unavailable){
            // A storage or transient Keystore failure does not prove corruption.
            return failure(id,true);
        }
    }
    static void discardUnreadable(Context app,String id)throws Exception{
        String drafts=LocalDrafts.read(app);
        if(drafts!=null&&drafts.contains(id))throw new IOException("Review the saved draft before discarding this item.");
        synchronized(ShareReceipts.class){
            JSONObject event=recover(app,id);
            if(event==null)return;
            if(!"shareError".equals(event.optString("event"))||event.optBoolean("locked")||locked(app))
                throw new IOException("Retry the shared item before discarding it.");
            handled(app,id);
        }
        try{IncomingShare.discardFiles(app,id);}
        catch(IOException|RuntimeException deferred){android.util.Log.w("Kritado","Shared file cleanup deferred.");}
    }
    static synchronized void handled(Context app,String id)throws IOException{
        Files.deleteIfExists(path(app,id).toPath());
    }
    static boolean retained(Context app,String id){return path(app,id).isFile();}
}
