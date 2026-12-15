using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Kritado {
    // K4 encrypted parts use Base64 only across the JSON bridge. Keep legacy
    // envelopes, workspace markers, metadata and authentication text intact.
    internal static class DriveFileBody {
        internal static byte[] Upload(string text,string name){
            if(!text.StartsWith("K4.",StringComparison.Ordinal)){
                if(text.Length%4!=0||!Regex.IsMatch(text,@"\A[A-Za-z0-9+/]+={0,2}\z"))throw new ArgumentException("Invalid encrypted file.");
                return Encoding.ASCII.GetBytes(text);
            }
            string encoded=text.Substring(3);
            if(!Regex.IsMatch(name,@"(?:^|-)file3-[a-f0-9]{64}\.bin\z")||encoded.Length%4!=0||
                !Regex.IsMatch(encoded,@"\A[A-Za-z0-9+/]+={0,2}\z"))throw new ArgumentException("Invalid encrypted file part.");
            byte[] part=Convert.FromBase64String(encoded);
            if(part.Length<28)throw new ArgumentException("Incomplete encrypted file part.");
            var bytes=new byte[part.Length+3];
            bytes[0]=(byte)'K';bytes[1]=(byte)'4';bytes[2]=(byte)'.';
            Buffer.BlockCopy(part,0,bytes,3,part.Length);
            return bytes;
        }
        internal static string Download(byte[] bytes){
            if(bytes.Length>=3&&bytes[0]=='K'&&bytes[1]=='4'&&bytes[2]=='.'){
                if(bytes.Length<31||bytes.Length>1275000)throw new IOException("Invalid encrypted file part.");
                return "K4."+Convert.ToBase64String(bytes,3,bytes.Length-3);
            }
            return new UTF8Encoding(false,true).GetString(bytes);
        }
    }

    internal static class OneDriveHttp {
        internal static bool DownloadAllowed(Uri uri){
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||uri.Fragment!="")return false;
            string host=uri.IdnHost.ToLowerInvariant();
            return host=="my.microsoftpersonalcontent.com"||host.EndsWith(".files.1drv.com",StringComparison.Ordinal)||
                host=="onedrive.live.com"||host.EndsWith(".onedrive.live.com",StringComparison.Ordinal)||
                host=="storage.live.com"||host.EndsWith(".storage.live.com",StringComparison.Ordinal)||
                host=="storage.msn.com"||host.EndsWith(".storage.msn.com",StringComparison.Ordinal)||host.EndsWith(".livefilestore.com",StringComparison.Ordinal);
        }
        // Windows interactive sign-in uses the native account picker; older saved connections can renew their app-folder grant.
        internal static bool RefreshFormAllowed(string body){
            if(body.Length==0||body.Length>64000)return false;
            var pairs=body.Split('&');
            if(pairs.Length!=4)return false;
            var fields=new Dictionary<string,object>(StringComparer.Ordinal);
            foreach(string pair in pairs){
                int at=pair.IndexOf('=');
                if(at<1)return false;
                string key=WebUtility.UrlDecode(pair.Substring(0,at)),value=WebUtility.UrlDecode(pair.Substring(at+1));
                if(fields.ContainsKey(key)||String.IsNullOrEmpty(value))return false;
                fields.Add(key,value);
            }
            return Store.Read(fields,"client_id")=="42fdad43-6ebc-411d-8b78-e119f6703c53"&&
                Store.Read(fields,"grant_type")=="refresh_token"&&fields.ContainsKey("refresh_token")&&
                Store.Read(fields,"scope")=="https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access";
        }
        internal static object Send(Dictionary<string,object> d,bool todo=false){
            string address=Store.Read(d,"url"),method=todo?"GET":Store.Read(d,"method"),token=Store.Read(d,"token"),body=Store.Read(d,"body");
            if(address.Length>32768||token.Length>64000||!Regex.IsMatch(token,@"\A[!-~]*\z"))throw new ArgumentException("Invalid Microsoft request.");
            Uri uri=new Uri(address,UriKind.Absolute);
            const string todoId=@"(?:[A-Za-z0-9_=.~+-]|%3[Dd]|%2[Bb])+";
            const string todoPath=@"^/v1[.]0/me/todo/lists(?:/"+todoId+"/tasks(?:/"+todoId+@"/checklistItems)?)?\z";
            if(todo&&(uri.Host!="graph.microsoft.com"||!Regex.IsMatch(uri.AbsolutePath,todoPath)||uri.Fragment!=""||token.Length==0||body!=""))
                throw new ArgumentException("Invalid Microsoft To Do read.");
            bool auth=uri.Host=="login.microsoftonline.com"&&uri.AbsolutePath=="/consumers/oauth2/v2.0/token";
            if(auth&&(uri.Query!=""||token.Length!=0||!RefreshFormAllowed(body)))throw new ArgumentException("Invalid Microsoft token request.");
            const string itemId=@"(?:[A-Za-z0-9!_.:-]|%21|%3[Aa]){1,512}";
            const string graphPath=@"/v1[.]0/(?:me/drive/special/approot(?:/children|:/[A-Za-z0-9.-]+:/content)?|(?:drives/"+itemId+"|me/drive)/items/"+itemId+"/children)";
            bool graph=uri.Host=="graph.microsoft.com"&&System.Text.RegularExpressions.Regex.IsMatch(uri.AbsolutePath,"^"+graphPath+"$");
            byte[] upload=null;
            const string actorPattern=@"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
            string batchPath=@"/v1[.]0/me/drive/special/approot:/";
#if TESTING
            batchPath+="(?:qa-"+actorPattern+"-)?";
#endif
            bool remove=method=="DELETE"&&uri.Host=="graph.microsoft.com"&&uri.Query==""&&body==""&&token.Length>0&&
                Regex.IsMatch(uri.AbsolutePath,"^"+batchPath+"k3-"+actorPattern+@"-[1-9][0-9]{0,14}[.]bin\z")&&
                Regex.IsMatch(Store.Read(d,"ifMatch"),"^\"[!#-~]{1,200}\"\\z");
            if(graph&&uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal)){
                const string uuid=@"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
                string namePattern=@"(?:kritado-workspace-v2|k[23]-"+uuid+@"-[1-9][0-9]{0,14}|file3-[a-f0-9]{64})[.]bin";
#if TESTING
                namePattern=@"(?:qa-"+uuid+@"-)?"+namePattern;
#endif
                if(!Regex.IsMatch(uri.AbsolutePath,@"^/v1[.]0/me/drive/special/approot:/"+namePattern+@":/content\z"))throw new ArgumentException("Invalid OneDrive filename.");
                if(method=="GET"&&uri.Query!="")throw new ArgumentException("Invalid OneDrive download.");
                if(method=="PUT"){
                    if(uri.Query!="?@microsoft.graph.conflictBehavior=fail"||body.Length>1700000||body.Length==0)throw new ArgumentException("Invalid OneDrive upload.");
                    if(uri.AbsolutePath.EndsWith("kritado-workspace-v2.bin:/content",StringComparison.Ordinal)){
                        if(!Regex.IsMatch(body,"^\\{\"format\":\"kritado-sync-(?:2|4|text-1|text-4)\",\"id\":\""+uuid+"\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}\\z"))
                            throw new ArgumentException("Invalid OneDrive marker.");
                    }else upload=DriveFileBody.Upload(body,uri.AbsolutePath.Split(':')[1].TrimStart('/'));
                }
            }
            if(method=="PUT"&&!uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal))throw new ArgumentException("Invalid OneDrive upload.");
            if((int)ServicePointManager.SecurityProtocol!=0)ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
            if((graph||remove||todo)&&(token.Length==0||method=="GET"&&body!=""))throw new ArgumentException("Invalid Graph request.");
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||uri.Fragment!=""||!(todo||remove||auth&&method=="POST"||graph&&(method=="GET"||method=="PUT")))throw new ArgumentException("Invalid Microsoft request.");
            bool download=graph&&method=="GET"&&uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal);
            for(int redirects=0;redirects<4;redirects++){
                var req=(HttpWebRequest)WebRequest.Create(uri);
                req.AllowAutoRedirect=false;req.Method=method;req.Timeout=20000;req.ReadWriteTimeout=20000;
                if((todo||graph||remove)&&redirects==0)req.Headers["Authorization"]="Bearer "+token;
                if(remove)req.Headers["If-Match"]=Store.Read(d,"ifMatch");
                if(method=="PUT"||method=="POST"){
                    req.ContentType=auth?"application/x-www-form-urlencoded":upload==null?"text/plain":"application/octet-stream";
                    var bytes=upload??Encoding.UTF8.GetBytes(body);req.ContentLength=bytes.Length;
                    using(var stream=req.GetRequestStream())stream.Write(bytes,0,bytes.Length);
                }
                HttpWebResponse response;
                try{response=(HttpWebResponse)req.GetResponse();}
                catch(WebException ex){response=ex.Response as HttpWebResponse;if(response==null)throw new IOException("OneDrive is unreachable. Check your connection.");}
                using(response){
                    int status=(int)response.StatusCode;
                    if(status>=300&&status<400&&download){
                        string location=response.Headers["Location"];
                        if(String.IsNullOrEmpty(location)||location.Length>32768||!Uri.TryCreate(uri,location,out uri)||!DownloadAllowed(uri))throw new IOException("Invalid download redirect.");
                        continue;
                    }
                    using(var input=response.GetResponseStream())
                    using(var buffer=new MemoryStream()){
                        var chunk=new byte[8192];int n;
                        while((n=input.Read(chunk,0,chunk.Length))>0){
                            if(buffer.Length+n>1800000)throw new IOException("OneDrive response is too large.");
                            buffer.Write(chunk,0,n);
                        }
                        var bytes=buffer.ToArray();
                        string text=download&&status==200?DriveFileBody.Download(bytes):new UTF8Encoding(false,true).GetString(bytes);
                        return new {status=status,body=text,retryAfter=response.Headers["Retry-After"]};
                    }
                }
            }
            throw new IOException("Too many OneDrive redirects.");
        }
    }
}
