using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Windows.Forms;

namespace Kritado {
    // Only the next time and executable are registered with the current user's Task Scheduler.
    internal sealed class ReminderWake {
        private readonly string name, arguments;
        internal ReminderWake(string profile){
            name="Kritado Reminder "+WindowsIdentity.GetCurrent().User.Value;
            arguments="--reminders";
#if TESTING
            using(var hash=System.Security.Cryptography.SHA256.Create()){
                var bytes=hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(Path.GetFullPath(profile)));
                name+=" Test "+BitConverter.ToString(bytes,0,8);
            }
            arguments+=" \""+Path.GetFullPath(profile)+"\"";
#endif
        }
        internal void Schedule(DateTime? next){
            dynamic service=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service",true));
            try {
                service.Connect();
                dynamic folder=service.GetFolder(@"\");
                if(!next.HasValue){
                    try{folder.DeleteTask(name,0);}catch(FileNotFoundException){}catch(COMException error){if(error.ErrorCode!=unchecked((int)0x80070002))throw;}
                    return;
                }
                DateTime at=next.Value;
                if(at<DateTime.Now.AddSeconds(8))at=DateTime.Now.AddSeconds(8);
                dynamic task=service.NewTask(0);
                task.Principal.UserId=WindowsIdentity.GetCurrent().User.Value;
                task.Principal.LogonType=3; // Interactive token, never store credentials.
                task.Principal.RunLevel=0;
                task.Settings.StartWhenAvailable=true;
                task.Settings.DisallowStartIfOnBatteries=false;
                task.Settings.StopIfGoingOnBatteries=false;
                task.Settings.ExecutionTimeLimit="PT0S";
                dynamic trigger=task.Triggers.Create(1);
                trigger.StartBoundary=at.ToString("yyyy-MM-ddTHH:mm:ss",CultureInfo.InvariantCulture);
                dynamic action=task.Actions.Create(0);
                action.Path=Application.ExecutablePath;
                action.Arguments=arguments;
                folder.RegisterTaskDefinition(name,task,6,null,null,3);
            } finally {Marshal.FinalReleaseComObject(service);}
        }
    }
}
