package app.kritado.planner;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;

final class LocalDrafts {
    private static final String KEY="kritado.editing-drafts.v1";
    private static final int MAX_CHARS=900000, IV_BYTES=12, TAG_BYTES=16;
    private static final int CAPACITY=MAX_CHARS*3+IV_BYTES+TAG_BYTES, CHUNK=65536;
    private LocalDrafts(){}

    static String read(Context app) throws Exception {
        SQLiteDatabase db=Store.get(app).getReadableDatabase();
        ByteArrayOutputStream saved=new ByteArrayOutputStream();
        try(Cursor rows=db.rawQuery("SELECT payload FROM editing_drafts ORDER BY part",null)){
            while(rows.moveToNext()){
                byte[] chunk=rows.getBlob(0);
                if(chunk.length==0||chunk.length>CHUNK||saved.size()+chunk.length>CAPACITY)
                    throw new IOException("Invalid protected draft size.");
                saved.write(chunk);
            }
        }
        byte[] bytes;
        if(saved.size()>0)bytes=saved.toByteArray();
        else{
            // Installs predating the transactional store keep this AES-GCM file.
            File legacy=new File(app.getNoBackupFilesDir(),"editing-drafts");
            if(!legacy.exists())return null;
            if(legacy.length()<IV_BYTES+TAG_BYTES||legacy.length()>CAPACITY)throw new IOException("Invalid protected draft size.");
            bytes=Files.readAllBytes(legacy.toPath());
        }
        if(bytes.length<IV_BYTES+TAG_BYTES)throw new IOException("Invalid protected draft size.");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),new GCMParameterSpec(TAG_BYTES*8,bytes,0,IV_BYTES));
        return new String(cipher.doFinal(bytes,IV_BYTES,bytes.length-IV_BYTES),StandardCharsets.UTF_8);
    }

    // The caller owns the transaction. Small rows also fit Android's CursorWindow.
    static void replace(SQLiteDatabase db,String value){
        if(value.length()>MAX_CHARS)throw new IllegalArgumentException("The saved drafts exceed the storage limit.");
        byte[] sealed;
        try{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm(KEY,true));
            byte[] iv=cipher.getIV();
            if(iv.length!=IV_BYTES)throw new GeneralSecurityException("Invalid nonce.");
            byte[] text=value.getBytes(StandardCharsets.UTF_8);
            sealed=Arrays.copyOf(iv,IV_BYTES+cipher.getOutputSize(text.length));
            int used=IV_BYTES+cipher.doFinal(text,0,text.length,sealed,IV_BYTES);
            if(used!=sealed.length)sealed=Arrays.copyOf(sealed,used);
        }catch(Exception failure){throw new IllegalStateException("Cannot protect the drafts on this device.",failure);}
        db.execSQL("DELETE FROM editing_drafts");
        for(int start=0;start<sealed.length;start+=CHUNK){
            byte[] chunk=Arrays.copyOfRange(sealed,start,Math.min(start+CHUNK,sealed.length));
            db.execSQL("INSERT INTO editing_drafts(part,payload) VALUES(?,?)",new Object[]{start/CHUNK,chunk});
        }
    }

    static void write(Context app,String value){
        SQLiteDatabase db=Store.get(app).getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{replace(db,value);db.setTransactionSuccessful();}
        finally{db.endTransaction();}
        afterCommit(app,value,false);
    }

    static void afterCommit(Context app,String value,boolean replaced){
        new File(app.getNoBackupFilesDir(),"editing-drafts").delete();
        DraftFiles.prune(app,value,replaced);
    }
}
