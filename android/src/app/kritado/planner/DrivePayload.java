package app.kritado.planner;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** Small metadata and fallback request bodies. Saved files normally use SyncBlobs. */
final class DrivePayload {
    private DrivePayload(){}
    static final String UUID="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
    private static final String CLOCK="[1-9][0-9]{0,14}";
    private static final String SEQUENCE=UUID+"-"+UUID+"-"+CLOCK;
    private static final String LOG="d-"+SEQUENCE+"[.]klog";
    static final String REMOVABLE="(?:k3-"+UUID+"-"+CLOCK+"[.]bin|"+LOG+")";
    static final String MARKER="kritado-workspace-v[23][.]bin";
    static final String OBJECT="(?:k[23]-"+UUID+"-"+CLOCK+"[.]bin|file3-[a-f0-9]{64}[.]bin|"+
        LOG+"|s-"+SEQUENCE+"[.]kpack|p-"+UUID+"-[a-f0-9]{64}[.]kblob)";
    // The generation prefix and protocol 7 object must name the same workspace.
    static final String GOOGLE="(?:qa-"+UUID+"-)?(?:"+MARKER+"|g-("+UUID+")-(?=[sdp]-\\1-|k[23]-|file3-)"+OBJECT+")";
    static final int BLOB_LIMIT=4*1024*1024;
    static int downloadLimit(String name){
        if(name.endsWith(".kblob"))return BLOB_LIMIT;
        return name.endsWith(".kpack")||name.endsWith(".klog")?1700000:1800000;
    }
    static byte[] upload(String body,String name)throws IOException{
        boolean blob=name.endsWith(".kblob");
        if(body.isEmpty()||body.length()>(blob?3+4*((BLOB_LIMIT-3+2)/3):1700000)||name.endsWith("kritado-workspace-v2.bin"))
            throw new IOException("Invalid sync upload.");
        if(name.endsWith("kritado-workspace-v3.bin")){
            java.util.regex.Matcher marker=java.util.regex.Pattern.compile("\\{\"format\":\"kritado-sync-(?:text-)?7\",\"id\":\""+UUID+"\",\"key\":\"([A-Za-z0-9+/]{43}=)\"\\}").matcher(body);
            if(!marker.matches()||!Base64.getEncoder().encodeToString(Base64.getDecoder().decode(marker.group(1))).equals(marker.group(1)))
                throw new IOException("Invalid workspace marker.");
            return body.getBytes(StandardCharsets.UTF_8);
        }
        if(body.startsWith("K4.")){
            String encoded=body.substring(3);
            if(!blob&&!name.contains("file3-")||encoded.length()%4!=0||encoded.length()<40)throw new IOException("Invalid encrypted file.");
            byte[] raw=Base64.getDecoder().decode(encoded);
            if(raw.length<28||raw.length+3>BLOB_LIMIT||!Base64.getEncoder().encodeToString(raw).equals(encoded))throw new IOException("Invalid file encoding.");
            return ByteBuffer.allocate(3+raw.length).put((byte)'K').put((byte)'4').put((byte)'.').put(raw).array();
        }
        if(blob||body.length()%4!=0||!body.matches("[A-Za-z0-9+/]++={0,2}"))
            throw new IOException("Invalid encrypted sync file.");
        if(name.endsWith(".klog")||name.endsWith(".kpack")){
            String tail=body.substring(body.length()-4);
            if(body.length()<40||!Base64.getEncoder().encodeToString(Base64.getDecoder().decode(tail)).equals(tail))
                throw new IOException("Invalid encrypted sync metadata.");
        }
        return body.getBytes(StandardCharsets.UTF_8);
    }
    static String download(byte[] bytes,String name)throws IOException{
        boolean blob=name!=null&&name.endsWith(".kblob");
        if(name!=null&&bytes.length>=3&&bytes[0]=='K'&&bytes[1]=='4'&&bytes[2]=='.'){
            if(bytes.length<31||bytes.length>(blob?BLOB_LIMIT:1275000)||!blob&&!name.isEmpty()&&!name.contains("file3-"))throw new IOException("Invalid encrypted file.");
            return "K4."+android.util.Base64.encodeToString(bytes,3,bytes.length-3,android.util.Base64.NO_WRAP);
        }
        if(blob)throw new IOException("Invalid encrypted file.");
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
    }
}
