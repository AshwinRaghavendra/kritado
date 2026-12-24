using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Kritado {
    internal sealed class GoogleDrive {
        const string Scope="https://www.googleapis.com/auth/drive.appdata";
        readonly string cache;
        readonly Dictionary<string,object> client;
        string access="",pendingRefresh="";
        DateTime expires;
        internal GoogleDrive(string profile){
            cache=Path.Combine(profile,"google-drive.bin");
            using(var stream=typeof(GoogleDrive).Assembly.GetManifestResourceStream("kritado.google-desktop")){
                if(stream!=null)using(var reader=new StreamReader(stream))client=Store.Object(Store.Json().DeserializeObject(reader.ReadToEnd()));
            }
        }
        internal bool Available { get{return client!=null;} }
        static string Encode(byte[] b){return Convert.ToBase64String(b).TrimEnd('=').Replace('+','-').Replace('/','_');}
        static string Nonce(){var b=new byte[32];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(b);return Encode(b);}
        static string Form(Dictionary<string,string> fields){
            var pairs=new List<string>();foreach(var f in fields)pairs.Add(Uri.EscapeDataString(f.Key)+"="+Uri.EscapeDataString(f.Value));return String.Join("&",pairs);
        }
        sealed class Response {public int status{get;set;} public string body{get;set;} public string retryAfter{get;set;}}
        static Response Send(string url,string token,string type,string body,string method=null,byte[] upload=null,string mediaName=null,string handle=null,byte[] head=null,byte[] tail=null,bool streamRead=false){
            var req=(HttpWebRequest)WebRequest.Create(url);
            if(method!=null)req.Method=method;
            req.AllowAutoRedirect=false;req.Timeout=25000;req.ReadWriteTimeout=25000;
            if(token!="")req.Headers["Authorization"]="Bearer "+token;
            if(handle!=null){
                req.Method="POST";req.ContentType=type;
                BlobTransfer.Upload(req,handle,mediaName,head,tail);
            }else if(body!=null||upload!=null){
                req.Method="POST";req.ContentType=type;
                var bytes=upload??Encoding.UTF8.GetBytes(body);req.ContentLength=bytes.Length;
                using(var output=req.GetRequestStream())output.Write(bytes,0,bytes.Length);
            }
            HttpWebResponse res;
            try{res=(HttpWebResponse)req.GetResponse();}catch(WebException e){res=e.Response as HttpWebResponse;if(res==null)throw new IOException("Google Drive is unreachable. Your edits are saved locally.");}
            using(res)using(var stream=res.GetResponseStream())using(var buffer=new MemoryStream()){
                bool download=handle==null&&mediaName!=null&&res.StatusCode==HttpStatusCode.OK;
                if(download&&streamRead&&mediaName.EndsWith(".kblob",StringComparison.Ordinal))
                    return new Response{status=200,body=BlobTransfer.Receive(stream)};
                int limit=download?DriveFileBody.DownloadLimit(mediaName):1800000;
                var b=new byte[8192];int n;while((n=stream.Read(b,0,b.Length))>0){if(buffer.Length+n>limit)throw new IOException("Google response exceeds the sync limit.");buffer.Write(b,0,n);}
                var bytes=buffer.ToArray();
                string text=download?DriveFileBody.Download(bytes,mediaName):Encoding.UTF8.GetString(bytes);
                return new Response{status=(int)res.StatusCode,body=text,retryAfter=res.Headers["Retry-After"]};
            }
        }
        static void WritePage(Stream stream,string headers,string body){
            byte[] bytes=Encoding.UTF8.GetBytes(body);
            byte[] head=Encoding.ASCII.GetBytes(headers+"\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\nContent-Length: "+bytes.Length+"\r\n\r\n");
            stream.Write(head,0,head.Length);stream.Write(bytes,0,bytes.Length);
        }
        static string ReadTarget(TcpClient socket,Uri host){
            socket.ReceiveTimeout=1500;socket.SendTimeout=1500;
            var stream=socket.GetStream();var headers=new StringBuilder();
            var limit=Stopwatch.StartNew();
            while(headers.Length<8192&&limit.ElapsedMilliseconds<2000){
                int b=stream.ReadByte();if(b<0)return null;headers.Append((char)b);
                if(b!=10||!headers.ToString().EndsWith("\r\n\r\n",StringComparison.Ordinal))continue;
                string[] lines=headers.ToString().Split(new[]{"\r\n"},StringSplitOptions.None);
                string[] first=lines[0].Split(' ');
                return first.Length==3&&first[0]=="GET"&&Array.Exists(lines,line=>line.Equals("Host: "+host.Authority,StringComparison.OrdinalIgnoreCase))?first[1]:null;
            }
            return null;
        }
        static void ReturnPage(TcpListener listener,Uri host,bool cancelled){
            var elapsed=Stopwatch.StartNew();
            while(elapsed.ElapsedMilliseconds<3000){
                var wait=listener.AcceptTcpClientAsync();int remaining=(int)Math.Max(0,3000-elapsed.ElapsedMilliseconds);
                if(!wait.Wait(remaining))return;
                using(var socket=wait.Result){
                    try{
                        if(ReadTarget(socket,host)!="/sign-in/complete")continue;
                        string nonce=Nonce(),page;
                        using(var resource=typeof(GoogleDrive).Assembly.GetManifestResourceStream("kritado.google-return"))
                        using(var reader=new StreamReader(resource))page=reader.ReadToEnd();
                        page=page.Replace("@NONCE@",nonce).Replace("@TITLE@",cancelled?"Sign-in cancelled":"Continue in Kritado")
                            .Replace("@MESSAGE@",cancelled?"You can close this tab. To try again, open Cloud sync in Kritado.":"You can close this tab and return to the app to finish connecting Google Drive.");
                        WritePage(socket.GetStream(),"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",page);
                        return;
                    }catch(IOException){/* A closed browser tab does not cancel a valid authorization. */}
                }
            }
        }
        string Code(string redirect,TcpListener listener,string state,string challenge){
            var fields=new Dictionary<string,string>{{"client_id",Store.Read(client,"client_id")},{"redirect_uri",redirect},{"response_type","code"},{"scope",Scope},{"state",state},{"code_challenge",challenge},{"code_challenge_method","S256"},{"access_type","offline"},{"prompt","select_account consent"}};
            Process.Start(new ProcessStartInfo("https://accounts.google.com/o/oauth2/v2/auth?"+Form(fields)){UseShellExecute=true});
            return ReceiveCode(redirect,listener,state);
        }
        static string ReceiveCode(string redirect,TcpListener listener,string state){
            var deadline=DateTime.UtcNow.AddMinutes(15);
            while(DateTime.UtcNow<deadline){
                var wait=listener.AcceptTcpClientAsync();
                TimeSpan remaining=deadline-DateTime.UtcNow;if(remaining<=TimeSpan.Zero||!wait.Wait(remaining))break;
                var host=new Uri(redirect);
                string code;
                using(var socket=wait.Result){
                    string target;
                    try{target=ReadTarget(socket,host);}
                    catch(IOException){continue;}
                    if(target==null||!target.StartsWith("/callback?",StringComparison.Ordinal))continue;
                    var query=System.Web.HttpUtility.ParseQueryString(target.Substring(10));
                    if(query["state"]!=state)continue;
                    code=query["code"];
                    try{WritePage(socket.GetStream(),"HTTP/1.1 303 See Other\r\nLocation: /sign-in/complete","");}catch(IOException){}
                }
                ReturnPage(listener,host,String.IsNullOrEmpty(code));
                if(String.IsNullOrEmpty(code))throw new IOException("Google sign-in was cancelled.");
                return code;
            }
            throw new IOException("Google sign-in expired. Try again.");
        }
        internal void Authorize(bool interactive){
            if(!Available)throw new IOException("This build needs a Google desktop client.");
            if(!interactive&&access!=""&&DateTime.UtcNow<expires)return;
            if(!interactive&&pendingRefresh!="")throw new IOException("This Google sign-in expired. Sign in again.");
            if(interactive)CancelAuthorization();
            var fields=new Dictionary<string,string>{{"client_id",Store.Read(client,"client_id")},{"client_secret",Store.Read(client,"client_secret")}};
            if(interactive){
                var listener=new TcpListener(IPAddress.Loopback,0);listener.ExclusiveAddressUse=true;listener.Start();
                try{
                    string verifier=Nonce(),state=Nonce(),redirect="http://127.0.0.1:"+((IPEndPoint)listener.LocalEndpoint).Port+"/callback";
                    string challenge;using(var hash=SHA256.Create())challenge=Encode(hash.ComputeHash(Encoding.ASCII.GetBytes(verifier)));
                    fields.Add("code",Code(redirect,listener,state,challenge));fields.Add("code_verifier",verifier);
                    fields.Add("redirect_uri",redirect);fields.Add("grant_type","authorization_code");
                }finally{listener.Stop();}
            }else{
                if(!File.Exists(cache))throw new IOException("Sign in to Google Drive again.");
                fields.Add("grant_type","refresh_token");fields.Add("refresh_token",LocalProtection.Decrypt(File.ReadAllText(cache)));
            }
            var res=Send("https://oauth2.googleapis.com/token","","application/x-www-form-urlencoded",Form(fields));
            if(res.status!=200)throw new IOException("Google could not renew this connection. Sign in again.");
            var data=Store.Object(Store.Json().DeserializeObject(res.body));
            string refresh=Store.Read(data,"refresh_token"),token=Store.Read(data,"access_token");
            if(String.IsNullOrEmpty(token)||interactive&&String.IsNullOrEmpty(refresh))throw new IOException("Google authorization is incomplete. Sign in again.");
            // An interactive grant is provisional until the workspace and account match.
            if(interactive)pendingRefresh=refresh;
            else if(refresh!="")SaveRefresh(refresh);
            access=token;expires=DateTime.UtcNow.AddSeconds(Math.Max(0,Convert.ToInt32(data["expires_in"])-90));
        }
        void SaveRefresh(string refresh){
            string tmp=cache+".new";
            try{
                File.WriteAllText(tmp,LocalProtection.Encrypt(refresh));
                if(File.Exists(cache))File.Replace(tmp,cache,null);else File.Move(tmp,cache);
            }finally{File.Delete(tmp);}
        }
        internal void CommitAuthorization(){
            if(pendingRefresh=="")throw new IOException("Sign in to Google Drive again.");
            SaveRefresh(pendingRefresh);
            pendingRefresh="";
        }
        internal void CancelAuthorization(){pendingRefresh="";access="";expires=DateTime.MinValue;}
        internal void Disconnect(){CancelAuthorization();File.Delete(cache);File.Delete(cache+".new");}
        static string Valid(string value,string pattern){if(!Regex.IsMatch(value,pattern,RegexOptions.CultureInvariant))throw new ArgumentException("Invalid Google Drive request.");return value;}
        static string ListQuery(Dictionary<string,object> d,string name){
            const string query="trashed = false";
            object raw;
            if(!d.TryGetValue("names",out raw))return name==""?query:query+" and name = '"+name+"'";
            var names=raw as System.Collections.IList;
            if(name!=""||names==null||names.Count<1||names.Count>16)throw new ArgumentException("Invalid Drive file selection.");
            var filter=new List<string>();
            foreach(var part in names){
                string filename=Valid(part as string,DriveFileBody.GoogleName);
                filter.Add("name = '"+filename+"'");
            }
            return query+" and ("+String.Join(" or ",filter)+")";
        }
        internal object Request(Dictionary<string,object> d){
            string op=Store.Read(d,"op"),name=Store.Read(d,"name"),id=Store.Read(d,"id"),page=Store.Read(d,"token"),type=null;
            byte[] upload=null,head=null,tail=null;string handle=null;
            string root="https://www.googleapis.com/drive/v3/",path;
            string next=page==""?"":"&pageToken="+Uri.EscapeDataString(Valid(page,@"\A[A-Za-z0-9_+/=.-]{1,4096}\z"));
            if(name!="")Valid(name,DriveFileBody.GoogleName);
            if(id!="")Valid(id,@"\A[A-Za-z0-9_-]{1,256}\z");
            switch(op){
                case "identity":path="about?fields=user(permissionId)";break;
                case "start":path="changes/startPageToken";break;
                case "changes":path="changes?spaces=appDataFolder&fields=nextPageToken,newStartPageToken,changes(file(id,name,trashed))"+next;break;
                case "reserve":{
                    object count;
                    if(!d.TryGetValue("count",out count))count=1;
                    if(!(count is int)||(int)count<1||(int)count>16)throw new ArgumentException("Invalid Drive reservation size.");
                    path="files/generateIds?count="+count+"&space=appDataFolder";break;
                }
                case "list":path="files?spaces=appDataFolder&pageSize=200&fields=nextPageToken,incompleteSearch,files(id,name,trashed,createdTime)&q="+Uri.EscapeDataString(ListQuery(d,name))+next;break;
                case "read":if(id=="")throw new ArgumentException();path="files/"+id+"?alt=media";break;
                case "remove":{
                    if(id==""||name=="")throw new ArgumentException("Missing Google Drive file identity.");
                    Authorize(false);
                    var metadata=Send(root+"files/"+id+"?fields=name,spaces",access,null,null);
                    if(metadata.status!=200){if(metadata.status==401)access="";metadata.body="";return metadata;}
                    var file=Store.Object(Store.Json().DeserializeObject(metadata.body));
                    var spaces=file.ContainsKey("spaces")?file["spaces"] as System.Collections.IEnumerable:null;
                    bool privateSpace=false;
                    if(spaces!=null)foreach(var space in spaces)if(Equals(space,"appDataFolder"))privateSpace=true;
                    if(!privateSpace||Store.Read(file,"name")!=name)throw new ArgumentException("Drive object identity changed.");
                    var deleted=Send(root+"files/"+id,access,null,null,"DELETE");
                    if(deleted.status==401)access="";deleted.body="";return deleted;
                }
                case "create":
                    if(id==""||name=="")throw new ArgumentException();
                    string content=Store.Read(d,"body");
                    byte[] payload=null;
                    if(DriveFileBody.IsMarker(name)){
                        DriveFileBody.CheckMarker(content);
                        payload=Encoding.UTF8.GetBytes(content);
                    }else if(name.EndsWith(".kblob",StringComparison.Ordinal)&&content.StartsWith("stream:",StringComparison.Ordinal))handle=content;
                    else payload=DriveFileBody.Upload(content,name);
                    string boundary="kritado_"+Nonce();type="multipart/related; boundary="+boundary;
                    string meta=Store.Json().Serialize(new{id=id,name=name,parents=new[]{"appDataFolder"},mimeType="application/octet-stream"});
                    var header=Encoding.UTF8.GetBytes("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n");
                    var end=Encoding.ASCII.GetBytes("\r\n--"+boundary+"--\r\n");
                    if(handle!=null){head=header;tail=end;}
                    else{
                        upload=new byte[header.Length+payload.Length+end.Length];
                        header.CopyTo(upload,0);payload.CopyTo(upload,header.Length);end.CopyTo(upload,header.Length+payload.Length);
                    }
                    root="https://www.googleapis.com/upload/drive/v3/";path="files?uploadType=multipart&fields=id,name,size,sha256Checksum";break;
                default:throw new ArgumentException("Unknown Google Drive operation.");
            }
            Authorize(false);var res=Send(root+path,access,type,null,upload:upload,mediaName:op=="read"||handle!=null?name:null,
                handle:handle,head:head,tail:tail,streamRead:Store.Flag(d,"stream"));if(res.status==401)access="";return res;
        }
    }
}
