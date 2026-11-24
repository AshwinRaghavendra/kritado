using System;
using System.Collections;
using System.Collections.Generic;

namespace Kritado {
    internal sealed partial class Store {
        internal object SyncRead(Dictionary<string,object> request){
            lock(mutex){
                Execute("BEGIN IMMEDIATE");
                try{
                    var workspace=Read(request,"workspace");
                    if(workspace.Length==0||workspace.Length>512)throw new ArgumentException("Invalid OneDrive workspace.");
                    if(Query("SELECT 1 FROM sync_control").Count==0){
                        Execute("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)",workspace,Guid.NewGuid().ToString("D"));
                    }
                    var c=Query("SELECT workspace,actor,rev,clock,pending FROM sync_control")[0];
                    if(c[0]!=workspace)throw new ArgumentException("This device is linked to another OneDrive workspace.");
                    if(Query("SELECT workspace FROM sync_scope WHERE workspace=?",workspace).Count==0){
                        Execute("INSERT OR IGNORE INTO sync_dirty(k) SELECT kind||'/'||id FROM records");
                        Execute("INSERT INTO sync_scope VALUES(?)",workspace);
                    }
                    var dirty=Query("SELECT k FROM sync_dirty ORDER BY k LIMIT 20").ConvertAll(row=>row[0]);
                    var keys=new HashSet<string>(dirty);
                    foreach(string key in (IList)request["keys"])keys.Add(key);
                    var rows=new List<object>();
                    foreach(var key in keys){
                        var parts=key.Split('/');
                        if(parts.Length!=2||!Kinds.Contains(parts[0]))throw new ArgumentException("Invalid sync record.");
                        var data=Query("SELECT payload FROM records WHERE kind=? AND id=?",parts[0],Id(parts[1]));
                        var shadow=Query("SELECT value FROM sync_shadow WHERE k=?",key);
                        rows.Add(new {key=key,value=data.Count==0?null:DecodeRecord(data[0][0]),shadow=shadow.Count==0?null:LocalProtection.Decrypt(shadow[0][0])});
                    }
                    var seen=new List<string>();
                    foreach(string name in (IList)request["names"])if(Query("SELECT 1 FROM sync_seen WHERE name=?",name).Count!=0)seen.Add(name);
                    Execute("COMMIT");
                    return new {actor=c[1],rev=Int64.Parse(c[2]),clock=Int64.Parse(c[3]),pending=LocalProtection.Decrypt(c[4]),dirty=dirty,rows=rows,seen=seen};
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        internal void SyncDisconnect(){
            lock(mutex){
                Execute("BEGIN IMMEDIATE");
                try{
                    foreach(string table in new[]{"sync_control","sync_dirty","sync_shadow","sync_seen","sync_chunks","sync_scope"})Execute("DELETE FROM "+table);
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }
        }
        internal string SyncChunk(Dictionary<string,object> data){
            string file=Read(data,"name"),direction=Read(data,"direction");
            if(!System.Text.RegularExpressions.Regex.IsMatch(file,"^file3-[a-f0-9]{64}[.]bin$")||(direction!="sent"&&direction!="received"))
                throw new ArgumentException("Invalid sync chunk.");
            lock(mutex){
                string key=direction+file;
                if(!data.ContainsKey("body")){
                    var rows=Query("SELECT body FROM sync_chunks WHERE name=?",key);
                    return rows.Count==0?null:rows[0][0];
                }
                string body=Read(data,"body");
                if(body.Length>750000)throw new ArgumentException("Sync chunk too large.");
                Execute("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)",key,body);
                return null;
            }
        }
        private void SyncUpdate(Dictionary<string,object> txn){
            foreach(var raw in (IList)txn["shadows"]){
                var row=Object(raw);string key=Read(row,"key");
                Execute("INSERT OR REPLACE INTO sync_shadow(k,value) VALUES(?,?)",key,LocalProtection.Encrypt(Read(row,"shadow")));
                Execute("DELETE FROM sync_dirty WHERE k=?",key);
            }
            string name=Read(txn,"seen");
            if(name!=""){Execute("INSERT OR IGNORE INTO sync_seen VALUES(?)",name);Execute("DELETE FROM sync_chunks WHERE name LIKE 'sent%'");}
            if(txn.ContainsKey("received"))foreach(string part in (IList)txn["received"])Execute("DELETE FROM sync_chunks WHERE name=?","received"+part);
            string pending=Read(txn,"pending");
            Execute("UPDATE sync_control SET rev=rev+1,clock=?,pending=?",Convert.ToString(txn["clock"]),pending==""?null:LocalProtection.Encrypt(pending));
        }
    }
}
