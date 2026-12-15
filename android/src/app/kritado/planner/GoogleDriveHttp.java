package app.kritado.planner;

import android.net.Uri;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class GoogleDriveHttp {
    private static String listQuery(JSONObject d,String name)throws Exception{
        String query="trashed = false";
        if(!d.has("names"))return name.isEmpty()?query:query+" and name = '"+name+"'";
        JSONArray names=d.getJSONArray("names");
        if(!name.isEmpty()||names.length()<1||names.length()>16)throw new IOException("Invalid Drive file selection.");
        StringBuilder filter=new StringBuilder(query+" and (");
        for(int i=0;i<names.length();i++){
            String part=names.getString(i);
            if(!part.matches("(?:qa-[a-f0-9-]{36}-)?g-[a-f0-9-]{36}-file3-[0-9a-f]{64}\\.bin"))
                throw new IOException("Invalid Drive part name.");
            if(i>0)filter.append(" or ");
            filter.append("name = '").append(part).append("'");
        }
        return filter.append(')').toString();
    }

    static JSONObject send(JSONObject d,String token)throws Exception{
        if(token.isEmpty())return new JSONObject().put("status",401).put("body","");
        String op=d.getString("op"),name=d.optString("name"),id=d.optString("id"),page=d.optString("token");
        if(!name.isEmpty()&&!name.matches("(?:qa-[a-f0-9-]{36}-)?(?:kritado-workspace-v2|g-[a-f0-9-]{36}-(?:k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[0-9a-f]{64}))\\.bin"))throw new IOException("Invalid sync filename.");
        if(!id.isEmpty()&&!id.matches("[A-Za-z0-9_-]{1,256}")||!page.isEmpty()&&!page.matches("[A-Za-z0-9_+/=.\\-]{1,4096}"))throw new IOException("Invalid Google Drive request.");
        String root="https://www.googleapis.com/drive/v3/",path,type=null;
        byte[] body=null;
        String next=page.isEmpty()?"":"&pageToken="+Uri.encode(page);
        switch(op){
            case "identity":path="about?fields=user(permissionId)";break;
            case "start":path="changes/startPageToken";break;
            case "changes":path="changes?spaces=appDataFolder&fields=nextPageToken,newStartPageToken,changes(file(id,name,trashed))"+next;break;
            case "reserve":{
                Object count=d.has("count")?d.get("count"):Integer.valueOf(1);
                if(!(count instanceof Integer)||(Integer)count<1||(Integer)count>16)throw new IOException("Invalid Drive reservation size.");
                path="files/generateIds?count="+count+"&space=appDataFolder";break;
            }
            case "list":path="files?spaces=appDataFolder&pageSize=200&fields=nextPageToken,incompleteSearch,files(id,name,trashed,createdTime)&q="+Uri.encode(listQuery(d,name))+next;break;
            case "read":if(id.isEmpty())throw new IOException();path="files/"+id+"?alt=media";break;
            case "remove":{
                if(id.isEmpty()||name.isEmpty())throw new IOException("Missing Google Drive file identity.");
                JSONObject meta=exchange(root+"files/"+id+"?fields=name,spaces",token,"GET",null,null);
                if(meta.getInt("status")!=200)return meta;
                JSONObject file=new JSONObject(meta.getString("body"));
                JSONArray spaces=file.getJSONArray("spaces");
                boolean privateSpace=false;
                for(int i=0;i<spaces.length();i++)if("appDataFolder".equals(spaces.getString(i)))privateSpace=true;
                if(!privateSpace||!name.equals(file.getString("name")))throw new IOException("Drive object identity changed.");
                return exchange(root+"files/"+id,token,"DELETE",null,null);
            }
            case "create":
                String content=d.getString("body");
                if(name.isEmpty()||id.isEmpty()||content.length()>1700000||content.isEmpty())throw new IOException("Invalid sync object.");
                byte[] payload;
                if(name.endsWith("kritado-workspace-v2.bin")){
                    if(content.length()>512||!content.matches("\\{\"format\":\"kritado-sync-(?:2|4|5|text-1|text-4|text-5)\",\"id\":\"[a-f0-9-]{36}\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}"))throw new IOException("Invalid workspace marker.");
                    payload=content.getBytes(StandardCharsets.UTF_8);
                }else payload=DrivePayload.upload(content,name.contains("-file3-"));
                String boundary="kritado_"+UUID.randomUUID();
                String meta=new JSONObject().put("id",id).put("name",name).put("parents",new JSONArray().put("appDataFolder")).put("mimeType","application/octet-stream").toString();
                byte[] head=("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                byte[] tail=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
                body=java.nio.ByteBuffer.allocate(head.length+payload.length+tail.length).put(head).put(payload).put(tail).array();
                type="multipart/related; boundary="+boundary;root="https://www.googleapis.com/upload/drive/v3/";path="files?uploadType=multipart&fields=id,name,size,sha256Checksum";break;
            default:throw new IOException("Unknown Drive operation.");
        }
        return exchange(root+path,token,body==null?"GET":"POST",type,body);
    }
    private static JSONObject exchange(String url,String token,String method,String type,byte[] body)throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URI(url).toURL().openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(25000);
            c.setRequestMethod(method);
            c.setRequestProperty("Authorization","Bearer "+token);
            if(body!=null){
                c.setDoOutput(true);c.setFixedLengthStreamingMode(body.length);c.setRequestProperty("Content-Type",type);
                try(OutputStream out=c.getOutputStream()){out.write(body);}
            }
            int status=c.getResponseCode();
            JSONObject res=new JSONObject().put("status",status).put("retryAfter",c.getHeaderField("Retry-After"));
            if(status==204||status<200||status>=300)return res.put("body","");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[8192];int n;
                while((n=in.read(b))!=-1){if(out.size()+n>1800000)throw new IOException("Drive response is too large.");out.write(b,0,n);}
                return res.put("body",DrivePayload.download(out.toByteArray(),url.endsWith("?alt=media")));
            }
        }finally{c.disconnect();}
    }
}
