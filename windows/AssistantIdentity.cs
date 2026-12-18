// Shared by the signed desktop app and its console companion.
// Both ends verify the OS-reported peer before sending any user content.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Kritado {
    internal static class AssistantIdentity {
        [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe,out int pid);
        [DllImport("kernel32.dll")] static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out int pid);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern int GetPackageFullName(IntPtr process,ref int size,StringBuilder name);
        [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process,int access,out IntPtr token);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process,int info,
            [Out] IntPtr[] buffer,int bytes,out int written);

        internal static string Profile(){
#if TESTING
            var path=Environment.GetEnvironmentVariable("KRITADO_TEST_PROFILE");
            if(String.IsNullOrEmpty(path)||!Path.IsPathRooted(path))return "";
            return Path.GetFullPath(path);
#else
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Kritado");
#endif
        }
        static string Package(Process process){
            int size=512;
            var name=new StringBuilder(size);
            return GetPackageFullName(process.Handle,ref size,name)==0?name.ToString():"";
        }
        static string Root {
            get {
                var path=AppDomain.CurrentDomain.BaseDirectory;
#if NET
                return Path.GetFullPath(Path.Combine(path,".."));
#else
                return path;
#endif
            }
        }
        internal static string Helper {get{return Path.Combine(Root,"assistant","Kritado.Assistant.exe");}}
        static string Host {get{return Path.Combine(Root,"Kritado.exe");}}
        static string Image(Process process){
            var module=process.MainModule;
            return module==null?"":module.FileName;
        }
        internal static bool Available(string profile){
            if(String.IsNullOrEmpty(profile)||!String.Equals(profile,Profile(),StringComparison.OrdinalIgnoreCase)||
                !File.Exists(Helper)||!File.Exists(Host))return false;
            using(var self=Process.GetCurrentProcess()){
#if NET
                if(!String.Equals(Image(self),Helper,StringComparison.OrdinalIgnoreCase))return false;
#else
                if(!String.Equals(Image(self),Host,StringComparison.OrdinalIgnoreCase))return false;
#endif
#if TESTING
                return true;
#else
                return Package(self).Length>0;
#endif
            }
        }
        static bool Matches(Process peer,string expected){
            using(var self=Process.GetCurrentProcess()){
                if(self.SessionId!=peer.SessionId||!String.Equals(Image(peer),expected,StringComparison.OrdinalIgnoreCase))return false;
#if !TESTING
                var package=Package(self);
                if(package.Length==0||package!=Package(peer))return false;
#endif
                IntPtr token;
                if(!OpenProcessToken(peer.Handle,8,out token))return false;
                try {
                    using(var owner=new WindowsIdentity(token))
                    using(var caller=WindowsIdentity.GetCurrent()){
                        var user=owner.User;
                        var other=caller.User;
                        return user!=null&&other!=null&&user.Equals(other);
                    }
                }finally{CloseHandle(token);}
            }
        }
        // The label and path in a request are never trusted as identity.
        static string Parent(Process process){
            var info=new IntPtr[6];int bytes;
            if(NtQueryInformationProcess(process.Handle,0,info,info.Length*IntPtr.Size,out bytes)!=0||
                bytes!=info.Length*IntPtr.Size)return "";
            using(var parent=Process.GetProcessById(info[5].ToInt32())){
                if(parent.SessionId!=process.SessionId||parent.StartTime>process.StartTime)return "";
                var path=Image(parent);
                if(path.Length>1024||!Path.IsPathRooted(path))return "";
                foreach(var c in path)
                    if(Char.IsControl(c)||Char.GetUnicodeCategory(c)==System.Globalization.UnicodeCategory.Format)return "";
                return path;
            }
        }
        internal static string ClientPath(){
            using(var self=Process.GetCurrentProcess())return Parent(self);
        }
        internal static string VerifiedClient(SafePipeHandle pipe){
            int id;
            if(!GetNamedPipeClientProcessId(pipe,out id))return "";
            using(var peer=Process.GetProcessById(id))
                return Matches(peer,Helper)?Parent(peer):"";
        }
        internal static bool IsServer(SafePipeHandle pipe){
            int id;
            if(!GetNamedPipeServerProcessId(pipe,out id))return false;
            using(var peer=Process.GetProcessById(id))return Matches(peer,Host);
        }
        internal static byte[] Digest(string text){
            using(var hash=SHA256.Create())return hash.ComputeHash(Encoding.UTF8.GetBytes(text));
        }
        internal static string PipeName(string profile){
            using(var self=Process.GetCurrentProcess())
            using(var owner=WindowsIdentity.GetCurrent())
                return "Kritado-"+BitConverter.ToString(Digest(owner.User+"\n"+self.SessionId+"\n"+
                    Path.GetFullPath(profile).TrimEnd('\\').ToUpperInvariant())).Replace("-","");
        }
        internal static string Marker(string profile){return Path.Combine(profile,"assistant.enabled");}
        internal static bool Enabled(string profile){return Available(profile)&&File.Exists(Marker(profile));}
        internal static string KeyPath(string profile,string connectionId){
            return Path.Combine(profile,"assistant-"+Guid.ParseExact(connectionId,"D").ToString("D")+".key");
        }
        internal static string Credential(string profile,string connectionId,string client){
            var file=KeyPath(profile,connectionId);
            if(!File.Exists(file))return "";
            try {
                if(new FileInfo(file).Length>4096)return "";
                var key=ProtectedData.Unprotect(File.ReadAllBytes(file),Digest(connectionId+"\n"+client),DataProtectionScope.CurrentUser);
                return key.Length==32?Convert.ToBase64String(key):"";
            }catch(CryptographicException){return "";}
        }
        [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(int flags,bool inherit,int access);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr desktop,
            int index,StringBuilder data,int length,out int needed);
        [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
        internal static bool Unlocked(){
            var desktop=OpenInputDesktop(0,false,1);
            if(desktop==IntPtr.Zero)return false;
            try {
                var name=new StringBuilder(64);int needed;
                return GetUserObjectInformation(desktop,2,name,128,out needed)&&
                    String.Equals(name.ToString(),"Default",StringComparison.OrdinalIgnoreCase);
            }finally{CloseDesktop(desktop);}
        }
        internal static bool Launch(string profile){
            if(!Enabled(profile)||!Unlocked())return false;
            using(var child=Process.Start(new ProcessStartInfo(Host){WorkingDirectory=Root,UseShellExecute=false}))
                return child!=null;
        }
    }
}
