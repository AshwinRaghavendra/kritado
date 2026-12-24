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
    // An outer INSERT OR REPLACE also overrides IGNORE in a trigger. Only insert
    // missing keys so a local replacement cannot discard the acknowledged base.
    private static final String ROW_TRIGGER=
        "CREATE TRIGGER IF NOT EXISTS sync_rows_@event AFTER @event ON records WHEN EXISTS(SELECT 1 FROM sync_control) BEGIN "+
        "INSERT INTO sync_rows(k) SELECT @row.kind||'/'||@row.id WHERE NOT EXISTS(SELECT 1 FROM sync_rows WHERE k=@row.kind||'/'||@row.id); "+
        "UPDATE sync_rows SET dirty=1 WHERE k=@row.kind||'/'||@row.id AND dirty=0; "+
        "UPDATE sync_rows SET dirty=1 WHERE k IN (SELECT kind||'/'||id FROM records WHERE @row.kind='attachment' "+
        "AND EXISTS(SELECT 1 FROM sync_excluded WHERE id=@row.id) AND kind IN ('task','journal')) AND dirty=0; "+
        "DELETE FROM sync_excluded WHERE @row.kind='attachment' AND id=@row.id; "+
        "UPDATE sync_control SET rev=rev+1; END";
    static void schema(SQLiteDatabase db){
        db.beginTransactionNonExclusive();
        try{
            db.execSQL("CREATE TABLE IF NOT EXISTS sync_control(singleton INTEGER PRIMARY KEY,workspace TEXT NOT NULL,actor TEXT NOT NULL,rev INTEGER DEFAULT 0,clock INTEGER DEFAULT 0,pending TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS sync_seen(name TEXT PRIMARY KEY)");
            db.execSQL("CREATE TABLE IF NOT EXISTS sync_chunks(name TEXT PRIMARY KEY,body TEXT NOT NULL)");
            db.execSQL("CREATE TABLE IF NOT EXISTS sync_excluded(id TEXT PRIMARY KEY)");
            // A legacy binding can outlive its saved provider configuration.
            // Keep the entire queue and its local edit triggers until disconnect.
            if(scalar(db,"SELECT workspace FROM sync_control")==null||current(db))installRows(db);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    private static boolean current(SQLiteDatabase db){
        return scalar(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_rows' AND NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('sync_dirty','sync_shadow','sync_scope'))")!=null;
    }
    static void requireCurrent(SQLiteDatabase db){
        if(!current(db))throw new IllegalArgumentException("Save a protected backup and disconnect the older workspace before syncing.");
    }
    private static void installRows(SQLiteDatabase db){
        if(scalar(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('sync_dirty','sync_shadow','sync_scope') LIMIT 1")!=null){
            for(String trigger:new String[]{"sync_insert","sync_delete","sync_recheck_insert","sync_recheck_delete",
                "sync_workspace_insert","sync_workspace_delete","sync_book_insert","sync_book_delete"})
                db.execSQL("DROP TRIGGER IF EXISTS "+trigger);
            db.execSQL("DROP TABLE IF EXISTS sync_scope");
            db.execSQL("DROP TABLE IF EXISTS sync_shadow");
            db.execSQL("DROP TABLE IF EXISTS sync_dirty");
        }
        db.execSQL("CREATE TABLE IF NOT EXISTS sync_rows(k TEXT PRIMARY KEY,value TEXT,dirty INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID");
        db.execSQL("CREATE INDEX IF NOT EXISTS sync_dirty_rows ON sync_rows(k) WHERE dirty=1");
        db.execSQL(ROW_TRIGGER.replace("@event","INSERT").replace("@row","NEW"));
        db.execSQL(ROW_TRIGGER.replace("@event","DELETE").replace("@row","OLD"));
    }
    private static void clearMetadata(SQLiteDatabase db){
        for(String table:new String[]{"sync_rows","sync_seen","sync_chunks","sync_excluded"})db.delete(table,null,null);
    }
    private static void collectLinks(JSONObject row,Set<String> ids){
        JSONArray links=row==null?null:row.optJSONArray("attachments");
        if(links!=null)for(int i=0;i<links.length();i++)ids.add(links.optString(i));
    }
    static JSONObject read(SQLiteDatabase db,JSONObject request)throws JSONException{
        db.beginTransactionNonExclusive();
        try{
            String workspace=request.getString("workspace");
            if(workspace.isEmpty()||workspace.length()>512)throw new IllegalArgumentException("Invalid cloud workspace.");
            requireCurrent(db);
            if(scalar(db,"SELECT workspace FROM sync_control")==null){
                if(request.has("cleanupAfter"))throw new IllegalArgumentException("Sync connection changed.");
                clearMetadata(db);
                db.execSQL("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)",new Object[]{workspace,java.util.UUID.randomUUID().toString()});
                db.execSQL("INSERT INTO sync_rows(k) SELECT kind||'/'||id FROM records");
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
            // Undo provisional comparison pages before paging the dirty queue.
            if(request.optBoolean("beginSync")&&result.getLong("clock")==0&&result.optString("pending").isEmpty()&&result.getLong("rev")>0&&
                scalar(db,"SELECT 1 FROM sync_rows WHERE value IS NOT NULL AND EXISTS(SELECT 1 FROM sync_rows WHERE dirty=1) LIMIT 1")!=null){
                db.execSQL("UPDATE sync_rows SET value=NULL,dirty=1 WHERE value IS NOT NULL");
                db.execSQL("UPDATE sync_control SET rev=rev+1");
                result.put("rev",result.getLong("rev")+1);
            }
            JSONArray dirty=new JSONArray(),rows=new JSONArray(),seen=new JSONArray();
            String excluded=scalar(db,"SELECT payload FROM records WHERE kind='attachment' AND id=(SELECT id FROM sync_excluded LIMIT 1)");
            String excludedFile=excluded==null?"":new JSONObject(excluded).optString("name");
            result.put("excludedFile",excluded!=null&&excludedFile.trim().isEmpty()?"Unnamed attachment":excludedFile);
            Set<String> keys=new LinkedHashSet<>();
            String after=request.optString("dirtyAfter","");
            if(!after.isEmpty()&&!after.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid sync cursor.");
            try(Cursor c=db.rawQuery("SELECT k FROM sync_rows WHERE dirty=1 AND k>? AND NOT EXISTS(SELECT 1 FROM sync_excluded WHERE substr(k,1,11)='attachment/' AND id=substr(k,12)) ORDER BY k LIMIT 20",new String[]{after})){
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
                rows.put(new JSONObject().put("key",key).put("value",record==null?JSONObject.NULL:record).put("blockedLinks",blockedLinks).put("shadow",scalar(db,"SELECT value FROM sync_rows WHERE k=?",key)));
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
        String sql="SELECT s.k, CASE WHEN s.dirty=0 "+
            "AND NOT EXISTS(SELECT 1 FROM records r WHERE r.kind=substr(s.k,1,instr(s.k,'/')-1) AND r.id=substr(s.k,instr(s.k,'/')+1)) "+
            "THEN s.value END FROM sync_rows s WHERE s.k>? AND s.value IS NOT NULL ORDER BY s.k LIMIT 20";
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
            db.delete("sync_control",null,null);
            installRows(db);
            clearMetadata(db);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    static String chunk(SQLiteDatabase db,JSONObject data)throws JSONException{
        String file=data.getString("name"),direction=data.getString("direction");
        if(!file.matches(CHUNK_FILE)||!direction.matches("sent|received"))throw new IllegalArgumentException("Invalid sync chunk.");
        requireCurrent(db);
        String key=direction+file;
        if(!data.has("body"))return scalar(db,"SELECT body FROM sync_chunks WHERE name=?",key);
        String body=data.getString("body");
        if(body.length()>750000||direction.equals("sent")&&!body.equals("sent"))throw new IllegalArgumentException("Invalid sync checkpoint.");
        db.execSQL("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)",new Object[]{key,body});
        // This retry window is independent of the number of parts in a file.
        if(direction.equals("received"))db.execSQL("DELETE FROM sync_chunks WHERE rowid IN (SELECT rowid FROM sync_chunks WHERE name LIKE 'received%' ORDER BY rowid DESC LIMIT -1 OFFSET 16)");
        return null;
    }
    static void update(SQLiteDatabase db,JSONObject txn)throws JSONException{
        JSONArray shadows=txn.getJSONArray("shadows");
        JSONArray received=txn.has("received")?txn.getJSONArray("received"):null;
        Object rawClock=txn.get("clock");
        String pending=txn.getString("pending");
        Object seen=txn.get("seen");
        JSONArray names=seen instanceof JSONArray?(JSONArray)seen:new JSONArray();
        if(seen instanceof String&&!seen.equals(""))names.put(seen);
        if(!(rawClock instanceof Integer||rawClock instanceof Long)||txn.getLong("clock")<0||txn.getLong("clock")>9007199254740991L||
            shadows.length()>20||!(txn.get("pending") instanceof String)||pending.length()>1700256||
            !(seen instanceof String||seen instanceof JSONArray)||names.length()>20)throw new IllegalArgumentException("Invalid sync transaction.");
        if(txn.has("blocked")){
            String blocked=txn.getString("blocked");
            if(!blocked.startsWith("attachment/")||!blocked.matches(RECORD_KEY))throw new IllegalArgumentException("Invalid excluded attachment.");
            db.execSQL("INSERT OR IGNORE INTO sync_excluded(id) VALUES(?)",new Object[]{Store.id(blocked.substring(11))});
        }
        for(int i=0;i<shadows.length();i++){
            JSONObject row=shadows.getJSONObject(i);String key=row.getString("key"),shadow=row.getString("shadow");
            if(!key.matches(RECORD_KEY)||!(row.get("shadow") instanceof String)||shadow.length()>1500000)
                throw new IllegalArgumentException("Invalid sync metadata.");
            db.execSQL("INSERT OR REPLACE INTO sync_rows(k,value,dirty) VALUES(?,?,CASE WHEN ?=1 THEN coalesce((SELECT dirty FROM sync_rows WHERE k=?),0) ELSE 0 END)",
                new Object[]{key,shadow,txn.optBoolean("keepDirty")?1:0,key});
        }
        if(names.length()>0){
            if(!txn.optBoolean("keepSent"))db.delete("sync_chunks","name LIKE 'sent%'",null);
            for(int i=0;i<names.length();i++){
                Object name=names.get(i);
                if(!(name instanceof String)||!((String)name).matches(BATCH_FILE))throw new IllegalArgumentException("Invalid sync receipt.");
                db.execSQL("INSERT OR IGNORE INTO sync_seen VALUES(?)",new Object[]{name});
            }
        }
        if(received!=null)for(int i=0;i<received.length();i++){
            String part=received.getString(i);
            if(!part.matches(CHUNK_FILE))throw new IllegalArgumentException("Invalid received chunk.");
            db.delete("sync_chunks","name=?",new String[]{"received"+part});
        }
        db.execSQL("UPDATE sync_control SET rev=rev+1,clock=?,pending=?",new Object[]{txn.getLong("clock"),pending.isEmpty()?null:pending});
    }
}
