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
            if(!part.matches(DrivePayload.GOOGLE))
                throw new IOException("Invalid Drive part name.");
            if(i>0)filter.append(" or ");
            filter.append("name = '").append(part).append("'");
        }
        return filter.append(')').toString();
    }

    static JSONObject send(JSONObject d,String token,SyncBlobs blobs)throws Exception{
        if(token.isEmpty())return new JSONObject().put("status",401).put("body","");
        String op=d.getString("op"),name=d.optString("name"),id=d.optString("id"),page=d.optString("token");
        if(!name.isEmpty()&&!name.matches(DrivePayload.GOOGLE))throw new IOException("Invalid sync filename.");
        if(!id.isEmpty()&&!id.matches("[A-Za-z0-9_-]{1,256}")||!page.isEmpty()&&!page.matches("[A-Za-z0-9_+/=.\\-]{1,4096}"))throw new IOException("Invalid Google Drive request.");
        String root="https://www.googleapis.com/drive/v3/",path;
        boolean receive=d.optBoolean("stream");
        if(receive&&(!"read".equals(op)||!name.endsWith(".kblob")))throw new IOException("Invalid stream request.");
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
                JSONObject meta=exchange(root+"files/"+id+"?fields=name,spaces",token,"GET",null,null,null);
                if(meta.getInt("status")!=200)return meta;
                JSONObject file=new JSONObject(meta.getString("body"));
                JSONArray spaces=file.getJSONArray("spaces");
                boolean privateSpace=false;
                for(int i=0;i<spaces.length();i++)if("appDataFolder".equals(spaces.getString(i)))privateSpace=true;
                if(!privateSpace||!name.equals(file.getString("name")))throw new IOException("Drive object identity changed.");
                return exchange(root+"files/"+id,token,"DELETE",null,null,null);
            }
            case "create":
                if(name.isEmpty()||id.isEmpty())throw new IOException("Invalid sync object.");
                String upload="https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,sha256Checksum";
                return exchange(upload,token,"POST",new Multipart(id,name,d.getString("body"),blobs),null,null);
            default:throw new IOException("Unknown Drive operation.");
        }
        return exchange(root+path,token,"GET",null,op.equals("read")?name:null,receive?blobs:null);
    }
    private static final class Multipart {
        private final String boundary="kritado_"+UUID.randomUUID();
        private final byte[] head,tail,payload;
        private final SyncBlobs.Blob stream;
        Multipart(String id,String name,String content,SyncBlobs blobs)throws Exception{
            stream=content.startsWith("stream:")?blobs.upload(content,name):null;
            payload=stream==null?DrivePayload.upload(content,name):null;
            String meta=new JSONObject().put("id",id).put("name",name).put("parents",new JSONArray().put("appDataFolder")).put("mimeType","application/octet-stream").toString();
            head=("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8);
            tail=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
        }
        void write(HttpsURLConnection c)throws IOException{
            int bytes=stream==null?payload.length:stream.size();
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(head.length+bytes+tail.length);
            c.setRequestProperty("Content-Type","multipart/related; boundary="+boundary);
            try(OutputStream out=c.getOutputStream()){
                out.write(head);
                if(stream!=null)stream.copyTo(out);else out.write(payload);
                out.write(tail);
            }
        }
    }
    private static JSONObject exchange(String url,String token,String method,Multipart upload,String mediaName,SyncBlobs receiver)throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URI(url).toURL().openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(25000);
            c.setRequestMethod(method);
            c.setRequestProperty("Authorization","Bearer "+token);
            if(upload!=null)upload.write(c);
            int status=c.getResponseCode();
            JSONObject res=new JSONObject().put("status",status).put("retryAfter",c.getHeaderField("Retry-After"));
            if(status==204||status<200||status>=300)return res.put("body","");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                if(receiver!=null)return res.put("body",receiver.receive(mediaName,in));
                int limit=mediaName==null?1800000:DrivePayload.downloadLimit(mediaName);
                byte[] b=new byte[8192];int n;
                while((n=in.read(b))!=-1){if(out.size()+n>limit)throw new IOException("Drive response is too large.");out.write(b,0,n);}
                return res.put("body",DrivePayload.download(out.toByteArray(),mediaName));
            }
        }finally{c.disconnect();}
    }
}
