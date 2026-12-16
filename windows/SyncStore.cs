using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Kritado {
    internal sealed partial class Store {
        private const string SyncRecordKey=@"\A(?:task|list|journal|book|attachment|settings|template)/[A-Za-z0-9:_-]{1,100}\z";
        private const string SyncBatchFile=@"\Ak[23]-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[1-9][0-9]{0,14}[.]bin\z";
        private const string SyncChunkFile=@"\Afile3-[a-f0-9]{64}[.]bin\z";
        internal string SyncLinkInfo(){
            lock(mutex){
                var rows=Query("SELECT workspace FROM sync_control");
                return rows.Count==0?null:rows[0][0];
            }
        }
        private static void CollectLinks(Dictionary<string,object> row,HashSet<string> ids){
            object values;
            if(row!=null&&row.TryGetValue("attachments",out values)&&values is IList)
                foreach(object raw in (IList)values)if(raw is string)ids.Add((string)raw);
        }
        internal object SyncRead(Dictionary<string,object> request){
            lock(mutex){
                Execute("BEGIN IMMEDIATE");
                try{
                    var workspace=Read(request,"workspace");
                    if(workspace.Length==0||workspace.Length>512)throw new ArgumentException("Invalid cloud workspace.");
                    if(Query("SELECT 1 FROM sync_control").Count==0){
                        if(request.ContainsKey("cleanupAfter"))throw new ArgumentException("Sync connection changed.");
                        Execute("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)",workspace,Guid.NewGuid().ToString("D"));
                    }
                    var c=Query("SELECT workspace,actor,rev,clock,pending FROM sync_control")[0];
                    if(c[0]!=workspace)throw new ArgumentException("This device is linked to another cloud workspace.");
                    if(request.ContainsKey("cleanupAfter")){
                        var page=new {actor=c[1],rev=Int64.Parse(c[2]),clock=Int64.Parse(c[3]),pending=LocalProtection.Decrypt(c[4]),cleanup=ReadOrphans(Read(request,"cleanupAfter"))};
                        Execute("COMMIT");
                        return page;
                    }
                    if(Query("SELECT workspace FROM sync_scope WHERE workspace=?",workspace).Count==0){
                        Execute("INSERT OR IGNORE INTO sync_dirty(k) SELECT kind||'/'||id FROM records");
                        Execute("INSERT INTO sync_scope VALUES(?)",workspace);
                    }
                    var excluded=Query("SELECT payload FROM records WHERE kind='attachment' AND id=(SELECT id FROM sync_excluded LIMIT 1)");
                    string excludedFile=excluded.Count==0?"":Read(DecodeRecord(excluded[0][0]),"name");
                    if(excluded.Count!=0&&String.IsNullOrWhiteSpace(excludedFile))excludedFile="Unnamed attachment";
                    var after=Read(request,"dirtyAfter");
                    if(after!=""&&!Regex.IsMatch(after,SyncRecordKey))throw new ArgumentException("Invalid sync cursor.");
                    var dirty=Query("SELECT k FROM sync_dirty WHERE k>? AND NOT EXISTS(SELECT 1 FROM sync_excluded WHERE substr(k,1,11)='attachment/' AND id=substr(k,12)) ORDER BY k LIMIT 20",after).ConvertAll(row=>row[0]);
                    if(((IList)request["keys"]).Count>20||((IList)request["names"]).Count>200)throw new ArgumentException("Invalid sync page.");
                    var keys=new HashSet<string>(dirty);
                    foreach(string key in (IList)request["keys"])keys.Add(key);
                    var rows=new List<object>();
                    foreach(var key in keys){
                        var parts=key.Split('/');
                        if(parts.Length!=2||!Kinds.Contains(parts[0]))throw new ArgumentException("Invalid sync record.");
                        var data=Query("SELECT payload FROM records WHERE kind=? AND id=?",parts[0],Id(parts[1]));
                        var shadow=Query("SELECT value FROM sync_shadow WHERE k=?",key);
                        var value=data.Count==0?null:DecodeRecord(data[0][0]);
                        var blockedLinks=new List<string>();
                        if(excluded.Count!=0&&value!=null){
                            var links=new HashSet<string>();
                            CollectLinks(value,links);
                            object history;
                            if(parts[0]=="journal"&&value.TryGetValue("history",out history)&&history is IList)
                                foreach(object entry in (IList)history)CollectLinks(entry as Dictionary<string,object>,links);
                            foreach(string id in links)if(Query("SELECT 1 FROM sync_excluded WHERE id=?",id).Count!=0)blockedLinks.Add(id);
                        }
                        rows.Add(new {key=key,value=value,blockedLinks=blockedLinks,shadow=shadow.Count==0?null:LocalProtection.Decrypt(shadow[0][0])});
                    }
                    var seen=new List<string>();
                    foreach(string name in (IList)request["names"]){
                        if(!Regex.IsMatch(name,SyncBatchFile))throw new ArgumentException("Invalid sync batch name.");
                        if(Query("SELECT 1 FROM sync_seen WHERE name=?",name).Count!=0)seen.Add(name);
                    }
                    var result=new {actor=c[1],rev=Int64.Parse(c[2]),clock=Int64.Parse(c[3]),pending=LocalProtection.Decrypt(c[4]),dirty=dirty,rows=rows,seen=seen,excludedFile=excludedFile};
                    Execute("COMMIT");
                    return result;
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        private object ReadOrphans(string after){
            if(after!=""&&!Regex.IsMatch(after,SyncRecordKey))throw new ArgumentException("Invalid sync cursor.");
            // Limit the number of keys visited even when every shadow is still live.
            var page=Query(@"SELECT s.k, CASE WHEN NOT EXISTS(SELECT 1 FROM sync_dirty d WHERE d.k=s.k)
                AND NOT EXISTS(SELECT 1 FROM records r WHERE r.kind=substr(s.k,1,instr(s.k,'/')-1) AND r.id=substr(s.k,instr(s.k,'/')+1))
                THEN s.value END FROM sync_shadow s WHERE s.k>? ORDER BY s.k LIMIT 20",after);
            var rows=new List<object>();
            foreach(var row in page)if(row[1]!=null)rows.Add(new {key=row[0],shadow=LocalProtection.Decrypt(row[1])});
            return new {rows=rows,after=page.Count==20?page[19][0]:null};
        }
        internal void SyncDisconnect(){
            lock(mutex){
                Execute("BEGIN IMMEDIATE");
                try{
                    foreach(string table in new[]{"sync_control","sync_dirty","sync_shadow","sync_seen","sync_chunks","sync_scope","sync_excluded"})Execute("DELETE FROM "+table);
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        internal string SyncChunk(Dictionary<string,object> data){
            string file=Read(data,"name"),direction=Read(data,"direction");
            if(!Regex.IsMatch(file,SyncChunkFile)||(direction!="sent"&&direction!="received"))
                throw new ArgumentException("Invalid sync chunk.");
            lock(mutex){
                string key=direction+file;
                if(!data.ContainsKey("body")){
                    var rows=Query("SELECT body FROM sync_chunks WHERE name=?",key);
                    return rows.Count==0?null:rows[0][0];
                }
                string body=Read(data,"body");
                if(body.Length>750000||direction=="sent"&&body!="sent")throw new ArgumentException("Invalid sync checkpoint.");
                Execute("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)",key,body);
                Execute("DELETE FROM sync_chunks WHERE rowid IN (SELECT rowid FROM sync_chunks WHERE name LIKE 'received%' ORDER BY rowid DESC LIMIT -1 OFFSET 16)");
                return null;
            }
        }
        private void SyncUpdate(Dictionary<string,object> txn){
            var shadows=txn["shadows"] as IList;
            var received=txn.ContainsKey("received")?(IList)txn["received"]:null;
            var pending=txn["pending"] as string;
            var name=txn["seen"] as string;
            var rawClock=txn["clock"];
            if(!(rawClock is int||rawClock is long)||Convert.ToInt64(rawClock)<0||Convert.ToInt64(rawClock)>9007199254740991L||
                shadows==null||shadows.Count>20||received!=null&&received.Count>14||
                pending==null||pending.Length>1700256||name==null||name!=""&&!Regex.IsMatch(name,SyncBatchFile))
                throw new ArgumentException("Invalid sync transaction.");
            if(txn.ContainsKey("blocked")){
                string blocked=Read(txn,"blocked");
                if(!blocked.StartsWith("attachment/",StringComparison.Ordinal)||!Regex.IsMatch(blocked,SyncRecordKey))throw new ArgumentException("Invalid excluded attachment.");
                Execute("INSERT OR IGNORE INTO sync_excluded(id) VALUES(?)",Id(blocked.Substring(11)));
            }
            foreach(var raw in shadows){
                var row=Object(raw);string key=Read(row,"key");var shadow=row["shadow"] as string;
                if(!Regex.IsMatch(key,SyncRecordKey)||shadow==null||shadow.Length>1500000)throw new ArgumentException("Invalid sync metadata.");
                Execute("INSERT OR REPLACE INTO sync_shadow(k,value) VALUES(?,?)",key,LocalProtection.Encrypt(shadow));
                if(!Flag(txn,"keepDirty"))Execute("DELETE FROM sync_dirty WHERE k=?",key);
            }
            if(name!=""){
                Execute("INSERT OR IGNORE INTO sync_seen VALUES(?)",name);
                if(!Flag(txn,"keepSent"))Execute("DELETE FROM sync_chunks WHERE name LIKE 'sent%'");
            }
            if(received!=null)foreach(string part in received){
                if(!Regex.IsMatch(part,SyncChunkFile))throw new ArgumentException("Invalid received chunk.");
                Execute("DELETE FROM sync_chunks WHERE name=?","received"+part);
            }
            Execute("UPDATE sync_control SET rev=rev+1,clock=?,pending=?",Convert.ToString(txn["clock"]),pending==""?null:LocalProtection.Encrypt(pending));
        }
    }
}
