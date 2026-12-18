// Hidden, in-memory TESTING host. Does not open the installed app or its data.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Kritado {
    internal static class VerifyAssistantPipe {
        static Dictionary<string,object> Map(object value){
            return Store.Object(Store.Json().DeserializeObject(Store.Json().Serialize(value)));
        }
        static string Call(string id){
            var info=new ProcessStartInfo(AssistantIdentity.Helper,"projects list --json --connection "+id){
                UseShellExecute=false,RedirectStandardOutput=true,CreateNoWindow=true};
            using(var process=Process.Start(info)){
                if(!process.WaitForExit(10000))throw new Exception("Synthetic helper did not finish.");
                return process.StandardOutput.ReadToEnd().Trim();
            }
        }
        static async Task Exercise(Form form,Store store,string profile){
            var id=Guid.NewGuid().ToString("D");
            int received=0;
            AssistantBridge bridge=null;
            bridge=new AssistantBridge(form,store,profile,message=>{
                var frame=Map(message);
                received++;
                if(Store.Read(frame,"connectionId")!=id||Store.Read(Store.Object(frame["request"]),"tool")!="list_projects")
                    throw new Exception("Unexpected assistant event.");
                bridge.Reply(Map(new{ticket=Store.Read(frame,"ticket"),result=new{ok=true,proof="received"}}));
            },()=>false);
            using(bridge){
                bridge.Start();
                var response=await Task.Run(()=>Call(id));
                if(!response.Contains("disabled"))throw new Exception("Unconfigured helper: "+response);
                bridge.Configure(Store.Json().Serialize(new{enabled=true,connections=new[]{new{id=id,label="Offline test"}}}));
                response=await Task.Run(()=>Call(id));
                if(!response.Contains("pair_in_app")||received!=0)throw new Exception("Unpaired helper: "+response);
                string client=Application.ExecutablePath;
                var bytes=new byte[32];
                using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
                var entropy=AssistantIdentity.Digest(id+"\n"+client);
                var file=AssistantIdentity.KeyPath(profile,id);
                File.WriteAllBytes(file,ProtectedData.Protect(bytes,entropy,DataProtectionScope.CurrentUser));
                store.BindAssistant(id,Convert.ToBase64String(AssistantIdentity.Digest(id+"\n"+client+"\n"+Convert.ToBase64String(bytes))));
                if(AssistantIdentity.Credential(profile,id,client+"-other")!="")throw new Exception("Client binding did not isolate the key.");
                response=await Task.Run(()=>Call(id));
                if(!response.Contains("received")||received!=1)throw new Exception("Bound helper: "+response);
                File.Delete(file);
                response=await Task.Run(()=>Call(id));
                if(!response.Contains("denied")||received!=1)throw new Exception("Missing key: "+response);
                bridge.Configure("{\"enabled\":false,\"connections\":[]}");
                response=await Task.Run(()=>Call(id));
                if(!response.Contains("disabled")||received!=1||store.AssistantState(id)!=null)throw new Exception("Revoked helper: "+response);
            }
        }
        [STAThread]
        static int Main(){
            var profile=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Guid.NewGuid().ToString("N"));
            Environment.SetEnvironmentVariable("KRITADO_TEST_PROFILE",profile);
            Directory.CreateDirectory(profile);
            using(var form=new Form())
            using(var store=new Store(":memory:")){
                var task=Exercise(form,store,profile);
                while(!task.IsCompleted){Application.DoEvents();System.Threading.Thread.Sleep(5);}
                task.GetAwaiter().GetResult();
            }
            Directory.Delete(profile);
            Console.WriteLine("Isolated Windows assistant pipe checks passed.");
            return 0;
        }
    }
}
