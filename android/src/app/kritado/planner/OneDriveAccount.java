package app.kritado.planner;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class OneDriveAccount {
    static final String CLIENT="42fdad43-6ebc-411d-8b78-e119f6703c53";
    static final String REDIRECT="msal"+CLIENT+"://auth";
    static final String DRIVE_SCOPE="https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access";
    static final String TODO_SCOPE="https://graph.microsoft.com/Tasks.Read";
    static boolean authorizationAllowed(android.net.Uri url,String state,boolean todo){
        if(url.toString().length()>8192||!url.isHierarchical()||
            !"https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize".equals(url.buildUpon().clearQuery().build().toString()))return false;
        java.util.Set<String> names=url.getQueryParameterNames();
        if(names.size()!=9)return false;
        for(String key:names)if(url.getQueryParameters(key).size()!=1)return false;
        String challenge=url.getQueryParameter("code_challenge");
        return CLIENT.equals(url.getQueryParameter("client_id"))&&REDIRECT.equals(url.getQueryParameter("redirect_uri"))&&
            (todo?TODO_SCOPE:DRIVE_SCOPE).equals(url.getQueryParameter("scope"))&&"code".equals(url.getQueryParameter("response_type"))&&
            "query".equals(url.getQueryParameter("response_mode"))&&"select_account".equals(url.getQueryParameter("prompt"))&&
            "S256".equals(url.getQueryParameter("code_challenge_method"))&&challenge!=null&&challenge.matches("[A-Za-z0-9_-]{43}")&&
            state.matches("[A-Za-z0-9_-]{43}")&&state.equals(url.getQueryParameter("state"));
    }
    static boolean isCallback(android.net.Uri uri){
        if(uri==null||!uri.isHierarchical()||uri.getFragment()!=null)return false;
        String path=uri.getEncodedPath();
        return ("msal42fdad43-6ebc-411d-8b78-e119f6703c53".equals(uri.getScheme())&&"auth".equals(uri.getEncodedAuthority())
            &&(path==null||path.isEmpty()||path.equals("/")));
    }
    private static final String ALIAS="kritado.onedrive.connection";
    private static SecretKey key(boolean create)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey key=(SecretKey)store.getKey(ALIAS,null);
        if(key!=null)return key;
        if(!create)throw new IllegalStateException("Sign in again to reconnect OneDrive.");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    private static SharedPreferences prefs(Context ctx){return ctx.getSharedPreferences(ALIAS,Context.MODE_PRIVATE);}
    static String read(Context ctx)throws Exception{
        String saved=prefs(ctx).getString("connection",null);
        if(saved==null)return null;
        String[] parts=saved.split("[.]",2);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }
    static void save(Context ctx,String value)throws Exception{
        if(value.length()>65536)throw new IllegalArgumentException("Invalid OneDrive connection.");
        SharedPreferences.Editor edit=prefs(ctx).edit();
        if(value.isEmpty())edit.remove("connection");
        else{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            edit.putString("connection",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+
                Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP));
        }
        if(!edit.commit())throw new java.io.IOException("Could not save the OneDrive connection.");
    }
}
