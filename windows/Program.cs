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
namespace Daybook {
    internal static class Program {
        [STAThread]
        private static void Main(string[] args) {
            string launch=args.Length==1&&args[0]=="--quick-add"?"quickAdd":args.Length==1&&args[0]=="--today"?"today":"";
            string taskId=args.Length==1?TaskLinks.Parse(args[0]):"";
            if(taskId!="")launch="showTask";
#if !TESTING
            SetCurrentProcessExplicitAppUserModelID("Daybook.Planner");
            // A portable launch should not inherit a debug port or an alternate browser executable/profile.
            Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",null);
            Environment.SetEnvironmentVariable("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",null);
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",null);
#endif
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Daybook");
#if TESTING
            profile=Environment.GetEnvironmentVariable("DAYBOOK_TEST_PROFILE")??profile;
#endif
            Directory.CreateDirectory(profile);
            string lockFile=Path.Combine(profile,"session.lock");
            FileStream session;
            try{session=new FileStream(lockFile,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
            catch(IOException){
                if(taskId!=""&&TaskLinks.Send(taskId))return;
                if((launch=="today"||launch=="quickAdd")&&Planner.SendLaunch(launch))return;
                MessageBox.Show("Kritado is already running. Open it from the notification area.","Kritado");return;
            }
            using(session)
            using(var typography=new AppTypography())
            using(var form=new Planner(profile,launch,taskId,typography.Font))Application.Run(form);
        }
        [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
        private static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    }
    internal sealed class Planner : Form {
        private const string Origin="https://daybook.local/index.html";
        private readonly WebView2 web=new WebView2();
        private readonly NotifyIcon tray=new NotifyIcon();
        private readonly Timer timer=new Timer{Interval=3000};
        private readonly Store store;
        private string initialLaunch, initialTaskId;
        private ChecklistShare checklistShare;
#if TESTING
        private static readonly uint ShellLaunch=RegisterWindowMessage("Daybook.Planner.Test.Launch");
#else
        private static readonly uint ShellLaunch=RegisterWindowMessage("Daybook.Planner.Launch");
#endif
        internal static bool SendLaunch(string launch){
            return ShellLaunch!=0&&PostMessage(new IntPtr(0xffff),ShellLaunch,new IntPtr(launch=="quickAdd"?1:2),IntPtr.Zero);
        }
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        private static extern uint RegisterWindowMessage(string message);
        [DllImport("user32.dll",SetLastError=true)]
        private static extern bool PostMessage(IntPtr window,uint message,IntPtr wParam,IntPtr lParam);
        private bool ready,exiting,checking,working;
        private string latestReminder;
        private bool latestFocus;
        private ReminderWindow reminderWindow;
        private ChecklistWindow checklist;
        private DateTime widgetDay;
        private readonly string widgetPreference;
        private string widgetSource="today";
        private int widgetRevision;
        private const int Hotkey=29;

        internal Planner(string profile,string launch,string taskId,Font font){
            initialLaunch=launch;initialTaskId=taskId;
            if(font!=null)Font=font;
            Text=TaskLinks.WindowCaption;Width=1210;Height=865;MinimumSize=new Size(340,500);StartPosition=FormStartPosition.CenterScreen;
            BackColor=Color.White;
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)??SystemIcons.Application;
            store=new Store(Path.Combine(profile,"daybook.sqlite3"));
            widgetPreference=Path.Combine(profile,"widget-source.txt");
            try{if(File.Exists(widgetPreference)&&new FileInfo(widgetPreference).Length<=150)widgetSource=File.ReadAllText(widgetPreference);}
            catch(IOException){}
            web.Dock=DockStyle.Fill; web.DefaultBackgroundColor=BackColor;Controls.Add(web);
            tray.Text="Kritado";tray.Icon=Icon;tray.Visible=true;
            var menu=new ContextMenuStrip{Font=Font};
            menu.Items.Add("Open Kritado",null,(s,e)=>Reveal());
            menu.Items.Add("New task",null,(s,e)=>{Reveal();Emit(new{ @event="quickAdd" });});
            menu.Items.Add("Task widget",null,(s,e)=>ToggleWidget());
            menu.Items.Add("Quit Kritado",null,(s,e)=>{if(working)return;exiting=true;Close();});
            tray.ContextMenuStrip=menu;
            tray.DoubleClick+=(s,e)=>Reveal();
            tray.BalloonTipClicked+=(s,e)=>{Reveal();if(latestFocus)Emit(new{@event="openFocus"});else if(latestReminder!=null)Emit(new{@event="showTask",id=latestReminder});};
            timer.Tick+=CheckReminders;
            Shown+=async(s,e)=>{
#if !TESTING
                RegisterShellTasks();
                TaskLinks.RefreshRegistration();
#endif
                await OpenWebView(profile);
            };
            FormClosing+=(s,e)=>{
                if(e.CloseReason==CloseReason.UserClosing&&!exiting){e.Cancel=true;Hide();}
                else if(working&&e.CloseReason==CloseReason.UserClosing)e.Cancel=true;
            };
            FormClosed+=(s,e)=>{
                timer.Stop();if(checklist!=null)checklist.Dispose();if(reminderWindow!=null)reminderWindow.Dispose();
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
                shortcuts.JumpItems.Add(new System.Windows.Shell.JumpTask{Title="Today",Arguments="--today",ApplicationPath=Application.ExecutablePath,IconResourcePath=Application.ExecutablePath});
                shortcuts.Apply();
            }catch(Exception error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
        }
        protected override void WndProc(ref Message m){
            string taskId=TaskLinks.Receive(m);
            if(taskId!=""){
                Reveal();
                if(ready)Emit(new{@event="showTask",id=taskId});
                else{initialLaunch="showTask";initialTaskId=taskId;}
                m.Result=new IntPtr(1);return;
            }
            if(ShellLaunch!=0&&m.Msg==(int)ShellLaunch){
                long action=m.WParam.ToInt64();
                if(action==1||action==2){
                    Reveal();
                    string launch=action==1?"quickAdd":"today";
                    if(ready)Emit(new{@event=launch});else initialLaunch=launch;
                }
                return;
            }
            if(m.Msg==0x312&&m.WParam.ToInt32()==Hotkey){Reveal();Emit(new{ @event="quickAdd" });}
            base.WndProc(ref m);
        }
        private void Reveal(){Show();if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;Activate();}
        private async Task OpenWebView(string profile){
            try{
                var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(profile,"browser"));
                await web.EnsureCoreWebView2Async(environment);
                var core=web.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("daybook.local",Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app"),CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting+=(s,e)=>{if(e.Uri!=Origin)e.Cancel=true;};
                core.FrameNavigationStarting+=(s,e)=>e.Cancel=true;
                core.NewWindowRequested+=(s,e)=>e.Handled=true;
                core.PermissionRequested+=(s,e)=>{
                    e.State=CoreWebView2PermissionState.Deny;
                    if(e.Uri!="https://daybook.local/"&&e.Uri!=Origin)return;
                    if(e.PermissionKind!=CoreWebView2PermissionKind.Microphone&&e.PermissionKind!=CoreWebView2PermissionKind.Camera)return;
                    e.SavesInProfile=false;
                    if(MessageBox.Show(this,"Allow Kritado to use your "+(e.PermissionKind==CoreWebView2PermissionKind.Camera?"camera":"microphone")+" for this capture?","Kritado",MessageBoxButtons.YesNo)==DialogResult.Yes)
                        e.State=CoreWebView2PermissionState.Allow;
                };
                core.DownloadStarting+=(s,e)=>e.Cancel=true;
                core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested+=(s,e)=>{
                    Uri uri;
                    if(e.Request.Method!="GET"||!Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out uri)||uri.Scheme!="https"||uri.Host!="daybook.local"||!uri.IsDefaultPort||
                        uri.Query.Length!=0||!System.Text.RegularExpressions.Regex.IsMatch(uri.AbsolutePath,@"\A/(?:index\.html|app\.css|(?:app|model|native|phase1|drafts|handoff)\.js|fonts/[A-Za-z0-9_-]+\.ttf)\z"))
                        e.Response=environment.CreateWebResourceResponse(null,403,"Forbidden","");
                };
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                core.WebMessageReceived+=OnMessage;
                core.Navigate(Origin);
                timer.Start();
            }catch(Exception e){MessageBox.Show("Kritado could not start its Windows webview.\n"+e.Message,"Kritado");exiting=true;Close();}
        }
        private void ToggleWidget(){
            if(checklist!=null&&!checklist.IsDisposed){
                if(checklist.Visible)checklist.Hide();
                else {checklist.Show();RefreshWidget();}
                return;
            }
            checklist=new ChecklistWindow(()=>{Reveal();Emit(new{@event="quickAdd"});},id=>Emit(new{@event="completeTask",id=id}),
                id=>{Reveal();Emit(new{@event="showTask",id=id});},ChangeWidgetSource,
                ()=>{Reveal();Emit(new{@event="openWidget",source=widgetSource});}){Font=Font};
            checklist.Show();RefreshWidget();
        }
        private void ChangeWidgetSource(string source){
            widgetSource=source;
            try{File.WriteAllText(widgetPreference,source);}
            catch(IOException){System.Diagnostics.Trace.WriteLine("Could not write widget preference.");}
            RefreshWidget();
        }
        private async void RefreshWidget(){
            if(checklist!=null&&!checklist.IsDisposed&&checklist.Visible){
                try{
                    widgetDay=DateTime.Today;
                    int revision=++widgetRevision;
                    string selected=widgetSource;
                    var rows=await Task.Run(()=>store.WidgetTasks(selected));
                    if(revision==widgetRevision&&!IsDisposed&&checklist!=null&&!checklist.IsDisposed&&checklist.Visible)checklist.ShowTasks(rows);
                }
                catch(IOException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            }
        }
        private async void CheckReminders(object sender,EventArgs e){
            if(checking)return;checking=true;
            try{
                if(widgetDay!=DateTime.Today)RefreshWidget();
                string focus=await Task.Run(()=>store.TakeFocusAlert());
                if(IsDisposed)return;
                if(focus!=null){latestFocus=true;tray.ShowBalloonTip(7000,focus,"Kritado",ToolTipIcon.Info);return;}
                if(reminderWindow!=null&&!reminderWindow.IsDisposed)return;
                var reminder=await Task.Run(()=>store.TakeDue());
                if(reminder==null||IsDisposed)return;
                latestFocus=false;latestReminder=reminder.Id;
                string title=reminder.Title.Length>58?reminder.Title.Substring(0,57)+"…":reminder.Title;
                tray.ShowBalloonTip(7000,title,"Kritado reminder",ToolTipIcon.Info);
                reminderWindow=new ReminderWindow(reminder,()=>{Reveal();Emit(new{@event="showTask",id=reminder.Id});},
                    ()=>{try{store.Snooze(reminder.Id);}catch(IOException){MessageBox.Show("Could not snooze the reminder.","Kritado");}},
                    ()=>Emit(new{@event="completeTask",id=reminder.Id})){Font=Font};
                reminderWindow.Show();
            }catch(Exception error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            finally{checking=false;}
        }
        private async void OnMessage(object sender,CoreWebView2WebMessageReceivedEventArgs e){
            if(e.Source!=Origin||working||e.WebMessageAsJson.Length>Store.MessageLimit)return;
            int id=0;working=true;
            try{
                var request=Store.Object(Store.Json().DeserializeObject(e.WebMessageAsJson));
                id=Convert.ToInt32(request["id"]);
                if(id<=0)return;
                var data=Store.Object(request["data"]);
                object value;
                switch(Store.Read(request,"command")){
                    case "ready":ready=true;value=initialLaunch==""?null:new{@event=initialLaunch,id=initialTaskId};break;
                    case "load":value=await Task.Run(()=>store.Load(false));break;
                    case "missedReminders":value=await Task.Run(()=>store.MissedReminders());break;
#if TESTING
                    case "widgetPreview":
                        var preview=await Task.Run(()=>store.WidgetTasks(Store.Read(data,"source")));
                        value=new {source=preview.Selected,rows=preview.Tasks.ConvertAll(task=>new{id=task.Id,completed=task.Completed})};break;
#endif
                    case "dismissMissed":
                        await Task.Run(()=>store.DismissMissed(Store.Read(data,"id")));
                        value=await Task.Run(()=>store.MissedReminders());break;
                    case "all":value=await Task.Run(()=>store.Load(true));break;
                    case "asset":value=await Task.Run(()=>store.Asset(Store.Read(data,"id")));break;
                    case "attachmentSize":value=await Task.Run(()=>store.AttachmentSize());break;
                    case "commit":await Task.Run(()=>store.Commit(data));RefreshWidget();value=true;break;
                    case "widget":ToggleWidget();value=null;break;
                    case "pick":value=await Pick(Store.Read(data,"purpose"));break;
                    case "export":value=await Export(data);break;
                    case "printChecklist":
                        web.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.System);value=true;break;
                    case "saveChecklistPdf":value=await SaveChecklistPdf();break;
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
                    case "enableTaskLinks":
#if TESTING
                        throw new ArgumentException("Task links can be registered in the regular build.");
#else
                        TaskLinks.Enable();value=true;break;
#endif
                    case "shareChecklist":
                        ShareChecklist(data);value=null;break;
                    case "dictation":value=await Dictate();break;
                    case "notifications":value="Reminders can appear while Kritado is open or in the notification area. Check Windows notification settings if an alert is hidden.";break;
                    default:throw new ArgumentException("Unsupported operation.");
                }
                Reply(new {id=id,ok=true,value=value});
            }catch(Exception error){
                System.Diagnostics.Trace.WriteLine(error.GetType().Name);
                if(id>0)Reply(new{id=id,ok=false,error=error is ArgumentException||error is IOException?error.Message:"The local operation could not be completed."});
            }finally{working=false;}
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
            bool backup=purpose=="backup", tasks=purpose=="tasks", calendar=purpose=="calendar";
            using(var dialog=new OpenFileDialog{CheckFileExists=true,Multiselect=false,Filter=backup?"Kritado backup (*.json)|*.json|All files (*.*)|*.*":tasks?"Task files (*.csv;*.txt)|*.csv;*.txt|All files (*.*)|*.*":calendar?"Calendar files (*.ics)|*.ics|All files (*.*)|*.*":"All files (*.*)|*.*"}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return null;
                string file=dialog.FileName;
                return await Task.Run<object>(()=>{
                    using(var input=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
                        int max=backup?Store.BackupLimit:(tasks||calendar)?2*1024*1024:Store.FileLimit;
                        if(input.Length>max)throw new IOException("The file is larger than the supported limit.");
                        byte[] bytes=new byte[(int)input.Length];int total=0,n;
                        while(total<bytes.Length&&(n=input.Read(bytes,total,bytes.Length-total))>0)total+=n;
                        if(total!=bytes.Length||input.ReadByte()!=-1)throw new IOException("The selected file changed while reading.");
                        string name=CleanName(Path.GetFileName(file));string mime;
                        switch(Path.GetExtension(name).ToLowerInvariant()){
                            case ".png":mime="image/png";break;
                            case ".jpg":case ".jpeg":mime="image/jpeg";break;
                            case ".webp":mime="image/webp";break;
                            case ".pdf":mime="application/pdf";break;
                            case ".txt":mime="text/plain";break;
                            case ".csv":mime="text/csv";break;
                            default:mime="application/octet-stream";break;
                        }
                        return new{name=name,mime=mime,content=Convert.ToBase64String(bytes)};
                    }
                });
            }
        }
        private async Task<bool> SaveChecklistPdf(){
#if TESTING
            return await WriteChecklistPdf(Path.Combine(Path.GetDirectoryName(widgetPreference),"verified-checklist.pdf"));
#else
            using(var dialog=new SaveFileDialog{FileName="kritado-checklist.pdf",Filter="PDF document (*.pdf)|*.pdf",AddExtension=true,DefaultExt="pdf",OverwritePrompt=true}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
                return await WriteChecklistPdf(dialog.FileName);
            }
#endif
        }
        private async Task<bool> WriteChecklistPdf(string file){
            string temporary=TemporaryExport(file);
            try{
                if(!await web.CoreWebView2.PrintToPdfAsync(temporary))throw new IOException("Could not generate the checklist PDF.");
                FinishExport(temporary,file);
            }finally{if(File.Exists(temporary))File.Delete(temporary);}
            return true;
        }
        private static string TemporaryExport(string path){
            return Path.Combine(Path.GetDirectoryName(path),".daybook-"+Guid.NewGuid().ToString("N")+".tmp");
        }
        private static void FinishExport(string temporary,string file){
            if(File.Exists(file))File.Replace(temporary,file,null);
            else File.Move(temporary,file);
        }
        private async Task<bool> Export(Dictionary<string,object> data){
            string name=CleanName(Store.Read(data,"name"));
            byte[] bytes=data.ContainsKey("base64")?Convert.FromBase64String(Store.Read(data,"base64")):Encoding.UTF8.GetBytes(Store.Read(data,"text"));
            if(bytes.Length>Store.BackupLimit)throw new IOException("The export is larger than the supported file limit.");
            using(var dialog=new SaveFileDialog{FileName=name,OverwritePrompt=true,AddExtension=false,Filter=name.EndsWith(".json")?"Kritado backup (*.json)|*.json":name.EndsWith(".png")?"PNG image (*.png)|*.png":name.EndsWith(".ics")?"Calendar event (*.ics)|*.ics":"All files (*.*)|*.*"}){
                if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
                string file=dialog.FileName;
                await Task.Run(()=>{
                    string temporary=TemporaryExport(file);
                    try {
                        using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            stream.Write(bytes,0,bytes.Length);stream.Flush(true);
                        }
                        FinishExport(temporary,file);
                    } finally { if(File.Exists(temporary))File.Delete(temporary); }
                });
                return true;
            }
        }
        private static string CleanName(string name){
            foreach(char invalid in Path.GetInvalidFileNameChars())name=name.Replace(invalid,'_');
            name=name.Trim().TrimEnd('.');
            if(System.Text.RegularExpressions.Regex.IsMatch(name,@"\A(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|\z)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))name="_"+name;
            return name.Length==0?"File":name.Substring(0,Math.Min(180,name.Length));
        }
        private void Reply(object value){
            if(!IsDisposed&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(Store.Json().Serialize(value));
        }
        private void Emit(object value){if(ready)Reply(value);}
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr handle,int id,uint modifier,uint key);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr handle,int id);
    }
}
