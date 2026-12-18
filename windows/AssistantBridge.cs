using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace Kritado {
    // One request at a time. All state transitions run on the UI thread. The
    // companion has no direct access to SQLite or to the renderer.
    internal sealed class AssistantBridge : IDisposable {
        readonly Form owner;
        readonly Store store;
        readonly string profile;
        readonly Action<object> emit;
        readonly Func<bool> busy;
        readonly bool available;
        Dictionary<string,string> grants=new Dictionary<string,string>();
        NamedPipeServerStream listener;
        TaskCompletionSource<object> pending;
        string ticket;
        DateTime deadline;
        bool started,disposed;
        const int RequestLimit=64*1024,ResponseLimit=256*1024;
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        [DllImport("kernel32.dll")]
        static extern bool PeekNamedPipe(SafePipeHandle handle,IntPtr buffer,uint size,
            IntPtr bytesRead,out uint available,IntPtr bytesLeft);

        internal AssistantBridge(Form owner,Store store,string profile,Action<object> emit,Func<bool> busy){
            this.owner=owner;this.store=store;this.profile=profile;this.emit=emit;this.busy=busy;
            try{available=AssistantIdentity.Available(profile);}catch{available=false;}
        }
        internal object Info(){
#if TESTING
            var command=AssistantIdentity.Helper;
#else
            var command=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Microsoft","WindowsApps","kritado.exe");
#endif
            return new{available=available,state=available?store.AssistantState():null,command=available?command:""};
        }
        static Dictionary<string,string> ParseGrants(string state){
            var enabled=new Dictionary<string,string>();
            if(state==null)return enabled;
            if(state.Length>2*1024*1024)throw new ArgumentException("Assistant settings are too large.");
            var data=Store.Object(Store.Json().DeserializeObject(state));
            if(Store.Flag(data,"enabled")){
                foreach(var item in (IList)data["connections"]){
                    var connection=Store.Object(item);
                    var id=Guid.ParseExact(Store.Read(connection,"id"),"D").ToString("D");
                    var label=Store.Read(connection,"label");
                    if(String.IsNullOrWhiteSpace(label)||label.Length>100)throw new ArgumentException("Choose a shorter assistant name.");
                    enabled.Add(id,label);
                }
            }
            return enabled;
        }
        internal void Start(){
            if(!available||started||disposed)return;
            started=true;
            try{
                grants=ParseGrants(store.AssistantState());
                Apply();
            }catch{Stop();}
        }
        internal void Configure(string state){
            if(!available||disposed)throw new ArgumentException("Assistant access is unavailable.");
            var next=ParseGrants(state);
            Stop();
            try {
                Revoke(next);
                store.ConfigureAssistants(state,next.Keys);
                grants=next;
            }finally{Apply();}
        }
        void Revoke(Dictionary<string,string> next){
            File.Delete(AssistantIdentity.Marker(profile));
            foreach(var id in grants.Keys)
                if(!next.ContainsKey(id))File.Delete(AssistantIdentity.KeyPath(profile,id));
        }
        void Apply(){
            if(disposed)return;
            string marker=AssistantIdentity.Marker(profile);
            if(grants.Count==0){File.Delete(marker);return;}
            if(!File.Exists(marker))using(File.Create(marker)){}
            Listen();
        }
        internal void Reset(){
            Stop();
            try{if(available)Revoke(new Dictionary<string,string>());}
            catch(IOException){}catch(UnauthorizedAccessException){}
            grants.Clear();
        }
        void Stop(){
            var pipe=listener;listener=null;
            if(pipe!=null)pipe.Dispose();
            ticket=null;
            if(pending!=null)pending.TrySetResult(Error("disabled"));
            pending=null;
        }
        public void Dispose(){disposed=true;Stop();}

        internal void ValidateCommit(Dictionary<string,object> data){
            // A queued undo or write cannot resurrect a removed connection.
            if(data.ContainsKey("assistantState")){
                var proposed=ParseGrants(Store.Read(data,"assistantState"));
                if(!available||!new HashSet<string>(grants.Keys).SetEquals(proposed.Keys))
                    throw new ArgumentException("Assistant access changed.");
            }
            if(!data.ContainsKey("assistantTicket"))return;
            if(String.IsNullOrEmpty(ticket)||ticket!=Store.Read(data,"assistantTicket")||
                !Waiting(listener)||!AssistantIdentity.Unlocked()||!data.ContainsKey("assistantState")||Store.Flag(data,"replace"))
                throw new ArgumentException("Assistant access expired.");
        }
        internal bool Reply(Dictionary<string,object> data){
            return pending!=null&&ticket==Store.Read(data,"ticket")&&pending.TrySetResult(data["result"]);
        }

        NamedPipeServerStream Open(){
            // A network logon must never be allowed, even with the owner's credentials.
            var acl=new PipeSecurity();
            acl.SetAccessRuleProtection(true,false);
            acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
                PipeAccessRights.FullControl,AccessControlType.Deny));
            using(var owner=WindowsIdentity.GetCurrent())acl.AddAccessRule(new PipeAccessRule(owner.User,
                PipeAccessRights.FullControl,AccessControlType.Allow));
            return new NamedPipeServerStream(AssistantIdentity.PipeName(profile),PipeDirection.InOut,1,
                PipeTransmissionMode.Byte,PipeOptions.Asynchronous,4096,4096,acl);
        }
        async void Listen(){
            while(!disposed&&grants.Count>0){
                NamedPipeServerStream pipe;
                try{pipe=Open();}catch{return;}
                listener=pipe;
                using(pipe){
                    try{
                        await Task.Factory.FromAsync(pipe.BeginWaitForConnection,pipe.EndWaitForConnection,null);
                        if(listener!=pipe)return;
                        deadline=DateTime.UtcNow.AddSeconds(25);
                        var client=AssistantIdentity.VerifiedClient(pipe.SafePipeHandle);
                        if(client.Length>0){
                            var frame=await Read(pipe);
                            if(listener!=pipe)return;
                            var result=await Handle(pipe,client,frame);
                            if(listener!=pipe)return;
                            if(!AssistantIdentity.Unlocked())result=Error("locked");
                            var reply=Utf8.GetBytes(Store.Json().Serialize(result)+"\n");
                            if(reply.Length>ResponseLimit)reply=Utf8.GetBytes("{\"ok\":false,\"error\":\"too_large\"}\n");
                            await Task.WhenAny(pipe.WriteAsync(reply,0,reply.Length),Task.Delay(3000));
                        }
                    }catch(Exception){/* A rejected or disconnected peer must not log user data. */}
                    finally{
                        if(listener==pipe){ticket=null;pending=null;}
                    }
                }
                if(listener!=pipe)return;
                listener=null;
            }
        }
        static async Task<Dictionary<string,object>> Read(NamedPipeServerStream pipe){
            var bytes=new byte[RequestLimit+8192];
            int count=0;
            var timeout=Task.Delay(3000);
            while(count<bytes.Length){
                var read=pipe.ReadAsync(bytes,count,bytes.Length-count);
                if(await Task.WhenAny(read,timeout)!=read)break;
                var n=await read;
                if(n==0)break;
                int end=Array.IndexOf(bytes,(byte)'\n',count,n);
                if(end==count+n-1){
                    var parser=new JavaScriptSerializer{MaxJsonLength=bytes.Length,RecursionLimit=16};
                    return Store.Object(parser.DeserializeObject(Utf8.GetString(bytes,0,end)));
                }
                if(end>=0)break;
                count+=n;
            }
            throw new InvalidDataException();
        }
        static object Error(string code){return new{ok=false,error=code};}

        // After the single request frame the client only waits for its reply.
        // IsConnected alone stays true after a peer leaves until the next I/O.
        bool Waiting(NamedPipeServerStream pipe){
            uint available;
            return pipe!=null&&pipe==listener&&DateTime.UtcNow<deadline&&
                PeekNamedPipe(pipe.SafePipeHandle,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero)&&available==0;
        }
        bool CanPair(NamedPipeServerStream pipe){
            return Waiting(pipe)&&owner.Visible&&owner.WindowState!=FormWindowState.Minimized&&AssistantIdentity.Unlocked();
        }
        async Task<bool> Confirm(NamedPipeServerStream pipe,string label,string client){
            if(!CanPair(pipe))return false;
            // Modeless so closing the app or disconnecting in Settings still
            // works. Never wait on a native message box after the peer exits.
            using(var prompt=new Form{Text="Kritado assistant access",Font=owner.Font,ShowInTaskbar=false,
                StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,
                MaximizeBox=false,MinimizeBox=false,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink}){
                var width=Math.Min(Screen.FromControl(owner).WorkingArea.Width-96,Math.Max(380,owner.Font.Height*26));
                var content=new FlowLayoutPanel{FlowDirection=FlowDirection.TopDown,WrapContents=false,
                    Padding=new Padding(16),AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink};
                content.Controls.Add(new Label{AutoSize=true,UseMnemonic=false,MaximumSize=new System.Drawing.Size(width,0),
                    Text="Connect “"+label+"” to this program?"});
                content.Controls.Add(new TextBox{Width=width,Height=owner.Font.Height*4,
                    ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Text=client,TabStop=false});
                content.Controls.Add(new Label{AutoSize=true,UseMnemonic=false,MaximumSize=new System.Drawing.Size(width,0),
                    Text="Allow only if you started this connection. Any assistant using this program can use the permissions you chose and send data to its provider."});
                var buttons=new FlowLayoutPanel{AutoSize=true,WrapContents=false,Anchor=AnchorStyles.Right};
                var cancel=new Button{AutoSize=true,Text="Cancel"};
                var allow=new Button{AutoSize=true,Text="Allow"};
                buttons.Controls.Add(cancel);
                buttons.Controls.Add(allow);
                content.Controls.Add(buttons);
                prompt.Controls.Add(content);
                prompt.AcceptButton=cancel;
                prompt.CancelButton=cancel;
                var answer=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                cancel.Click+=(s,e)=>answer.TrySetResult(false);
                allow.Click+=(s,e)=>answer.TrySetResult(true);
                prompt.FormClosed+=(s,e)=>answer.TrySetResult(false);
                prompt.Show(owner);
                while(!answer.Task.IsCompleted&&CanPair(pipe))await Task.WhenAny(answer.Task,Task.Delay(150));
                return answer.Task.IsCompleted&&answer.Task.Result&&CanPair(pipe);
            }
        }
        async Task<object> Handle(NamedPipeServerStream pipe,string client,Dictionary<string,object> frame){
            string id=Store.Read(frame,"connectionId"),label;
            if(!grants.TryGetValue(id,out label)||client!=Store.Read(frame,"client"))return Error("denied");
            var request=Store.Object(frame["request"]);
            if(request.Count!=2||Store.Read(request,"tool")==""||!(request["args"] is Dictionary<string,object>))
                return Error("invalid_arguments");
            if(!AssistantIdentity.Unlocked())return Error("locked");
            if(busy())return Error("busy");
            string key=Store.Read(frame,"credential"),binding=store.AssistantState(id);
            if(binding==null){
                if(key!=""||!owner.Visible||owner.WindowState==FormWindowState.Minimized)return Error("pair_in_app");
                var approved=await Confirm(pipe,label,client);
                if(DateTime.UtcNow>=deadline)return Error("timeout");
                if(!approved||!CanPair(pipe)||busy()||
                    client!=AssistantIdentity.VerifiedClient(pipe.SafePipeHandle))return Error("denied");
                var bytes=new byte[32];
                using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
                key=Convert.ToBase64String(bytes);
                var file=AssistantIdentity.KeyPath(profile,id);
                File.WriteAllBytes(file,ProtectedData.Protect(bytes,AssistantIdentity.Digest(id+"\n"+client),DataProtectionScope.CurrentUser));
                try{
                    if(!CanPair(pipe)){File.Delete(file);return Error("denied");}
                    store.BindAssistant(id,Binding(id,client,key));
                }
                catch{File.Delete(file);throw;}
            }else if(key.Length!=44||!Equal(binding,Binding(id,client,key)))return Error("denied");

            if(busy()||listener!=pipe)return Error("busy");
            if(!Waiting(pipe))return Error("timeout");
            var completion=new TaskCompletionSource<object>();
            pending=completion;ticket=Guid.NewGuid().ToString("D");
            emit(new{@event="assistant",ticket=ticket,connectionId=id,request=request});
            while(!completion.Task.IsCompleted&&Waiting(pipe))await Task.WhenAny(completion.Task,Task.Delay(150));
            if(!completion.Task.IsCompleted)return Error("timeout");
            return await completion.Task;
        }
        static string Binding(string id,string client,string key){
            return Convert.ToBase64String(AssistantIdentity.Digest(id+"\n"+client+"\n"+key));
        }
        static bool Equal(string a,string b){
            if(a.Length!=b.Length)return false;
            int different=0;
            for(int i=0;i<a.Length;i++)different|=a[i]^b[i];
            return different==0;
        }
    }
}
