package app.kritado.planner;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.util.LinkedHashSet;
import java.util.Set;
import org.json.*;

final class SyncStore {
    private static final String RECORD_KEY="(?:task|list|journal|book|attachment|settings|template)/[A-Za-z0-9:_-]{1,100}";
    private static final String BATCH_FILE="k[23]-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[1-9][0-9]{0,14}[.]bin";
    private static final String CHUNK_FILE="file3-[a-f0-9]{64}[.]bin";
    private static void collectLinks(JSONObject row,Set<String> ids){
        JSONArray links=row==null?null:row.optJSONArray("attachments");
        if(links!=null)for(int i=0;i<links.length();i++)ids.add(links.optString(i));
    }
    static JSONObject read(SQLiteDatabase db,JSONObject request)throws JSONException{
        db.beginTransactionNonExclusive();
        try{
            String workspace=request.getString("workspace");
            if(workspace.isEmpty()||workspace.length()>512)throw new IllegalArgumentException("Invalid cloud workspace.");
            if(scalar(db,"SELECT workspace FROM sync_control")==null){
                if(request.has("cleanupAfter"))throw new IllegalArgumentException("Sync connection changed.");
                db.execSQL("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)",new Object[]{workspace,java.util.UUID.randomUUID().toString()});
            }
            JSONObject result=new JSONObject();
            try(Cursor c=db.rawQuery("SELECT workspace,actor,rev,clock,pending FROM sync_control",null)){
                c.moveToFirst();
                if(!workspace.equals(c.getString(0)))throw new IllegalArgumentException("This device is linked to another cloud workspace.");
                result.put("actor",c.getString(1)).put("rev",c.getLong(2)).put("clock",c.getLong(3)).put("pending",c.getString(4));
            }
            if(request.has("cleanupAfter")){
                result.put("cleanup",readOrphans(db,request.getString("cleanupAfter")));
                db.setTransactionSuccessful();
                return result;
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
            String after=request.optString("dirtyAfter","");
            if(!after.isEmpty()&&!after.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid sync cursor.");
            try(Cursor c=db.rawQuery("SELECT k FROM sync_dirty WHERE k>? AND NOT EXISTS(SELECT 1 FROM sync_excluded WHERE substr(k,1,11)='attachment/' AND id=substr(k,12)) ORDER BY k LIMIT 20",new String[]{after})){
                while(c.moveToNext()){dirty.put(c.getString(0));keys.add(c.getString(0));}
            }
            JSONArray requested=request.getJSONArray("keys"),names=request.getJSONArray("names");
            if(requested.length()>20||names.length()>200)throw new IllegalArgumentException("Invalid sync page.");
            for(int i=0;i<requested.length();i++)keys.add(requested.getString(i));
            for(String key:keys){
                if(!key.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid sync record.");
                String[] parts=key.split("/");
                String value=scalar(db,"SELECT payload FROM records WHERE kind=? AND id=?",parts);
                JSONObject record=value==null?null:new JSONObject(value);
                JSONArray blockedLinks=new JSONArray();
                if(excluded!=null&&record!=null){
                    Set<String> links=new LinkedHashSet<>();
                    collectLinks(record,links);
                    JSONArray history="journal".equals(parts[0])?record.optJSONArray("history"):null;
                    if(history!=null)for(int i=0;i<history.length();i++)collectLinks(history.optJSONObject(i),links);
                    for(String id:links)if(scalar(db,"SELECT 1 FROM sync_excluded WHERE id=?",id)!=null)blockedLinks.put(id);
                }
                rows.put(new JSONObject().put("key",key).put("value",record==null?JSONObject.NULL:record).put("blockedLinks",blockedLinks).put("shadow",scalar(db,"SELECT value FROM sync_shadow WHERE k=?",key)));
            }
            for(int i=0;i<names.length();i++){
                String name=names.getString(i);
                if(!name.matches(BATCH_FILE))throw new IllegalArgumentException("Invalid sync batch name.");
                if(scalar(db,"SELECT name FROM sync_seen WHERE name=?",name)!=null)seen.put(name);
            }
            db.setTransactionSuccessful();return result.put("rows",rows).put("dirty",dirty).put("seen",seen);
        }finally{db.endTransaction();}
    }
    private static JSONObject readOrphans(SQLiteDatabase db,String after)throws JSONException{
        if(!after.isEmpty()&&!after.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid sync cursor.");
        JSONArray rows=new JSONArray();
        String sql="SELECT s.k, CASE WHEN NOT EXISTS(SELECT 1 FROM sync_dirty d WHERE d.k=s.k) "+
            "AND NOT EXISTS(SELECT 1 FROM records r WHERE r.kind=substr(s.k,1,instr(s.k,'/')-1) AND r.id=substr(s.k,instr(s.k,'/')+1)) "+
            "THEN s.value END FROM sync_shadow s WHERE s.k>? ORDER BY s.k LIMIT 20";
        try(Cursor c=db.rawQuery(sql,new String[]{after})){
            while(c.moveToNext()){
                after=c.getString(0);
                if(!c.isNull(1))rows.put(new JSONObject().put("key",after).put("shadow",c.getString(1)));
            }
            return new JSONObject().put("rows",rows).put("after",c.getCount()==20?after:JSONObject.NULL);
        }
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
        if(!file.matches(CHUNK_FILE)||!direction.matches("sent|received"))throw new IllegalArgumentException("Invalid sync chunk.");
        String key=direction+file;
        if(!data.has("body"))return scalar(db,"SELECT body FROM sync_chunks WHERE name=?",key);
        String body=data.getString("body");
        if(body.length()>750000||direction.equals("sent")&&!body.equals("sent"))throw new IllegalArgumentException("Invalid sync checkpoint.");
        db.execSQL("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)",new Object[]{key,body});
        // This retry window is independent of the number of parts in a file.
        db.execSQL("DELETE FROM sync_chunks WHERE rowid IN (SELECT rowid FROM sync_chunks WHERE name LIKE 'received%' ORDER BY rowid DESC LIMIT -1 OFFSET 16)");
        return null;
    }
    static void update(SQLiteDatabase db,JSONObject txn)throws JSONException{
        JSONArray shadows=txn.getJSONArray("shadows");
        JSONArray received=txn.has("received")?txn.getJSONArray("received"):null;
        Object rawClock=txn.get("clock");
        String pending=txn.getString("pending"),seen=txn.getString("seen");
        if(!(rawClock instanceof Integer||rawClock instanceof Long)||txn.getLong("clock")<0||txn.getLong("clock")>9007199254740991L||
            shadows.length()>20||!(txn.get("pending") instanceof String)||pending.length()>1700256||
            !seen.isEmpty()&&!seen.matches(BATCH_FILE))throw new IllegalArgumentException("Invalid sync transaction.");
        if(txn.has("blocked")){
            String blocked=txn.getString("blocked");
            if(!blocked.startsWith("attachment/")||!blocked.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid excluded attachment.");
            db.execSQL("INSERT OR IGNORE INTO sync_excluded(id) VALUES(?)",new Object[]{Store.id(blocked.substring(11))});
        }
        for(int i=0;i<shadows.length();i++){
            JSONObject row=shadows.getJSONObject(i);String key=row.getString("key"),shadow=row.getString("shadow");
            if(!key.matches(RECORD_KEY)||!(row.get("shadow") instanceof String)||shadow.length()>1500000)
                throw new IllegalArgumentException("Invalid sync metadata.");
            db.execSQL("INSERT OR REPLACE INTO sync_shadow(k,value) VALUES(?,?)",new Object[]{key,shadow});
            if(!txn.optBoolean("keepDirty"))db.delete("sync_dirty","k=?",new String[]{key});
        }
        if(!seen.isEmpty()){
            if(!txn.optBoolean("keepSent"))db.delete("sync_chunks","name LIKE 'sent%'",null);
            db.execSQL("INSERT OR IGNORE INTO sync_seen VALUES(?)",new Object[]{seen});
        }
        if(received!=null)for(int i=0;i<received.length();i++){
            String part=received.getString(i);
            if(!part.matches(CHUNK_FILE))throw new IllegalArgumentException("Invalid received chunk.");
            db.delete("sync_chunks","name=?",new String[]{"received"+part});
        }
        db.execSQL("UPDATE sync_control SET rev=rev+1,clock=?,pending=?",new Object[]{txn.getLong("clock"),pending.isEmpty()?null:pending});
    }
}
