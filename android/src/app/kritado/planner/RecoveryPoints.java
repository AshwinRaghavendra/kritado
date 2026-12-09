package app.kritado.planner;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.DataInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

final class RecoveryPoints {
    private static final int LIMIT=Store.BACKUP_LIMIT;
    private static final Pattern ID=Pattern.compile("[0-9]{13}-[a-f0-9]{64}");
    private static String hex(byte[] hash) {
        StringBuilder out=new StringBuilder(64);
        for(byte b:hash)out.append(String.format(Locale.ROOT,"%02x",b&255));
        return out.toString();
    }
    private static void read(File file,String id,BackupTransfer destination) throws Exception {
        if(!file.isFile()||file.length()<28||file.length()>LIMIT+28)throw new IOException("The recovery point is missing or too large.");
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(DataInputStream in=new DataInputStream(new FileInputStream(file))){
            byte[] iv=new byte[12];in.readFully(iv);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm("kritado.recovery.v1",false),new GCMParameterSpec(128,iv));
            byte[] buf=new byte[65536];int n;
            while((n=in.read(buf))!=-1)consume(cipher.update(buf,0,n),digest,destination);
            consume(cipher.doFinal(),digest,destination);
        }
        if(!hex(digest.digest()).equals(id.substring(14)))throw new IOException("The recovery point failed verification.");
    }
    private static void consume(byte[] bytes,MessageDigest digest,BackupTransfer destination) throws IOException {
        if(bytes==null||bytes.length==0)return;
        digest.update(bytes);
        if(destination!=null)destination.append(bytes);
    }
    private static void trim(File folder,List<String> ids) throws IOException {
        java.util.Set<String> hashes=new java.util.HashSet<>();
        for(java.util.Iterator<String> it=ids.iterator();it.hasNext();){
            String id=it.next();
            if(hashes.size()<3&&hashes.add(id.substring(14)))continue;
            Files.delete(new File(folder,id+".point").toPath());it.remove();
        }
    }
    static synchronized Object run(Context context,JSONObject data,BackupTransfer.Pool transfers) throws Exception {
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
                try{read(new File(folder,ids.get(0)+".point"),ids.get(0),null);}catch(Exception error){verified=false;}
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
            BackupTransfer result=transfers.create(context,"picked");
            try{
                read(new File(folder,id+".point"),id,result);result.file.seek(0);
                return new JSONObject().put("documentToken",result.token).put("size",result.file.length());
            }catch(Exception failure){transfers.end(result.token);throw failure;}
        }
        if(!"save".equals(action))throw new IOException("Unknown recovery operation.");
        BackupTransfer input=transfers.get(data.getString("documentToken"),"document");
        if(input.file.length()==0||input.file.length()>LIMIT)throw new IOException("Invalid recovery point size.");
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        byte[] buf=new byte[65536];int n;
        input.file.seek(0);
        while((n=input.file.read(buf))!=-1)digest.update(buf,0,n);
        String hash=hex(digest.digest());
        long clock=System.currentTimeMillis();
        if(!ids.isEmpty()){
            String latest=ids.get(0);
            if(latest.substring(14).equals(hash)){
                boolean verified=true;
                try{read(new File(folder,latest+".point"),latest,null);}catch(IOException|javax.crypto.AEADBadTagException damaged){verified=false;}
                if(verified){trim(folder,ids);return latest;}
            }
            clock=Math.max(clock,Long.parseLong(latest.substring(0,13))+1);
        }
        String id=String.format(Locale.ROOT,"%013d-%s",clock,hash);
        File stage=new File(folder,"pending.tmp");
        try{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm("kritado.recovery.v1",true));
            if(cipher.getIV().length!=12)throw new IOException("The device could not protect the recovery point.");
            try(FileOutputStream stream=new FileOutputStream(stage)){
                stream.write(cipher.getIV());
                input.file.seek(0);
                while((n=input.file.read(buf))!=-1){
                    byte[] part=cipher.update(buf,0,n);
                    if(part!=null)stream.write(part);
                }
                stream.write(cipher.doFinal());stream.getFD().sync();
            }
            read(stage,id,null);
            Files.move(stage.toPath(),new File(folder,id+".point").toPath(),StandardCopyOption.ATOMIC_MOVE);
        }finally{Files.deleteIfExists(stage.toPath());}
        ids.add(0,id);trim(folder,ids);
        return id;
    }
}
