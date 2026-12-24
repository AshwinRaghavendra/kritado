package app.kritado.planner;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import org.json.*;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

final class Store extends SQLiteOpenHelper {
    static final int FILE_LIMIT = 5 * 1024 * 1024;
    static final int BACKUP_LIMIT = 128 * 1024 * 1024;
    static final int MESSAGE_LIMIT = (2 * 256 + 1) * 1024 * 1024;
    private static final Set<String> KINDS = new HashSet<>(Arrays.asList("task","list","template","attachment","settings","journal","book"));
    private static Store instance;

    static synchronized Store get(Context context) {
        if (instance == null) instance = new Store(context.getApplicationContext());
        return instance;
    }
    private final Context app;
    // Older Android builds may omit SQLite JSON functions. They retain the
    // full scan and the same Java eligibility checks.
    private static final String OPEN_WIDGET_TASKS="kind='task' AND coalesce(json_extract(payload,'$.completed'),0)=0"
        +" AND coalesce(json_extract(payload,'$.deleted'),0)=0 AND coalesce(json_extract(payload,'$.skipped'),0)=0";
    private boolean widgetIndex;
    private Store(Context context) {
        super(context, "kritado.sqlite3", null, 4);
        app=context;
        setWriteAheadLoggingEnabled(true);
    }
    @Override public void onConfigure(SQLiteDatabase db) {
        db.execSQL("PRAGMA synchronous=FULL");
        db.execSQL("PRAGMA temp_store=MEMORY");
        try(Cursor pragma=db.rawQuery("PRAGMA secure_delete=ON",null)){pragma.moveToFirst();}
    }
    @Override public void onOpen(SQLiteDatabase db){
        super.onOpen(db);
        boolean hasOrigin=false;
        try(Cursor columns=db.rawQuery("PRAGMA table_info(alarms)",null)){
            while(columns.moveToNext())if("origin".equals(columns.getString(1)))hasOrigin=true;
        }
        if(!hasOrigin){
            db.beginTransactionNonExclusive();
            try{
                db.execSQL("ALTER TABLE alarms ADD COLUMN origin TEXT");
                // Older snoozes can only refer to previously delivered alarms still on this task.
                db.execSQL("UPDATE alarms SET origin=(SELECT max(a.at) FROM alarms a JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.taskId=alarms.taskId AND a.snoozed=0) WHERE snoozed=1");
                db.delete("alarms","snoozed=1 AND origin IS NULL",null);
                db.setTransactionSuccessful();
            }finally{db.endTransaction();}
        }
        db.execSQL("CREATE TABLE IF NOT EXISTS editing_drafts(part INTEGER PRIMARY KEY,payload BLOB NOT NULL)");
        AttachmentParts.schema(db);
        db.execSQL("CREATE TABLE IF NOT EXISTS removed_shares(id TEXT PRIMARY KEY NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS sticky_widgets(widgetId INTEGER PRIMARY KEY,entryId TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS task_widgets(widgetId INTEGER PRIMARY KEY,source TEXT NOT NULL,overdue INTEGER NOT NULL,selection TEXT NOT NULL DEFAULT '')");
        try{
            db.execSQL("CREATE INDEX IF NOT EXISTS widget_open_tasks ON records(id) WHERE "+OPEN_WIDGET_TASKS);
            widgetIndex=true;
        }catch(android.database.sqlite.SQLiteException unavailable){
            widgetIndex=false;
        }
        try(Cursor columns=db.rawQuery("SELECT * FROM task_widgets LIMIT 0",null)){
            if(columns.getColumnIndex("selection")==-1)
                db.execSQL("ALTER TABLE task_widgets ADD COLUMN selection TEXT NOT NULL DEFAULT ''");
        }
        db.execSQL("CREATE TABLE IF NOT EXISTS widget_scope(singleton INTEGER PRIMARY KEY CHECK(singleton=1),token TEXT NOT NULL)");
        if(SyncStore.scalar(db,"SELECT token FROM widget_scope")==null){
            // Migrate only explicit selections. An absent preference used to imply Today.
            android.content.SharedPreferences legacy=app.getSharedPreferences("widgets",Context.MODE_PRIVATE);
            db.beginTransactionNonExclusive();
            try{
                db.execSQL("INSERT INTO widget_scope VALUES(1,hex(randomblob(16)))");
                for(java.util.Map.Entry<String,?> pref:legacy.getAll().entrySet()){
                    String key=pref.getKey();
                    if(key.matches("[1-9][0-9]{0,9}")&&pref.getValue() instanceof String&&!pref.getValue().equals(""))
                        db.execSQL("INSERT INTO task_widgets(widgetId,source,overdue) VALUES(?,?,?)",new Object[]{key,pref.getValue(),legacy.getBoolean("overdue/"+key,true)?1:0});
                }
                db.setTransactionSuccessful();
            }finally{db.endTransaction();}
            legacy.edit().clear().apply();
        }
        db.execSQL("CREATE TABLE IF NOT EXISTS tag_widget(tag TEXT PRIMARY KEY)");
        db.execSQL("CREATE TABLE IF NOT EXISTS tag_widget_entries(id TEXT PRIMARY KEY,day TEXT NOT NULL,created INTEGER NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS tag_widget_order ON tag_widget_entries(day,created,id)");
        SyncStore.schema(db);
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, content TEXT, reminder TEXT, PRIMARY KEY(kind,id))");
        db.execSQL("CREATE INDEX pending_reminder ON records(reminder) WHERE reminder IS NOT NULL");
        db.execSQL("CREATE TABLE delivered (token TEXT PRIMARY KEY NOT NULL)");
        alarmsSchema(db);
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if(from<1||to!=4)throw new IllegalStateException("Unsupported database version");
        if(from==1){
            alarmsSchema(db);
            db.execSQL("INSERT INTO alarms(taskId,at,snoozed) SELECT id,reminder,0 FROM records WHERE reminder IS NOT NULL");
        }
        if(from==3){
            // Retire OS tokens using their original identity. No location permission is needed.
            try(Cursor rows=db.rawQuery("SELECT taskId FROM places",null)){
                while(rows.moveToNext()){
                    String id=rows.getString(0);
                    android.content.Intent intent=new android.content.Intent(app,ReminderReceiver.class)
                        .setAction("app.kritado.PHYSICAL_ARRIVAL").setData(android.net.Uri.parse("kritado://arrival/"+id));
                    int flags=android.app.PendingIntent.FLAG_NO_CREATE;
                    if(android.os.Build.VERSION.SDK_INT>=31)flags|=android.app.PendingIntent.FLAG_MUTABLE;
                    android.app.PendingIntent token=android.app.PendingIntent.getBroadcast(app,0,intent,flags);
                    if(token!=null)token.cancel();
                }
            }
            db.execSQL("DROP TABLE places");
        }
        // Older Android SQLite builds need not provide the JSON SQL functions.
        java.util.ArrayList<String> taskIds=new java.util.ArrayList<>();
        try(Cursor rows=db.rawQuery("SELECT id FROM records WHERE kind='task' AND instr(payload,?)>0",new String[]{"\"location\""})){
            while(rows.moveToNext())taskIds.add(rows.getString(0));
        }
        try(SQLiteStatement update=db.compileStatement("UPDATE records SET payload=? WHERE kind='task' AND id=?")){
            for(String id:taskIds){
                JSONObject task=readTask(db,id);
                if(!task.has("location"))continue;
                task.remove("location");
                update.bindString(1,task.toString());update.bindString(2,id);update.executeUpdateDelete();
            }
        }catch(JSONException error){throw new IllegalStateException("Could not upgrade saved tasks.",error);}
    }
    private static void alarmsSchema(SQLiteDatabase db){
        db.execSQL("CREATE TABLE alarms(taskId TEXT NOT NULL,at TEXT NOT NULL,snoozed INTEGER NOT NULL,origin TEXT,PRIMARY KEY(taskId,at))");
        db.execSQL("CREATE INDEX alarm_time ON alarms(at)");
    }

    static String id(String id) {
        if (!id.matches("[A-Za-z0-9:_-]{1,100}")) throw new IllegalArgumentException("Invalid record ID.");
        return id;
    }
    private static String kind(String kind) {
        if (!KINDS.contains(kind)) throw new IllegalArgumentException("Invalid record type.");
        return kind;
    }
    static final class Commit {
        final Set<String> changed;
        final Object result;
        Commit(Set<String> changed,Object result){this.changed=changed;this.result=result;}
    }
    Commit commit(JSONObject input,BackupTransfer staged) throws Exception {
        JSONArray inserts = input.getJSONArray("upsert"), deletes = input.getJSONArray("drop");
        if(staged!=null&&(!input.optBoolean("replace")||inserts.length()!=0||input.has("syncTxn")))throw new IllegalArgumentException("Invalid staged restore.");
        int insertCount=staged==null?inserts.length():staged.count;
        if (insertCount > 100000 || deletes.length() > 100000) throw new IllegalArgumentException("Too many records.");
        SQLiteDatabase db = getWritableDatabase();
        boolean replacing=input.optBoolean("replace");
        String keptDrafts=replacing?input.optString("drafts","[]"):null;
        Set<String> retiredShares=replacing?IncomingShare.replacementSnapshot(app,keptDrafts):null;
        Set<String> changed=replacing?new HashSet<>(KINDS):new HashSet<>();
        Object result=true;
        Set<String> retiredParts=new HashSet<>(),createdParts=new HashSet<>();
        Set<String> indexedIds=replacing?new HashSet<>():null;
        db.beginTransactionNonExclusive();
        try(SQLiteStatement save=db.compileStatement("INSERT OR REPLACE INTO records(kind,id,payload,content,reminder) VALUES(?,?,?,?,?)")) {
            JSONObject txn=input.optJSONObject("syncTxn");
            if(txn!=null){
                SyncStore.requireCurrent(db);
                String actor=SyncStore.scalar(db,"SELECT actor FROM sync_control WHERE rev=? AND workspace=?",txn.getString("rev"),txn.getString("workspace"));
                if(actor==null||txn.has("cleanupActor")&&!actor.equals(txn.getString("cleanupActor")))
                    throw new IllegalArgumentException("Sync state changed. Retry.");
            }
            if(replacing&&SyncStore.scalar(db,"SELECT workspace FROM sync_control")!=null)throw new IllegalArgumentException("Disconnect cloud sync before replacing this workspace.");
            if (replacing) {
                LocalDrafts.replace(db,keptDrafts);
                AttachmentParts.forgetAll(db,retiredParts);
                db.delete("removed_shares",null,null);
                for(String id:retiredShares)db.execSQL("INSERT INTO removed_shares(id) VALUES(?)",new Object[]{id});
                db.delete("tag_widget",null,null);db.delete("tag_widget_entries",null,null);
                db.delete("sticky_widgets",null,null);
                db.delete("task_widgets",null,null);
                db.execSQL("UPDATE widget_scope SET token=hex(randomblob(16))");
                db.delete("records", null, null);db.delete("alarms",null,null);db.delete("delivered",null,null);
            }
            String widgetTag=null;
            JSONArray checks=input.optJSONArray("checks");
            if(checks!=null)checkTaskStates(db,checks);
            for (int i = 0; i < deletes.length(); i++) {
                JSONObject d = deletes.getJSONObject(i);
                String recordKind=kind(d.getString("kind")), recordId=id(d.getString("id"));
                changed.add(recordKind);
                if(recordKind.equals("settings"))changed.add("widgetFont");
                if(recordKind.equals("attachment"))AttachmentParts.forget(db,recordId,retiredParts);
                if(recordKind.equals("journal"))db.delete("sticky_widgets","entryId=?",new String[]{recordId});
                if(recordKind.equals("journal"))db.delete("tag_widget_entries","id=?",new String[]{recordId});
                if(recordKind.equals("list"))db.delete("task_widgets","source=?",new String[]{"list/"+recordId});
                db.delete("records", "kind=? AND id=?", new String[]{recordKind,recordId});
                if(recordKind.equals("task")){
                    if(db.delete("alarms","taskId=?",new String[]{recordId})>0)changed.add("alarms");
                }
            }
            for (int i = 0; i < insertCount; i++) {
                JSONObject insert = staged==null?inserts.getJSONObject(i):staged.next(), value = insert.getJSONObject("value");
                String kind = kind(insert.getString("kind")), id = id(value.getString("id"));
                changed.add(kind);
                if(kind.equals("settings")&&!replacing&&id.equals("preferences")){
                    JSONObject previous=settings();
                    if(!previous.optString("fontFamily").equals(value.optString("fontFamily")))changed.add("widgetFont");
                    if(!previous.optString("carry").equals(value.optString("carry"))||
                        !previous.optString("filters").equals(value.optString("filters")))changed.add("widgetFilters");
                }
                if(kind.equals("journal")&&(value.optLong("deleted")!=0||value.optBoolean("bookOnly")))db.delete("sticky_widgets","entryId=?",new String[]{id});
                if(kind.equals("journal")&&!replacing){
                    if(widgetTag==null)widgetTag=tag(db);
                    if(!widgetTag.isEmpty())indexTagEntry(db,widgetTag,value);
                }
                if (kind.equals("attachment")) {
                    AttachmentParts.forget(db,id,retiredParts);
                    if(value.has("byteLength")&&!value.has("content")){
                        String token=value.getString("draftFile");
                        AttachmentParts.publish(app,db,id,token,value.getLong("byteLength"));
                        value.remove("draftFile");
                        value.remove("staged");
                    }else{
                        String content;
                        if(value.has("draftFile")){
                            if(txn!=null||replacing||value.has("content")||!id.equals(value.getString("draftFile")))throw new IllegalArgumentException("Invalid draft attachment.");
                            content=DraftFiles.read(app,id);
                            value.remove("draftFile");
                        }else content=value.getString("content");
                        AttachmentParts.publishInline(app,db,id,content,createdParts);
                        value.remove("content");
                        value.remove("byteLength");
                    }
                }
                if(kind.equals("task"))value.remove("location");
                String payload = value.toString();
                if (payload.length() > (kind.equals("journal") ? 760000 : 240000)) throw new IllegalArgumentException("One record is too long.");
                save.bindString(1,kind);
                save.bindString(2,id);
                save.bindString(3,payload);
                save.bindNull(4);
                String reminder=value.optString("reminder");
                if(kind.equals("task")&&value.optLong("completed")==0&&value.optLong("deleted")==0&&ReminderReceiver.validMoment(reminder))
                    save.bindString(5,reminder);
                else save.bindNull(5);
                if(save.executeInsert()<0)throw new IllegalStateException("Could not save record.");
                if(kind.equals("task")){
                    boolean reindex=!replacing||!indexedIds.add(id);
                    if(indexAlarms(db,id,value,reindex))changed.add("alarms");
                }
            }
            if(!replacing&&(changed.contains("widgetFilters")||changed.contains("widgetFont")||changed.contains("list"))){
                // Never re-enable a removed filter when its list or id is reused.
                java.util.List<String> filters=new java.util.ArrayList<>();
                try(Cursor rows=db.rawQuery("SELECT DISTINCT source FROM task_widgets WHERE source LIKE 'filter/%'",null)){
                    while(rows.moveToNext())filters.add(rows.getString(0));
                }
                if(!filters.isEmpty()){
                    WidgetCatalog catalog=widgetCatalog();
                    for(String source:filters)if(catalog.source(source)==WidgetSource.MISSING)
                        db.delete("task_widgets","source=?",new String[]{source});
                }
            }
            if(txn!=null)SyncStore.update(db,txn);
            if(replacing)AssistantAccess.save(db,null);
            else if(input.has("assistantState"))AssistantAccess.save(db,input.getString("assistantState"));
            if(txn!=null)result=new JSONObject().put("rev",Long.parseLong(SyncStore.scalar(db,"SELECT rev FROM sync_control")));
            if(input.has("assistantTicket"))MainActivity.requireAssistantTicket(input.getString("assistantTicket"));
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
            // Only files created from inline bytes belong to this transaction.
            // A rollback must leave editor, share and restore stages untouched.
            AttachmentParts.discardUnused(app,createdParts);
        }
        AttachmentParts.discardUnused(app,retiredParts);
        if(replacing){
            try{LocalDrafts.afterCommit(app,keptDrafts,true);}
            catch(RuntimeException deferred){android.util.Log.w("Kritado","Draft cleanup deferred.");}
            try{IncomingShare.finishReplacement(app,db);}
            catch(java.io.IOException|RuntimeException deferred){
                android.util.Log.w("Kritado","Old shared files will be cleared on the next launch.");
            }
        }
        return new Commit(changed,result);
    }
    static String tag(SQLiteDatabase db){
        String value=SyncStore.scalar(db,"SELECT tag FROM tag_widget");
        return value==null?"":value;
    }
    private static String tagKey(String label){
        return java.text.Normalizer.normalize(label,java.text.Normalizer.Form.NFKC).toLowerCase(java.util.Locale.ROOT);
    }
    private static boolean indexTagEntry(SQLiteDatabase db,String tag,JSONObject value) throws JSONException {
        String id=value.getString("id");
        JSONArray labels=value.optJSONArray("tags");
        for(int i=0;value.optLong("deleted")==0&&!value.optBoolean("bookOnly")&&labels!=null&&i<labels.length();i++){
            if(tagKey(tag).equals(tagKey(labels.optString(i)))){
                db.execSQL("INSERT OR REPLACE INTO tag_widget_entries(id,day,created) VALUES(?,?,?)",
                    new Object[]{id,value.optString("day"),value.optLong("created")});
                return true;
            }
        }
        db.delete("tag_widget_entries","id=?",new String[]{id});
        return false;
    }
    void setWidgetTag(String label) throws JSONException {
        if(label.length()>32||!label.equals(label.trim())||label.chars().anyMatch(Character::isISOControl))
            throw new IllegalArgumentException("Invalid journal tag.");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{
            db.delete("tag_widget",null,null);db.delete("tag_widget_entries",null,null);
            if(!label.isEmpty()){
                boolean found=false;
                try(Cursor rows=db.rawQuery("SELECT payload FROM records WHERE kind='journal'",null)){
                    while(rows.moveToNext())if(indexTagEntry(db,label,new JSONObject(rows.getString(0))))found=true;
                }
                if(!found)throw new IllegalArgumentException("Choose a tag on a saved journal entry.");
                db.execSQL("INSERT INTO tag_widget(tag) VALUES(?)",new Object[]{label});
            }
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    static boolean validAttachment(String content){
        int n=content.length();
        if(n==0||n%4!=0||n>((FILE_LIMIT+2)/3)*4)return false;
        int padding=content.endsWith("==")?2:content.endsWith("=")?1:0;
        if(n/4*3-padding>FILE_LIMIT)return false;
        for(int i=0;i<n-padding;i++){
            char c=content.charAt(i);
            if(!(c>='A'&&c<='Z'||c>='a'&&c<='z'||c>='0'&&c<='9'||c=='+'||c=='/'))return false;
        }
        return true;
    }
    private static void checkTaskStates(SQLiteDatabase db,JSONArray checks) throws JSONException {
        if(checks.length()>100000)throw new IllegalArgumentException("Too many task checks.");
        for(int i=0;i<checks.length();i++){
            JSONObject expected=checks.getJSONObject(i), task=readTask(db,id(expected.getString("id")));
            if(expected.optBoolean("absent")&&task==null)continue;
            if(expected.optBoolean("absent")||task==null||task.optLong("completed")!=expected.optLong("completed")||task.optLong("deleted")!=expected.optLong("deleted")||
                task.optLong("skipped")!=expected.optLong("skipped"))
                throw new IllegalArgumentException("This task changed outside the app. Review it before trying again.");
        }
    }
    private static JSONObject readTask(SQLiteDatabase db,String id) throws JSONException{
        try(Cursor cursor=db.rawQuery("SELECT payload FROM records WHERE kind='task' AND id=?",new String[]{id})){
            return cursor.moveToFirst()?new JSONObject(cursor.getString(0)):null;
        }
    }
    private static boolean open(JSONObject task){
        return task!=null&&task.optLong("completed")==0&&task.optLong("deleted")==0&&task.optLong("skipped")==0;
    }
    private static boolean indexAlarms(SQLiteDatabase db,String id,JSONObject task,boolean reindex){
        boolean open=open(task);
        boolean changed=reindex&&db.delete("alarms",open?"taskId=? AND snoozed=0":"taskId=?",new String[]{id})>0;
        if(!open)return changed;
        if(addAlarm(db,id,task.optString("reminder"),task))changed=true;
        JSONArray extras=task.optJSONArray("extraReminders");
        if(extras!=null)for(int i=0;i<Math.min(extras.length(),4);i++){
            if(addAlarm(db,id,extras.optString(i),task))changed=true;
        }
        if(reindex&&db.delete("alarms","taskId=? AND snoozed=1 AND NOT EXISTS(SELECT 1 FROM alarms a WHERE a.taskId=alarms.taskId AND a.snoozed=0 AND a.at=alarms.origin)",new String[]{id})>0)changed=true;
        return changed;
    }
    private static boolean addAlarm(SQLiteDatabase db,String id,String at,JSONObject task){
        if(!ReminderReceiver.validMoment(at))return false;
        java.time.Instant absolute=CalendarTimes.alarm(task,at);
        if(absolute!=null)at=ReminderReceiver.utc(absolute);
        ContentValues record=new ContentValues();
        record.put("taskId",id);record.put("at",at);record.put("snoozed",0);
        return db.insertWithOnConflict("alarms",null,record,SQLiteDatabase.CONFLICT_REPLACE)>=0;
    }
    boolean currentReminder(ReminderReceiver.Alert alert) throws JSONException {
        SQLiteDatabase db=getReadableDatabase();
        return currentReminder(db,alert,readTask(db,alert.id));
    }
    private boolean currentReminder(SQLiteDatabase db,ReminderReceiver.Alert alert,JSONObject task) throws JSONException {
        return open(task)&&alert.created==task.optLong("created")&&alert.hidden==settings().optBoolean("reminderPrivacy")
            &&(alert.hidden||alert.title.equals(task.optString("title","Task reminder")))
            &&SyncStore.scalar(db,"SELECT 1 FROM alarms WHERE taskId=? AND at=? AND snoozed=0",alert.id,alert.origin)!=null;
    }
    private interface CompletionCheck {
        boolean allows(SQLiteDatabase db,JSONObject task) throws JSONException;
    }
    boolean complete(ReminderReceiver.Alert alert) throws Exception {
        return complete(alert.id,alert.created,(db,task)->currentReminder(db,alert,task));
    }
    boolean completeWidget(String id,long created,int widgetId,String binding) throws Exception {
        return complete(id,created,(db,task)->{
            WidgetCatalog catalog=widgetCatalog();
            WidgetSelection current=taskWidget(widgetId,catalog);
            return current.source!=WidgetSource.MISSING&&current.binding.equals(binding)&&
                current.source.matches(task,catalog.lists,new WidgetSource.Minute(java.time.LocalDateTime.now()),current.showOverdue);
        });
    }
    private boolean complete(String taskId,long created,CompletionCheck check) throws Exception {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            JSONObject task=readTask(db,id(taskId));
            // Recheck authority in the same transaction, before generating a repeat or writing either row.
            if(!open(task)||task.optLong("created")!=created||!check.allows(db,task))return false;
            long stamp=System.currentTimeMillis();
            JSONObject next=Occurrences.next(task,java.time.LocalDate.now(),stamp);
            String completedLocal=java.time.Instant.ofEpochMilli(stamp).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSXXX",java.util.Locale.ROOT));
            task.put("completed",stamp).put("completedLocal",completedLocal).put("nextId",next==null?"":next.getString("id"));
            JSONArray upsert=new JSONArray().put(new JSONObject().put("kind","task").put("value",task));
            if(next!=null&&readTask(db,next.getString("id"))==null)upsert.put(new JSONObject().put("kind","task").put("value",next));
            commit(new JSONObject().put("upsert",upsert).put("drop",new JSONArray()),null);
            db.setTransactionSuccessful();
            return true;
        } finally {db.endTransaction();}
    }
    void snooze(ReminderReceiver.Alert alert,String at) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{
            if(currentReminder(db,alert,readTask(db,id(alert.id))))
                db.execSQL("INSERT OR IGNORE INTO alarms(taskId,at,snoozed,origin) VALUES(?,?,1,?)",new String[]{alert.id,at,alert.origin});
            db.setTransactionSuccessful();
        } finally {db.endTransaction();}
    }
    private static final String LEGACY_FILES="SELECT id FROM records WHERE kind='attachment' AND (content IS NOT NULL OR NOT EXISTS(SELECT 1 FROM file_refs JOIN file_objects USING(hash) WHERE owner=records.id))";
    JSONObject storageUpgrade(boolean apply)throws Exception{
        SQLiteDatabase db=getWritableDatabase();
        if(!apply)return new JSONObject().put("needed",SyncStore.scalar(db,LEGACY_FILES+" LIMIT 1")!=null);
        Set<String> created=new HashSet<>();
        db.beginTransactionNonExclusive();
        try{
            // The caller has already saved a protected backup and confirmed.
            // Keep IDs, descriptors and sync revisions unchanged. Replacing an
            // entire record would trigger a spurious upload of every asset.
            AttachmentParts.verifyObjects(app,db);
            java.util.ArrayList<String> ids=new java.util.ArrayList<>();
            try(Cursor rows=db.rawQuery(LEGACY_FILES,null)){
                while(rows.moveToNext())ids.add(rows.getString(0));
            }
            for(String id:ids){
                String token=SyncStore.scalar(db,"SELECT token FROM file_parts WHERE owner=?",id);
                JSONObject descriptor=new JSONObject(SyncStore.scalar(db,"SELECT payload FROM records WHERE kind='attachment' AND id=?",id));
                if(!id.equals(descriptor.getString("id"))||descriptor.has("byteLength")!=(token!=null))
                    throw new java.io.IOException("Attachment metadata is incomplete.");
                if(token!=null){
                    long size=Long.parseLong(SyncStore.scalar(db,"SELECT bytes FROM file_parts WHERE owner=?",id));
                    if(size!=descriptor.getLong("byteLength"))throw new java.io.IOException("Incomplete attachment.");
                    AttachmentParts.publish(app,db,id,token,size);
                    db.delete("file_parts","owner=?",new String[]{id});
                    // A duplicate legacy token may still belong to a protected
                    // draft. The draft-aware launch sweep reclaims it safely.
                }else{
                    AttachmentParts.publishInline(app,db,id,attachmentContent(id),created);
                    db.execSQL("UPDATE records SET content=NULL WHERE kind='attachment' AND id=?",new Object[]{id});
                }
            }
            if(SyncStore.scalar(db,LEGACY_FILES+" LIMIT 1")!=null)throw new java.io.IOException("Attachment upgrade incomplete.");
            db.setTransactionSuccessful();
        }finally{
            db.endTransaction();
            AttachmentParts.discardUnused(app,created);
        }
        return new JSONObject().put("needed",false);
    }
    long attachmentSize() {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT coalesce(sum(length(content)),0)+(SELECT coalesce(sum(((bytes+2)/3)*4),0) FROM saved_files) FROM records WHERE kind='attachment'",null)) {
            return c.moveToFirst()? c.getLong(0) : 0;
        }
    }
    JSONArray load() throws JSONException {
        return readRecords(null,true);
    }
    JSONArray snapshot(BackupTransfer transfer,boolean metadataOnly) throws JSONException {
        SQLiteDatabase db=getReadableDatabase();
        if(android.os.Build.VERSION.SDK_INT>=35)db.beginTransactionReadOnly();
        else db.beginTransactionNonExclusive();
        try{
            JSONArray inline=readRecords(transfer,metadataOnly);
            db.setTransactionSuccessful();
            return inline;
        }finally{db.endTransaction();}
    }
    private JSONArray readRecords(BackupTransfer transfer,boolean metadataOnly) throws JSONException {
        JSONArray records=new JSONArray();
        int chars=0;
        try(Cursor c=getReadableDatabase().rawQuery("SELECT kind,id,payload FROM records",null)){
            while(c.moveToNext()){
                String payload=c.getString(2),kind=c.getString(0);
                JSONObject value=new JSONObject(payload);
                if(!metadataOnly&&"attachment".equals(kind)&&!value.has("byteLength"))value.put("content",attachmentContent(c.getString(1)));
                JSONObject row=new JSONObject().put("kind",kind).put("value",value);
                // Return small loads in one message. Spill larger loads to the
                // unlinked private descriptor without splitting the SQLite read.
                if(transfer==null||metadataOnly&&transfer.count==0&&records.length()<250&&(chars+=payload.length())<=256*1024){
                    records.put(row);
                }else{
                    if(records.length()>0){
                        for(int i=0;i<records.length();i++)transfer.add(records.getJSONObject(i),true);
                        records=new JSONArray();
                    }
                    transfer.add(row,metadataOnly);
                }
            }
        }
        return records;
    }
    JSONObject asset(String id) throws JSONException { return asset(id,false); }
    JSONObject asset(String id,boolean stream) throws JSONException {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='attachment' AND id=?",new String[]{id(id)})) {
            if(!c.moveToFirst())return null;
            JSONObject descriptor=new JSONObject(c.getString(0));
            if(stream){
                String size=SyncStore.scalar(getReadableDatabase(),"SELECT bytes FROM saved_files WHERE owner=?",id);
                if(size==null)throw new JSONException("Missing saved attachment.");
                return descriptor.put("byteLength",Long.parseLong(size));
            }
            return descriptor.has("byteLength")?descriptor:descriptor.put("content",attachmentContent(id));
        }
    }
    StickyNoteWidget.Note stickyNote(String id) throws JSONException {
        if(!StickyNoteWidget.validId(id))return null;
        try(Cursor row=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='journal' AND id=?",new String[]{id})){
            return row.moveToFirst()?StickyNoteWidget.Note.from(id,new JSONObject(row.getString(0))):null;
        }
    }
    String widgetScope(){return SyncStore.scalar(getReadableDatabase(),"SELECT token FROM widget_scope");}
    boolean selectStickyNote(int widgetId,String entryId,String scope,boolean onlyIfUnset) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{
            if(!widgetScope().equals(scope)||stickyNote(entryId)==null)return false;
            ContentValues value=new ContentValues();
            value.put("widgetId",widgetId);value.put("entryId",entryId);
            db.insertWithOnConflict("sticky_widgets",null,value,onlyIfUnset?SQLiteDatabase.CONFLICT_IGNORE:SQLiteDatabase.CONFLICT_REPLACE);
            db.setTransactionSuccessful();
            return true;
        }finally{db.endTransaction();}
    }
    StickyNoteWidget.Note selectedStickyNote(int widgetId) throws JSONException {
        try(Cursor row=getReadableDatabase().rawQuery("SELECT r.id,r.payload FROM sticky_widgets w JOIN records r ON r.kind='journal' AND r.id=w.entryId WHERE w.widgetId=?",
            new String[]{Integer.toString(widgetId)})){
            return row.moveToFirst()?StickyNoteWidget.Note.from(row.getString(0),new JSONObject(row.getString(1))):null;
        }
    }
    void removeStickyWidget(int widgetId){
        getWritableDatabase().delete("sticky_widgets","widgetId=?",new String[]{Integer.toString(widgetId)});
    }
    java.util.List<StickyNoteWidget.Note> stickyNoteChoices() throws JSONException {
        java.util.List<StickyNoteWidget.Note> notes=new java.util.ArrayList<>();
        try(Cursor rows=getReadableDatabase().rawQuery("SELECT id,payload FROM records WHERE kind='journal'",null)){
            while(rows.moveToNext()){
                StickyNoteWidget.Note note=StickyNoteWidget.Note.from(rows.getString(0),new JSONObject(rows.getString(1)));
                if(note!=null)notes.add(note);
            }
        }
        notes.sort(java.util.Comparator.comparing((StickyNoteWidget.Note note)->note.day)
            .thenComparingLong(note->note.created).thenComparing(note->note.id).reversed());
        return notes;
    }
    private String attachmentContent(String id) {
        SQLiteDatabase db=getReadableDatabase();
        String content=AttachmentParts.inlineContent(app,db,id);
        if(content!=null)return content;
        StringBuilder buffer=new StringBuilder();
        final int chunk=256*1024;
        for(int offset=1;;offset+=chunk){
            try(Cursor cursor=db.rawQuery("SELECT substr(content,?,?) FROM records WHERE kind='attachment' AND id=?",new String[]{Integer.toString(offset),Integer.toString(chunk),id})){
                if(!cursor.moveToFirst()||cursor.isNull(0))break;
                String part=cursor.getString(0);buffer.append(part);
                if(part.length()<chunk)break;
            }
        }
        if(buffer.length()==0)throw new IllegalArgumentException("Attachment data is missing.");
        return buffer.toString();
    }
    static final class WidgetCatalog {
        final java.util.Map<String,String> lists;
        final java.util.Map<String,JSONArray> sections;
        final java.util.List<WidgetSource> sources;
        final String fontFamily;
        WidgetCatalog(java.util.Map<String,String> lists,java.util.Map<String,JSONArray> sections,JSONObject settings){
            this.sections=sections;
            this.lists=lists;this.sources=WidgetSource.sources(lists,settings);
            this.fontFamily=settings.optString("fontFamily");
        }
        WidgetSource source(String key){
            for(WidgetSource source:sources)if(source.key.equals(key))return source;
            return WidgetSource.MISSING;
        }
    }
    boolean selectTaskWidget(int id,String key,boolean overdue,String scope,boolean onlyIfUnset) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{
            if(!widgetScope().equals(scope)||widgetCatalog().source(key)==WidgetSource.MISSING)return false;
            ContentValues value=new ContentValues();
            value.put("widgetId",id);value.put("source",key);value.put("overdue",overdue);
            // Saving the same source again must not reactivate a previous selection's actions.
            value.put("selection",java.util.UUID.randomUUID().toString());
            long saved=db.insertWithOnConflict("task_widgets",null,value,onlyIfUnset?SQLiteDatabase.CONFLICT_IGNORE:SQLiteDatabase.CONFLICT_REPLACE);
            db.setTransactionSuccessful();
            return saved!=-1;
        }finally{db.endTransaction();}
    }
    WidgetSelection taskWidget(int id,WidgetCatalog catalog){
        // Read the widget, grant and workspace generation in one snapshot. Even migrated
        // selections without a per-save token have different bindings for different widgets.
        String sql="SELECT source,overdue,token||'/'||widgetId||'/'||selection||'/'||source||'/'||overdue AS binding FROM task_widgets CROSS JOIN widget_scope WHERE widgetId=?";
        try(Cursor row=getReadableDatabase().rawQuery(sql,new String[]{Integer.toString(id)})){
            if(!row.moveToFirst())return new WidgetSelection(WidgetSource.MISSING,true);
            return new WidgetSelection(catalog.source(row.getString(0)),row.getInt(1)!=0,row.getString(2));
        }
    }
    void removeTaskWidget(int id){
        getWritableDatabase().delete("task_widgets","widgetId=?",new String[]{Integer.toString(id)});
    }
    WidgetCatalog widgetCatalog() throws JSONException {
        java.util.Map<String,String> lists=new java.util.LinkedHashMap<>();
        java.util.Map<String,JSONArray> sections=new java.util.HashMap<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT id,payload FROM records WHERE kind='list' ORDER BY id",null)){
            while(c.moveToNext()){
                JSONObject list=new JSONObject(c.getString(1));
                lists.put(c.getString(0),list.optString("name"));
                sections.put("list/"+c.getString(0),list.optJSONArray("sections"));
            }
        }
        return new WidgetCatalog(lists,sections,settings());
    }
    static final class WidgetSelection {
        final WidgetSource source;
        final boolean showOverdue;
        final java.util.List<WidgetSource.Row> rows=new java.util.ArrayList<>();
        final String binding;
        WidgetSelection(WidgetSource source,boolean showOverdue){this(source,showOverdue,"");}
        WidgetSelection(WidgetSource source,boolean showOverdue,String binding){
            this.source=source;this.showOverdue=showOverdue;this.binding=binding;
        }
        String group(){return "today".equals(source.key)&&!showOverdue?"today/hide-overdue":source.key;}
    }
    void widgetTasks(WidgetSource.Minute now,java.util.Collection<WidgetSelection> selections,WidgetCatalog catalog,int limit) throws JSONException{
        if(selections.isEmpty())return;
        SQLiteDatabase db=getReadableDatabase();
        boolean onlyOpen=widgetIndex;
        for(WidgetSelection selection:selections)if(selection.source.includesCompleted())onlyOpen=false;
        String query=onlyOpen?"SELECT payload FROM records INDEXED BY widget_open_tasks WHERE "+OPEN_WIDGET_TASKS+" ORDER BY id":
            "SELECT payload FROM records WHERE kind='task' ORDER BY id";
        try(Cursor c=db.rawQuery(query,null)){
            while(c.moveToNext()){
                JSONObject task=new JSONObject(c.getString(0));
                WidgetSource.Row row=null;
                for(WidgetSelection selection:selections){
                    WidgetSource source=selection.source;
                    if(!source.matches(task,catalog.lists,now,selection.showOverdue))continue;
                    if(row==null)row=new WidgetSource.Row(task,now.today);
                    java.util.List<WidgetSource.Row> out=selection.rows;
                    if(source.key.startsWith("list/")){out.add(row);continue;}
                    int pos=0;
                    while(pos<out.size()&&source.compare(row,out.get(pos))>=0)pos++;
                    if(pos<limit)out.add(pos,row);
                    if(out.size()>limit)out.remove(limit);
                }
            }
        }
        for(WidgetSelection selection:selections)if(selection.source.key.startsWith("list/"))
            WidgetSource.orderList(selection.rows,catalog.sections.get(selection.source.key),limit);
    }
    JSONObject settings() throws JSONException {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='settings' AND id='preferences'",null)) {
            return c.moveToFirst()?new JSONObject(c.getString(0)):new JSONObject();
        }
    }
    // Native index keys are local minutes or ISO UTC instants. Only the missed list needs display dates.
    private static final String LOCAL_ALARM="CASE WHEN length(at)=16 THEN at ELSE strftime('%Y-%m-%dT%H:%M',at,'localtime') END";
    JSONArray missedReminders(String cutoff) throws JSONException {
        JSONArray result=new JSONArray();
        try(Cursor cursor=getReadableDatabase().rawQuery("SELECT a.taskId,r.payload,max("+LOCAL_ALARM+") AS latest,count(*) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE "+LOCAL_ALARM+"<? AND d.token IS NULL GROUP BY a.taskId ORDER BY latest DESC,a.taskId LIMIT 50",new String[]{cutoff})){
            while(cursor.moveToNext()){
                JSONObject task=new JSONObject(cursor.getString(1));
                result.put(new JSONObject().put("id",cursor.getString(0)).put("title",task.optString("title"))
                    .put("at",cursor.getString(2)).put("count",cursor.getInt(3)));
            }
        }
        return result;
    }
    void dismissMissed(String taskId,String cutoff) {
        getWritableDatabase().execSQL("INSERT OR IGNORE INTO delivered(token) SELECT taskId||'|'||at FROM alarms WHERE taskId=? AND "+LOCAL_ALARM+"<?",new String[]{id(taskId),cutoff});
    }
    Cursor reminderCursor(String oldest,boolean absolute) {
        String kind=absolute?"length(a.at)>16":"length(a.at)=16";
        return getReadableDatabase().rawQuery("SELECT a.taskId,r.payload,a.at,coalesce(a.origin,a.at) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at>=? AND "+kind+" AND d.token IS NULL ORDER BY a.at LIMIT 32",new String[]{oldest});
    }
    void delivered(String token) {
        ContentValues cv=new ContentValues();cv.put("token",token);
        SQLiteDatabase db=getWritableDatabase();
        db.insertWithOnConflict("delivered",null,cv,SQLiteDatabase.CONFLICT_IGNORE);
        db.delete("alarms","snoozed=1 AND taskId||'|'||at=?",new String[]{token});
        db.delete("delivered","substr(token,instr(token,'|')+1)<? AND NOT EXISTS(SELECT 1 FROM records WHERE kind='task' AND id=substr(token,1,instr(token,'|')-1))",new String[]{java.time.LocalDate.now().minusDays(7).toString()});
    }
}
