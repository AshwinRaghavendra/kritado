using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;

namespace Kritado {
    internal static class OneDriveHttp {
        internal static object Send(Dictionary<string,object> d){
            Uri uri=new Uri(Store.Read(d,"url"));string method=Store.Read(d,"method"),token=Store.Read(d,"token"),body=Store.Read(d,"body");
            bool auth=uri.Host=="login.microsoftonline.com"&&uri.AbsolutePath=="/consumers/oauth2/v2.0/token";
            const string graphPath=@"/v1[.]0/(?:me/drive/special/approot(?:/children|:/[A-Za-z0-9.-]+:/content)?|(?:drives/[^/]+|me/drive)/items/[^/]+/children)";
            bool graph=uri.Host=="graph.microsoft.com"&&System.Text.RegularExpressions.Regex.IsMatch(uri.AbsolutePath,"^"+graphPath+"$");
            if(method=="PUT"&&!uri.AbsolutePath.EndsWith(":/content",StringComparison.Ordinal))throw new ArgumentException("Invalid OneDrive upload.");
            if((int)ServicePointManager.SecurityProtocol!=0)ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||!(auth&&method=="POST"||graph&&(method=="GET"||method=="PUT")))throw new ArgumentException("Invalid OneDrive request.");
            for(int redirects=0;redirects<4;redirects++){
                var req=(HttpWebRequest)WebRequest.Create(uri);
                req.AllowAutoRedirect=false;req.Method=method;req.Timeout=20000;req.ReadWriteTimeout=20000;
                if(graph&&redirects==0)req.Headers["Authorization"]="Bearer "+token;
                if(method!="GET"){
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
                        return new {status=status,body=Encoding.UTF8.GetString(buffer.ToArray()),retryAfter=response.Headers["Retry-After"]};
                    }
                }
            }
            throw new IOException("Too many OneDrive redirects.");
        }
    }
}
