package app.daybook.planner;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.*;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

final class Store extends SQLiteOpenHelper {
    static final int FILE_LIMIT = 5 * 1024 * 1024;
    static final int BACKUP_LIMIT = 48 * 1024 * 1024;
    static final int MESSAGE_LIMIT = 72 * 1024 * 1024;
    private static final Set<String> KINDS = new HashSet<>(Arrays.asList("task","list","template","attachment","settings"));
    private static Store instance;

    static synchronized Store get(Context context) {
        if (instance == null) instance = new Store(context.getApplicationContext());
        return instance;
    }
    private Store(Context context) {
        super(context, "daybook.sqlite3", null, 3);
        setWriteAheadLoggingEnabled(true);
    }
    @Override public void onConfigure(SQLiteDatabase db) {
        db.execSQL("PRAGMA synchronous=FULL");
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, content TEXT, reminder TEXT, PRIMARY KEY(kind,id))");
        db.execSQL("CREATE INDEX pending_reminder ON records(reminder) WHERE reminder IS NOT NULL");
        db.execSQL("CREATE TABLE delivered (token TEXT PRIMARY KEY NOT NULL)");
        alarmsSchema(db);
        placesSchema(db);
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if(from<1||to!=3)throw new IllegalStateException("Unsupported database version");
        if(from==1){
            alarmsSchema(db);
            db.execSQL("INSERT INTO alarms(taskId,at,snoozed) SELECT id,reminder,0 FROM records WHERE reminder IS NOT NULL");
        }
        placesSchema(db);
    }
    private static void placesSchema(SQLiteDatabase db){
        db.execSQL("CREATE TABLE places(taskId TEXT PRIMARY KEY NOT NULL,latitude REAL NOT NULL,longitude REAL NOT NULL,radius INTEGER NOT NULL)");
    }
    private static void alarmsSchema(SQLiteDatabase db){
        db.execSQL("CREATE TABLE alarms(taskId TEXT NOT NULL,at TEXT NOT NULL,snoozed INTEGER NOT NULL,PRIMARY KEY(taskId,at))");
        db.execSQL("CREATE INDEX alarm_time ON alarms(at)");
    }

    private static String id(String id) {
        if (!id.matches("[A-Za-z0-9:_-]{1,100}")) throw new IllegalArgumentException("Invalid record ID.");
        return id;
    }
    private static String kind(String kind) {
        if (!KINDS.contains(kind)) throw new IllegalArgumentException("Invalid record type.");
        return kind;
    }
    void commit(JSONObject input) throws JSONException {
        JSONArray inserts = input.getJSONArray("upsert"), deletes = input.getJSONArray("drop");
        if (inserts.length() > 100000 || deletes.length() > 100000) throw new IllegalArgumentException("Too many records.");
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            if (input.optBoolean("replace")) {
                db.delete("records", null, null);db.delete("alarms",null,null);db.delete("delivered",null,null);db.delete("places",null,null);
            }
            JSONArray checks=input.optJSONArray("checks");
            if(checks!=null)checkTaskStates(db,checks);
            for (int i = 0; i < deletes.length(); i++) {
                JSONObject d = deletes.getJSONObject(i);
                String recordKind=kind(d.getString("kind")), recordId=id(d.getString("id"));
                db.delete("records", "kind=? AND id=?", new String[]{recordKind,recordId});
                if(recordKind.equals("task")){
                    db.delete("alarms","taskId=?",new String[]{recordId});db.delete("places","taskId=?",new String[]{recordId});
                }
            }
            boolean checkedAttachment = false;
            for (int i = 0; i < inserts.length(); i++) {
                JSONObject insert = inserts.getJSONObject(i), value = insert.getJSONObject("value");
                String kind = kind(insert.getString("kind")), id = id(value.getString("id"));
                ContentValues cv = new ContentValues();
                cv.put("id", id);
                cv.put("kind", kind);
                if (kind.equals("attachment")) {
                    checkedAttachment = true;
                    String content = value.getString("content");
                    if (!validAttachment(content)) throw new IllegalArgumentException("Attachment exceeds 5 MB.");
                    cv.put("content", content);
                    value.remove("content");
                }
                String payload = value.toString();
                if (payload.length() > 240000) throw new IllegalArgumentException("One record is too long.");
                cv.put("payload", payload);
                String reminder = value.optString("reminder");
                if (kind.equals("task") && value.optLong("completed")==0 && value.optLong("deleted")==0 && reminder.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}")) cv.put("reminder",reminder);
                if(db.insertWithOnConflict("records", null, cv, SQLiteDatabase.CONFLICT_REPLACE)<0)throw new IllegalStateException("Could not save record.");
                if(kind.equals("task")){
                    indexAlarms(db,id,value);
                    indexPlace(db,id,value);
                }
            }
            try(Cursor count=db.rawQuery("SELECT count(*) FROM places",null)){
                if(count.moveToFirst()&&count.getInt(0)>20)throw new IllegalArgumentException("Use at most 20 active location reminders.");
            }
            if (checkedAttachment && attachmentSize() > 40 * 1024 * 1024) throw new IllegalArgumentException("Workspace attachments exceed the size limit.");
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    private static boolean validAttachment(String content){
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
            if(task==null||task.optLong("completed")!=expected.optLong("completed")||task.optLong("deleted")!=expected.optLong("deleted")||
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
    private static void indexAlarms(SQLiteDatabase db,String id,JSONObject task){
        boolean open=open(task);
        db.delete("alarms",open?"taskId=? AND snoozed=0":"taskId=?",new String[]{id});
        if(!open)return;
        addAlarm(db,id,task.optString("reminder"),false);
        JSONArray extras=task.optJSONArray("extraReminders");
        if(extras!=null)for(int i=0;i<Math.min(extras.length(),4);i++)addAlarm(db,id,extras.optString(i),false);
    }
    private static void indexPlace(SQLiteDatabase db,String id,JSONObject task){
        JSONObject location=task.optJSONObject("location");
        if(location==null||!open(task)){db.delete("places","taskId=?",new String[]{id});return;}
        Proximity.Place place=new Proximity.Place(location.optDouble("latitude"),location.optDouble("longitude"),location.optInt("radius"));
        if(!place.valid())throw new IllegalArgumentException("The location reminder has invalid coordinates or radius.");
        ContentValues row=new ContentValues();
        row.put("taskId",id);row.put("latitude",place.latitude);row.put("longitude",place.longitude);row.put("radius",place.radius);
        db.insertWithOnConflict("places",null,row,SQLiteDatabase.CONFLICT_REPLACE);
    }
    java.util.Map<String,Proximity.Place> places(){
        java.util.Map<String,Proximity.Place> result=new java.util.HashMap<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT taskId,latitude,longitude,radius FROM places",null)){
            while(c.moveToNext())result.put(c.getString(0),new Proximity.Place(c.getDouble(1),c.getDouble(2),c.getInt(3)));
        }
        return result;
    }
    void arrival(String taskId,String at){
        SQLiteDatabase db=getWritableDatabase();db.beginTransactionNonExclusive();
        try{
            try(Cursor cursor=db.rawQuery("SELECT 1 FROM places WHERE taskId=?",new String[]{id(taskId)})){
                if(!cursor.moveToFirst())return;
            }
            ContentValues mark=new ContentValues();
            mark.put("token",taskId+"|"+at.substring(0,10)+"Tplace");
            if(db.insertWithOnConflict("delivered",null,mark,SQLiteDatabase.CONFLICT_IGNORE)>=0)addAlarm(db,taskId,at,true);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    private static void addAlarm(SQLiteDatabase db,String id,String at,boolean snoozed){
        if(!ReminderReceiver.validMoment(at))return;
        ContentValues record=new ContentValues();
        record.put("taskId",id);record.put("at",at);record.put("snoozed",snoozed?1:0);
        db.insertWithOnConflict("alarms",null,record,SQLiteDatabase.CONFLICT_IGNORE);
    }
    boolean complete(String taskId) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            JSONObject task=readTask(db,id(taskId));
            if(!open(task))return false;
            long stamp=System.currentTimeMillis();
            JSONObject next=Occurrences.next(task,java.time.LocalDate.now(),stamp);
            task.put("completed",stamp).put("nextId",next==null?"":next.getString("id"));
            JSONArray upsert=new JSONArray().put(new JSONObject().put("kind","task").put("value",task));
            if(next!=null&&readTask(db,next.getString("id"))==null)upsert.put(new JSONObject().put("kind","task").put("value",next));
            commit(new JSONObject().put("upsert",upsert).put("drop",new JSONArray()));
            db.setTransactionSuccessful();
            return true;
        } finally {db.endTransaction();}
    }
    void snooze(String taskId,String at) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransactionNonExclusive();
        try{
            if(open(readTask(db,id(taskId))))addAlarm(db,taskId,at,true);
            db.setTransactionSuccessful();
        } finally {db.endTransaction();}
    }
    long attachmentSize() {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT coalesce(sum(length(content)),0) FROM records WHERE kind='attachment'",null)) {
            return c.moveToFirst()? c.getLong(0) : 0;
        }
    }
    JSONArray load(boolean content) throws JSONException {
        JSONArray records=new JSONArray();
        try (Cursor c=getReadableDatabase().rawQuery("SELECT kind,id,payload FROM records",null)) {
            while(c.moveToNext()) {
                JSONObject value=new JSONObject(c.getString(2));
                if(content&&"attachment".equals(c.getString(0))) value.put("content",attachmentContent(c.getString(1)));
                records.put(new JSONObject().put("kind",c.getString(0)).put("value",value));
            }
        }
        return records;
    }
    JSONObject asset(String id) throws JSONException {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='attachment' AND id=?",new String[]{id(id)})) {
            return c.moveToFirst()? new JSONObject(c.getString(0)).put("content",attachmentContent(id)):null;
        }
    }
    private String attachmentContent(String id) {
        SQLiteDatabase db=getReadableDatabase();
        StringBuilder buffer=new StringBuilder();
        final int chunk=256*1024;
        for(int offset=1;;offset+=chunk){
            try(Cursor cursor=db.rawQuery("SELECT substr(content,?,?) FROM records WHERE kind='attachment' AND id=?",new String[]{Integer.toString(offset),Integer.toString(chunk),id})){
                if(!cursor.moveToFirst()||cursor.isNull(0))break;
                String part=cursor.getString(0);buffer.append(part);
                if(part.length()<chunk)break;
            }
        }
        return buffer.toString();
    }
    static final class WidgetCatalog {
        final java.util.Map<String,String> lists;
        final java.util.List<WidgetSource> sources;
        WidgetCatalog(java.util.Map<String,String> lists,JSONObject settings){
            this.lists=lists;this.sources=WidgetSource.sources(lists,settings);
        }
        WidgetSource source(String key){
            for(WidgetSource source:sources)if(source.key.equals(key))return source;
            return sources.get(0);
        }
    }
    WidgetCatalog widgetCatalog() throws JSONException {
        java.util.Map<String,String> lists=new java.util.LinkedHashMap<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT id,payload FROM records WHERE kind='list' ORDER BY id",null)){
            while(c.moveToNext())lists.put(c.getString(0),new JSONObject(c.getString(1)).optString("name"));
        }
        return new WidgetCatalog(lists,settings());
    }
    java.util.List<JSONObject> widgetTasks(String today,WidgetSource source,WidgetCatalog catalog) throws JSONException{
        return widgetTasks(today,source,catalog,3);
    }
    java.util.List<JSONObject> widgetTasks(String today,WidgetSource source,WidgetCatalog catalog,int limit) throws JSONException{
        java.util.List<JSONObject> out=new java.util.ArrayList<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='task' ORDER BY id",null)){
            while(c.moveToNext()){
                JSONObject task=new JSONObject(c.getString(0));
                if(!source.matches(task,catalog.lists,today))continue;
                int pos=0;
                while(pos<out.size()&&WidgetSource.compare(task,out.get(pos))>=0)pos++;
                if(pos<limit)out.add(pos,task);
                if(out.size()>limit)out.remove(limit);
            }
        }
        return out;
    }
    JSONObject settings() throws JSONException {
        try (Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM records WHERE kind='settings' AND id='preferences'",null)) {
            return c.moveToFirst()?new JSONObject(c.getString(0)):new JSONObject();
        }
    }
    JSONArray missedReminders(String cutoff) throws JSONException {
        JSONArray result=new JSONArray();
        try(Cursor cursor=getReadableDatabase().rawQuery("SELECT a.taskId,r.payload,max(a.at),count(*) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at<? AND d.token IS NULL GROUP BY a.taskId ORDER BY max(a.at) DESC,a.taskId LIMIT 50",new String[]{cutoff})){
            while(cursor.moveToNext()){
                JSONObject task=new JSONObject(cursor.getString(1));
                result.put(new JSONObject().put("id",cursor.getString(0)).put("title",task.optString("title"))
                    .put("at",cursor.getString(2)).put("count",cursor.getInt(3)));
            }
        }
        return result;
    }
    void dismissMissed(String taskId,String cutoff) {
        getWritableDatabase().execSQL("INSERT OR IGNORE INTO delivered(token) SELECT taskId||'|'||at FROM alarms WHERE taskId=? AND at<?",new String[]{id(taskId),cutoff});
    }
    Cursor reminderCursor(String oldest) {
        return getReadableDatabase().rawQuery("SELECT a.taskId,r.payload,a.at FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at>=? AND d.token IS NULL ORDER BY a.at LIMIT 32",new String[]{oldest});
    }
    void delivered(String token) {
        ContentValues cv=new ContentValues();cv.put("token",token);
        SQLiteDatabase db=getWritableDatabase();
        db.insertWithOnConflict("delivered",null,cv,SQLiteDatabase.CONFLICT_IGNORE);
        db.delete("alarms","snoozed=1 AND taskId||'|'||at=?",new String[]{token});
        db.delete("delivered","substr(token,instr(token,'|')+1)<? AND NOT EXISTS(SELECT 1 FROM records WHERE kind='task' AND id=substr(token,1,instr(token,'|')-1))",new String[]{java.time.LocalDate.now().minusDays(7).toString()});
    }
}
