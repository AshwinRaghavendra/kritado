using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

namespace Daybook {
    internal sealed class Store : IDisposable {
        internal const int FileLimit = 5 * 1024 * 1024;
        internal const int BackupLimit = 48 * 1024 * 1024;
        internal const int MessageLimit = 72 * 1024 * 1024;
        internal static readonly HashSet<string> Kinds = new HashSet<string>(new[]{"task","list","template","attachment","settings"});
        internal static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = MessageLimit, RecursionLimit = 64 }; }
        private readonly IntPtr db;
        private readonly object mutex = new object();
        private readonly JavaScriptSerializer json = Json();

        internal Store(string file) {
            IntPtr handle;
            int rc = Native.sqlite3_open_v2(Utf8(file),out handle,2|4|0x10000,IntPtr.Zero);
            db=handle;
            if(rc!=0) {
                if(db!=IntPtr.Zero)Native.sqlite3_close(db);
                throw new IOException("Could not open local task storage.");
            }
            Native.sqlite3_busy_timeout(db,5000);
            Query("PRAGMA journal_mode=WAL");
            Execute("PRAGMA synchronous=FULL");
            Execute("CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,content TEXT,reminder TEXT,PRIMARY KEY(kind,id))");
            Execute("CREATE INDEX IF NOT EXISTS pending_reminder ON records(reminder) WHERE reminder IS NOT NULL");
            Execute("CREATE TABLE IF NOT EXISTS delivered(token TEXT PRIMARY KEY NOT NULL)");
            Execute("BEGIN IMMEDIATE");
            try {
                Execute("CREATE TABLE IF NOT EXISTS alarms(taskId TEXT NOT NULL,at TEXT NOT NULL,snoozed INTEGER NOT NULL,PRIMARY KEY(taskId,at))");
                Execute("CREATE INDEX IF NOT EXISTS alarm_time ON alarms(at)");
                if(Query("PRAGMA user_version")[0][0]=="0"){
                    Execute("INSERT OR IGNORE INTO alarms(taskId,at,snoozed) SELECT id,reminder,0 FROM records WHERE reminder IS NOT NULL");
                    Execute("PRAGMA user_version=1");
                }
                Execute("COMMIT");
            }catch{Execute("ROLLBACK");throw;}
        }
        internal static string Read(Dictionary<string,object> d,string key) {
            object value;return d.TryGetValue(key,out value)&&value is string?(string)value:"";
        }
        internal static bool Flag(Dictionary<string,object> d,string key) {
            object value;return d.TryGetValue(key,out value)&&value is bool&&(bool)value;
        }
        private static double Number(Dictionary<string,object> d,string key) {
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
        internal void Commit(Dictionary<string,object> d) {
            var upserts=(IList)d["upsert"];var drops=(IList)d["drop"];
            if(upserts.Count>100000||drops.Count>100000)throw new ArgumentException("Too many records.");
            lock(mutex) {
                Execute("BEGIN IMMEDIATE");
                try {
                    if(Flag(d,"replace")){
                        Execute("DELETE FROM records");Execute("DELETE FROM alarms");Execute("DELETE FROM delivered");
                    }
                    using(var delete = new Statement(this,"DELETE FROM records WHERE kind=? AND id=?")) {
                        foreach(object item in drops) {
                            var row=Object(item);
                            string type=Kind(Read(row,"kind")), key=Id(Read(row,"id"));
                            delete.Run(type,key);
                            if(type=="task")Execute("DELETE FROM alarms WHERE taskId=?",key);
                        }
                    }
                    bool checkedAttachment=false;
                    using(var save = new Statement(this,"INSERT OR REPLACE INTO records(kind,id,payload,content,reminder) VALUES(?,?,?,?,?)")) {
                        foreach(object item in upserts) {
                            var row=Object(item);var val=Object(row["value"]);
                            var kind=Kind(Read(row,"kind"));var id=Id(Read(val,"id"));
                            string content=null,reminder=null;
                            if(kind=="attachment"){
                                checkedAttachment=true;
                                content=Read(val,"content");
                                if(!ValidAttachment(content))throw new ArgumentException("Attachment exceeds 5 MB.");
                                val.Remove("content");
                            }
                            string payload=json.Serialize(val);
                            if(payload.Length>240000)throw new ArgumentException("One record is too long.");
                            string stamp=Read(val,"reminder");DateTime unused;
                            if(kind=="task"&&Number(val,"completed")==0&&Number(val,"deleted")==0&&
                                DateTime.TryParseExact(stamp,"yyyy-MM-dd'T'HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out unused))reminder=stamp;
                            save.Run(kind,id,payload,content,reminder);
                            if(kind=="task")IndexAlarms(id,val);
                        }
                    }
                    if(checkedAttachment&&AttachmentSize()>40*1024*1024)throw new ArgumentException("Workspace attachments exceed the size limit.");
                    Execute("COMMIT");
                } catch { Execute("ROLLBACK");throw; }
            }
        }
        internal List<object> Load(bool withContent) {
            lock(mutex) {
                var items=new List<object>();
                foreach(var row in Query("SELECT kind,payload"+(withContent?",content":"")+" FROM records")){
                    var value=Object(json.DeserializeObject(row[1]));
                    if(withContent&&row[2]!=null)value["content"]=row[2];
                    items.Add(new {kind=row[0],value=value});
                }
                return items;
            }
        }
        internal object Asset(string id) {
            lock(mutex){
                var rows=Query("SELECT payload,content FROM records WHERE kind='attachment' AND id=?",Id(id));
                if(rows.Count==0)return null;
                var value=Object(json.DeserializeObject(rows[0][0]));value["content"]=rows[0][1];return value;
            }
        }
        private static bool ValidAttachment(string content){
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
        private void AddAlarm(string id,string at,bool snooze){
            DateTime parsed;
            if(DateTimeAt(at,out parsed))Execute("INSERT OR IGNORE INTO alarms(taskId,at,snoozed) VALUES(?,?,?)",id,at,snooze?"1":"0");
        }
        private void IndexAlarms(string id,Dictionary<string,object> task){
            bool open=Open(task);
            Execute(open?"DELETE FROM alarms WHERE taskId=? AND snoozed=0":"DELETE FROM alarms WHERE taskId=?",id);
            if(!open)return;
            AddAlarm(id,Read(task,"reminder"),false);
            object values;
            if(task.TryGetValue("extraReminders",out values)){
                var extra=values as IList;
                if(extra!=null)for(int i=0;i<Math.Min(extra.Count,4);i++)AddAlarm(id,extra[i] as string??"",false);
            }
        }
        internal void Snooze(string id){
            lock(mutex){
                var tasks=Query("SELECT payload FROM records WHERE kind='task' AND id=?",Id(id));
                if(tasks.Count>0&&Open(Object(json.DeserializeObject(tasks[0][0]))))AddAlarm(id,Minute(DateTime.Now.AddMinutes(10)),true);
            }
        }
        private List<WidgetSource> WidgetSources(Dictionary<string,string> lists){
            var sources=new List<WidgetSource>{new WidgetSource("today","Today")};
            foreach(var entry in lists)sources.Add(new WidgetSource("list/"+entry.Key,"List · "+entry.Value,entry.Key));
            var settings=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
            object raw;
            if(settings.Count>0&&Object(json.DeserializeObject(settings[0][0])).TryGetValue("filters",out raw)&&raw is IList){
                foreach(object item in (IList)raw){
                    var filter=item as Dictionary<string,object>;
                    if(filter==null)continue;
                    string id=Read(filter,"id"), name=Read(filter,"name"), listId=Read(filter,"listId");
                    if(id==""||name=="")continue;
                    if(listId!="inbox"&&!lists.ContainsKey(listId))listId="";
                    sources.Add(new WidgetSource("filter/"+id,"Filter · "+name,listId,Read(filter,"status"),Flag(filter,"important"),Read(filter,"query")));
                }
            }
            return sources;
        }
        internal WidgetData WidgetTasks(string sourceKey) {
            lock(mutex) {
                var lists=new Dictionary<string,string>();
                foreach(var row in Query("SELECT id,payload FROM records WHERE kind='list' ORDER BY id")){
                    lists[row[0]]=Read(Object(json.DeserializeObject(row[1])),"name");
                }
                var sources=WidgetSources(lists);
                var source=sources.Find(option=>option.Key==sourceKey)??sources[0];
                const int rowLimit=12;
                var tasks=new List<Reminder>();
                string today=DateTime.Now.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
                using(var statement=new Statement(this,"SELECT payload FROM records WHERE kind='task' ORDER BY id")){
                    foreach(var row in statement.ReadRows(new string[0])) {
                        var task=Object(json.DeserializeObject(row[0]));
                        if(Number(task,"deleted")!=0||Number(task,"skipped")!=0)continue;
                        bool done=Number(task,"completed")!=0;
                        if(!source.Matches(task,lists,today,done))continue;
                        var item=new Reminder{Id=Read(task,"id"),Title=Read(task,"title"),Completed=done,Priority=Flag(task,"priority"),
                            Due=Read(task,"due"),Created=Number(task,"created")};
                        var index=tasks.FindIndex(existing=>CompareWidgetTasks(item,existing)<0);
                        if(index<0&&tasks.Count<rowLimit)tasks.Add(item);
                        else if(index>=0)tasks.Insert(index,item);
                        if(tasks.Count>rowLimit)tasks.RemoveAt(rowLimit);
                    }
                }
                return new WidgetData{Sources=sources,Selected=source.Key,Tasks=tasks};
            }
        }
        private static int CompareWidgetTasks(Reminder a,Reminder b){
            int result=a.Completed.CompareTo(b.Completed);
            if(result==0)result=b.Priority.CompareTo(a.Priority);
            if(result==0)result=String.CompareOrdinal(a.Due==""?"z":a.Due,b.Due==""?"z":b.Due);
            return result!=0?result:a.Created.CompareTo(b.Created);
        }
        internal sealed class WidgetData {
            internal List<WidgetSource> Sources;
            internal List<Reminder> Tasks;
            internal string Selected;
        }
        internal int AttachmentSize() {
            lock(mutex) return Int32.Parse(Query("SELECT coalesce(sum(length(content)),0) FROM records WHERE kind='attachment'")[0][0]);
        }
        internal List<object> MissedReminders() {
            lock(mutex) {
                var reminders=new List<object>();
                foreach(var row in Query("SELECT a.taskId,r.payload,max(a.at),count(*) FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at<? AND d.token IS NULL GROUP BY a.taskId ORDER BY max(a.at) DESC,a.taskId LIMIT 50",
                    Minute(DateTime.Now.AddDays(-1)))) {
                    var task=Object(json.DeserializeObject(row[1]));
                    reminders.Add(new {id=row[0],title=Read(task,"title"),at=row[2],count=Int32.Parse(row[3])});
                }
                return reminders;
            }
        }
        internal void DismissMissed(string taskId){
            lock(mutex)Execute("INSERT OR IGNORE INTO delivered(token) SELECT taskId||'|'||at FROM alarms WHERE taskId=? AND at<?",Id(taskId),Minute(DateTime.Now.AddDays(-1)));
        }
        internal Reminder TakeDue() {
            lock(mutex) {
                DateTime now=DateTime.Now;
                var preferences=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                var settings=preferences.Count>0?Object(json.DeserializeObject(preferences[0][0])):new Dictionary<string,object>();
                if(Quiet(settings,now))return null;
                var rows=Query("SELECT a.taskId,r.payload,a.at FROM alarms a JOIN records r ON r.kind='task' AND r.id=a.taskId LEFT JOIN delivered d ON d.token=a.taskId||'|'||a.at WHERE a.at BETWEEN ? AND ? AND d.token IS NULL ORDER BY a.at LIMIT 1",
                    Minute(now.AddDays(-1)),Minute(now));
                if(rows.Count==0)return null;
                var row=rows[0];var task=Object(json.DeserializeObject(row[1]));
                bool hidden=Flag(settings,"reminderPrivacy");
                Execute("INSERT OR IGNORE INTO delivered(token) VALUES(?)",row[0]+"|"+row[2]);
                Execute("DELETE FROM alarms WHERE snoozed=1 AND taskId=? AND at=?",row[0],row[2]);
                Execute("DELETE FROM delivered WHERE substr(token,instr(token,'|')+1)<? AND NOT EXISTS(SELECT 1 FROM records WHERE kind='task' AND id=substr(token,1,instr(token,'|')-1))",Minute(now.AddDays(-7)));
                return new Reminder{Id=row[0],Title=hidden?"Task reminder":Read(task,"title")};
            }
        }
        internal string TakeFocusAlert(){
            lock(mutex){
                var rows=Query("SELECT payload FROM records WHERE kind='settings' AND id='preferences'");
                if(rows.Count==0)return null;
                object raw;
                var preferences=Object(json.DeserializeObject(rows[0][0]));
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
        internal sealed class Reminder { internal string Id,Title,Due; internal bool Completed,Priority; internal double Created; }
        private void Execute(string sql,params string[] values) { using(var stmt=new Statement(this,sql))stmt.Run(values); }
        private List<string[]> Query(string sql,params string[] values) {
            using(var stmt=new Statement(this,sql))return stmt.Rows(values);
        }
        private static byte[] Utf8(string text){return Encoding.UTF8.GetBytes(text+"\0");}
        private void Check(int rc){ if(rc!=0)throw new IOException("Local storage could not complete the operation (SQLite "+rc+")."); }
        public void Dispose(){lock(mutex)Native.sqlite3_close(db);}

        private sealed class Statement : IDisposable {
            private readonly Store owner;private readonly IntPtr statement;
            internal Statement(Store owner,string sql){
                this.owner=owner;IntPtr s;
                owner.Check(Native.sqlite3_prepare_v2(owner.db,Utf8(sql),-1,out s,IntPtr.Zero));statement=s;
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
