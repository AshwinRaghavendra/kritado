// Run with node scripts/check-windows-workspace.mjs on Windows.
// Uses only an in-memory SQLite database and synthetic records.
using System;
using System.Collections.Generic;
using System.Globalization;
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
        static void Main(){
            using(var store=new Store(":memory:"))TestMultilingualHistory(store);
            using(var store=new Store(":memory:"))TestRemindersAndWidgets(store);
            using(var store=new Store(":memory:"))TestSync(store);
            Console.WriteLine("Native Windows workspace checks passed.");
        }
    }
}
