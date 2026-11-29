package app.kritado.planner;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class OneDriveHttp {
    static JSONObject send(JSONObject d,boolean testing,boolean todo)throws Exception{
        URL url=new URL(d.getString("url"));
        String method=todo?"GET":d.getString("method");
        String todoId="(?:[A-Za-z0-9_=.~+-]|%3[Dd]|%2[Bb])+";
        if(todo&&(!url.getHost().equals("graph.microsoft.com")||url.getRef()!=null||!url.getPath().matches("/v1[.]0/me/todo/lists(?:/"+todoId+"/tasks(?:/"+todoId+"/checklistItems)?)?")||
            d.optString("token").isEmpty()||!d.optString("body").isEmpty()))throw new IOException("Invalid Microsoft To Do read.");
        boolean auth=url.getHost().equals("login.microsoftonline.com")&&url.getPath().matches("/consumers/oauth2/v2.0/token");
        String graphPath="/v1[.]0/(?:me/drive/special/approot(?:/children|:/[A-Za-z0-9.-]+:/content)?|(?:drives/[^/]+|me/drive)/items/[^/]+/children)";
        boolean graph=url.getHost().equals("graph.microsoft.com")&&url.getPath().matches(graphPath);
        String actorPattern="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
        String batchPath="/v1[.]0/me/drive/special/approot:/"+(testing?"(?:qa-"+actorPattern+"-)?":"");
        boolean remove=method.equals("DELETE")&&url.getHost().equals("graph.microsoft.com")&&url.getQuery()==null&&d.optString("body").isEmpty()&&
            !d.optString("token").isEmpty()&&url.getPath().matches(batchPath+"k3-"+actorPattern+"-[1-9][0-9]{0,14}[.]bin")&&
            d.optString("ifMatch").matches("\"[!#-~]{1,200}\"");
        if(graph&&url.getPath().endsWith(":/content")){
            String uuid="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
            String name=(testing?"(?:qa-"+uuid+"-)?":"")+"(?:kritado-workspace-v2|k[23]-"+uuid+"-[1-9][0-9]{0,14}|file3-[a-f0-9]{64})[.]bin";
            if(!url.getPath().matches("/v1[.]0/me/drive/special/approot:/"+name+":/content"))throw new IOException("Invalid OneDrive filename.");
            if(method.equals("PUT")){
                String body=d.getString("body");
                if(!"@microsoft.graph.conflictBehavior=fail".equals(url.getQuery())||body.isEmpty()||body.length()>1700000)
                    throw new IOException("Invalid OneDrive upload.");
                if(url.getPath().endsWith("kritado-workspace-v2.bin:/content")){
                    if(!body.matches("\\{\"format\":\"kritado-sync-(?:2|text-1)\",\"id\":\""+uuid+"\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}"))
                        throw new IOException("Invalid OneDrive marker.");
                }else if(body.length()%4!=0||!body.matches("[A-Za-z0-9+/]++={0,2}"))throw new IOException("Invalid OneDrive envelope.");
            }
        }
        if(method.equals("PUT")&&!url.getPath().endsWith(":/content"))throw new IOException("Invalid OneDrive upload.");
        if(!secure(url)||!(todo||remove||auth&&method.equals("POST")||graph&&(method.equals("GET")||method.equals("PUT"))))throw new IOException("Invalid Microsoft request.");
        for(int redirects=0;redirects<4;redirects++){
            HttpURLConnection c=(HttpURLConnection)url.openConnection();
            try{
                c.setConnectTimeout(20000);c.setReadTimeout(20000);c.setInstanceFollowRedirects(false);c.setRequestMethod(method);
                if((todo||graph||remove)&&redirects==0)c.setRequestProperty("Authorization","Bearer "+d.getString("token"));
                if(remove)c.setRequestProperty("If-Match",d.getString("ifMatch"));
                if(method.equals("PUT")||method.equals("POST")){
                    c.setDoOutput(true);c.setRequestProperty("Content-Type",auth?"application/x-www-form-urlencoded":"text/plain");
                    byte[] bytes=d.getString("body").getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(bytes.length);
                    try(OutputStream out=c.getOutputStream()){out.write(bytes);}
                }
                int status=c.getResponseCode();
                if(status>=300&&status<400&&graph&&method.equals("GET")){
                    url=new URL(url,c.getHeaderField("Location"));if(!secure(url))throw new IOException("Invalid download redirect.");
                    continue;
                }
                try(InputStream input=status>=400?c.getErrorStream():c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                    byte[] chunk=new byte[8192];int n;
                    while(input!=null&&(n=input.read(chunk))!=-1){
                        if(out.size()+n>1800000)throw new IOException("OneDrive response is too large.");
                        out.write(chunk,0,n);
                    }
                    String text=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(out.toByteArray())).toString();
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
    private static boolean secure(URL url){return url.getProtocol().equals("https")&&url.getUserInfo()==null&&(url.getPort()==-1||url.getPort()==443);}
}
