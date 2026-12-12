package app.kritado.planner;

import android.net.Uri;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class GoogleDriveHttp {
    static JSONObject send(JSONObject d,String token)throws Exception{
        if(token.isEmpty())return new JSONObject().put("status",401).put("body","");
        String op=d.getString("op"),name=d.optString("name"),id=d.optString("id"),page=d.optString("token");
        if(!name.isEmpty()&&!name.matches("(?:qa-[a-f0-9-]{36}-)?(?:kritado-workspace-v2|g-[a-f0-9-]{36}-(?:k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[0-9a-f]{64}))\\.bin"))throw new IOException("Invalid sync filename.");
        if(!id.isEmpty()&&!id.matches("[A-Za-z0-9_-]{1,256}")||!page.isEmpty()&&!page.matches("[A-Za-z0-9_+/=.\\-]{1,4096}"))throw new IOException("Invalid Google Drive request.");
        String root="https://www.googleapis.com/drive/v3/",path,type=null,body=null;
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
            case "list":path="files?spaces=appDataFolder&pageSize=200&fields=nextPageToken,files(id,name,trashed,createdTime)&q="+Uri.encode("trashed = false"+(name.isEmpty()?"":" and name = '"+name+"'"))+next;break;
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
                if(name.endsWith("kritado-workspace-v2.bin")){
                    if(content.length()>512||!content.matches("\\{\"format\":\"kritado-sync-(?:2|text-1)\",\"id\":\"[a-f0-9-]{36}\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}"))throw new IOException("Invalid workspace marker.");
                }else if(content.length()%4!=0||!content.matches("[A-Za-z0-9+/]+={0,2}"))throw new IOException("Invalid encrypted sync file.");
                String boundary="kritado_"+UUID.randomUUID();
                String meta=new JSONObject().put("id",id).put("name",name).put("parents",new JSONArray().put("appDataFolder")).put("mimeType","application/octet-stream").toString();
                body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n"+content+"\r\n--"+boundary+"--\r\n";
                type="multipart/related; boundary="+boundary;root="https://www.googleapis.com/upload/drive/v3/";path="files?uploadType=multipart&fields=id";break;
            default:throw new IOException("Unknown Drive operation.");
        }
        return exchange(root+path,token,body==null?"GET":"POST",type,body);
    }
    private static JSONObject exchange(String url,String token,String method,String type,String body)throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URL(url).openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(25000);
            c.setRequestMethod(method);
            c.setRequestProperty("Authorization","Bearer "+token);
            if(body!=null){
                byte[] bytes=body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);c.setRequestProperty("Content-Type",type);
                try(OutputStream out=c.getOutputStream()){out.write(bytes);}
            }
            int status=c.getResponseCode();
            JSONObject res=new JSONObject().put("status",status).put("retryAfter",c.getHeaderField("Retry-After"));
            if(status==204||status<200||status>=300)return res.put("body","");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[8192];int n;
                while((n=in.read(b))!=-1){if(out.size()+n>1800000)throw new IOException("Drive response is too large.");out.write(b,0,n);}
                return res.put("body",out.toString("UTF-8"));
            }
        }finally{c.disconnect();}
    }
}
