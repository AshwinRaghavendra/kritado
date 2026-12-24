using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
[assembly: System.Reflection.AssemblyProduct("Kritado")]
namespace Kritado {
    internal static class Program {
        [STAThread]
        private static void Main(string[] args) {
            string launch="";
            if(args.Length==1)switch(args[0]){
                case "--quick-add":launch="quickAdd";break;
                case "--today":launch="today";break;
                case "--journal":launch="writeJournal";break;
            }
            bool wake=args.Length>0&&args[0]=="--reminders";
            string taskId=args.Length==1?TaskLinks.Parse(args[0]):"";
            if(taskId!="")launch="showTask";
#if !TESTING
            SetCurrentProcessExplicitAppUserModelID("Kritado.Planner");
            // A portable launch should not inherit a debug port or an alternate browser executable/profile.
            Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",null);
            Environment.SetEnvironmentVariable("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",null);
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",null);
#endif
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Kritado");
#if TESTING
            profile=wake&&args.Length==2?Path.GetFullPath(args[1]):Environment.GetEnvironmentVariable("KRITADO_TEST_PROFILE")??(profile+".Test");
#endif
            Directory.CreateDirectory(profile);
            try{
                if(!wake&&IncomingShare.StageActivation(profile))launch="sharedInbox";
                else if(!wake&&args.Length==1&&args[0].Length>3&&char.IsLetter(args[0][0])&&args[0][1]==':'&&args[0][2]=='\\'&&IncomingShare.IsCopy(Path.GetExtension(args[0]))){
                    using(var input=File.OpenRead(args[0]))IncomingShare.StageCopy(profile,input);
                    launch="sharedInbox";
                }
            }catch(Exception error){
                if(!(error is IOException||error is UnauthorizedAccessException||error is ArgumentException))throw;
                MessageBox.Show("Kritado could not open this shared copy. Choose it from Import in the app.","Kritado");return;
            }
            string lockFile=Path.Combine(profile,"session.lock");
            FileStream session;
            try{session=new FileStream(lockFile,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
            catch(IOException){
                if(wake)return;
                if(taskId!=""&&TaskLinks.Send(taskId))return;
                if(Planner.SendLaunch(launch))return;
                MessageBox.Show("Kritado is already running. Open it from the notification area.","Kritado");return;
            }
            using(session){
                try{
                    using(var typography=new AppFonts())
                    using(var form=new Planner(profile,launch,taskId,typography,wake)){
                        if(!wake||form.CanWake)Application.Run(form);
                    }
                }catch(IOException error){MessageBox.Show(error.Message,"Kritado");}
            }
        }
        [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
        private static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    }
    internal sealed class Planner : Form {
        private const string Origin="https://kritado.local/index.html";
        private readonly WebView2 web=new WebView2();
        private readonly NotifyIcon tray=new NotifyIcon();
        private readonly Timer timer=new Timer{Interval=3000};
        private readonly Timer widgetTimer=new Timer();
        private readonly Store store;
        private ChecklistShare checklistShare;
#if TESTING
        private readonly bool presentTestReminders;
        private static readonly uint ShellLaunch=RegisterWindowMessage("Kritado.Planner.Test.Launch");
#else
        private static readonly uint ShellLaunch=RegisterWindowMessage("Kritado.Planner.Launch");
#endif
        internal static bool SendLaunch(string launch){
            return ShellLaunch!=0&&PostMessage(new IntPtr(0xffff),ShellLaunch,new IntPtr(launch=="quickAdd"?1:launch=="today"?2:launch=="writeJournal"?4:launch=="sharedInbox"?5:3),IntPtr.Zero);
        }
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        private static extern uint RegisterWindowMessage(string message);
        [DllImport("user32.dll",SetLastError=true)]
        private static extern bool PostMessage(IntPtr window,uint message,IntPtr wParam,IntPtr lParam);
        private bool ready,exiting,checking,working;
        private readonly AssistantBridge assistants;
        private string latestReminder;
        private bool latestFocus;
        private ReminderWindow reminderWindow;
        private ChecklistWindow checklist;
        private readonly StickyJournalWindows stickyNotes;
        private DateTime widgetAsOf,widgetRefreshAt;
        private readonly string widgetPreference;
        private volatile string widgetSource="today";
        private volatile bool widgetShowOverdue=true;
        private volatile int widgetRevision,widgetGeneration;
        private const int Hotkey=29;

        private readonly ReminderWake scheduledWake;
        internal bool CanWake {get{return store.WakeEnabled();}}
        private bool wakeScheduled, wakeOnly, webStarting;
        private readonly string workspaceProfile;
        private DateTime keepAlertUntil;
        private readonly Queue<object> pendingActivations=new Queue<object>();
        private readonly OneDriveAccount oneDrive;
        private readonly GoogleDrive googleDrive;
        private readonly System.Threading.SemaphoreSlim googleLock=new System.Threading.SemaphoreSlim(1,1);
        private readonly System.Threading.SemaphoreSlim recoveryGate=new System.Threading.SemaphoreSlim(1,1);
        private readonly System.Threading.SemaphoreSlim previewGate=new System.Threading.SemaphoreSlim(2,2);
        private readonly System.Threading.SemaphoreSlim reminderGate=new System.Threading.SemaphoreSlim(1,1);
        private Task reminderRead=Task.FromResult(false);
        private bool signingIn;
        private readonly AppFonts appFonts;
        internal Planner(string profile,string launch,string taskId,AppFonts fonts,bool wake){
#if TESTING
            presentTestReminders=wake||Environment.GetEnvironmentVariable("KRITADO_TEST_REMINDERS")=="1";
#endif
            oneDrive=new OneDriveAccount(profile);
            googleDrive=new GoogleDrive(profile);
            workspaceProfile=profile;wakeOnly=wake;
            scheduledWake=new ReminderWake(profile);
            if(wake){WindowState=FormWindowState.Minimized;ShowInTaskbar=false;}
            if(launch!="")pendingActivations.Enqueue(new{@event=launch,id=taskId});
            appFonts=fonts;
            Text=TaskLinks.WindowCaption;Width=1210;Height=865;MinimumSize=new Size(340,500);StartPosition=FormStartPosition.CenterScreen;
            BackColor=Color.White;
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)??SystemIcons.Application;
            store=new Store(Path.Combine(profile,"kritado.sqlite3"));
            assistants=new AssistantBridge(this,store,profile,Emit,()=>!ready||working||exiting||signingIn);
            stickyNotes=new StickyJournalWindows(appFonts,store,this,id=>{Reveal();Emit(new{@event=id==""?"showJournalTag":"showJournalEntry",id=id});});
            Font=appFonts.For(store.FontPreference());
            widgetPreference=Path.Combine(profile,"widget-source.txt");
            try{
                if(File.Exists(widgetPreference)&&new FileInfo(widgetPreference).Length<=180){
                    var lines=File.ReadAllLines(widgetPreference);
                    widgetSource=lines.Length>0?lines[0]:"missing";
                    widgetShowOverdue=lines.Length<2||lines[1]!="hide-overdue";
                }
            }
            catch(IOException){}
            web.Dock=DockStyle.Fill; web.DefaultBackgroundColor=BackColor;Controls.Add(web);
            tray.Text="Kritado";tray.Icon=Icon;tray.Visible=true;
            var menu=new ContextMenuStrip{Font=Font};
            menu.Items.Add("Open Kritado",null,(s,e)=>Reveal());
            menu.Items.Add("New task",null,(s,e)=>{Reveal();Emit(new{ @event="quickAdd" });});
            menu.Items.Add("Write in journal",null,(s,e)=>{Reveal();Emit(new{ @event="writeJournal" });});
            menu.Items.Add("Task widget",null,(s,e)=>ToggleWidget());
            menu.Items.Add("Quit Kritado",null,(s,e)=>{if(working)return;exiting=true;Close();});
            tray.ContextMenuStrip=menu;
            tray.DoubleClick+=(s,e)=>Reveal();
            tray.BalloonTipClicked+=(s,e)=>{Reveal();if(latestFocus)Emit(new{@event="openFocus"});else if(latestReminder!=null)Emit(new{@event="showTask",id=latestReminder});};
            timer.Tick+=CheckReminders;
            widgetTimer.Tick+=(s,e)=>{widgetTimer.Stop();RefreshWidget();};
            Shown+=(s,e)=>{
                if(wakeOnly){Hide();ShowInTaskbar=true;timer.Start();CheckReminders(this,EventArgs.Empty);return;}
#if !TESTING
                RegisterShellTasks();
                TaskLinks.RefreshRegistration();
#endif
                EnsureWorkspace();
            };
            FormClosing+=(s,e)=>{
                if(e.CloseReason==CloseReason.UserClosing&&!exiting){e.Cancel=true;Hide();return;}
                if(working&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;exiting=false;return;}
                exiting=true;
                timer.Stop();
                // Only the worker touches SQLite. Never block on the UI continuation or its gate.
                try{reminderRead.GetAwaiter().GetResult();}
                catch(Exception error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
                if(!wakeScheduled&&store.WakeEnabled()){
                    try{scheduledWake.Schedule(store.NextAlert());wakeScheduled=true;}
                    catch(Exception error){
                        System.Diagnostics.Trace.WriteLine(error.GetType().Name);
                        if(e.CloseReason==CloseReason.UserClosing&&MessageBox.Show(this,"Windows could not schedule reminders after Quit. Quit anyway?","Kritado",MessageBoxButtons.YesNo)!=DialogResult.Yes){e.Cancel=true;exiting=false;timer.Start();}
                    }
                }
            };
            FormClosed+=(s,e)=>{
                assistants.Dispose();
                timer.Dispose();if(checklist!=null)checklist.Dispose();widgetTimer.Dispose();if(reminderWindow!=null)reminderWindow.Dispose();
                stickyNotes.Dispose();
                if(checklistShare!=null)checklistShare.Dispose();
                tray.Dispose();store.Dispose();
            };
        }
        protected override void OnHandleCreated(EventArgs args){
            base.OnHandleCreated(args);
            RegisterHotKey(Handle,Hotkey,2|4|0x4000,0x4e); // Ctrl+Shift+N, without key repeats.
        }
        protected override void OnHandleDestroyed(EventArgs args){
            UnregisterHotKey(Handle,Hotkey);base.OnHandleDestroyed(args);
        }
        private void RegisterShellTasks(){
            try{
                var shortcuts=new System.Windows.Shell.JumpList();
                shortcuts.JumpItems.Add(new System.Windows.Shell.JumpTask{Title="Quick Add",Arguments="--quick-add",ApplicationPath=Application.ExecutablePath,IconResourcePath=Application.ExecutablePath});
                shortcuts.JumpItems.Add(new System.Windows.Shell.JumpTask{Title="Write in journal",Arguments="--journal",ApplicationPath=Application.ExecutablePath,IconResourcePath=Application.ExecutablePath});
                shortcuts.JumpItems.Add(new System.Windows.Shell.JumpTask{Title="Today",Arguments="--today",ApplicationPath=Application.ExecutablePath,IconResourcePath=Application.ExecutablePath});
                shortcuts.Apply();
            }catch(Exception error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
        }
        protected override void WndProc(ref Message m){
            string taskId=TaskLinks.Receive(m);
            if(taskId!=""){
                Reveal();
                Emit(new{@event="showTask",id=taskId});
                m.Result=new IntPtr(1);return;
            }
            if(ShellLaunch!=0&&m.Msg==(int)ShellLaunch){
                long action=m.WParam.ToInt64();
                if(action==3){Reveal();return;}
                if(action==5){Reveal();if(ready)Emit(new{@event="sharedInbox"});return;}
                if(action==1||action==2||action==4){
                    Reveal();
                    string launch=action==1?"quickAdd":action==4?"writeJournal":"today";
                    Emit(new{@event=launch});
                }
                return;
            }
            if(m.Msg==0x312&&m.WParam.ToInt32()==Hotkey){Reveal();Emit(new{ @event="quickAdd" });}
            base.WndProc(ref m);
        }
        private void EnsureWorkspace(){
            wakeOnly=false;
            if(webStarting)return;
            webStarting=true;OpenWebView(workspaceProfile);
        }
        private void Reveal(){EnsureWorkspace();Show();if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;Activate();}
        // Retain native commands so the WebView handles dictionary suggestions,
        // clipboard permissions and undo. Never inspect the user's selection.
        private static readonly HashSet<string> EditingCommands=new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "spellCheck", "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "pasteAsPlainText", "selectAll"
        };
        private static void EditingMenu(object sender, CoreWebView2ContextMenuRequestedEventArgs args){
            args.Handled=true;
            var target=args.ContextMenuTarget;
            // WebView2 can report IsRequestedForMainFrame=false on the app page.
            // Check both URLs directly. Frame navigation is also blocked below.
            if(target.PageUri!=Origin||target.FrameUri!=Origin||(!target.IsEditable&&!target.HasSelection))return;
            var items=args.MenuItems;
            // Keep a single native separator between surviving groups.
            bool hasCommand=false;
            for(int i=items.Count-1;i>=0;i--){
                var item=items[i];
                if(item.Kind==CoreWebView2ContextMenuItemKind.Command&&
                    (target.IsEditable?EditingCommands.Contains(item.Name):item.Name=="copy"))hasCommand=true;
                else if(item.Kind==CoreWebView2ContextMenuItemKind.Separator&&hasCommand)hasCommand=false;
                else items.RemoveAt(i);
            }
            if(items.Count>0&&!hasCommand)items.RemoveAt(0);
            args.Handled=items.Count==0;
        }
        private async void OpenWebView(string profile){
            try{
                var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(profile,"browser"));
                await web.EnsureCoreWebView2Async(environment);
                var core=web.CoreWebView2;
                core.NavigationStarting+=(s,e)=>{if(e.Uri!=Origin)e.Cancel=true;};
                core.FrameNavigationStarting+=(s,e)=>e.Cancel=true;
                core.NewWindowRequested+=(s,e)=>e.Handled=true;
                core.LaunchingExternalUriScheme+=(s,e)=>e.Cancel=true;
                core.PermissionRequested+=(s,e)=>{
                    e.State=CoreWebView2PermissionState.Deny;
                    if(e.Uri!="https://kritado.local/"&&e.Uri!=Origin)return;
                    if(e.PermissionKind!=CoreWebView2PermissionKind.Microphone&&e.PermissionKind!=CoreWebView2PermissionKind.Camera)return;
                    e.SavesInProfile=false;
                    if(MessageBox.Show(this,"Allow Kritado to use your "+(e.PermissionKind==CoreWebView2PermissionKind.Camera?"camera":"microphone")+" for this capture?","Kritado",MessageBoxButtons.YesNo)==DialogResult.Yes)
                        e.State=CoreWebView2PermissionState.Allow;
                };
                core.DownloadStarting+=(s,e)=>e.Cancel=true;
                core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested+=(s,e)=>{
                    Uri uri;string mime=null;Stream bytes=null;
                    if(e.Request.Method=="GET"&&Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out uri)&&uri.Scheme=="https"&&uri.Host=="kritado.local"&&uri.IsDefaultPort&&uri.UserInfo.Length==0&&uri.Query.Length==0)
                        bytes=PackagedWeb.Open(uri.AbsolutePath,out mime);
                    e.Response=bytes==null?environment.CreateWebResourceResponse(null,403,"Forbidden","Cache-Control: no-store"):
                        environment.CreateWebResourceResponse(bytes,200,"OK","Content-Type: "+mime+"\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store");
                };
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.AreDevToolsEnabled=false;
                core.ContextMenuRequested+=EditingMenu;
                core.Settings.AreDefaultContextMenusEnabled=true;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                core.WebMessageReceived+=OnMessage;
                core.Navigate(Origin);
            }catch(Exception e){MessageBox.Show("Kritado could not start its Windows webview.\n"+e.Message,"Kritado");exiting=true;Close();}
        }
        private void ApplyTypography(){
            var next=appFonts.For(store.FontPreference());
            if(Object.ReferenceEquals(Font,next))return;
            Font=next;
            tray.ContextMenuStrip.Font=next;
            if(checklist!=null&&!checklist.IsDisposed)checklist.Font=next;
            stickyNotes.SetFont(next);
            if(reminderWindow!=null&&!reminderWindow.IsDisposed)reminderWindow.Font=next;
        }
        private void ToggleWidget(){
            EnsureWorkspace();
            if(checklist!=null&&!checklist.IsDisposed){
                if(checklist.Visible)checklist.Hide();
                else {checklist.Show();RefreshWidget();}
                return;
            }
            checklist=new ChecklistWindow(appFonts,()=>{Reveal();Emit(new{@event="quickAdd"});},
                (task,source,generation)=>Emit(new{@event="completeTask",id=task.Id,
                    fromWidget=new{id=task.Id,created=task.Created,source,generation,showOverdue=widgetShowOverdue}}),
                id=>{Reveal();Emit(new{@event="showTask",id=id});},ChangeWidgetSource,
                ()=>{Reveal();Emit(new{@event="openWidget",source=widgetSource});},widgetShowOverdue,
                show=>{widgetShowOverdue=show;ChangeWidgetSource(widgetSource);}){Font=Font,Icon=Icon};
            checklist.VisibleChanged+=(s,e)=>{if(!checklist.Visible){widgetGeneration++;widgetRevision++;widgetTimer.Stop();}};
            checklist.Show();RefreshWidget();
        }
        private void ChangeWidgetSource(string source){
            widgetGeneration++;
            widgetSource=source;
            try{File.WriteAllText(widgetPreference,source+(widgetShowOverdue?"":Environment.NewLine+"hide-overdue"));}
            catch(IOException){System.Diagnostics.Trace.WriteLine("Could not write widget preference.");}
            catch(UnauthorizedAccessException){System.Diagnostics.Trace.WriteLine("Could not write widget preference.");}
            RefreshWidget();
        }
        private bool CurrentWidget(Dictionary<string,object> action){
            return Store.Number(action,"generation")==widgetGeneration&&Store.Read(action,"source")==widgetSource&&
                Store.Flag(action,"showOverdue")==widgetShowOverdue;
        }
        private async void RefreshWidget(bool defer=false){
            if(!exiting&&checklist!=null&&!checklist.IsDisposed&&checklist.Visible){
                int revision=++widgetRevision;
                try{
                    widgetTimer.Stop();
                    checklist.BeginRefresh();
                    // Collapse bursts of local changes and sync batches into one query.
                    if(defer){widgetTimer.Interval=120;widgetTimer.Start();return;}
                    widgetAsOf=DateTime.Now;
                    widgetRefreshAt=widgetAsOf.Date.AddDays(1);
                    string selected=widgetSource;
                    bool showOverdue=widgetShowOverdue;
                    var rows=await Task.Run(()=>store.WidgetTasks(selected,showOverdue,()=>widgetRevision!=revision));
                    if(revision==widgetRevision&&!exiting&&!IsDisposed&&checklist!=null&&!checklist.IsDisposed&&checklist.Visible){
                        checklist.ShowTasks(rows,widgetGeneration);
                        widgetRefreshAt=rows.RefreshAt;
                        // A separate one-shot timer leaves the next reminder wake-up untouched.
                        double delay=(widgetRefreshAt-DateTime.Now).TotalMilliseconds+100;
                        widgetTimer.Interval=(int)Math.Max(1000,Math.Min(86400000,delay));
                        widgetTimer.Start();
                    }
                }
                catch(Exception error){
                    if(!exiting&&revision==widgetRevision)ReportRefreshError(error);
                }
            }
        }
        private Task<T> ReadReminder<T>(Func<T> read){
            var worker=Task.Run(read);
            reminderRead=worker;
            return worker;
        }
        private async void CheckReminders(object sender,EventArgs e){
            if(checking||exiting||IsDisposed)return;checking=true;
            // Keep presentation ordered with commits. Otherwise an already read
            // title could surface just after a privacy change or replacement.
            await reminderGate.WaitAsync();
            try{
                if(exiting||IsDisposed)return;
                // Catch a clock change or resume from sleep before the widget timer fires.
                var now=DateTime.Now;
                if(now<widgetAsOf||now>=widgetRefreshAt)RefreshWidget();
#if TESTING
                if(!presentTestReminders){timer.Interval=60000;return;}
#endif
                string focus=await ReadReminder(store.TakeFocusAlert);
                if(exiting||IsDisposed)return;
                if(focus!=null){keepAlertUntil=DateTime.Now.AddSeconds(30);latestFocus=true;tray.ShowBalloonTip(7000,focus,"Kritado",ToolTipIcon.Info);return;}
                if(reminderWindow!=null&&!reminderWindow.IsDisposed)return;
                var reminders=await ReadReminder(store.TakeDue);
                if(exiting||IsDisposed)return;
                if(reminders==null){
                    if(wakeOnly&&DateTime.Now>=keepAlertUntil){exiting=true;Close();return;}
                    var next=await ReadReminder(store.NextAlert);
                    if(!exiting&&!IsDisposed)timer.Interval=next.HasValue?(int)Math.Min(60000,Math.Max(1000,(next.Value.ToUniversalTime()-DateTime.UtcNow).TotalMilliseconds+150)):60000;
                    return;
                }
                timer.Interval=3000;
                latestFocus=false;latestReminder=reminders.Count==1?reminders[0].Id:null;
                string title=reminders.Count==1?"Task reminder":reminders.Count+" task reminders";
                // The tray history cannot be revoked. Keep names only in the app-owned popup.
                tray.ShowBalloonTip(7000,title,"Open Kritado to review",ToolTipIcon.Info);
                reminderWindow=new ReminderWindow(appFonts,reminders,task=>{if(store.CurrentReminder(task)){Reveal();Emit(new{@event="showTask",id=task.Id});}},
                    task=>{store.Snooze(task);timer.Interval=1000;},
                    task=>{
                        if(!store.QueueCompletion(task))return;
                        if(wakeOnly)Reveal();
                        if(ready)Reply(new{@event="reminderCompletions"});
                    }){Font=Font,Icon=Icon};
                reminderWindow.Show();
            }catch(Exception error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            finally{reminderGate.Release();checking=false;}
        }
        private void ReportRefreshError(Exception error){
            System.Diagnostics.Trace.WriteLine(error.GetType().Name);
            try{Emit(new{@event="refreshError",message="A desktop view could not refresh. Reopen Kritado to update it."});}
            catch(Exception delivery){System.Diagnostics.Trace.WriteLine(delivery.GetType().Name);}
        }
        private void RefreshAfterCommit(Store.CommitResult result,Dictionary<string,object> data){
            // A failed view must not prevent the others from dropping stale or private content.
            Action<Action> refresh=action=>{try{action();}catch(Exception error){ReportRefreshError(error);}};
            var changed=result.Changed;
            bool replace=Store.Flag(data,"replace");
            if(replace){
                widgetGeneration++;
                refresh(assistants.Reset);
                if(checklist!=null&&!checklist.IsDisposed)refresh(checklist.ClearPreview);
            }
            if(changed.Contains("task")||changed.Contains("settings")){
                if(reminderWindow!=null&&!reminderWindow.IsDisposed)refresh(()=>reminderWindow.Reconcile(store,replace));
                refresh(()=>timer.Interval=1000);
            }
            if(replace&&widgetSource!="today")refresh(()=>ChangeWidgetSource("missing"));
            else if(result.WidgetChanged)RefreshWidget(true);
            if(changed.Contains("journal"))refresh(()=>stickyNotes.Update(data));
            if(changed.Contains("settings"))refresh(ApplyTypography);
        }
        private async void OnMessage(object sender,CoreWebView2WebMessageReceivedEventArgs e){
            if(e.Source!=Origin||e.WebMessageAsJson.Length>Store.MessageLimit)return;
            int id=0;bool ownsQueue=false,committed=false;
            try{
                var request=Store.Object(Store.Json().DeserializeObject(e.WebMessageAsJson));
                id=Convert.ToInt32(request["id"]);
                if(id<=0)return;
                if(exiting)throw new IOException("Kritado is closing. Retry if you cancel Quit.");
                var data=Store.Object(request["data"]);
                string command=Store.Read(request,"command");
                if(command=="assistantReply"){
                    Reply(new{id=id,ok=true,value=assistants.Reply(data)});return;
                }
                if(command=="googleDriveAuthorize"||command=="googleDriveRequest"||command=="googleDriveDisconnect"||
                   command=="googleDriveCommit"||command=="googleDriveCancel"){
                    await googleLock.WaitAsync();
                    try{
                        object result=await Task.Run<object>(()=>{
                            if(command=="googleDriveRequest")return googleDrive.Request(data);
                            if(command=="googleDriveAuthorize")googleDrive.Authorize(Store.Flag(data,"interactive"));
                            else if(command=="googleDriveCommit")googleDrive.CommitAuthorization();
                            else if(command=="googleDriveCancel")googleDrive.CancelAuthorization();
                            else googleDrive.Disconnect();
                            return true;
                        });
                        Reply(new{id=id,ok=true,value=result});
                    }finally{
                        googleLock.Release();
                        if(command=="googleDriveAuthorize"&&Store.Flag(data,"interactive")&&!IsDisposed)Reveal();
                    }
                    return;
                }
                if(command=="oneDriveHttp"||command=="microsoftTodoRead"){
                    var response=await Task.Run(()=>OneDriveHttp.Send(data,command=="microsoftTodoRead"));Reply(new{id=id,ok=true,value=response});return;
                }
#if TESTING
                if(command=="oneDriveResumeTestAccount"){
                    var previous=await oneDrive.ResumeTestAccount(Handle);Reply(new{id=id,ok=true,value=previous});return;
                }
#endif
                if(command=="oneDriveSignIn"||command=="microsoftTodoSignIn"){
                    if(signingIn)throw new ArgumentException("Microsoft sign-in is already open.");
                    signingIn=true;
                    try{
                        bool importing=command=="microsoftTodoSignIn";
                        var result=await oneDrive.Acquire(Handle,importing||Store.Flag(data,"interactive"),Store.Read(data,"account"),Store.Flag(data,"forceRefresh"),importing);
                        Reply(new{id=id,ok=true,value=result});
                    }finally{signingIn=false;}
                    return;
                }
                if(command=="recovery"){
                    await recoveryGate.WaitAsync();
                    try{
                        var result=await Task.Run(()=>RecoveryPoints.Run(store,workspaceProfile,data));
                        Reply(new{id=id,ok=true,value=result});
                    }finally{recoveryGate.Release();}
                    return;
                }
                // Large transfers take the store lock for a single part at a time.
                // Keep editing and saving available while a file is being copied.
                string purpose=Store.Read(data,"purpose");
                bool fileOperation=command=="pick"&&(purpose=="attachment"||purpose=="photo"||purpose=="captureImage"||purpose=="backup")||
                    command=="export"&&data.ContainsKey("assetId")||command=="imagePreview"||command=="filePart";
                if(!fileOperation){
                    if(working)throw new ArgumentException("The workspace is busy. Retry.");
                    working=true;ownsQueue=true;
                }
                object value;
                switch(command){
                    case "assistantInfo":value=assistants.Info();break;
                    case "assistantConfigure":assistants.Configure(Store.Read(data,"state"));value=true;break;
                    case "googleDriveCapability":value=googleDrive.Available;break;
                    case "ready":
                        if(!ready&&!wakeOnly){
                            var pinned=await Task.Run(()=>store.PinnedJournals());
                            foreach(var note in pinned)stickyNotes.Show(note,false);
                            var pinnedTag=await Task.Run(()=>store.JournalWidgetTag());
                            if(pinnedTag!="")stickyNotes.ShowTag(pinnedTag,await Task.Run(()=>store.TagRows(pinnedTag,false)));
                        }
                        ready=true;timer.Start();value=pendingActivations.Count==0?null:pendingActivations.Dequeue();break;
                    case "pendingReminderCompletion":value=await Task.Run(()=>store.PendingCompletion());break;
                    case "oneDriveRead":value=oneDrive.Read();break;
                    case "oneDriveSave":oneDrive.Save(Store.Read(data,"value"));value=true;break;
                    case "syncFileInfo":value=await Task.Run(()=>store.SyncFileInfo(data));break;
                    case "syncFileCheck":value=await Task.Run(()=>store.SyncFileCheck(data));break;
                    case "syncBlobPack":value=await Task.Run(()=>store.SyncBlobPack(data));break;
                    case "syncBlobRead":value=await Task.Run(()=>store.SyncBlobRead(data));break;
                    case "syncBlobDrop":BlobTransfer.Drop(Store.Read(data,"body"));value=true;break;
                    case "syncChunk":value=await Task.Run(()=>store.SyncChunk(data));break;
                    case "syncLinkInfo":value=await Task.Run(()=>store.SyncLinkInfo());break;
                    case "syncRead":value=await Task.Run(()=>store.SyncRead(data));break;
                    case "syncDisconnect":await Task.Run(()=>store.SyncDisconnect());value=true;break;
                    case "readDrafts":value=await Task.Run(()=>store.ReadDrafts());break;
                    case "draftFilePut":await Task.Run(()=>store.PutDraftFile(Store.Read(data,"id"),Store.Read(data,"content")));value=true;break;
                    case "draftFileRead":value=await Task.Run(()=>store.ReadDraftFile(Store.Read(data,"id")));break;
                    case "draftFileRemove":await Task.Run(()=>store.RemoveDraftFile(Store.Read(data,"id")));value=true;break;
                    case "stagePart":await Task.Run(()=>store.StagePart(Store.Read(data,"id"),Store.PartIndex(data),Store.Read(data,"content")));value=true;break;
                    case "filePart":value=await Task.Run(()=>store.FilePart(Store.Read(data,"id"),Store.PartIndex(data),Store.Flag(data,"draft")));break;
                    case "writeDrafts":await Task.Run(()=>store.WriteDrafts(Store.Read(data,"drafts")));value=true;break;
                    case "load":value=await Task.Run(()=>store.Load(false));break;
                    case "workspaceRows":
                        var frame=await Task.Run(()=>{
                            var rows=store.WorkspaceRows();
                            try{return Store.Json().Serialize(new{id=id,ok=true,value=rows});}
                            catch(InvalidOperationException){
                                // A heavily escaped string can exceed the bridge limit even when the parsed object fits.
                                return Store.Json().Serialize(new{id=id,ok=true,value=store.Load(false)});
                            }
                        });
                        if(!IsDisposed&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(frame);
                        return;
                    case "missedReminders":value=await Task.Run(()=>store.MissedReminders());break;
#if TESTING
                    case "quitTestHost":
                        BeginInvoke(new Action(()=>{exiting=true;Close();}));value=true;break;
                    case "widgetPreview":
                        var preview=await Task.Run(()=>store.WidgetTasks(Store.Read(data,"source"),!data.ContainsKey("showOverdue")||Store.Flag(data,"showOverdue")));
                        value=new {source=preview.Selected,rows=preview.Tasks.ConvertAll(task=>new{id=task.Id,completed=task.Completed})};break;
#endif
                    case "dismissMissed":
                        await Task.Run(()=>store.DismissMissed(Store.Read(data,"id")));
                        value=await Task.Run(()=>store.MissedReminders());break;
                    case "all":value=await Task.Run(()=>store.Load(true));break;
                    case "pdfPage":value=await Task.Run(()=>JournalPdf.Page(store,data));break;
                    case "imagePreview":
                        await previewGate.WaitAsync();
                        try{value=await Task.Run(()=>ImageText.Preview(store,data));}
                        finally{previewGate.Release();}
                        break;
                    case "asset":value=await Task.Run(()=>store.Asset(Store.Read(data,"id"),Store.Flag(data,"stream")));break;
                    case "attachmentSize":value=await Task.Run(()=>store.AttachmentSize());break;
                    case "storageUpgrade":value=await Task.Run(()=>store.StorageUpgrade(Store.Flag(data,"apply")));break;
                    case "commit":
                        await reminderGate.WaitAsync();
                        try{
                            assistants.ValidateCommit(data);
                            var saved=await Task.Run(()=>store.Commit(data,()=>assistants.ValidateCommit(data),CurrentWidget));
                            committed=true;
                            value=saved.SyncRevision.HasValue?(object)new{rev=saved.SyncRevision.Value}:true;
                            // Once SQLite commits, a failed delivery leaves the caller to reconcile
                            // its timeout. Never send a negative acknowledgement for that write.
                            try{Reply(new{id=id,ok=true,value=value});}
                            finally{RefreshAfterCommit(saved,data);}
                        }finally{reminderGate.Release();}
                        return;
                    case "stickyStyle":value=stickyNotes.Style(data);break;
                    case "journalWidgetTag":value=await Task.Run(()=>store.JournalWidgetTag());break;
                    case "setJournalWidgetTag":{
                        var tag=Store.Read(data,"tag");
                        stickyNotes.ShowTag(tag,await Task.Run(()=>store.TagRows(tag,true)));value=true;break;
                    }
                    case "widget":
                        if(Store.Read(data,"kind")=="sticky"){
                            var note=await Task.Run(()=>store.PinJournal(Store.Read(data,"id")));
                            stickyNotes.Show(note,true);value="Pinned to your desktop.";
                        }else{ToggleWidget();value=null;}
                        break;
                    case "pick":value=await Pick(Store.Read(data,"purpose"));break;
                    case "export":value=await Export(data);break;
                    case "calendarEvent":value=await OpenCalendar(data);break;
                    case "printChecklist":
                        web.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);value=true;break;
                    case "saveChecklistPdf":value=await SaveChecklistPdf(Store.Flag(data,"journal"));break;
                    case "sharePdf":await ShareChecklistPdf(Store.Flag(data,"journal"));value=null;break;
                    case "shareCopy":{
                        string copyName=Store.Read(data,"name"), copyText=Store.Read(data,"text");
                        if((copyName!="Book.kritadobook"&&copyName!="Entry.kritadoentry"&&copyName!="List.kritadolist")||Encoding.UTF8.GetByteCount(copyText)>16*1024*1024)
                            throw new ArgumentException("Invalid shared file.");
                        await ShareDocument(copyName,Encoding.UTF8.GetBytes(copyText));value=true;break;
                    }
                    case "openLink":
                        string link=Store.Read(data,"url");
                        Uri url;
                        if(link.Length>2048||!Uri.TryCreate(link,UriKind.Absolute,out url)||url.Scheme!="https"||
                            !String.IsNullOrEmpty(url.UserInfo)||String.IsNullOrEmpty(url.Host))throw new ArgumentException("Choose a valid HTTPS link.");
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
                        value=null;break;
                    case "copyText":
                    case "shareText":
                        string text=Store.Read(data,"text");
                        if(text.Length>250000)throw new ArgumentException("Choose fewer tasks to share.");
                        Clipboard.SetText(text);value="Copied to clipboard";break;
                    case "shareImage":value=(await Export(data))?"Image saved":null;break;
                    case "readSharedCopy":value=await Task.Run(()=>IncomingShare.ReadCopy(workspaceProfile,Store.Read(data,"id")));break;
                    case "discardSharedCopy":IncomingShare.DiscardCopy(workspaceProfile,Store.Read(data,"id"));value=true;break;
                    case "sharedInbox":value=await Task.Run(()=>new List<object>(IncomingShare.Pending(workspaceProfile)));break;
                    case "retryShared":value=await Task.Run(()=>IncomingShare.Recover(workspaceProfile,Store.Read(data,"id")));break;
                    case "discardSharedReceipt":await Task.Run(()=>IncomingShare.DiscardUnreadable(workspaceProfile,Store.Read(data,"id"),store));value=true;break;
                    case "readSharedFile":value=await Task.Run(()=>IncomingShare.Content(workspaceProfile,Store.Read(data,"id")));break;
                    case "recognizeImage":value=await Task.Run(()=>ImageText.Recognize(store,workspaceProfile,data));break;
                    case "discardShared":IncomingShare.Discard(workspaceProfile,Store.Read(data,"id"));value=true;break;
                    case "enableTaskLinks":
#if TESTING
                        throw new ArgumentException("Task links can be registered in the regular build.");
#else
                        TaskLinks.Enable();value=true;break;
#endif
                    case "shareChecklist":
                        ShareChecklist(data);value=null;break;
                    case "dictation":value=await Dictate();break;
                    case "reminderWakeStatus":value=store.WakeEnabled();break;
                    case "reminderWake":
                        bool enabled=Store.Flag(data,"enabled");
                        try{scheduledWake.Schedule(enabled?store.NextAlert():null);}
                        catch(Exception){throw new IOException("Windows Task Scheduler is unavailable. Keep Kritado in the notification area for reminders.");}
                        store.SetWakeEnabled(enabled);value=enabled;break;
                    case "notifications":value=store.WakeEnabled()?"After Quit, Windows can start Kritado at the next reminder while you are signed in. Keep the executable in its current folder.":"Reminders can appear while Kritado is open or in the notification area. Check Windows notification settings if an alert is hidden.";break;
                    default:throw new ArgumentException("Unsupported operation.");
                }
                Reply(new {id=id,ok=true,value=value});
                if(command=="ready"){
                    assistants.Start();
                    while(pendingActivations.Count>0)Reply(pendingActivations.Dequeue());
                    if(store.PendingCompletion()!=null)Reply(new{@event="reminderCompletions"});
                }
            }catch(Exception error){
                System.Diagnostics.Trace.WriteLine(error.GetType().Name);
                if(id>0&&!committed)Reply(new{id=id,ok=false,error=error is ArgumentException||error is IOException?error.Message:"The local operation could not be completed."});
            }finally{if(ownsQueue)working=false;}
        }
        private void ShareChecklist(Dictionary<string,object> data){
            string text=Store.Read(data,"text"), png=Store.Read(data,"base64");
            if(text.Length>250000||png.Length>((Store.FileLimit+2)/3)*4||(text.Length==0)==(png.Length==0))
                throw new ArgumentException("Choose a smaller checklist to share.");
            byte[] image=null;
            if(png.Length!=0){
                try{image=Convert.FromBase64String(png);}
                catch(FormatException){throw new ArgumentException("The checklist image is invalid.");}
                if(image.Length<24||image.Length>Store.FileLimit||image[0]!=137||image[1]!=80||image[2]!=78||image[3]!=71)
                    throw new ArgumentException("The checklist image is invalid.");
            }
            try{
                if(checklistShare==null)checklistShare=new ChecklistShare(Handle);
                checklistShare.Show(text.Length==0?null:text,image);
            }catch(Exception){
                throw new ArgumentException("Windows Share is unavailable. Use Copy text or Save image.");
            }
        }
        private static async Task<string> Dictate(){
            try{
                var engines=System.Speech.Recognition.SpeechRecognitionEngine.InstalledRecognizers();
                if(engines.Count==0)throw new ArgumentException("Install a desktop speech recognition language in Windows to dictate offline.");
                var preferred=engines[0];
                foreach(var engine in engines)if(engine.Culture.Equals(System.Globalization.CultureInfo.CurrentUICulture)){preferred=engine;break;}
                using(var recognizer=new System.Speech.Recognition.SpeechRecognitionEngine(preferred)){
                    recognizer.LoadGrammar(new System.Speech.Recognition.DictationGrammar());
                    recognizer.SetInputToDefaultAudioDevice();
                    var done=new TaskCompletionSource<string>();
                    recognizer.RecognizeCompleted+=(s,e)=>{
                        if(e.Error!=null)done.TrySetException(e.Error);
                        else done.TrySetResult(e.Result==null?"":e.Result.Text);
                    };
                    recognizer.RecognizeAsync(System.Speech.Recognition.RecognizeMode.Single);
                    if(await Task.WhenAny(done.Task,Task.Delay(15000))==done.Task)return await done.Task;
                    recognizer.RecognizeAsyncCancel();
                    return "";
                }
            }catch(ArgumentException){throw;}
            catch(Exception){throw new ArgumentException("Windows could not start offline dictation. Check the microphone and installed speech languages.");}
        }
        private async Task<object> Pick(string purpose){
            bool backup=purpose=="backup", todo=purpose=="microsoftTodo", tasks=purpose=="tasks", calendar=purpose=="calendar", photo=purpose=="photo"||purpose=="captureImage";
            using(var dialog=new OpenFileDialog{CheckFileExists=true,Multiselect=false,Filter=purpose=="sharedCopy"?"Kritado copies or Markdown|*.kritadobook;*.kritadoentry;*.kritadolist;*.md;*.markdown|All files (*.*)|*.*":todo?"Microsoft To Do snapshots (*.json)|*.json":backup?"Kritado backups (*.kritado;*.json)|*.kritado;*.json|All files (*.*)|*.*":tasks?"Task files (*.csv;*.txt)|*.csv;*.txt|All files (*.*)|*.*":calendar?"Calendar files (*.ics)|*.ics|All files (*.*)|*.*":photo?"Images (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp":"All files (*.*)|*.*"}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return null;
                string file=dialog.FileName;
                return await Task.Run<object>(()=>{
                    using(var input=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
                        int max=purpose=="sharedCopy"?16*1024*1024:todo?32*1024*1024:backup?Store.BackupLimit:(tasks||calendar)?2*1024*1024:Store.FileLimit;
                        string name=CleanName(Path.GetFileName(file));string mime;
                        switch(Path.GetExtension(name).ToLowerInvariant()){
                            case ".png":mime="image/png";break;
                            case ".jpg":case ".jpeg":mime="image/jpeg";break;
                            case ".webp":mime="image/webp";break;
                            case ".pdf":mime="application/pdf";break;
                            case ".txt":case ".md":mime="text/plain";break;
                            case ".csv":mime=purpose=="attachment"?"text/plain":"text/csv";break;
                            case ".webm":mime="audio/webm";break;
                            default:mime="application/octet-stream";break;
                        }
                        if(backup&&FileInput.IsStreamBackup(input))
                            return FileInput.Stage(store,input,Guid.NewGuid().ToString("D"),name,"application/x-kritado-backup");
                        if((purpose=="attachment"||photo)&&input.Length>Store.FileLimit){
                            if(photo&&!mime.StartsWith("image/"))throw new ArgumentException("Choose a PNG, JPEG or WebP image.");
                            return FileInput.Stage(store,input,Guid.NewGuid().ToString("D"),name,mime);
                        }
                        byte[] bytes=FileInput.Read(input,max);
                        if(purpose=="captureImage"&&FileInput.ImageType(bytes)!=mime)
                            throw new ArgumentException("Choose a PNG, JPEG or WebP image.");
                        return new{name=name,mime=mime,content=Convert.ToBase64String(bytes)};
                    }
                });
            }
        }
        private async Task<bool> SaveChecklistPdf(bool journal){
#if TESTING
            return await WriteChecklistPdf(Path.Combine(Path.GetDirectoryName(widgetPreference),journal?"verified-journal.pdf":"verified-checklist.pdf"));
#else
            using(var dialog=new SaveFileDialog{FileName=journal?"kritado-journal.pdf":"kritado-checklist.pdf",Filter="PDF document (*.pdf)|*.pdf",AddExtension=true,DefaultExt="pdf",OverwritePrompt=true}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
                return await WriteChecklistPdf(dialog.FileName);
            }
#endif
        }
        private async Task ShareChecklistPdf(bool journal){
            byte[] content;
            using(var stream=await web.CoreWebView2.PrintToPdfStreamAsync(null))
            using(var bytes=new MemoryStream()){
                await stream.CopyToAsync(bytes);
                content=bytes.ToArray();
            }
            await ShareDocument(journal?"Kritado journal.pdf":"Kritado checklist.pdf",content);
        }
        private async Task ShareDocument(string name,byte[] content){
            try{
                var pdf=await Windows.Storage.StorageFile.CreateStreamedFileAsync(name,async request=>{
                    try{
                        using(var output=request.AsStreamForWrite()){
                            await output.WriteAsync(content,0,content.Length);await output.FlushAsync();
                        }
                    }catch(Exception){request.FailAndClose(Windows.Storage.StreamedFileFailureMode.Failed);}
                },null);
                if(checklistShare==null)checklistShare=new ChecklistShare(Handle);
                checklistShare.Show(null,null,pdf);
            }catch(Exception){
                throw new IOException("Windows Share is unavailable. Save the file to share it.");
            }
        }
        private async Task<bool> WriteChecklistPdf(string file){
            string temporary=TemporaryExport(file);
            try{
                if(!await web.CoreWebView2.PrintToPdfAsync(temporary))throw new IOException("Could not generate the PDF.");
                FinishExport(temporary,file);
            }finally{if(File.Exists(temporary))File.Delete(temporary);}
            return true;
        }
        private static string TemporaryExport(string path){
            return Path.Combine(Path.GetDirectoryName(path),".kritado-"+Guid.NewGuid().ToString("N")+".tmp");
        }
        private static void FinishExport(string temporary,string file){
            if(File.Exists(file))File.Replace(temporary,file,null);
            else File.Move(temporary,file);
        }
        private async Task<bool> Export(Dictionary<string,object> data){return await SaveExport(data)!=null;}
        private async Task<string> SaveExport(Dictionary<string,object> data,string requiredExtension=null){
            string assetId=Store.Read(data,"assetId");
            bool binary=assetId!=""?!Store.Read(data,"name").EndsWith(".json",StringComparison.OrdinalIgnoreCase):data.ContainsKey("base64");
            string name=ExportName(Store.Read(data,"name"),binary);
            byte[] bytes=assetId!=""?null:binary?Convert.FromBase64String(Store.Read(data,"base64")):Encoding.UTF8.GetBytes(Store.Read(data,"text"));
            if(bytes!=null&&bytes.Length>Store.BackupLimit)throw new IOException("The export is larger than the supported file limit.");
            using(var dialog=new SaveFileDialog{FileName=name,OverwritePrompt=true,AddExtension=false,Filter=name.EndsWith(".kritado")?"Protected Kritado backup (*.kritado)|*.kritado":name.EndsWith(".json")?"Kritado backup (*.json)|*.json":name.EndsWith(".png")?"PNG image (*.png)|*.png":name.EndsWith(".ics")?"Calendar event (*.ics)|*.ics":name.EndsWith(".txt")?"Text files (*.txt)|*.txt":name.EndsWith(".md")?"Markdown (*.md)|*.md":name.EndsWith(".html")?"HTML (*.html)|*.html":"All files (*.*)|*.*"}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return null;
                string file=dialog.FileName;
                if(assetId!=""&&!binary&&!String.Equals(Path.GetExtension(file),".json",StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Save the readable backup with a .json extension.");
                if(requiredExtension!=null&&!String.Equals(Path.GetExtension(file),requiredExtension,StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Save the event with an .ics file extension.");
                if(!SupportedExportName(Path.GetFileName(file),binary))throw new IOException("Keep a supported file extension when saving this export.");
                await Task.Run(()=>{
                    string temporary=TemporaryExport(file);
                    try {
                        using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            if(assetId!=""){
                                using(var input=store.OpenAttachment(assetId,Store.Flag(data,"draft")))input.CopyTo(stream);
                            }else stream.Write(bytes,0,bytes.Length);
                            stream.Flush(true);
                        }
                        FinishExport(temporary,file);
                    } finally { if(File.Exists(temporary))File.Delete(temporary); }
                });
                return file;
            }
        }
        private async Task<object> OpenCalendar(Dictionary<string,object> data){
            string text=Store.Read(data,"text");
            if(text.Length>140000||!text.StartsWith("BEGIN:VCALENDAR\r\n",StringComparison.Ordinal)||
                !text.EndsWith("END:VCALENDAR\r\n",StringComparison.Ordinal)||text.IndexOf('\0')>=0)
                throw new ArgumentException("Invalid calendar file.");
            var export=new Dictionary<string,object>{{"name",Store.Read(data,"name")},{"text",text}};
            string file=await SaveExport(export,".ics");
            if(file==null)return null;
            try{
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file){UseShellExecute=true});
                return true;
            }catch(System.ComponentModel.Win32Exception){
                return "Calendar file saved. Open it from your calendar app to review the event.";
            }
        }
        private static string CleanName(string name){
            foreach(char invalid in Path.GetInvalidFileNameChars())name=name.Replace(invalid,'_');
            name=System.Text.RegularExpressions.Regex.Replace(name,@"[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]","_").Trim().TrimEnd('.',' ');
            if(System.Text.RegularExpressions.Regex.IsMatch(name,@"\A(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|\z)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))name="_"+name;
            if(name.Length<=180)return name.Length==0?"File":name;
            string extension=Path.GetExtension(name);
            return extension.Length>=1&&extension.Length<=16?name.Substring(0,180-extension.Length)+extension:"File";
        }
        private static bool SupportedExportName(string name,bool binary){
            string ext=Path.GetExtension(name).ToLowerInvariant();
            if(ext==".txt"||ext==".md"||ext==".csv")return true;
            return binary?ext==".png"||ext==".jpg"||ext==".jpeg"||ext==".webp"||ext==".pdf"||ext==".webm"||ext==".kritado"||ext==".bin":
                ext==".ics"||ext==".json"||ext==".html"||ext==".kritadobook"||ext==".kritadoentry"||ext==".kritadolist";
        }
        private static string ExportName(string name,bool binary){
            string safe=CleanName(name);
            return SupportedExportName(safe,binary)?safe:binary?"Attachment.bin":"Export.txt";
        }
        private void Reply(object value){
            if(!IsDisposed&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(Store.Json().Serialize(value));
        }
        private void Emit(object value){if(ready)Reply(value);else pendingActivations.Enqueue(value);}
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr handle,int id,uint modifier,uint key);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr handle,int id);
    }
}
