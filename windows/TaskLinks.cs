using System;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Daybook {
    internal static class TaskLinks {
#if TESTING
        internal const string WindowCaption="Kritado Test";
#else
        internal const string WindowCaption="Kritado";
#endif
        private const int CopyData=0x004a;
        private const int TaskLinkMessage=0x44424b;
        private const string Prefix="daybook-task://open/";
        private static readonly Regex Id=new Regex(@"\A[A-Za-z0-9:_-]{1,100}\z",RegexOptions.CultureInvariant);

        internal static string Parse(string link){
            if(link==null||!link.StartsWith(Prefix,StringComparison.Ordinal))return "";
            string id=link.Substring(Prefix.Length);
            return Id.IsMatch(id)?id:"";
        }
        private const string RegistrationPath=@"Software\Classes\daybook-task";
        private const string OwnerKey="Daybook.Owner", Owner="Daybook.Planner";

        internal static void Enable(){
            using(var existing=Registry.CurrentUser.OpenSubKey(RegistrationPath)){
                if(existing!=null&&!Object.Equals(existing.GetValue(OwnerKey),Owner))
                    throw new ArgumentException("Another application has registered this task link address.");
            }
            using(var key=Registry.CurrentUser.CreateSubKey(RegistrationPath)){
                key.SetValue(OwnerKey,Owner);
                key.SetValue("URL Protocol","");
                WriteRegistration(key);
            }
        }
        internal static void RefreshRegistration(){
            try{
                using(var key=Registry.CurrentUser.OpenSubKey(RegistrationPath,true)){
                    if(key!=null&&key.GetValue("URL Protocol")!=null&&Object.Equals(key.GetValue(OwnerKey),Owner))
                        WriteRegistration(key);
                }
            }catch(System.Security.SecurityException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(UnauthorizedAccessException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(System.IO.IOException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
        }
        private static void WriteRegistration(RegistryKey key){
            key.SetValue("","URL:Kritado Task");
            using(var command=key.CreateSubKey(@"shell\open\command"))
                command.SetValue("","\""+Application.ExecutablePath+"\" \"%1\"");
        }
        internal static bool Send(string id){
            IntPtr window=FindWindow(null,WindowCaption);
            if(window==IntPtr.Zero)return false;
            var text=Marshal.StringToHGlobalUni(id);
            try{
                var data=new CopyMessage{Kind=new IntPtr(TaskLinkMessage),Bytes=id.Length*2,Value=text};
                IntPtr result;
                return SendMessageTimeout(window,CopyData,IntPtr.Zero,ref data,2,700,out result)!=IntPtr.Zero&&result==new IntPtr(1);
            }finally{Marshal.FreeHGlobal(text);}
        }
        internal static string Receive(Message message){
            if(message.Msg!=CopyData||message.LParam==IntPtr.Zero)return "";
            var value=(CopyMessage)Marshal.PtrToStructure(message.LParam,typeof(CopyMessage));
            if(value.Kind!=new IntPtr(TaskLinkMessage)||value.Bytes<2||value.Bytes>200||value.Bytes%2!=0||value.Value==IntPtr.Zero)return "";
            string id=Marshal.PtrToStringUni(value.Value,value.Bytes/2);
            return Id.IsMatch(id)?id:"";
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct CopyMessage { internal IntPtr Kind;internal int Bytes;internal IntPtr Value; }
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className,string title);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        private static extern IntPtr SendMessageTimeout(IntPtr window,uint message,IntPtr wParam,ref CopyMessage data,uint flags,uint timeout,out IntPtr result);
    }
}
