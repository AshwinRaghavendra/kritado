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
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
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
    private static String snapshotToken(File file){
        String name=file.getName();
        return name.endsWith(".frames")?name.substring(name.indexOf('.')+1,name.lastIndexOf('.')):null;
    }
    private static long verified(Context context,File file,String id,String restore)throws Exception{
        String token=snapshotToken(file);
        if(token==null){read(file,id,null);return 0;}
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        long size=AttachmentParts.snapshot(context,file,token,digest,restore);
        if(!hex(digest.digest()).equals(id.substring(14)))throw new IOException("The recovery point failed verification.");
        return size;
    }
    private static void trim(Map<String,File> files,List<String> ids) throws IOException {
        java.util.Set<String> hashes=new java.util.HashSet<>();
        for(java.util.Iterator<String> it=ids.iterator();it.hasNext();){
            String id=it.next();
            if(hashes.size()<3&&hashes.add(id.substring(14)))continue;
            Files.delete(files.get(id).toPath());it.remove();
        }
    }
    static synchronized Object run(Context context,JSONObject data,BackupTransfer.Pool transfers) throws Exception {
        File folder=new File(context.getNoBackupFilesDir(),"recovery");
        if(!folder.isDirectory()&&!folder.mkdir())throw new IOException("Could not open private recovery storage.");
        String[] names=folder.list();
        if(names==null)throw new IOException("Could not read private recovery storage.");
        Map<String,File> files=new HashMap<>();
        for(String name:names){
            int dot=name.indexOf('.');
            if(dot<0||!name.substring(dot).matches("[.](?:point|[a-f0-9-]{36}[.]frames)"))continue;
            String id=name.substring(0,dot);
            if(ID.matcher(id).matches())files.put(id,new File(folder,name));
        }
        List<String> ids=new ArrayList<>(files.keySet());
        Collections.sort(ids,Collections.reverseOrder());
        String action=data.getString("action");
        if("list".equals(action)||"erase".equals(action))Files.deleteIfExists(new File(folder,"pending.tmp").toPath());
        if("list".equals(action)){
            if(ids.size()>3){
                boolean verified=true;
                try{verified(context,files.get(ids.get(0)),ids.get(0),null);}catch(Exception error){verified=false;}
                if(verified)trim(files,ids);
            }
            return new JSONArray(ids);
        }
        if("erase".equals(action)){
            if(!String.join("|",ids).equals(data.getString("expected")))throw new IOException("Recovery points changed. Review them again.");
            for(int i=ids.size()-1;i>=0;i--)Files.delete(files.get(ids.get(i)).toPath());
            return true;
        }
        if("read".equals(action)){
            String id=data.getString("id");
            if(!files.containsKey(id))throw new IOException("Invalid recovery point.");
            if(snapshotToken(files.get(id))!=null){
                String token=UUID.randomUUID().toString();
                try{
                    long size=verified(context,files.get(id),id,token);
                    return new JSONObject().put("id",token).put("staged",true).put("byteLength",size);
                }catch(Exception failure){AttachmentParts.discard(context,token);throw failure;}
            }
            BackupTransfer result=transfers.create(context,"picked");
            try{
                read(new File(folder,id+".point"),id,result);result.file.seek(0);
                return new JSONObject().put("documentToken",result.token).put("size",result.file.length());
            }catch(Exception failure){transfers.end(result.token);throw failure;}
        }
        if(!"save".equals(action))throw new IOException("Unknown recovery operation.");
        String token=data.optString("assetId","");
        File snapshot=token.isEmpty()?null:AttachmentParts.pendingSnapshot(context,token);
        BackupTransfer input=null;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        byte[] buf=new byte[65536];int n;
        if(snapshot!=null)AttachmentParts.snapshot(context,snapshot,token,digest,null);
        else{
            input=transfers.get(data.getString("documentToken"),"document");
            if(input.file.length()==0||input.file.length()>LIMIT)throw new IOException("Invalid recovery point size.");
            input.file.seek(0);
            while((n=input.file.read(buf))!=-1)digest.update(buf,0,n);
        }
        String hash=hex(digest.digest());
        long clock=System.currentTimeMillis();
        if(!ids.isEmpty()){
            String latest=ids.get(0);
            if(latest.substring(14).equals(hash)){
                boolean verified=true;
                try{verified(context,files.get(latest),latest,null);}catch(IOException|javax.crypto.AEADBadTagException damaged){verified=false;}
                if(verified){trim(files,ids);return latest;}
            }
            clock=Math.max(clock,Long.parseLong(latest.substring(0,13))+1);
        }
        String id=String.format(Locale.ROOT,"%013d-%s",clock,hash);
        if(snapshot!=null){
            File target=new File(folder,id+"."+token+".frames");
            Files.move(snapshot.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE);
            files.put(id,target);ids.add(0,id);trim(files,ids);
            return id;
        }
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
        files.put(id,new File(folder,id+".point"));ids.add(0,id);trim(files,ids);
        return id;
    }
}
