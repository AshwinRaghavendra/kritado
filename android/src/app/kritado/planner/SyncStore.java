package app.kritado.planner;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.util.LinkedHashSet;
import java.util.Set;
import org.json.*;

final class SyncStore {
    static JSONObject read(SQLiteDatabase db,JSONObject request)throws JSONException{
        db.beginTransactionNonExclusive();
        try{
            String workspace=request.getString("workspace");
            if(workspace.isEmpty()||workspace.length()>512)throw new IllegalArgumentException("Invalid OneDrive workspace.");
            if(scalar(db,"SELECT workspace FROM sync_control")==null){
                db.execSQL("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)",new Object[]{workspace,java.util.UUID.randomUUID().toString()});
            }
            JSONObject result=new JSONObject();
            try(Cursor c=db.rawQuery("SELECT workspace,actor,rev,clock,pending FROM sync_control",null)){
                c.moveToFirst();
                if(!workspace.equals(c.getString(0)))throw new IllegalArgumentException("This device is linked to another OneDrive workspace.");
                result.put("actor",c.getString(1)).put("rev",c.getLong(2)).put("clock",c.getLong(3)).put("pending",c.getString(4));
            }
            if(scalar(db,"SELECT workspace FROM sync_scope WHERE workspace=?",workspace)==null){
                db.execSQL("INSERT OR IGNORE INTO sync_dirty(k) SELECT kind||'/'||id FROM records");
                db.execSQL("INSERT INTO sync_scope VALUES(?)",new Object[]{workspace});
            }
            JSONArray dirty=new JSONArray(),rows=new JSONArray(),seen=new JSONArray();
            String excluded=scalar(db,"SELECT payload FROM records WHERE kind='attachment' AND id=(SELECT id FROM sync_excluded LIMIT 1)");
            String excludedFile=excluded==null?"":new JSONObject(excluded).optString("name");
            result.put("excludedFile",excluded!=null&&excludedFile.trim().isEmpty()?"Unnamed attachment":excludedFile);
            Set<String> keys=new LinkedHashSet<>();
            try(Cursor c=db.rawQuery("SELECT k FROM sync_dirty WHERE NOT EXISTS(SELECT 1 FROM sync_excluded WHERE substr(k,1,11)='attachment/' AND id=substr(k,12)) ORDER BY k LIMIT 20",null)){
                while(c.moveToNext()){dirty.put(c.getString(0));keys.add(c.getString(0));}
            }
            JSONArray requested=request.getJSONArray("keys"),names=request.getJSONArray("names");
            if(requested.length()>20||names.length()>200)throw new IllegalArgumentException("Invalid sync page.");
            for(int i=0;i<requested.length();i++)keys.add(requested.getString(i));
            for(String key:keys){
                if(!key.matches("(task|list|journal|attachment|settings|template)/[A-Za-z0-9:_-]{1,100}"))throw new IllegalArgumentException("Invalid sync record.");
                String[] parts=key.split("/");
                String value=scalar(db,"SELECT payload FROM records WHERE kind=? AND id=?",parts);
                JSONObject record=value==null?null:new JSONObject(value);
                JSONArray links=record==null?null:record.optJSONArray("attachments"),blockedLinks=new JSONArray();
                if(excluded!=null&&links!=null)for(int i=0;i<links.length();i++){
                    String id=links.optString(i);
                    if(scalar(db,"SELECT 1 FROM sync_excluded WHERE id=?",id)!=null)blockedLinks.put(id);
                }
                rows.put(new JSONObject().put("key",key).put("value",record==null?JSONObject.NULL:record).put("blockedLinks",blockedLinks).put("shadow",scalar(db,"SELECT value FROM sync_shadow WHERE k=?",key)));
            }
            for(int i=0;i<names.length();i++)if(scalar(db,"SELECT name FROM sync_seen WHERE name=?",names.getString(i))!=null)seen.put(names.getString(i));
            db.setTransactionSuccessful();return result.put("rows",rows).put("dirty",dirty).put("seen",seen);
        }finally{db.endTransaction();}
    }
    static String scalar(SQLiteDatabase db,String sql,String... args){
        try(Cursor c=db.rawQuery(sql,args)){return c.moveToFirst()?c.getString(0):null;}
    }
    static void disconnect(SQLiteDatabase db){
        db.beginTransactionNonExclusive();
        try{
            for(String table:new String[]{"sync_control","sync_dirty","sync_shadow","sync_seen","sync_chunks","sync_scope","sync_excluded"})db.delete(table,null,null);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    static String chunk(SQLiteDatabase db,JSONObject data)throws JSONException{
        String file=data.getString("name"),direction=data.getString("direction");
        if(!file.matches("file3-[a-f0-9]{64}[.]bin")||!direction.matches("sent|received"))throw new IllegalArgumentException("Invalid sync chunk.");
        String key=direction+file;
        if(!data.has("body"))return scalar(db,"SELECT body FROM sync_chunks WHERE name=?",key);
        String body=data.getString("body");
        if(body.length()>750000||direction.equals("sent")&&!body.equals("sent"))throw new IllegalArgumentException("Invalid sync checkpoint.");
        db.execSQL("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)",new Object[]{key,body});
        // Fourteen chunks hold one maximum-size file; retain room for a retry.
        db.execSQL("DELETE FROM sync_chunks WHERE rowid IN (SELECT rowid FROM sync_chunks WHERE name LIKE 'received%' ORDER BY rowid DESC LIMIT -1 OFFSET 16)");
        return null;
    }
    static void update(SQLiteDatabase db,JSONObject txn)throws JSONException{
        String blocked=txn.optString("blocked");
        if(blocked.startsWith("attachment/"))db.execSQL("INSERT OR IGNORE INTO sync_excluded(id) VALUES(?)",new Object[]{Store.id(blocked.substring(11))});
        JSONArray shadows=txn.getJSONArray("shadows");
        for(int i=0;i<shadows.length();i++){
            JSONObject row=shadows.getJSONObject(i);String key=row.getString("key");
            db.execSQL("INSERT OR REPLACE INTO sync_shadow(k,value) VALUES(?,?)",new Object[]{key,row.getString("shadow")});
            db.delete("sync_dirty","k=?",new String[]{key});
        }
        if(!txn.optString("seen").isEmpty())db.delete("sync_chunks","name LIKE 'sent%'",null);
        JSONArray received=txn.optJSONArray("received");
        if(received!=null)for(int i=0;i<received.length();i++)db.delete("sync_chunks","name=?",new String[]{"received"+received.getString(i)});
        if(!txn.optString("seen").isEmpty())db.execSQL("INSERT OR IGNORE INTO sync_seen VALUES(?)",new Object[]{txn.getString("seen")});
        db.execSQL("UPDATE sync_control SET rev=rev+1,clock=?,pending=?",new Object[]{txn.getLong("clock"),txn.optString("pending").isEmpty()?null:txn.getString("pending")});
    }
}
