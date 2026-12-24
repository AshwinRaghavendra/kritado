package app.kritado.planner;

import android.content.Context;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.UUID;

// A descriptor owns each transfer. Unlink immediately so process death also
// discards the app-private file. Web content receives only an opaque token.
final class BackupTransfer implements Closeable {
    static final class Pool implements Closeable {
        private final HashMap<String,BackupTransfer> active=new HashMap<>();
        synchronized BackupTransfer create(Context app,String purpose) throws IOException {
            if(active.size()>=4)throw new IOException("Finish the open backup operation first.");
            BackupTransfer transfer=new BackupTransfer(app,purpose);
            active.put(transfer.token,transfer);
            return transfer;
        }
        synchronized BackupTransfer get(String token,String purpose) throws IOException {
            BackupTransfer transfer=active.get(token);
            if(transfer==null||!purpose.equals(transfer.purpose))throw new IOException("Backup transfer is unavailable.");
            return transfer;
        }
        synchronized void end(String token) throws IOException {
            BackupTransfer transfer=active.remove(token);
            if(transfer!=null)transfer.close();
        }
        @Override public synchronized void close(){
            for(BackupTransfer transfer:active.values())try{transfer.close();}catch(IOException ignored){}
            active.clear();
        }
    }
    final String token=UUID.randomUUID().toString();
    final String purpose;
    final RandomAccessFile file;
    int count;
    private BackupTransfer(Context app,String purpose) throws IOException {
        this.purpose=purpose;
        File temp=File.createTempFile("backup-",null,app.getCacheDir());
        file=new RandomAccessFile(temp,"rw");
        if(!temp.delete()){file.close();throw new IOException("Private backup storage is unavailable.");}
    }
    void add(JSONObject row) throws JSONException {add(row,false);}
    void add(JSONObject row,boolean workspaceRead) throws JSONException {
        byte[] bytes=row.toString().getBytes(StandardCharsets.UTF_8);
        try{
            // A portable backup limit must never lock an existing workspace out of the app.
            if(bytes.length>16*1024*1024||(!workspaceRead&&(count>=100000||file.length()+bytes.length+4>256L*1024*1024)))
                throw new IOException("Workspace exceeds the backup limit.");
            file.writeInt(bytes.length);file.write(bytes);count++;
        }catch(IOException error){throw new JSONException(error.getMessage());}
    }
    JSONObject next() throws JSONException {
        try{
            int size=file.readInt();
            if(size<1||size>16*1024*1024)throw new IOException("Invalid backup record.");
            byte[] bytes=new byte[size];file.readFully(bytes);
            return new JSONObject(new String(bytes,StandardCharsets.UTF_8));
        }catch(IOException error){throw new JSONException("Could not read the backup record.");}
    }
    JSONArray page() throws IOException,JSONException {
        JSONArray rows=new JSONArray();
        long start=file.getFilePointer();
        while(file.getFilePointer()<file.length()&&file.getFilePointer()-start<512*1024&&rows.length()<250)rows.put(next());
        return rows;
    }
    void append(byte[] bytes) throws IOException {
        if(file.length()+bytes.length>Store.BACKUP_LIMIT)throw new IOException("File exceeds the backup limit.");
        file.write(bytes);
    }
    String documentPage() throws IOException {
        int n=(int)Math.min(384*1024,file.length()-file.getFilePointer());
        byte[] bytes=new byte[n];file.readFully(bytes);
        return Base64.encodeToString(bytes,Base64.NO_WRAP);
    }
    void copyTo(OutputStream out) throws IOException {
        file.seek(0);
        byte[] bytes=new byte[65536];int n;
        while((n=file.read(bytes))!=-1)out.write(bytes,0,n);
    }
    @Override public void close() throws IOException{file.close();}
}
