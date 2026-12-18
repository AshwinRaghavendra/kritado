package app.kritado.planner;

import android.app.KeyguardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** AppFunctions never receives a database handle. Only the foreground host can
 * dispatch a request to the normal workspace, and only one can be in flight. */
final class AssistantAccess {
    private static final String KEY="kritado.assistant.v1", ID="android-system";
    private static final Handler main=new Handler(Looper.getMainLooper());
    private final Context app;
    private volatile boolean enabled, foreground;
    private volatile String ticket;
    private Consumer<JSONObject> callback;

    AssistantAccess(Context app){this.app=app;}

    private static void ensure(SQLiteDatabase db){
        db.execSQL("CREATE TABLE IF NOT EXISTS assistant_local(id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)");
    }

    static void save(SQLiteDatabase db,String state){
        ensure(db);
        if(state==null){db.delete("assistant_local",null,null);return;}
        try{
            if(state.length()>1024*1024)throw new JSONException("Invalid state");
            new JSONObject(state);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,DeviceKey.aesGcm(KEY,true));
            String blob=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+
                Base64.encodeToString(cipher.doFinal(state.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
            db.execSQL("INSERT OR REPLACE INTO assistant_local(id,state) VALUES(1,?)",new Object[]{blob});
        }catch(Exception unavailable){throw new IllegalStateException("Could not protect assistant settings.");}
    }

    JSONObject info(SQLiteDatabase db)throws JSONException{
        boolean available=Build.VERSION.SDK_INT>=36;
        String state=null;
        if(available){
            ensure(db);
            String blob=SyncStore.scalar(db,"SELECT state FROM assistant_local WHERE id=1");
            if(blob!=null)try{
                String[] parts=blob.split("\\.",2);
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE,DeviceKey.aesGcm(KEY,false),
                    new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
                state=new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
            }catch(Exception unavailable){state=null;}
            activate(state);
        }
        return new JSONObject().put("available",available).put("state",state==null?JSONObject.NULL:state)
            .put("system","Android AppFunctions").put("systemId",ID);
    }

    void activate(String state)throws JSONException{
        enabled=false;
        if(Build.VERSION.SDK_INT<36)return;
        JSONObject config=state==null?new JSONObject():new JSONObject(state);
        JSONArray connections=config.optJSONArray("connections");
        boolean allow=false;
        if(config.optBoolean("enabled")&&connections!=null){
            for(int i=0;i<connections.length();i++)if(ID.equals(connections.getJSONObject(i).optString("id")))allow=true;
        }
        ComponentName service=new ComponentName(app,AssistantAccess.class.getPackage().getName()+".AssistantFunctions");
        PackageManager pm=app.getPackageManager();
        boolean registered=pm.getComponentEnabledSetting(service)==PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        if(registered!=allow)pm.setComponentEnabledSetting(service,allow?PackageManager.COMPONENT_ENABLED_STATE_ENABLED:
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,PackageManager.DONT_KILL_APP);
        enabled=allow;
    }

    boolean unlocked(){
        KeyguardManager lock=app.getSystemService(KeyguardManager.class);
        return foreground&&lock!=null&&!lock.isDeviceLocked()&&!lock.isKeyguardLocked();
    }

    void foreground(boolean value){
        foreground=value;
        if(!value)cancel();
    }

    void cancel(){finish(ticket,null);}

    void require(String id){
        if(!enabled||!id.equals(ticket)||!unlocked())throw new SecurityException();
    }

    // Ticket and callback ownership changes only on the UI thread.
    Runnable start(JSONObject request,Consumer<JSONObject> result,Consumer<JSONObject> emit)throws JSONException{
        if(!enabled||ticket!=null||!unlocked())throw new SecurityException();
        String id=UUID.randomUUID().toString();
        JSONObject event=new JSONObject().put("event","assistant").put("connectionId",ID).put("ticket",id).put("request",request);
        ticket=id;
        callback=result;
        Runnable timeout=()->finish(id,null);
        main.postDelayed(timeout,30000);
        emit.accept(event);
        return timeout;
    }

    void finish(String id,JSONObject result){
        if(id==null||!id.equals(ticket))return;
        Consumer<JSONObject> deliver=callback;
        ticket=null;
        callback=null;
        deliver.accept(enabled&&unlocked()?result:null);
    }
}
