using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Kritado {
    internal static class OneDriveHttp {
        internal static object Send(Dictionary<string,object> d,bool todo=false){
            Uri uri=new Uri(Store.Read(d,"url"));string method=todo?"GET":Store.Read(d,"method"),token=Store.Read(d,"token"),body=Store.Read(d,"body");
            const string todoId=@"(?:[A-Za-z0-9_=.~+-]|%3[Dd]|%2[Bb])+";
            const string todoPath=@"^/v1[.]0/me/todo/lists(?:/"+todoId+"/tasks(?:/"+todoId+@"/checklistItems)?)?\z";
            if(todo&&(uri.Host!="graph.microsoft.com"||!Regex.IsMatch(uri.AbsolutePath,todoPath)||uri.Fragment!=""||token.Length==0||body!=""))
                throw new ArgumentException("Invalid Microsoft To Do read.");
            bool auth=uri.Host=="login.microsoftonline.com"&&uri.AbsolutePath=="/consumers/oauth2/v2.0/token";
            const string graphPath=@"/v1[.]0/(?:me/drive/special/approot(?:/children|:/[A-Za-z0-9.-]+:/content)?|(?:drives/[^/]+|me/drive)/items/[^/]+/children)";
            bool graph=uri.Host=="graph.microsoft.com"&&System.Text.RegularExpressions.Regex.IsMatch(uri.AbsolutePath,"^"+graphPath+"$");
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
                if(method=="PUT"){
                    if(uri.Query!="?@microsoft.graph.conflictBehavior=fail"||body.Length>1700000||body.Length==0)throw new ArgumentException("Invalid OneDrive upload.");
                    if(uri.AbsolutePath.EndsWith("kritado-workspace-v2.bin:/content",StringComparison.Ordinal)){
                        if(!Regex.IsMatch(body,"^\\{\"format\":\"kritado-sync-(?:2|text-1)\",\"id\":\""+uuid+"\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}\\z"))
                            throw new ArgumentException("Invalid OneDrive marker.");
                    }else if(body.Length%4!=0||!Regex.IsMatch(body,@"\A[A-Za-z0-9+/]+={0,2}\z"))throw new ArgumentException("Invalid OneDrive envelope.");
                }
            }
            if(method=="PUT"&&!uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal))throw new ArgumentException("Invalid OneDrive upload.");
            if((int)ServicePointManager.SecurityProtocol!=0)ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||!(todo||remove||auth&&method=="POST"||graph&&(method=="GET"||method=="PUT")))throw new ArgumentException("Invalid Microsoft request.");
            for(int redirects=0;redirects<4;redirects++){
                var req=(HttpWebRequest)WebRequest.Create(uri);
                req.AllowAutoRedirect=false;req.Method=method;req.Timeout=20000;req.ReadWriteTimeout=20000;
                if((todo||graph||remove)&&redirects==0)req.Headers["Authorization"]="Bearer "+token;
                if(remove)req.Headers["If-Match"]=Store.Read(d,"ifMatch");
                if(method=="PUT"||method=="POST"){
                    req.ContentType=auth?"application/x-www-form-urlencoded":"text/plain";
                    var bytes=Encoding.UTF8.GetBytes(body);req.ContentLength=bytes.Length;
                    using(var stream=req.GetRequestStream())stream.Write(bytes,0,bytes.Length);
                }
                HttpWebResponse response;
                try{response=(HttpWebResponse)req.GetResponse();}
                catch(WebException ex){response=ex.Response as HttpWebResponse;if(response==null)throw new IOException("OneDrive is unreachable. Check your connection.");}
                using(response){
                    int status=(int)response.StatusCode;
                    if(status>=300&&status<400&&method=="GET"&&graph){
                        uri=new Uri(uri,response.Headers["Location"]);
                        if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!="")throw new IOException("Invalid download redirect.");
                        continue;
                    }
                    using(var input=response.GetResponseStream())
                    using(var buffer=new MemoryStream()){
                        var chunk=new byte[8192];int n;
                        while((n=input.Read(chunk,0,chunk.Length))>0){
                            if(buffer.Length+n>1800000)throw new IOException("OneDrive response is too large.");
                            buffer.Write(chunk,0,n);
                        }
                        return new {status=status,body=new UTF8Encoding(false,true).GetString(buffer.ToArray()),retryAfter=response.Headers["Retry-After"]};
                    }
                }
            }
            throw new IOException("Too many OneDrive redirects.");
        }
    }
}
