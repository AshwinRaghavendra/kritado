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
        internal const string Uuid=@"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
        const string Clock="[1-9][0-9]{0,14}";
        const string Sequence=Uuid+"-"+Uuid+"-"+Clock;
        internal const string Log="d-"+Sequence+"[.]klog";
        internal const string Removable="(?:k3-"+Uuid+"-"+Clock+"[.]bin|"+Log+")";
        internal const string Marker="kritado-workspace-v[23][.]bin";
        internal const string ObjectName="(?:k[23]-"+Uuid+"-"+Clock+"[.]bin|file3-[a-f0-9]{64}[.]bin|"+
            Log+"|s-"+Sequence+"[.]kpack|p-"+Uuid+"-[a-f0-9]{64}[.]kblob)";
        // The generation prefix and protocol 7 object must name the same workspace.
        internal const string GoogleName=@"\A(?:qa-"+Uuid+"-)?(?:"+Marker+"|g-("+Uuid+@")-(?=[sdp]-\1-|k[23]-|file3-)"+ObjectName+@")\z";
        const int BlobLimit=4*1024*1024;
        internal static bool IsMarker(string name){return name.EndsWith("kritado-workspace-v3.bin",StringComparison.Ordinal);}
        static bool Blob(string name){return name.EndsWith(".kblob",StringComparison.Ordinal);}
        internal static int DownloadLimit(string name){
            if(Blob(name))return BlobLimit;
            return name.EndsWith(".kpack",StringComparison.Ordinal)||name.EndsWith(".klog",StringComparison.Ordinal)?1700000:1800000;
        }
        internal static void CheckMarker(string text){
            const string pattern=@"\A\{""format"":""kritado-sync-(?:text-)?7"",""id"":"""+Uuid+@""",""key"":""([A-Za-z0-9+/]{43}=)""\}\z";
            var match=Regex.Match(text,pattern);
            string key=match.Groups[1].Value;
            if(!match.Success||Convert.ToBase64String(Convert.FromBase64String(key))!=key)
                throw new ArgumentException("Invalid workspace marker.");
        }
        internal static byte[] Upload(string text,string name){
            bool blob=Blob(name);
            if(text.Length==0||text.Length>(blob?3+4*((BlobLimit-3+2)/3):1700000)||
                name.EndsWith("kritado-workspace-v2.bin",StringComparison.Ordinal))
                throw new ArgumentException("Invalid sync upload.");
            if(!text.StartsWith("K4.",StringComparison.Ordinal)){
                if(blob||text.Length%4!=0||!Regex.IsMatch(text,@"\A[A-Za-z0-9+/]+={0,2}\z"))throw new ArgumentException("Invalid encrypted file.");
                if(name.EndsWith(".klog",StringComparison.Ordinal)||name.EndsWith(".kpack",StringComparison.Ordinal)){
                    string tail=text.Substring(text.Length-4);
                    if(text.Length<40||Convert.ToBase64String(Convert.FromBase64String(tail))!=tail)
                        throw new ArgumentException("Invalid encrypted sync metadata.");
                }
                return Encoding.ASCII.GetBytes(text);
            }
            string encoded=text.Substring(3);
            if(!blob&&!Regex.IsMatch(name,@"(?:^|-)file3-[a-f0-9]{64}\.bin\z")||encoded.Length%4!=0||
                !Regex.IsMatch(encoded,@"\A[A-Za-z0-9+/]+={0,2}\z"))throw new ArgumentException("Invalid encrypted file part.");
            byte[] part=Convert.FromBase64String(encoded);
            if(part.Length<28||part.Length+3>BlobLimit||Convert.ToBase64String(part)!=encoded)throw new ArgumentException("Invalid encrypted file part.");
            var bytes=new byte[part.Length+3];
            bytes[0]=(byte)'K';bytes[1]=(byte)'4';bytes[2]=(byte)'.';
            Buffer.BlockCopy(part,0,bytes,3,part.Length);
            return bytes;
        }
        internal static string Download(byte[] bytes,string name=""){
            bool blob=Blob(name);
            if(bytes.Length>=3&&bytes[0]=='K'&&bytes[1]=='4'&&bytes[2]=='.'){
                if(bytes.Length<31||bytes.Length>(blob?BlobLimit:1275000)||
                    !blob&&name!=""&&!Regex.IsMatch(name,@"(?:^|-)file3-[a-f0-9]{64}\.bin\z"))throw new IOException("Invalid encrypted file part.");
                return "K4."+Convert.ToBase64String(bytes,3,bytes.Length-3);
            }
            if(blob)throw new IOException("Invalid encrypted file part.");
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
            byte[] upload=null;bool streamed=false;
            string batchPath=@"/v1[.]0/me/drive/special/approot:/",name="";
#if TESTING
            batchPath+="(?:qa-"+DriveFileBody.Uuid+"-)?";
#endif
            bool remove=method=="DELETE"&&uri.Host=="graph.microsoft.com"&&uri.Query==""&&body==""&&token.Length>0&&
                Regex.IsMatch(uri.AbsolutePath,"^"+batchPath+DriveFileBody.Removable+@"\z")&&
                Regex.IsMatch(Store.Read(d,"ifMatch"),"^\"[!#-~]{1,200}\"\\z");
            if(graph&&uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal)){
                var file=Regex.Match(uri.AbsolutePath,"^"+batchPath+"("+DriveFileBody.Marker+"|"+DriveFileBody.ObjectName+@"):/content\z");
                if(!file.Success)throw new ArgumentException("Invalid OneDrive filename.");
                name=file.Groups[1].Value;
                if(method=="GET"&&uri.Query!="")throw new ArgumentException("Invalid OneDrive download.");
                if(method=="PUT"){
                    if(uri.Query!="?@microsoft.graph.conflictBehavior=fail")throw new ArgumentException("Invalid OneDrive upload.");
                    if(DriveFileBody.IsMarker(name))DriveFileBody.CheckMarker(body);
                    else if(name.EndsWith(".kblob",StringComparison.Ordinal)&&body.StartsWith("stream:",StringComparison.Ordinal))streamed=true;
                    else upload=DriveFileBody.Upload(body,name);
                }
            }
            if(method=="PUT"&&!uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal))throw new ArgumentException("Invalid OneDrive upload.");
            if((int)ServicePointManager.SecurityProtocol!=0)ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
            if((graph||remove||todo)&&(token.Length==0||method=="GET"&&body!=""))throw new ArgumentException("Invalid Graph request.");
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||uri.Fragment!=""||!(todo||remove||auth&&method=="POST"||graph&&(method=="GET"||method=="PUT")))throw new ArgumentException("Invalid Microsoft request.");
            bool download=graph&&method=="GET"&&uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal);
            for(int redirects=0;redirects<4;redirects++){
                var req=(HttpWebRequest)WebRequest.Create(uri);
                if(graph&&req.ServicePoint.ConnectionLimit<8)req.ServicePoint.ConnectionLimit=8;
                req.AllowAutoRedirect=false;req.Method=method;req.Timeout=20000;req.ReadWriteTimeout=20000;
                if((todo||graph||remove)&&redirects==0)req.Headers["Authorization"]="Bearer "+token;
                if(remove)req.Headers["If-Match"]=Store.Read(d,"ifMatch");
                if(streamed){
                    req.ContentType="application/octet-stream";
                    BlobTransfer.Upload(req,body,name);
                }else if(method=="PUT"||method=="POST"){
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
                        if(download&&status==200&&Store.Flag(d,"stream")&&name.EndsWith(".kblob",StringComparison.Ordinal))
                            return new {status=status,body=BlobTransfer.Receive(input),retryAfter=response.Headers["Retry-After"]};
                        int limit=download&&status==200?DriveFileBody.DownloadLimit(name):1800000;
                        var chunk=new byte[8192];int n;
                        while((n=input.Read(chunk,0,chunk.Length))>0){
                            if(buffer.Length+n>limit)throw new IOException("OneDrive response is too large.");
                            buffer.Write(chunk,0,n);
                        }
                        var bytes=buffer.ToArray();
                        string text=download&&status==200?DriveFileBody.Download(bytes,name):new UTF8Encoding(false,true).GetString(bytes);
                        return new {status=status,body=text,retryAfter=response.Headers["Retry-After"]};
                    }
                }
            }
            throw new IOException("Too many OneDrive redirects.");
        }
    }
}
