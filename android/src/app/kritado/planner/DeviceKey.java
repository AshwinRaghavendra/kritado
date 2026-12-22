package app.kritado.planner;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyStore;
import java.io.IOException;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

final class DeviceKey {
    private DeviceKey(){}
    static final class Missing extends IOException {
        Missing(){super("The device protection key is unavailable.");}
    }

    static SecretKey aesGcm(String alias,boolean create) throws Exception {
        KeyStore keys=KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        SecretKey existing=(SecretKey)keys.getKey(alias,null);
        if(existing!=null)return existing;
        if(!create)throw new Missing();
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
}
