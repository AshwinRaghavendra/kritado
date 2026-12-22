using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

namespace Kritado {
    internal sealed partial class Store : IDisposable {
        internal const int FileLimit = 5 * 1024 * 1024;
        internal const int BackupLimit = 128 * 1024 * 1024;
        internal const int MessageLimit = (2 * 256 + 1) * 1024 * 1024;
        internal static readonly HashSet<string> Kinds = new HashSet<string>(new[]{"task","list","template","attachment","settings","journal","book"});
        internal static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = MessageLimit, RecursionLimit = 64 }; }
        private readonly IntPtr db;
        private readonly string workspaceFolder;
        private readonly object mutex = new object();
        private readonly JavaScriptSerializer json = Json();

        internal Store(string file) {
            workspaceFolder=file==":memory:"?null:Path.GetDirectoryName(file);
            IntPtr handle;
            int rc = Native.sqlite3_open_v2(Utf8(file),out handle,2|4|0x10000,IntPtr.Zero);
            db=handle;
            if(rc!=0) {
                if(db!=IntPtr.Zero)Native.sqlite3_close(db);
                throw new IOException("Could not open local task storage.");
            }
            try{
                Native.sqlite3_busy_timeout(db,5000);
                Query("PRAGMA journal_mode=WAL");
                Execute("PRAGMA synchronous=FULL");
                Query("PRAGMA secure_delete=ON");
                Execute("PRAGMA temp_store=MEMORY");
                Initialize();
                // Per connection only. Never write widget eligibility or task text to a disk index.
                Execute("CREATE TEMP TABLE widget_state(id TEXT PRIMARY KEY,state INTEGER NOT NULL)");
            }catch{
                Native.sqlite3_close(db);
                throw;
            }
        }
        private void Initialize(){
            Execute("BEGIN IMMEDIATE");
            int version;
            try{
                Execute("CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,content TEXT,reminder TEXT,PRIMARY KEY(kind,id))");
                Execute("CREATE INDEX IF NOT EXISTS pending_reminder ON records(reminder) WHERE reminder IS NOT NULL");
                Execute("CREATE TABLE IF NOT EXISTS delivered(token TEXT PRIMARY KEY NOT NULL)");
                Execute("CREATE TABLE IF NOT EXISTS alarms(taskId TEXT NOT NULL,at TEXT NOT NULL,snoozed INTEGER NOT NULL,origin TEXT,PRIMARY KEY(taskId,at))");
                if(!Query("PRAGMA table_info(alarms)").Any(row=>row[1]=="origin")){
                    Execute("ALTER TABLE alarms ADD COLUMN origin TEXT");
                    // Earlier versions did not record which delivered alarm was snoozed.
                    Execute("UPDATE alarms SET origin=(SELECT max(a.at) FROM alarms a JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.taskId=alarms.taskId AND a.snoozed=0) WHERE snoozed=1");
                    Execute("DELETE FROM alarms WHERE snoozed=1 AND origin IS NULL");
                }
                Execute("CREATE TABLE IF NOT EXISTS reminder_completions(sequence INTEGER PRIMARY KEY,taskId TEXT UNIQUE NOT NULL,origin TEXT NOT NULL,title TEXT NOT NULL,hidden INTEGER NOT NULL,created INTEGER NOT NULL)");
                Execute("CREATE INDEX IF NOT EXISTS alarm_time ON alarms(at)");
                Execute("CREATE TABLE IF NOT EXISTS local_state(name TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL)");
                Execute("CREATE TABLE IF NOT EXISTS draft_files(id TEXT PRIMARY KEY,content TEXT NOT NULL,size INTEGER NOT NULL,touched INTEGER NOT NULL)");
                InitializeFileParts();
                Execute("CREATE TABLE IF NOT EXISTS journal_pins(id TEXT PRIMARY KEY NOT NULL)");
                Execute("CREATE TABLE IF NOT EXISTS sync_control(singleton INTEGER PRIMARY KEY,workspace TEXT NOT NULL,actor TEXT NOT NULL,rev INTEGER DEFAULT 0,clock INTEGER DEFAULT 0,pending TEXT)");
                Execute("CREATE TABLE IF NOT EXISTS sync_shadow(k TEXT PRIMARY KEY,value TEXT NOT NULL)");
                Execute("CREATE TABLE IF NOT EXISTS sync_dirty(k TEXT PRIMARY KEY)");
                Execute("CREATE TABLE IF NOT EXISTS sync_seen(name TEXT PRIMARY KEY)");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_insert AFTER INSERT ON records WHEN NEW.kind IN ('task','list') AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES(NEW.kind||'/'||NEW.id); UPDATE sync_control SET rev=rev+1; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_delete AFTER DELETE ON records WHEN OLD.kind IN ('task','list') AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES(OLD.kind||'/'||OLD.id); UPDATE sync_control SET rev=rev+1; END");
                Execute("CREATE TABLE IF NOT EXISTS sync_scope(workspace TEXT PRIMARY KEY)");
                Execute("CREATE TABLE IF NOT EXISTS sync_chunks(name TEXT PRIMARY KEY,body TEXT NOT NULL)");
                Execute("CREATE TABLE IF NOT EXISTS sync_excluded(id TEXT PRIMARY KEY)");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_recheck_insert AFTER INSERT ON records WHEN NEW.kind='attachment' AND EXISTS(SELECT 1 FROM sync_excluded WHERE id=NEW.id) BEGIN INSERT OR IGNORE INTO sync_dirty SELECT kind||'/'||id FROM records WHERE kind IN ('task','journal'); DELETE FROM sync_excluded WHERE id=NEW.id; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_recheck_delete AFTER DELETE ON records WHEN OLD.kind='attachment' AND EXISTS(SELECT 1 FROM sync_excluded WHERE id=OLD.id) BEGIN INSERT OR IGNORE INTO sync_dirty SELECT kind||'/'||id FROM records WHERE kind IN ('task','journal'); DELETE FROM sync_excluded WHERE id=OLD.id; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_workspace_insert AFTER INSERT ON records WHEN NEW.kind IN ('journal','attachment','settings','template') AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES(NEW.kind||'/'||NEW.id); UPDATE sync_control SET rev=rev+1; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_workspace_delete AFTER DELETE ON records WHEN OLD.kind IN ('journal','attachment','settings','template') AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES(OLD.kind||'/'||OLD.id); UPDATE sync_control SET rev=rev+1; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_book_insert AFTER INSERT ON records WHEN NEW.kind='book' AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES('book/'||NEW.id); UPDATE sync_control SET rev=rev+1; END");
                Execute("CREATE TRIGGER IF NOT EXISTS sync_book_delete AFTER DELETE ON records WHEN OLD.kind='book' AND EXISTS(SELECT 1 FROM sync_control) BEGIN INSERT OR REPLACE INTO sync_dirty(k) VALUES('book/'||OLD.id); UPDATE sync_control SET rev=rev+1; END");
                version=Int32.Parse(Query("PRAGMA user_version")[0][0]);
                if(version<0||version>5)throw new IOException("This workspace needs a newer version of Kritado.");
                if(version==0)
                    Execute("INSERT OR IGNORE INTO alarms(taskId,at,snoozed) SELECT id,reminder,0 FROM records WHERE reminder IS NOT NULL");
                if(version<2){
                    Execute("ALTER TABLE records ADD COLUMN contentSize INTEGER NOT NULL DEFAULT 0");
                    using(var select=new Statement(this,"SELECT payload,content FROM records WHERE kind=? AND id=?"))
                    using(var update=new Statement(this,"UPDATE records SET payload=?,content=?,contentSize=? WHERE kind=? AND id=?")){
                        foreach(var key in Query("SELECT kind,id FROM records")){
                            var row=select.Rows(key)[0];
                            update.Run(LocalProtection.Encrypt(row[0]),LocalProtection.Encrypt(row[1]),
                                (row[1]==null?0:row[1].Length).ToString(System.Globalization.CultureInfo.InvariantCulture),key[0],key[1]);
                        }
                    }
                    Execute("PRAGMA user_version=2");
                }
                Execute("COMMIT");
            }catch{Execute("ROLLBACK");throw;}
            if(version<3){
                // Version 2 is safe to reopen if cleanup was interrupted after committing encryption.
                Checkpoint();
                Execute("VACUUM");
                Checkpoint();
                Execute("PRAGMA user_version=3");
            }
            if(version<4){
                Execute("BEGIN IMMEDIATE");
                try{
                    using(var select=new Statement(this,"SELECT payload FROM records WHERE kind='task' AND id=?"))
                    using(var update=new Statement(this,"UPDATE records SET payload=? WHERE kind='task' AND id=?")){
                        foreach(var row in Query("SELECT id FROM records WHERE kind='task'")){
                            var task=DecodeRecord(select.Rows(row)[0][0]);
                            if(task.Remove("location"))update.Run(LocalProtection.Encrypt(json.Serialize(task)),row[0]);
                        }
                    }
                    Execute("PRAGMA user_version=4");
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        private void Checkpoint(){
            if(Query("PRAGMA wal_checkpoint(TRUNCATE)")[0][0]!="0")
                throw new IOException("Close other copies of Kritado and reopen it to finish protecting the workspace.");
        }
        private Dictionary<string,object> DecodeRecord(string value){
            return Object(json.DeserializeObject(LocalProtection.Decrypt(value)));
        }
        internal string ReadDrafts(bool expire=true){
            lock(mutex){
                var rows=Query("SELECT value FROM local_state WHERE name='drafts'");
                string value=rows.Count==0?null:LocalProtection.Decrypt(rows[0][0]);
                if(expire)ExpireFileParts(value??"[]");
                return value;
            }
        }
        internal void WriteDrafts(string value){
            if(value.Length>900000)throw new ArgumentException("The saved drafts exceed the storage limit.");
            lock(mutex){
                Execute("INSERT OR REPLACE INTO local_state(name,value) VALUES('drafts',?)",LocalProtection.Encrypt(value));
                Execute("DELETE FROM draft_files WHERE touched<strftime('%s','now')-86400 AND instr(?,id)=0",value);
                ExpireFileParts(value);
            }
        }
        private static string DraftFileId(string id){
            Guid uuid;
            if(!Guid.TryParseExact(id,"D",out uuid)||uuid.ToString("D")!=id)throw new ArgumentException("Invalid draft attachment.");
            return id;
        }
        internal void PutDraftFile(string id,string content){
            DraftFileId(id);
            if(!ValidAttachment(content))throw new ArgumentException("Invalid inline attachment.");
            string size=content.Length.ToString(System.Globalization.CultureInfo.InvariantCulture);
            lock(mutex){
                Execute("INSERT OR REPLACE INTO draft_files VALUES(?,?,?,strftime('%s','now'))",id,LocalProtection.Encrypt(content),size);
            }
        }
        internal string ReadDraftFile(string id){
            lock(mutex){
                var rows=Query("SELECT content FROM draft_files WHERE id=?",DraftFileId(id));
                if(rows.Count==0)throw new ArgumentException("Draft attachment is unavailable.");
                return LocalProtection.Decrypt(rows[0][0]);
            }
        }
        internal void RemoveDraftFile(string id){
            lock(mutex){
                Execute("DELETE FROM draft_files WHERE id=?",DraftFileId(id));
                Execute("DELETE FROM attachment_files WHERE token=? AND owner IS NULL",id);
            }
        }
        internal static string Read(Dictionary<string,object> d,string key) {
            object value;return d.TryGetValue(key,out value)&&value is string?(string)value:"";
        }
        internal static bool Flag(Dictionary<string,object> d,string key) {
            object value;return d.TryGetValue(key,out value)&&value is bool&&(bool)value;
        }
        internal static double Number(Dictionary<string,object> d,string key) {
            object value;return d.TryGetValue(key,out value)?Convert.ToDouble(value):0;
        }
        internal static string Id(string value) {
            if(!System.Text.RegularExpressions.Regex.IsMatch(value,@"\A[A-Za-z0-9:_-]{1,100}\z")) throw new ArgumentException("Invalid record ID.");
            return value;
        }
        private static string Kind(string value) {
            if(!Kinds.Contains(value))throw new ArgumentException("Invalid record type.");
            return value;
        }
        internal static Dictionary<string,object> Object(object value) {
            var map = value as Dictionary<string,object>;
            if(map==null) throw new ArgumentException("Invalid record.");
            return map;
        }
        // Local grants and the short activity/undo history never enter records,
        // sync or an exported workspace. A binding is authoritative here only.
        internal string AssistantState(string id="") {
            lock(mutex) {
                string name=id==""?"assistant":"assistant:"+Guid.ParseExact(id,"D").ToString("D");
                var rows=Query("SELECT value FROM local_state WHERE name=?",name);
                return rows.Count==0?null:LocalProtection.Decrypt(rows[0][0]);
            }
        }
        internal void BindAssistant(string id,string digest) {
            lock(mutex)Execute("INSERT INTO local_state(name,value) VALUES(?,?)",
                "assistant:"+Guid.ParseExact(id,"D").ToString("D"),LocalProtection.Encrypt(digest));
        }
        private void WriteAssistantState(string state) {
            if(String.IsNullOrEmpty(state)||state.Length>2*1024*1024)throw new ArgumentException("Invalid assistant settings.");
            Execute("INSERT OR REPLACE INTO local_state(name,value) VALUES('assistant',?)",LocalProtection.Encrypt(state));
        }
        internal void ConfigureAssistants(string state,ICollection<string> allowed) {
            lock(mutex) {
                Execute("BEGIN IMMEDIATE");
                try {
                    foreach(var row in Query("SELECT name FROM local_state WHERE name GLOB 'assistant:*'"))
                        if(!allowed.Contains(row[0].Substring("assistant:".Length)))Execute("DELETE FROM local_state WHERE name=?",row[0]);
                    WriteAssistantState(state);
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        internal sealed class CommitResult {
            internal readonly HashSet<string> Changed=new HashSet<string>();
            internal long? SyncRevision;
            internal bool WidgetChanged;
        }
        internal CommitResult Commit(Dictionary<string,object> d,Action validateAssistant=null,Func<Dictionary<string,object>,bool> currentWidget=null) {
            var result=new CommitResult();
            var changed=result.Changed;
            if(Flag(d,"replace"))changed.UnionWith(Kinds);
            var upserts=(IList)d["upsert"];var drops=(IList)d["drop"];
            if(upserts.Count>100000||drops.Count>100000)throw new ArgumentException("Too many records.");
            lock(mutex) {
                Execute("BEGIN IMMEDIATE");
                try {
                    object rawTxn;var txn=d.TryGetValue("syncTxn",out rawTxn)?Object(rawTxn):null;
                    if(txn!=null){
                        var control=Query("SELECT actor FROM sync_control WHERE rev=? AND workspace=?",Convert.ToString(txn["rev"]),Read(txn,"workspace"));
                        if(control.Count==0||txn.ContainsKey("cleanupActor")&&Read(txn,"cleanupActor")!=control[0][0])
                            throw new ArgumentException("Sync state changed. Retry.");
                    }
                    if(Flag(d,"replace")&&Query("SELECT 1 FROM sync_control").Count!=0)throw new ArgumentException("Disconnect cloud sync before replacing this workspace.");
                    if(Flag(d,"replace")){
                        Execute("DELETE FROM attachment_files WHERE owner IS NOT NULL");
                        Execute("DELETE FROM widget_state");
                        Execute("DELETE FROM records");Execute("DELETE FROM alarms");Execute("DELETE FROM delivered");
                        Execute("DELETE FROM reminder_completions");
                        Execute("DELETE FROM journal_pins");
                        Execute("DELETE FROM local_state WHERE name='journalWidgetTag'");
                        Execute("DELETE FROM local_state WHERE name='assistant' OR name GLOB 'assistant:*'");
                    }
                    using(var delete = new Statement(this,"DELETE FROM records WHERE kind=? AND id=?")) {
                        foreach(object item in drops) {
                            var row=Object(item);
                            string type=Kind(Read(row,"kind")), key=Id(Read(row,"id"));
                            changed.Add(type);
                            delete.Run(type,key);
                            if(type=="attachment")Execute("DELETE FROM attachment_files WHERE owner=?",key);
                            if(type=="journal")UnpinJournal(key);
                            if(type=="task"){
                                Execute("DELETE FROM widget_state WHERE id=?",key);
                                Execute("DELETE FROM alarms WHERE taskId=?",key);
                                Execute("DELETE FROM reminder_completions WHERE taskId=?",key);
                            }
                            if(type=="settings")result.WidgetChanged=true;
                        }
                    }
                    Dictionary<string,object> widgetAction=null;
                    using(var status=new Statement(this,"INSERT OR REPLACE INTO widget_state VALUES(?,?)"))
                    using(var save = new Statement(this,"INSERT OR REPLACE INTO records(kind,id,payload,content,reminder,contentSize) VALUES(?,?,?,?,?,?)")) {
                        foreach(object item in upserts) {
                            var row=Object(item);var val=Object(row["value"]);
                            var kind=Kind(Read(row,"kind"));var id=Id(Read(val,"id"));
                            // Sync may have replaced the occurrence since the web view read the queue.
                            if(Flag(row,"fromReminder")&&(kind!="task"||Number(val,"completed")==0||PendingCompletion()!=id))
                                throw new ArgumentException("This task changed outside the reminder. Review the current task.");
                            if(row.ContainsKey("fromWidget")){
                                if(widgetAction!=null||kind!="task"||Flag(d,"replace")||Number(val,"completed")==0)
                                    throw new ArgumentException("Invalid widget action.");
                                widgetAction=Object(row["fromWidget"]);
                                if(!CurrentWidgetTask(id,widgetAction))throw new ArgumentException("This task changed. Review the current widget.");
                            }
                            changed.Add(kind);
                            if(kind=="task")val.Remove("location");
                            if(kind=="settings"&&id=="preferences"&&WidgetPreferencesChanged(val))result.WidgetChanged=true;
                            if(kind=="journal"&&HideFromWidgets(val))UnpinJournal(id);
                            string content=null,reminder=null;
                            long contentSize=0;
                            if(kind=="attachment")contentSize=InstallAttachment(id,val,out content);
                            string payload=json.Serialize(val);
                            if(payload.Length>(kind=="journal"?760000:240000))throw new ArgumentException("One record is too long.");
                            string stamp=Read(val,"reminder");DateTime unused;
                            if(kind=="task"&&Number(val,"completed")==0&&Number(val,"deleted")==0&&
                                DateTime.TryParseExact(stamp,"yyyy-MM-dd'T'HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out unused))reminder=stamp;
                            save.Run(kind,id,LocalProtection.Encrypt(payload),LocalProtection.Encrypt(content),reminder,
                                contentSize.ToString(System.Globalization.CultureInfo.InvariantCulture));
                            if(kind=="task"){
                                IndexAlarms(id,val);
                                status.Run(id,WidgetState(val));
                            }
                        }
                    }
                    if(Flag(d,"replace")){
                        WriteDrafts(d.ContainsKey("drafts")?Read(d,"drafts"):"[]");
                        Execute("DELETE FROM draft_files");
                    }
                    result.WidgetChanged|=changed.Contains("task")||changed.Contains("list");
                    if(txn!=null){
                        SyncUpdate(txn);
                        result.SyncRevision=Int64.Parse(Query("SELECT rev FROM sync_control")[0][0],System.Globalization.CultureInfo.InvariantCulture);
                    }
                    if(!Flag(d,"replace")&&d.ContainsKey("assistantState"))WriteAssistantState(Read(d,"assistantState"));
                    if(validateAssistant!=null)validateAssistant();
                    if(widgetAction!=null&&(currentWidget==null||!currentWidget(widgetAction)))
                        throw new ArgumentException("The widget changed. Review the current widget.");
                    Execute("COMMIT");
                } catch { Execute("ROLLBACK");throw; }
            }
            return result;
        }
        internal List<object> Load(bool withContent) {
            lock(mutex) {
                var items=new List<object>();
                foreach(var row in Query("SELECT kind,payload"+(withContent?",content":"")+" FROM records")){
                    var value=DecodeRecord(row[1]);
                    if(withContent&&row[2]!=null)value["content"]=LocalProtection.Decrypt(row[2]);
                    items.Add(new {kind=row[0],value=value});
                }
                return items;
            }
        }
        // WebView's JSON parser can decode the stored record directly. Keep each
        // payload a separate string on the bridge so its contents cannot frame another record.
        internal List<string[]> WorkspaceRows() {
            List<string[]> rows;
            lock(mutex)rows=Query("SELECT kind,payload FROM records");
            if(rows.Count<512){
                foreach(var row in rows)row[1]=LocalProtection.Decrypt(row[1]);
            }else{
                var options=new System.Threading.Tasks.ParallelOptions{MaxDegreeOfParallelism=4};
                try{System.Threading.Tasks.Parallel.ForEach(rows,options,row=>{row[1]=LocalProtection.Decrypt(row[1]);});}
                catch(AggregateException error){
                    var problem=error.Flatten().InnerExceptions.OfType<IOException>().FirstOrDefault();
                    if(problem!=null)throw new IOException(problem.Message,error);
                    throw;
                }
            }
            return rows;
        }
        internal object Asset(string id) {
            lock(mutex){
                var rows=Query("SELECT payload,content FROM records WHERE kind='attachment' AND id=?",Id(id));
                if(rows.Count==0)return null;
                var value=DecodeRecord(rows[0][0]);
                if(rows[0][1]!=null)value["content"]=LocalProtection.Decrypt(rows[0][1]);
                return value;
            }
        }
        internal static bool ValidAttachment(string content){
            int n=content.Length;
            if(n==0||n%4!=0||n>((FileLimit+2)/3)*4)return false;
            int padding=content.EndsWith("==",StringComparison.Ordinal)?2:content.EndsWith("=",StringComparison.Ordinal)?1:0;
            if(n/4*3-padding>FileLimit)return false;
            for(int i=0;i<n-padding;i++){
                char c=content[i];
                if(!(c>='A'&&c<='Z'||c>='a'&&c<='z'||c>='0'&&c<='9'||c=='+'||c=='/'))return false;
            }
            return true;
        }
        private static string Minute(DateTime at){
            return at.ToString("yyyy-MM-dd'T'HH:mm",System.Globalization.CultureInfo.InvariantCulture);
        }
        private static bool DateTimeAt(string at,out DateTime parsed){
            return DateTime.TryParseExact(at,"yyyy-MM-dd'T'HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out parsed);
        }
        private static bool Open(Dictionary<string,object> task){
            return Number(task,"completed")==0&&Number(task,"deleted")==0&&Number(task,"skipped")==0;
        }
        private const string UtcPattern="yyyy-MM-dd'T'HH:mm:ss.fff'Z'";
        private static string UtcAlarm(DateTime at){
            return at.ToUniversalTime().ToString(UtcPattern,System.Globalization.CultureInfo.InvariantCulture);
        }
        private void AddAlarm(string id,string at,Dictionary<string,object> task){
            DateTime parsed;
            if(!DateTimeAt(at,out parsed))return;
            var absolute=CalendarTimes.Alarm(task,at);
            if(absolute.HasValue)at=UtcAlarm(absolute.Value.UtcDateTime);
            Execute("INSERT OR REPLACE INTO alarms(taskId,at,snoozed) VALUES(?,?,0)",id,at);
        }
        private void IndexAlarms(string id,Dictionary<string,object> task){
            bool open=Open(task);
            Execute(open?"DELETE FROM alarms WHERE taskId=? AND snoozed=0":"DELETE FROM alarms WHERE taskId=?",id);
            if(!open){
                // Acknowledge the request in the same transaction as completion and recurrence.
                Execute("DELETE FROM reminder_completions WHERE taskId=?",id);
                return;
            }
            AddAlarm(id,Read(task,"reminder"),task);
            object values;
            if(task.TryGetValue("extraReminders",out values)){
                var extra=values as IList;
                if(extra!=null)for(int i=0;i<Math.Min(extra.Count,4);i++)AddAlarm(id,extra[i] as string??"",task);
            }
            Execute("DELETE FROM alarms WHERE taskId=? AND snoozed=1 AND NOT EXISTS(SELECT 1 FROM alarms a WHERE a.taskId=alarms.taskId AND a.snoozed=0 AND a.at=alarms.origin)",id);
        }
        internal bool CurrentReminder(Reminder alert){
            lock(mutex){
                var rows=Query("SELECT r.payload,s.payload FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN records s ON s.kind='settings' AND s.id='preferences' WHERE a.taskId=? AND a.at=? AND a.snoozed=0",Id(alert.Id),alert.Origin);
                if(rows.Count==0)return false;
                var task=DecodeRecord(rows[0][0]);
                bool hidden=rows[0][1]!=null&&Flag(DecodeRecord(rows[0][1]),"reminderPrivacy");
                return Open(task)&&Number(task,"created")==alert.Created&&hidden==alert.Hidden&&(hidden||Read(task,"title")==alert.Title);
            }
        }
        internal void Snooze(Reminder alert){
            lock(mutex){
                if(!CurrentReminder(alert))return;
                Execute("INSERT OR IGNORE INTO alarms(taskId,at,snoozed,origin) VALUES(?,?,1,?)",alert.Id,Minute(DateTime.Now.AddMinutes(10)),alert.Origin);
            }
        }
        internal bool QueueCompletion(Reminder alert){
            lock(mutex){
                if(!CurrentReminder(alert))return false;
                // A new occurrence can replace a failed request without losing its queue position.
                Execute("INSERT OR REPLACE INTO reminder_completions(sequence,taskId,origin,title,hidden,created) VALUES((SELECT sequence FROM reminder_completions WHERE taskId=?),?,?,?,?,?)",
                    alert.Id,alert.Id,alert.Origin,LocalProtection.Encrypt(alert.Title),alert.Hidden?"1":"0",alert.Created.ToString("0",System.Globalization.CultureInfo.InvariantCulture));
                return true;
            }
        }
        internal string PendingCompletion(){
            lock(mutex){
                while(true){
                    var rows=Query("SELECT taskId,origin,title,hidden,created FROM reminder_completions ORDER BY sequence LIMIT 1");
                    if(rows.Count==0)return null;
                    var row=rows[0];
                    var alert=new Reminder{Id=row[0],Origin=row[1],Title=LocalProtection.Decrypt(row[2]),Hidden=row[3]=="1",Created=Double.Parse(row[4],System.Globalization.CultureInfo.InvariantCulture)};
                    if(CurrentReminder(alert))return alert.Id;
                    Execute("DELETE FROM reminder_completions WHERE taskId=?",alert.Id);
                }
            }
        }
        internal string FontPreference(){
            lock(mutex){
                var rows=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                return rows.Count>0?Read(DecodeRecord(rows[0][0]),"fontFamily"):"";
            }
        }
        private Dictionary<string,object> WidgetPreferences(){
            var settings=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
            return settings.Count>0?DecodeRecord(settings[0][0]):new Dictionary<string,object>();
        }
        private bool WidgetPreferencesChanged(Dictionary<string,object> next){
            var old=WidgetPreferences();
            object a,b;
            old.TryGetValue("filters",out a);
            next.TryGetValue("filters",out b);
            return Read(old,"carry")!=Read(next,"carry")||json.Serialize(a)!=json.Serialize(b);
        }
        private List<WidgetSource> WidgetSources(Dictionary<string,string> lists){
            foreach(var row in Query("SELECT id,payload FROM records WHERE kind='list' ORDER BY id"))
                lists[row[0]]=Read(DecodeRecord(row[1]),"name");
            var preferences=WidgetPreferences();
            var sources=new List<WidgetSource>{new WidgetSource("today","Today",carryPlans:Read(preferences,"carry")!="hide")};
            foreach(var entry in lists)sources.Add(new WidgetSource("list/"+entry.Key,"List · "+entry.Value,entry.Key));
            object raw;
            if(preferences.TryGetValue("filters",out raw)&&raw is IList){
                foreach(object item in (IList)raw){
                    var filter=item as Dictionary<string,object>;
                    if(filter==null)continue;
                    string id=Read(filter,"id"), name=Read(filter,"name"), listId=Read(filter,"listId");
                    if(id==""||name=="")continue;
                    if(listId!=""&&listId!="inbox"&&!lists.ContainsKey(listId))continue;
                    sources.Add(new WidgetSource("filter/"+id,"Filter · "+name,listId,Read(filter,"status"),Flag(filter,"important"),Read(filter,"query"),carryPlans:Read(preferences,"carry")!="hide",minutes:(int)Number(filter,"minutes"),includeUnknown:Flag(filter,"includeUnknown")));
                }
            }
            return sources;
        }
        private static string WidgetState(Dictionary<string,object> task){
            return Number(task,"deleted")!=0||Number(task,"skipped")!=0?"-1":Number(task,"completed")!=0?"1":"0";
        }
        // Re-read the current task and filter inside the write transaction. The page may have
        // been waiting on a sync, a list move, a deadline or a workspace replacement.
        private bool CurrentWidgetTask(string id,Dictionary<string,object> action){
            if(Read(action,"id")!=id)return false;
            var rows=Query("SELECT payload FROM records WHERE kind='task' AND id=?",id);
            if(rows.Count==0)return false;
            var task=DecodeRecord(rows[0][0]);
            if(!Open(task)||Number(task,"created")!=Number(action,"created"))return false;
            var lists=new Dictionary<string,string>();
            var source=WidgetSources(lists).Find(option=>option.Key==Read(action,"source"));
            var now=DateTime.Now;
            string minute=Minute(now);
            return source!=null&&source.Matches(task,lists,minute.Substring(0,10),minute.Substring(11),
                Minute(now.AddDays(7)).Substring(0,10),false,Flag(action,"showOverdue"));
        }
        internal WidgetData WidgetTasks(string sourceKey,bool showOverdue=true,Func<bool> cancelled=null) {
            var lists=new Dictionary<string,string>();
            List<WidgetSource> sources;
            lock(mutex) {
                if(disposed)throw new IOException("The workspace has closed.");
                sources=WidgetSources(lists);
            }
            var source=sources.Find(option=>option.Key==sourceKey);
            var tasks=new List<Reminder>();
            // Use one local minute for all pages, even across midnight.
            var now=DateTime.Now;
            var result=new WidgetData{Sources=sources,Selected=source==null?"":source.Key,Tasks=tasks,RefreshAt=now.Date.AddDays(1)};
            if(source==null)return result;
            const int rowLimit=12;
            string minute=Minute(now),today=minute.Substring(0,10),time=minute.Substring(11);
            string nextWeek=now.AddDays(7).ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
            // Decrypt small pages away from the writer lock. A newer refresh supersedes this one.
            var reader=Json();
            string last="";
            for(;;){
                List<string[]> rows;
                lock(mutex){
                    if(disposed||cancelled!=null&&cancelled())return result;
                    rows=Query(@"SELECT r.id,r.payload,w.state FROM records r LEFT JOIN widget_state w ON w.id=r.id
                        WHERE r.kind='task' AND r.id>? AND (w.state IS NULL OR w.state BETWEEN ? AND ?)
                        ORDER BY r.id LIMIT 64",last,source.IncludesOpen?"0":"1",source.IncludesDone?"1":"0");
                }
                if(rows.Count==0)break;
                var uncached=new List<string[]>();
                foreach(var row in rows){
                    last=row[0];
                    var task=Object(reader.DeserializeObject(LocalProtection.Decrypt(row[1])));
                    string state=row[2]??WidgetState(task);
                    if(row[2]==null)uncached.Add(new[]{last,state});
                    if(state=="-1")continue;
                    bool done=state=="1";
                    if(!source.Matches(task,lists,today,time,nextWeek,done,showOverdue))continue;
                    var item=new Reminder{Id=Read(task,"id"),Title=Read(task,"title"),Completed=done,Priority=Flag(task,"priority"),
                        Due=Read(task,"due"),DueTime=Read(task,"dueTime"),Created=Number(task,"created"),Picked=source.Key=="today"&&Read(task,"dailySelection")==today};
                    var index=tasks.FindIndex(existing=>CompareWidgetTasks(item,existing)<0);
                    if(index<0&&tasks.Count<rowLimit)tasks.Add(item);
                    else if(index>=0)tasks.Insert(index,item);
                    if(tasks.Count>rowLimit)tasks.RemoveAt(rowLimit);
                }
                // A write during decryption installs the newer state first. Never replace it.
                if(uncached.Count>0)lock(mutex){
                    if(disposed||cancelled!=null&&cancelled())return result;
                    using(var insert=new Statement(this,"INSERT OR IGNORE INTO widget_state VALUES(?,?)"))
                        foreach(var entry in uncached)insert.Run(entry);
                }
            }
            // A visible deadline becomes overdue at the start of the following minute.
            if(source.Key=="today"&&!showOverdue)foreach(var task in tasks){
                DateTime due;
                if(task.Due==today&&DateTimeAt(today+"T"+task.DueTime,out due)&&due.AddMinutes(1)<result.RefreshAt)
                    result.RefreshAt=due.AddMinutes(1);
            }
            return result;
        }
        private static int CompareWidgetTasks(Reminder a,Reminder b){
            int result=a.Completed.CompareTo(b.Completed);
            if(result==0)result=b.Picked.CompareTo(a.Picked);
            if(result==0)result=b.Priority.CompareTo(a.Priority);
            if(result==0)result=String.CompareOrdinal(a.Due==""?"z":a.Due,b.Due==""?"z":b.Due);
            return result!=0?result:a.Created.CompareTo(b.Created);
        }
        internal sealed class WidgetData {
            internal List<WidgetSource> Sources;
            internal List<Reminder> Tasks;
            internal string Selected;
            internal DateTime RefreshAt;
        }
        internal long AttachmentSize() {
            lock(mutex) return Int64.Parse(Query("SELECT coalesce(sum(contentSize),0) FROM records WHERE kind='attachment'")[0][0]);
        }
        private const string LocalAlarm="CASE WHEN length(at)=16 THEN at ELSE strftime('%Y-%m-%dT%H:%M',at,'localtime') END";
        internal List<object> MissedReminders() {
            lock(mutex) {
                var reminders=new List<object>();
                foreach(var row in Query("SELECT a.taskId,r.payload,max("+LocalAlarm+") AS latest,count(*) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE "+LocalAlarm+"<? AND d.token IS NULL GROUP BY a.taskId ORDER BY latest DESC,a.taskId LIMIT 50",
                    Minute(DateTime.Now.AddDays(-1)))) {
                    var task=DecodeRecord(row[1]);
                    reminders.Add(new {id=row[0],title=Read(task,"title"),at=row[2],count=Int32.Parse(row[3])});
                }
                return reminders;
            }
        }
        internal void DismissMissed(string taskId){
            lock(mutex)Execute("INSERT OR IGNORE INTO delivered(token) SELECT taskId||'|'||at FROM alarms WHERE taskId=? AND "+LocalAlarm+"<?",Id(taskId),Minute(DateTime.Now.AddDays(-1)));
        }
        internal bool WakeEnabled(){
            lock(mutex)return Query("SELECT 1 FROM local_state WHERE name='reminderWake'").Count!=0;
        }
        internal void SetWakeEnabled(bool enabled){
            lock(mutex)Execute(enabled?"INSERT OR REPLACE INTO local_state(name,value) VALUES('reminderWake','1')":"DELETE FROM local_state WHERE name='reminderWake'");
        }
        internal DateTime? NextAlert(){
            lock(mutex){
                DateTime now=DateTime.Now;
                var prefs=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                var settings=prefs.Count>0?DecodeRecord(prefs[0][0]):new Dictionary<string,object>();
                DateTime? next=null;
                foreach(bool absolute in new[]{false,true}){
                    string kind=absolute?"length(a.at)>16":"length(a.at)=16";
                    var oldest=now.AddDays(-1);
                    var rows=Query("SELECT a.at FROM alarms a LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at>=? AND "+kind+" AND d.token IS NULL ORDER BY a.at LIMIT 1",absolute?UtcAlarm(oldest):Minute(oldest));
                    if(rows.Count==0)continue;
                    DateTime at;
                    if(absolute){
                        if(!DateTime.TryParseExact(rows[0][0],UtcPattern,System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.AssumeUniversal,out at))continue;
                    }else if(!DateTimeAt(rows[0][0],out at))continue;
                    if(at.ToUniversalTime()<now.ToUniversalTime())at=now;
                    DateTime until;
                    if(DateTime.TryParseExact(Read(settings,"vacationUntil"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out until)&&at.Date<=until&&until<DateTime.MaxValue.Date)at=until.AddDays(1);
                    TimeSpan end;
                    if(Quiet(settings,at)&&TimeSpan.TryParse(Read(settings,"quietEnd"),out end)){
                        var resume=at.Date+end;
                        at=resume<=at?resume.AddDays(1):resume;
                    }
                    if(!next.HasValue||at.ToUniversalTime()<next.Value.ToUniversalTime())next=at;
                }
                object raw;
                if(settings.TryGetValue("focus",out raw)&&raw is Dictionary<string,object>){
                    double end=Number(Object(raw),"until");
                    if(end>0&&end<=253402300799000d&&Query("SELECT token FROM delivered WHERE token=?","focus-session/"+end.ToString("0",System.Globalization.CultureInfo.InvariantCulture)).Count==0){
                        var focus=DateTimeOffset.FromUnixTimeMilliseconds((long)end).LocalDateTime;
                        if(focus>now.AddMinutes(-30)&&(!next.HasValue||focus<next.Value))next=focus;
                    }
                }
                return next;
            }
        }
        internal List<Reminder> TakeDue() {
            lock(mutex) {
                DateTime now=DateTime.Now;
                var preferences=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                var settings=preferences.Count>0?DecodeRecord(preferences[0][0]):new Dictionary<string,object>();
                if(Quiet(settings,now))return null;
                var rows=Query("SELECT a.taskId,r.payload,a.at,coalesce(a.origin,a.at) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE ((length(a.at)=16 AND a.at BETWEEN ? AND ?) OR (length(a.at)>16 AND a.at BETWEEN ? AND ?)) AND d.token IS NULL ORDER BY a.at LIMIT 64",
                    Minute(now.AddDays(-1)),Minute(now),UtcAlarm(now.AddDays(-1)),UtcAlarm(now));
                if(rows.Count==0)return null;
                bool hidden=Flag(settings,"reminderPrivacy");
                var due=new List<Reminder>();
                var seen=new HashSet<string>();
                Execute("BEGIN IMMEDIATE");
                try{
                    foreach(var row in rows){
                        if(seen.Add(row[0])){
                            var task=DecodeRecord(row[1]);
                            due.Add(new Reminder{Id=row[0],Origin=row[3],Hidden=hidden,Created=Number(task,"created"),Title=hidden?"Task reminder":Read(task,"title")});
                        }
                        Execute("INSERT OR IGNORE INTO delivered(token) VALUES(?)",row[0]+"|"+row[2]);
                        Execute("DELETE FROM alarms WHERE snoozed=1 AND taskId=? AND at=?",row[0],row[2]);
                    }
                    Execute("DELETE FROM delivered WHERE substr(token,instr(token,'|')+1)<? AND NOT EXISTS(SELECT 1 FROM records WHERE kind='task' AND id=substr(token,1,instr(token,'|')-1))",Minute(now.AddDays(-7)));
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
                return due;
            }
        }
        internal string TakeFocusAlert(){
            lock(mutex){
                var rows=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                if(rows.Count==0)return null;
                object raw;
                var preferences=DecodeRecord(rows[0][0]);
                if(!preferences.TryGetValue("focus",out raw)||!(raw is Dictionary<string,object>))return null;
                var focus=Object(raw);
                double end=Number(focus,"until"), now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if(end<=0||end>now||now-end>1800000)return null;
                string token="focus-session/"+end.ToString("0",System.Globalization.CultureInfo.InvariantCulture);
                if(Query("SELECT token FROM delivered WHERE token=?",token).Count!=0)return null;
                Execute("INSERT OR IGNORE INTO delivered(token) VALUES(?)",token);
                Execute("DELETE FROM delivered WHERE token LIKE 'focus-session/%' AND token<>?",token);
                return Read(focus,"mode")=="break"?"Break complete":"Focus session complete";
            }
        }
        private static bool Quiet(Dictionary<string,object> settings,DateTime date){
            DateTime until;
            if(DateTime.TryParseExact(Read(settings,"vacationUntil"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out until)&&until>=date.Date)return true;
            TimeSpan start,end;
            if(!TimeSpan.TryParseExact(Read(settings,"quietStart"),@"hh\:mm",System.Globalization.CultureInfo.InvariantCulture,out start)||
                !TimeSpan.TryParseExact(Read(settings,"quietEnd"),@"hh\:mm",System.Globalization.CultureInfo.InvariantCulture,out end)||start==end)return false;
            TimeSpan now=date.TimeOfDay;
            return start<end?now>=start&&now<end:now>=start||now<end;
        }
        internal sealed class Reminder {
            internal string Id,Title,Due,DueTime,Origin;
            internal bool Completed,Priority,Picked,Hidden;
            internal double Created;
            public override string ToString(){return Title;}
        }
        private void Execute(string sql,params string[] values) { using(var stmt=new Statement(this,sql))stmt.Run(values); }
        private List<string[]> Query(string sql,params string[] values) {
            using(var stmt=new Statement(this,sql))return stmt.Rows(values);
        }
        private static byte[] Utf8(string text){return Encoding.UTF8.GetBytes(text+"\0");}
        private void Check(int rc){
            if(rc==13)throw new IOException("This device is out of storage. Free space and retry.");
            if(rc!=0)throw new IOException("Local storage could not complete the operation (SQLite "+rc+").");
        }
        private bool disposed;
        public void Dispose(){
            lock(mutex){
                if(disposed)return;
                disposed=true;
                Native.sqlite3_close(db);
            }
        }

        private sealed class Statement : IDisposable {
            private readonly Store owner;private readonly IntPtr statement;
            internal Statement(Store owner,string sql){
                this.owner=owner;IntPtr s;
                lock(owner.mutex){
                    if(owner.disposed)throw new ObjectDisposedException("Workspace");
                    owner.Check(Native.sqlite3_prepare_v2(owner.db,Utf8(sql),-1,out s,IntPtr.Zero));statement=s;
                }
            }
            private void Bind(string[] values){
                Native.sqlite3_reset(statement);
                owner.Check(Native.sqlite3_clear_bindings(statement));
                for(int i=0;i<values.Length;i++){
                    string v=values[i];
                    owner.Check(v==null?Native.sqlite3_bind_null(statement,i+1):
                        Native.sqlite3_bind_text(statement,i+1,Utf8(v),Encoding.UTF8.GetByteCount(v),new IntPtr(-1)));
                }
            }
            internal void Run(params string[] values){
                Bind(values);int rc=Native.sqlite3_step(statement);if(rc!=101)owner.Check(rc);
            }
            internal List<string[]> Rows(string[] values){
                return new List<string[]>(ReadRows(values));
            }
            internal IEnumerable<string[]> ReadRows(string[] values){
                Bind(values);int rc, columns=Native.sqlite3_column_count(statement);
                while((rc=Native.sqlite3_step(statement))==100){
                    var row=new string[columns];
                    for(int i=0;i<columns;i++){
                        if(Native.sqlite3_column_type(statement,i)==5)continue;
                        IntPtr ptr=Native.sqlite3_column_text(statement,i);
                        var bytes=new byte[Native.sqlite3_column_bytes(statement,i)];
                        if(bytes.Length>0)Marshal.Copy(ptr,bytes,0,bytes.Length);
                        row[i]=Encoding.UTF8.GetString(bytes);
                    }
                    yield return row;
                }
                if(rc!=101)owner.Check(rc);
            }
            public void Dispose(){Native.sqlite3_finalize(statement);}
        }
        private static class Native {
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_open_v2(byte[] path,out IntPtr db,int flags,IntPtr vfs);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_close(IntPtr db);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_busy_timeout(IntPtr db,int ms);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_prepare_v2(IntPtr db,byte[] sql,int length,out IntPtr stmt,IntPtr tail);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_step(IntPtr stmt);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_reset(IntPtr stmt);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_clear_bindings(IntPtr stmt);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_bind_null(IntPtr stmt,int i);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_bind_text(IntPtr stmt,int i,byte[] data,int length,IntPtr destructor);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern IntPtr sqlite3_column_text(IntPtr stmt,int i);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_column_bytes(IntPtr stmt,int i);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_column_type(IntPtr stmt,int i);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_column_count(IntPtr stmt);
            [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)] internal static extern int sqlite3_finalize(IntPtr stmt);
        }
    }
}
