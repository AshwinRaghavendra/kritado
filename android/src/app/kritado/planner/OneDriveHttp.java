package app.kritado.planner;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class OneDriveHttp {
    static boolean downloadAllowed(URL url){
        if(!secure(url))return false;
        String host=url.getHost().toLowerCase(java.util.Locale.ROOT);
        return host.equals("my.microsoftpersonalcontent.com")||host.endsWith(".files.1drv.com")||
            host.equals("onedrive.live.com")||host.endsWith(".onedrive.live.com")||
            host.equals("storage.live.com")||host.endsWith(".storage.live.com")||
            host.equals("storage.msn.com")||host.endsWith(".storage.msn.com")||host.endsWith(".livefilestore.com");
    }
    static boolean tokenFormAllowed(String body)throws IOException{
        if(body.isEmpty()||body.length()>64000)return false;
        java.util.Map<String,String> form=new java.util.HashMap<>();
        for(String pair:body.split("&",-1)){
            int split=pair.indexOf('=');
            if(split<1||form.size()>=6)return false;
            String key=URLDecoder.decode(pair.substring(0,split),"UTF-8"),value=URLDecoder.decode(pair.substring(split+1),"UTF-8");
            if(value.isEmpty()||form.put(key,value)!=null)return false;
        }
        if(!OneDriveAccount.CLIENT.equals(form.get("client_id")))return false;
        String scope=form.get("scope");
        if("refresh_token".equals(form.get("grant_type")))return form.size()==4&&
            OneDriveAccount.DRIVE_SCOPE.equals(scope)&&form.containsKey("refresh_token");
        return "authorization_code".equals(form.get("grant_type"))&&form.size()==6&&
            (OneDriveAccount.DRIVE_SCOPE.equals(scope)||OneDriveAccount.TODO_SCOPE.equals(scope))&&
            OneDriveAccount.REDIRECT.equals(form.get("redirect_uri"))&&form.containsKey("code")&&form.get("code").length()<=16384&&
            form.containsKey("code_verifier")&&form.get("code_verifier").matches("[A-Za-z0-9_-]{43}");
    }
    static JSONObject send(JSONObject d,boolean testing,boolean todo,SyncBlobs blobs)throws Exception{
        String address=d.getString("url"),token=d.optString("token"),body=d.optString("body");
        if(address.length()>32768||token.length()>64000||!token.matches("[!-~]*"))throw new IOException("Invalid Microsoft request.");
        URL url=new URL(address);
        String method=todo?"GET":d.getString("method");
        String todoId="(?:[A-Za-z0-9_=.~+-]|%3[Dd]|%2[Bb])+";
        if(todo&&(!url.getHost().equals("graph.microsoft.com")||url.getRef()!=null||!url.getPath().matches("/v1[.]0/me/todo/lists(?:/"+todoId+"/tasks(?:/"+todoId+"/checklistItems)?)?")||
            d.optString("token").isEmpty()||!d.optString("body").isEmpty()))throw new IOException("Invalid Microsoft To Do read.");
        boolean auth=url.getHost().equals("login.microsoftonline.com")&&url.getPath().equals("/consumers/oauth2/v2.0/token");
        if(auth&&(url.getQuery()!=null||!token.isEmpty()||!tokenFormAllowed(body)))throw new IOException("Invalid Microsoft token request.");
        String itemId="(?:[A-Za-z0-9!_.:-]|%21|%3[Aa]){1,512}";
        String graphPath="/v1[.]0/(?:me/drive/special/approot(?:/children|:/[A-Za-z0-9.-]+:/content)?|(?:drives/"+itemId+"|me/drive)/items/"+itemId+"/children)";
        boolean graph=url.getHost().equals("graph.microsoft.com")&&url.getPath().matches(graphPath);
        String batchPath="/v1[.]0/me/drive/special/approot:/"+(testing?"(?:qa-"+DrivePayload.UUID+"-)?":"");
        boolean remove=method.equals("DELETE")&&url.getHost().equals("graph.microsoft.com")&&url.getQuery()==null&&d.optString("body").isEmpty()&&
            !d.optString("token").isEmpty()&&url.getPath().matches(batchPath+DrivePayload.REMOVABLE)&&
            d.optString("ifMatch").matches("\"[!#-~]{1,200}\"");
        byte[] upload=null;
        SyncBlobs.Blob stream=null;
        String name="";
        if(graph&&url.getPath().endsWith(":/content")){
            java.util.regex.Matcher file=java.util.regex.Pattern.compile(batchPath+"("+DrivePayload.MARKER+"|"+DrivePayload.OBJECT+"):/content").matcher(url.getPath());
            if(!file.matches())throw new IOException("Invalid OneDrive filename.");
            name=file.group(1);
            if(method.equals("GET")&&url.getQuery()!=null)throw new IOException("Invalid OneDrive download.");
            if(method.equals("PUT")){
                if(!"@microsoft.graph.conflictBehavior=fail".equals(url.getQuery()))throw new IOException("Invalid OneDrive upload.");
                if(body.startsWith("stream:"))stream=blobs.upload(body,name);
                else upload=DrivePayload.upload(body,name);
            }
        }
        if(method.equals("PUT")&&!url.getPath().endsWith(":/content"))throw new IOException("Invalid OneDrive upload.");
        if((graph||remove||todo)&&(token.isEmpty()||method.equals("GET")&&!body.isEmpty()))throw new IOException("Invalid Graph request.");
        if(!secure(url)||!(todo||remove||auth&&method.equals("POST")||graph&&(method.equals("GET")||method.equals("PUT"))))throw new IOException("Invalid Microsoft request.");
        boolean download=graph&&method.equals("GET")&&url.getPath().endsWith(":/content");
        boolean receive=d.optBoolean("stream");
        if(receive&&(!download||!name.endsWith(".kblob")))throw new IOException("Invalid stream request.");
        for(int redirects=0;redirects<4;redirects++){
            HttpURLConnection c=(HttpURLConnection)url.openConnection();
            try{
                c.setConnectTimeout(20000);c.setReadTimeout(20000);c.setInstanceFollowRedirects(false);c.setRequestMethod(method);
                if((todo||graph||remove)&&redirects==0)c.setRequestProperty("Authorization","Bearer "+d.getString("token"));
                if(remove)c.setRequestProperty("If-Match",d.getString("ifMatch"));
                if(method.equals("PUT")||method.equals("POST")){
                    c.setDoOutput(true);c.setRequestProperty("Content-Type",auth?"application/x-www-form-urlencoded":name.contains("file3-")||name.endsWith(".kblob")?"application/octet-stream":"text/plain");
                    byte[] bytes=upload==null?body.getBytes(StandardCharsets.UTF_8):upload;
                    c.setFixedLengthStreamingMode(stream==null?bytes.length:stream.size());
                    try(OutputStream out=c.getOutputStream()){
                        if(stream!=null)stream.copyTo(out);else out.write(bytes);
                    }
                }
                int status=c.getResponseCode();
                if(status>=300&&status<400&&download){
                    String location=c.getHeaderField("Location");
                    if(location==null||location.isEmpty()||location.length()>32768)throw new IOException("Invalid download redirect.");
                    url=new URL(url,location);if(!downloadAllowed(url))throw new IOException("Invalid download redirect.");
                    continue;
                }
                try(InputStream input=status>=400?c.getErrorStream():c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                    if(receive&&status==200)return new JSONObject().put("status",status).put("body",blobs.receive(name,input));
                    int limit=download&&status==200?DrivePayload.downloadLimit(name):1800000;
                    byte[] chunk=new byte[8192];int n;
                    while(input!=null&&(n=input.read(chunk))!=-1){
                        if(out.size()+n>limit)throw new IOException("OneDrive response is too large.");
                        out.write(chunk,0,n);
                    }
                    String text=DrivePayload.download(out.toByteArray(),download&&status==200?name:null);
                    return new JSONObject().put("status",status).put("body",text).put("retryAfter",c.getHeaderField("Retry-After"));
                }
            }finally{c.disconnect();}
        }
        throw new IOException("Too many OneDrive redirects.");
    }
    static String failure(Exception error){
        if(error instanceof java.net.UnknownHostException)return "Microsoft sign-in or OneDrive could not be reached. Check DNS or reconnect.";
        if(error instanceof java.net.SocketTimeoutException)return "Microsoft did not respond in time. Try again.";
        if(error instanceof javax.net.ssl.SSLException)return "Could not establish a secure connection to Microsoft. Check the device clock and network.";
        return "OneDrive request failed ("+error.getClass().getSimpleName()+").";
    }
    private static boolean secure(URL url){return url.getProtocol().equals("https")&&url.getUserInfo()==null&&url.getRef()==null&&(url.getPort()==-1||url.getPort()==443);}
}
