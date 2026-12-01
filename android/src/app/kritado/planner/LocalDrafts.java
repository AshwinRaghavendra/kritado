package app.kritado.planner;

import android.content.Context;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;

final class LocalDrafts {
    private static final String KEY="kritado.editing-drafts.v1";
    private static final int MAX_CHARS=900000, IV_BYTES=12, TAG_BYTES=16;
    private LocalDrafts(){}

    static String read(Context context) throws Exception {
        File target=new File(context.getNoBackupFilesDir(),"editing-drafts");
        if(!target.exists())return null;
        if(target.length()<IV_BYTES+TAG_BYTES||target.length()>MAX_CHARS*3L+IV_BYTES+TAG_BYTES)
            throw new IOException("Invalid protected draft size.");
        byte[] bytes=Files.readAllBytes(target.toPath());
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),new GCMParameterSpec(TAG_BYTES*8,bytes,0,IV_BYTES));
        return new String(cipher.doFinal(bytes,IV_BYTES,bytes.length-IV_BYTES),StandardCharsets.UTF_8);
    }

    static void write(Context context,String value) throws Exception {
        if(value.length()>MAX_CHARS)throw new IOException("The saved drafts exceed the storage limit.");
        File folder=context.getNoBackupFilesDir(),target=new File(folder,"editing-drafts");
        File stage=new File(folder,"editing-drafts.tmp");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm(KEY,true));
        if(cipher.getIV().length!=IV_BYTES)throw new IOException("The device could not protect the drafts.");
        try{
            try(FileOutputStream stream=new FileOutputStream(stage)){
                stream.write(cipher.getIV());
                stream.write(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)));
                stream.getFD().sync();
            }
            Files.move(stage.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }finally{Files.deleteIfExists(stage.toPath());}
    }
}
