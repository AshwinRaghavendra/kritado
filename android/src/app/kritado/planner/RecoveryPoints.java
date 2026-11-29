package app.kritado.planner;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

final class RecoveryPoints {
    private static final int LIMIT=48*1024*1024;
    private static final Pattern ID=Pattern.compile("[0-9]{13}-[a-f0-9]{64}");
    private static String hash(byte[] bytes) throws NoSuchAlgorithmException {
        StringBuilder out=new StringBuilder(64);
        for(byte b:MessageDigest.getInstance("SHA-256").digest(bytes))out.append(String.format(Locale.ROOT,"%02x",b&255));
        return out.toString();
    }
    private static SecretKey key(boolean create) throws Exception {
        String alias="kritado.recovery.v1";
        KeyStore keys=KeyStore.getInstance("AndroidKeyStore");keys.load(null);
        SecretKey existing=(SecretKey)keys.getKey(alias,null);
        if(existing!=null)return existing;
        if(!create)throw new IOException("The recovery key is unavailable on this device.");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    private static byte[] read(File file,String id) throws Exception {
        if(!file.isFile()||file.length()<28||file.length()>LIMIT+28)throw new IOException("The recovery point is missing or too large.");
        byte[] sealed=Files.readAllBytes(file.toPath());
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,sealed,0,12));
        byte[] bytes=cipher.doFinal(sealed,12,sealed.length-12);
        if(!hash(bytes).equals(id.substring(14)))throw new IOException("The recovery point failed verification.");
        return bytes;
    }
    private static void trim(File folder,List<String> ids) throws IOException {
        java.util.Set<String> hashes=new java.util.HashSet<>();
        for(java.util.Iterator<String> it=ids.iterator();it.hasNext();){
            String id=it.next();
            if(hashes.size()<3&&hashes.add(id.substring(14)))continue;
            Files.delete(new File(folder,id+".point").toPath());it.remove();
        }
    }
    static synchronized Object run(Context context,JSONObject data) throws Exception {
        File folder=new File(context.getNoBackupFilesDir(),"recovery");
        if(!folder.isDirectory()&&!folder.mkdir())throw new IOException("Could not open private recovery storage.");
        String[] names=folder.list();
        if(names==null)throw new IOException("Could not read private recovery storage.");
        List<String> ids=new ArrayList<>();
        for(String name:names)if(name.endsWith(".point")){
            String id=name.substring(0,name.length()-6);
            if(ID.matcher(id).matches())ids.add(id);
        }
        Collections.sort(ids,Collections.reverseOrder());
        String action=data.getString("action");
        if("list".equals(action)||"erase".equals(action))Files.deleteIfExists(new File(folder,"pending.tmp").toPath());
        if("list".equals(action)){
            if(ids.size()>3){
                boolean verified=true;
                try{read(new File(folder,ids.get(0)+".point"),ids.get(0));}catch(Exception error){verified=false;}
                if(verified)trim(folder,ids);
            }
            return new JSONArray(ids);
        }
        if("erase".equals(action)){
            if(!String.join("|",ids).equals(data.getString("expected")))throw new IOException("Recovery points changed. Review them again.");
            for(int i=ids.size()-1;i>=0;i--)Files.delete(new File(folder,ids.get(i)+".point").toPath());
            return true;
        }
        if("read".equals(action)){
            String id=data.getString("id");
            if(!ID.matcher(id).matches())throw new IOException("Invalid recovery point.");
            return new String(read(new File(folder,id+".point"),id),StandardCharsets.UTF_8);
        }
        if(!"save".equals(action))throw new IOException("Unknown recovery operation.");
        byte[] bytes=data.getString("text").getBytes(StandardCharsets.UTF_8);
        if(bytes.length==0||bytes.length>LIMIT)throw new IOException("Invalid recovery point size.");
        String hash=hash(bytes);
        long clock=System.currentTimeMillis();
        if(!ids.isEmpty()){
            String latest=ids.get(0);
            if(latest.substring(14).equals(hash)){
                boolean verified=true;
                try{read(new File(folder,latest+".point"),latest);}catch(IOException|javax.crypto.AEADBadTagException damaged){verified=false;}
                if(verified){trim(folder,ids);return latest;}
            }
            clock=Math.max(clock,Long.parseLong(latest.substring(0,13))+1);
        }
        String id=String.format(Locale.ROOT,"%013d-%s",clock,hash);
        File stage=new File(folder,"pending.tmp");
        try{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            if(cipher.getIV().length!=12)throw new IOException("The device could not protect the recovery point.");
            try(FileOutputStream stream=new FileOutputStream(stage)){
                stream.write(cipher.getIV());stream.write(cipher.doFinal(bytes));stream.getFD().sync();
            }
            read(stage,id);
            Files.move(stage.toPath(),new File(folder,id+".point").toPath(),StandardCopyOption.ATOMIC_MOVE);
        }finally{Files.deleteIfExists(stage.toPath());}
        ids.add(0,id);trim(folder,ids);
        return id;
    }
}
