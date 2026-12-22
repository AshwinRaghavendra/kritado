// Run with node scripts/check-windows-workspace.mjs on Windows.
// Uses only synthetic records and disposable or in-memory SQLite databases.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace Kritado {
    internal static class VerifyNativeWorkspace {
        static void Check(bool result,string message){
            if(!result)throw new Exception(message);
        }
        static Dictionary<string,object> Map(object value){
            var json=Store.Json();
            return Store.Object(json.DeserializeObject(json.Serialize(value)));
        }
        static void TestRemindersAndWidgets(Store store){
            var now=DateTimeOffset.Now;
            string at=now.AddMinutes(-5).ToString("yyyy-MM-dd'T'HH:mm",CultureInfo.InvariantCulture);
            string future=now.AddDays(3).ToString("yyyy-MM-dd'T'HH:mm",CultureInfo.InvariantCulture);
            var alarm=new {local=future,instant=now.AddMinutes(-10).ToUnixTimeMilliseconds()};
            var planned=new {local=future,instant=now.ToUnixTimeMilliseconds()};
            var rows=new List<object>{
                new {kind="list",value=new {id="work",name="Work"}},
                new {kind="settings",value=new {id="preferences",reminderPrivacy=true,filters=new[]{
                    new {id="mine",name="Mine",status="open",listId="work",query="AB-23"}}}},
                new {kind="task",value=new {id="one",title="AB-23",listId="work",reminder=at,extraReminders=new[]{future},calendarAlarms=new[]{alarm}}},
                new {kind="task",value=new {id="two",title="AB-234",listId="work",reminder=future,calendarAlarms=new[]{alarm}}},
                new {kind="task",value=new {id="three",title="Next week",reminder=future,calendarAlarms=new[]{new {local=at,instant=alarm.instant}}}}
            };
            for(int i=0;i<70;i++)rows.Add(new {kind="task",value=new {id="dummy"+i,title="Undated"}});
            rows.Add(new {kind="task",value=new {id="zz",title="Today",planned=future.Substring(0,10),plannedTime=future.Substring(11),calendarStart=planned}});
            store.Commit(Map(new {upsert=rows,drop=new object[0]}));
            Check(store.WidgetTasks("today").Tasks.Any(t=>t.Id=="zz"),"A later page must include the adjusted local plan.");
            Check(store.WidgetTasks("filter/mine").Tasks.Single().Id=="one","Numeric identifiers must match exactly.");
            var due=store.TakeDue();
            Check(due.Count==2&&due.All(t=>t.Title=="Task reminder")&&due.Select(t=>t.Id).OrderBy(s=>s).SequenceEqual(new[]{"one","two"}),"Group unique due tasks and mask titles.");
            Check(store.TakeDue()==null,"Already delivered alerts cannot fire twice.");
            Check(store.NextAlert()>now.LocalDateTime.AddDays(2),"An edited alarm should follow the new local time.");
            store.Commit(Map(new {upsert=new object[0],drop=new[]{new {kind="list",id="work"}}}));
            foreach(string source in new[]{"list/work","filter/mine"}){
                var widget=store.WidgetTasks(source);
                Check(widget.Selected==""&&widget.Tasks.Count==0,"Removed widget sources must stay empty.");
            }
        }
        static void TestReminderActions(){
            var now=DateTime.Now;
            string at=now.AddMinutes(-5).ToString("yyyy-MM-dd'T'HH:mm",CultureInfo.InvariantCulture);
            string future=now.AddDays(2).ToString("yyyy-MM-dd'T'HH:mm",CultureInfo.InvariantCulture);
            var drops=new object[0];
            string file=Path.Combine(Path.GetTempPath(),"kritado-alert-"+Guid.NewGuid().ToString("N")+".sqlite3");
            try{
                using(var store=new Store(file)){
                    var rows=new[]{"a","b","edit"}.Select(id=>new {kind="task",value=new {id,title=id,created=123,repeat="daily",reminder=at}}).ToArray();
                    store.Commit(Map(new {upsert=rows,drop=drops}));
                    var due=store.TakeDue().ToDictionary(item=>item.Id);
                    store.Snooze(due["edit"]);
                    store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="edit",title="Changed",created=123,reminder=at}}},drop=drops}));
                    Check(!store.QueueCompletion(due["edit"])&&store.NextAlert()<now.AddHours(1),"Withdraw an old title and preserve a valid snooze.");
                    store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="edit",title="edit",created=123,reminder=future}}},drop=drops}));
                    store.Snooze(due["edit"]);
                    Check(!store.CurrentReminder(due["edit"])&&store.NextAlert()>now.AddDays(1),"Moving a reminder must expire its snooze and reject stale actions.");
                    store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="edit",title="edit",created=123,reminder=""}}},drop=drops}));
                    Check(store.NextAlert()==null,"Clearing a schedule must remove its pending reminders.");
                    Check(store.QueueCompletion(due["b"])&&store.QueueCompletion(due["a"]),"Queue two completions before the interface is ready.");
                }
                using(var store=new Store(file)){
                    Check(store.PendingCompletion()=="b","Keep activation order across restart.");
                    bool failed=false;
                    try{
                        store.Commit(Map(new {upsert=new object[]{
                            new {kind="task",fromReminder=true,value=new {id="b",completed=1}},
                            new {kind="task",value=new {id=""}}},drop=drops}));
                    }catch(ArgumentException){failed=true;}
                    Check(failed&&store.PendingCompletion()=="b","Failed recurring completion must remain retryable.");
                    var moved=now.AddMinutes(-2).ToString("yyyy-MM-dd'T'HH:mm",CultureInfo.InvariantCulture);
                    store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="b",title="Moved",created=123,repeat="daily",reminder=moved}}},drop=drops}));
                    Check(store.QueueCompletion(store.TakeDue().Single())&&store.PendingCompletion()=="b",
                        "Refresh a failed completion for a moved reminder without losing the new action or its place in line.");
                    foreach(string id in new[]{"b","a"}){
                        Check(store.PendingCompletion()==id,"Advance only after a successful commit.");
                        store.Commit(Map(new {upsert=new object[]{
                            new {kind="task",fromReminder=true,value=new {id,completed=1,nextId=id+"-next"}},
                            new {kind="task",value=new {id=id+"-next",reminder=future}}},drop=drops}));
                    }
                    Check(store.PendingCompletion()==null&&store.TakeDue()==null,"Do not replay completed occurrences.");
                    store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="private",title="Visible",reminder=at}}},drop=drops}));
                    var alert=store.TakeDue().Single();
                    Check(store.QueueCompletion(alert)&&store.PendingCompletion()==alert.Id,"Read a pending reminder before a sync change.");
                    store.Commit(Map(new {upsert=new[]{new {kind="settings",value=new {id="preferences",reminderPrivacy=true}}},drop=drops}));
                    Check(!store.CurrentReminder(alert)&&!store.QueueCompletion(alert),"Withdraw an alert after a privacy change.");
                    bool rejected=false;
                    try{store.Commit(Map(new {upsert=new[]{new {kind="task",fromReminder=true,value=new {id=alert.Id,completed=1}}},drop=drops}));}
                    catch(ArgumentException){rejected=true;}
                    Check(rejected&&store.PendingCompletion()==null,"Reject a stale completion even if the queue was read before the change.");
                }
            }finally{File.Delete(file);}
        }
        static void TestWidgetActions(Store store){
            var task=new {id="a",title="Original",listId="work",created=42};
            var filters=new[]{new {id="closed",name="Completed",status="done"}};
            var initial=Map(new {upsert=new object[]{
                new {kind="list",value=new {id="work",name="Work"}},
                new {kind="settings",value=new {id="preferences",filters}},
                new {kind="task",value=task}
            },drop=new object[0]});
            store.Commit(initial);
            var change=store.Commit(Map(new {upsert=new[]{new {kind="settings",value=new {id="preferences",filters,fontFamily="serif"}}},drop=new object[0]}));
            Check(!change.WidgetChanged,"A font change must not rescan task history.");
            var widget=store.WidgetTasks("list/work");
            var row=widget.Tasks.Single();
            var action=new {id=row.Id,created=row.Created,source=widget.Selected,generation=1,showOverdue=true};
            var complete=Map(new {upsert=new object[]{
                new {kind="task",value=new {id="a",title="Original",listId="work",created=42,completed=43},fromWidget=action},
                new {kind="task",value=new {id="next",title="Next occurrence"}}
            },drop=new object[0]});
            int generation=1;
            Func<bool> apply=()=>{
                try{store.Commit(complete,currentWidget:a=>Store.Number(a,"generation")==generation);return true;}
                catch(ArgumentException){return false;}
            };
            store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="a",title="Moved",listId="",created=42}}},drop=new object[0]}));
            Check(!apply()&&store.Load(false).Count==3,"A moved task cannot be completed from its old list.");
            initial["replace"]=true;
            store.Commit(initial);
            generation++;
            Check(!apply()&&store.Load(false).Count==3&&store.WidgetTasks("list/work").Tasks.Single().Id=="a",
                "A replacement invalidates old controls even when IDs and creation times match. Roll back the successor and index.");
            Store.Object(((object[])complete["upsert"])[0])["fromWidget"]=Map(new {id=row.Id,created=row.Created,source=widget.Selected,generation,showOverdue=true});
            Check(apply()&&store.WidgetTasks("list/work").Tasks.Count==0&&store.WidgetTasks("filter/closed").Tasks.Single().Id=="a",
                "A current widget action updates open and completed views together.");
        }
        static void TestQueuedReminderRead(){
            using(var store=new Store(":memory:"))
            using(var resume=new System.Threading.ManualResetEventSlim()){
                var read=System.Threading.Tasks.Task.Run(()=>{
                    resume.Wait();
                    try{store.NextAlert();return false;}
                    catch(ObjectDisposedException){return true;}
                });
                store.Dispose();
                store.Dispose();
                resume.Set();
                Check(read.GetAwaiter().GetResult(),"A queued read cannot prepare a statement after Quit.");
            }
        }
        static void TestSyncRevision(Store store){
            var request=Map(new {workspace="offline",keys=new string[0],names=new string[0]});
            var before=Map(store.SyncRead(request));
            var save=Map(new {upsert=new[]{new {kind="task",value=new {id="a"}},new {kind="task",value=new {id="b"}}},
                drop=new object[0],syncTxn=new {workspace="offline",rev=before["rev"],clock=1,seen="",pending="",shadows=new object[0]}});
            var committed=store.Commit(save);
            Check(committed.SyncRevision==Convert.ToInt64(Map(store.SyncRead(request))["rev"])&&
                committed.SyncRevision>Convert.ToInt64(before["rev"])+1,"Return the revision advanced by both task triggers and sync metadata.");
            Store.Object(save["syncTxn"])["rev"]=committed.SyncRevision;
            store.Commit(Map(new {upsert=new object[0],drop=new[]{new {kind="task",id="a"}}}));
            bool stale=false;
            try{store.Commit(save);}catch(ArgumentException){stale=true;}
            Check(stale&&store.Load(false).Count==1,"An intervening edit must still invalidate the confirmed revision.");
        }
        static void TestSync(Store store){
            Check(store.SyncLinkInfo()==null,"Inspecting the link must not create it.");
            var request=Map(new {workspace="offline",keys=new[]{"journal/page"},names=new string[0]});
            store.Commit(Map(new {upsert=new object[]{
                new {kind="journal",value=new {id="page",title="Page",history=new[]{new {attachments=new[]{"image"}}}}},
                new {kind="attachment",value=new {id="image",name="image.png",content="AA=="}}
            },drop=new object[0]}));
            var state=Map(store.SyncRead(request));
            Check(store.SyncLinkInfo()=="offline","Expected the bound workspace.");
            var shadows=new[]{new {key="journal/page",shadow="base"}};
            store.Commit(Map(new {upsert=new object[0],drop=new object[0],syncTxn=new {
                workspace="offline",rev=state["rev"],clock=0,seen="",pending="",shadows,keepDirty=true,blocked="attachment/image"}}));
            state=Map(store.SyncRead(request));
            Check(((object[])state["dirty"]).Single().Equals("journal/page"),"Relinking must keep the journal dirty.");
            var page=Store.Object(((object[])state["rows"]).Single());
            Check(((object[])page["blockedLinks"]).Single().Equals("image")&&page["shadow"].Equals("base"),"Check historical attachments and staged comparison base.");
            store.Commit(Map(new {upsert=new object[0],drop=new object[0],syncTxn=new {
                workspace="offline",rev=state["rev"],clock=1,seen="",pending="",shadows}}));
            state=Map(store.SyncRead(request));
            Check(((object[])state["dirty"]).Length==0,"Normal sync clears the dirty flag.");
            var deleted=Enumerable.Range(0,20).Select(i=>new {key="task/"+i.ToString("D2"),shadow="old"}).ToArray();
            store.Commit(Map(new {upsert=new object[0],drop=new object[0],syncTxn=new {
                workspace="offline",rev=state["rev"],clock=2,seen="",pending="",shadows=deleted}}));
            store.Commit(Map(new {upsert=new[]{new {kind="task",value=new {id="00",title="Pending"}}},drop=new object[0]}));
            store.Commit(Map(new {upsert=new object[0],drop=new[]{new {kind="task",id="00"}}}));
            request["cleanupAfter"]="";
            var scan=Map(store.SyncRead(request));
            var first=Store.Object(scan["cleanup"]);
            Check(((object[])first["rows"]).Length==18&&first["after"].Equals("task/18"),"Skip live records and queued deletions in the bounded scan.");
            request["cleanupAfter"]=first["after"];
            var last=Store.Object(Map(store.SyncRead(request))["cleanup"]);
            Check(((object[])last["rows"]).Length==1&&last["after"]==null,"Resume after the cursor.");
            bool stale=false;
            try{
                store.Commit(Map(new {upsert=new object[0],drop=new object[0],syncTxn=new {
                    workspace="offline",rev=scan["rev"],clock=2,seen="",pending="",shadows=deleted,cleanupActor="stale"}}));
            }catch(ArgumentException){stale=true;}
            Check(stale,"A cleanup cannot cross a relink.");
            store.SyncDisconnect();
            bool unlinked=false;
            try{store.SyncRead(request);}catch(ArgumentException){unlinked=true;}
            Check(unlinked&&store.SyncLinkInfo()==null&&store.Load(false).Count==2,"The scan cannot relink a disconnected workspace.");
        }
        static void TestMultilingualHistory(Store store){
            var notes=new string('\u0915',40000);
            var earlier=new string('\u0916',40000);
            var task=new {id="read",title="Read",notes,history=new[]{new {notes=earlier,notesComplete=true}}};
            store.Commit(Map(new {upsert=new[]{new {kind="task",value=task}},drop=new object[0]}));
            var saved=Store.Object(Map(store.Load(true).Single())["value"]);
            var revision=Store.Object(((object[])saved["history"]).Single());
            Check(notes.Equals(saved["notes"])&&earlier.Equals(revision["notes"]),"Multilingual task and revision must round-trip.");
        }
        static void TestAttachmentParts(Store store){
            string token=Guid.NewGuid().ToString("D");
            var bytes=new byte[Store.FileLimit+241];
            new Random(24).NextBytes(bytes);
            using(var input=new MemoryStream(bytes))store.StageStream(token,input);
            bool collision=false;
            try{using(var another=new MemoryStream(new byte[]{7}))store.StageStream(token,another);}
            catch(IOException){collision=true;}
            Check(collision,"A second share cannot take another staging token.");
            var part=Convert.FromBase64String(store.FilePart(token,1,true));
            Check(part.SequenceEqual(bytes.Skip(Store.PartBytes).Take(Store.PartBytes)),"The staged piece must match the input.");
            var row=new {kind="attachment",value=new {id="saved",name="data.pdf",mime="application/pdf",draftFile=token,byteLength=bytes.Length}};
            store.Commit(Map(new {replace=true,upsert=new[]{row},drop=new object[0]}));
            store.ReleaseStagedFile(token);
            store.RemoveDraftFile(token);
            var descriptor=Store.Object(Map(store.Load(true).Single())["value"]);
            Check(!descriptor.ContainsKey("content")&&!descriptor.ContainsKey("draftFile")&&(int)descriptor["byteLength"]==bytes.Length,
                "Loading records should leave large originals in native storage.");
            Check(store.AttachmentSize()==(bytes.Length+2)/3*4,"Legacy backup budgeting must count the full original.");
            using(var file=store.OpenAttachment("saved"))
            using(var copy=new MemoryStream()){
                file.CopyTo(copy);
                Check(bytes.SequenceEqual(copy.ToArray()),"Export must reproduce every byte.");
                file.Position=Store.PartBytes-1;
                var check=new byte[3];
                Check(file.Read(check,0,3)==3&&check.SequenceEqual(bytes.Skip(Store.PartBytes-1).Take(3)),"A PDF read can straddle parts.");
            }
            string pending=Guid.NewGuid().ToString("D");
            store.StagePart(pending,0,"AQI=");
            bool refused=false;
            try{store.StagePart(pending,1,"AQI=");}catch(IOException){refused=true;}
            Check(refused,"A short final piece cannot be extended.");
            refused=false;
            try{
                store.Commit(Map(new {replace=true,upsert=new[]{new {kind="attachment",value=new {id="saved",name="data.pdf",draftFile=pending,byteLength=3}}},drop=new object[0]}));
            }catch(ArgumentException){refused=true;}
            Check(refused&&store.FilePart("saved",1,false)==Convert.ToBase64String(part),"A short replacement cannot erase the existing file.");
            store.Commit(Map(new {upsert=new object[0],drop=new[]{new {kind="attachment",id="saved"}}}));
            refused=false;
            try{store.FilePart("saved",0,false);}catch(IOException){refused=true;}
            Check(refused,"Removed content must be unavailable.");
            store.ReleaseStagedFile(pending);
            refused=false;
            try{store.FilePart(pending,0,true);}catch(IOException){refused=true;}
            Check(refused,"Releasing an unpublished share must remove its unowned parts.");
            string name="file3-"+new string('1',64)+".bin";
            string source="K4."+Convert.ToBase64String(part);
            var wire=DriveFileBody.Upload(source,name);
            Check(wire.Length==part.Length+3&&DriveFileBody.Download(wire)==source,"Encrypted parts must travel as binary.");
            Check(DriveFileBody.Download(DriveFileBody.Upload("AA==",name))=="AA==","Old envelopes must still round-trip.");
        }
        static void TestBookWidgets(Store store){
            const string id="j:chapter";
            var entry=Map(new {id,title="Reading notes",day="2026-12-17",tags=new[]{"reading"}});
            Action save=()=>store.Commit(Map(new {upsert=new[]{new {kind="journal",value=entry}},drop=new object[0]}));
            save();
            store.PinJournal(id);
            Check(store.PinnedJournals().Count==1&&store.TagRows("reading",false).Count==1,"Journal widgets missed a personal entry.");
            entry["bookOnly"]=true;
            save();
            Check(store.PinnedJournals().Count==0&&store.TagRows("reading",false).Count==0,"Book-only entries must disappear from both widgets.");
            bool refused=false;
            try{store.PinJournal(id);}catch(ArgumentException){refused=true;}
            Check(refused,"A stale shortcut cannot pin a book-only entry.");
            entry.Remove("bookOnly");
            save();
            Check(store.PinnedJournals().Count==0&&store.TagRows("reading",false).Count==1,"Showing an entry in Journal must not silently repin it.");
        }
        static void TestRecovery(Store store){
            string token=Guid.NewGuid().ToString("D");
            // Leave room for the full timestamp and digest under long Windows temp roots.
            string profile=Path.Combine(Path.GetTempPath(),Path.GetRandomFileName());
            string folder=Path.Combine(profile,"recovery");
            try{
                string legacy=(string)RecoveryPoints.Run(store,profile,Map(new {action="save",text="legacy"}));
                var bytes=System.Text.Encoding.UTF8.GetBytes("{\"v\":3,\"body\":\""+new string('a',Store.PartBytes)+"\"}");
                using(var src=new MemoryStream(bytes)){
                    Check(FileInput.IsStreamBackup(src),"Detect readable streamed backups.");
                    FileInput.Stage(store,src,token,"stored.json","application/x-kritado-backup");
                }
                var save=Map(new {action="save",assetId=token});
                string point=(string)RecoveryPoints.Run(store,profile,save);
                Check(RecoveryPoints.Run(store,profile,save).Equals(point),"Duplicate capture should reuse the verified point.");
                store.RemoveDraftFile(token);
                var request=Map(new {action="read",id=point});
                var restored=Map(RecoveryPoints.Run(store,profile,request));
                using(var staged=store.OpenAttachment((string)restored["id"],true))
                using(var copy=new MemoryStream()){
                    staged.CopyTo(copy);Check(copy.ToArray().SequenceEqual(bytes),"Streamed recovery lost data.");
                }
                bool refused=false;
                File.AppendAllText(Path.Combine(folder,point+".point"),"X");
                try{RecoveryPoints.Run(store,profile,request);}catch(IOException){refused=true;}
                Check(refused,"Modified recovery points must fail verification.");
                Check(RecoveryPoints.Run(store,profile,Map(new {action="read",id=legacy})).Equals("legacy"),"Read older recovery points.");
            }finally{
                if(Directory.Exists(folder)){
                    foreach(var file in Directory.GetFiles(folder,"*.point"))File.Delete(file);
                    Directory.Delete(folder);
                }
                if(Directory.Exists(profile))Directory.Delete(profile);
            }
        }
        static void TestAssistantState(Store store){
            var id=Guid.NewGuid().ToString("D");
            var settings=Store.Json().Serialize(new {enabled=true,connections=new[]{new{id=id,label="Local test"}}});
            store.ConfigureAssistants(settings,new[]{id});
            store.BindAssistant(id,"fixture");
            var commit=Map(new{upsert=new[]{new {kind="task",value=new{id="one",title="Private"}}},drop=new object[0],assistantState="updated"});
            bool refused=false;
            try{store.Commit(commit,()=>{throw new ArgumentException("Expired");});}
            catch(ArgumentException){refused=true;}
            Check(refused&&store.Load(true).Count==0&&store.AssistantState()==settings,"An expired grant must roll back both records and receipt.");
            store.Commit(commit);
            Check(store.Load(true).Count==1&&store.AssistantState()=="updated","Record and receipt must commit together.");
            store.ConfigureAssistants("{}",new string[0]);
            Check(store.AssistantState(id)==null,"Removed connections must forget their bindings.");
            store.ConfigureAssistants(settings,new[]{id});
            store.BindAssistant(id,"fixture");
            commit["replace"]=true;
            store.Commit(commit);
            Check(store.AssistantState()==null&&store.AssistantState(id)==null,"A restored workspace cannot inherit assistant permissions.");
        }
        static void Main(){
            TestQueuedReminderRead();
            using(var store=new Store(":memory:"))TestWidgetActions(store);
            using(var store=new Store(":memory:"))TestSyncRevision(store);
            using(var store=new Store(":memory:"))TestAssistantState(store);
            using(var store=new Store(":memory:"))TestBookWidgets(store);
            using(var store=new Store(":memory:"))TestRecovery(store);
            using(var store=new Store(":memory:"))TestAttachmentParts(store);
            using(var store=new Store(":memory:"))TestMultilingualHistory(store);
            using(var store=new Store(":memory:"))TestRemindersAndWidgets(store);
            TestReminderActions();
            using(var store=new Store(":memory:"))TestSync(store);
            Console.WriteLine("Native Windows workspace checks passed.");
        }
    }
}
