package app.kritado.planner;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** File frames use Base64 only across the WebView bridge. Legacy text is unchanged. */
final class DrivePayload {
    private DrivePayload(){}
    static byte[] upload(String body,boolean file)throws IOException{
        if(body.startsWith("K4.")){
            String encoded=body.substring(3);
            if(!file||encoded.length()%4!=0||encoded.length()<40)throw new IOException("Invalid encrypted file.");
            byte[] raw=Base64.getDecoder().decode(encoded);
            if(raw.length<28||!Base64.getEncoder().encodeToString(raw).equals(encoded))throw new IOException("Invalid file encoding.");
            return ByteBuffer.allocate(3+raw.length).put((byte)'K').put((byte)'4').put((byte)'.').put(raw).array();
        }
        if(body.length()%4!=0||!body.matches("[A-Za-z0-9+/]++={0,2}"))
            throw new IOException("Invalid encrypted sync file.");
        return body.getBytes(StandardCharsets.UTF_8);
    }
    static String download(byte[] bytes,boolean file)throws IOException{
        if(file&&bytes.length>=3&&bytes[0]=='K'&&bytes[1]=='4'&&bytes[2]=='.'){
            if(bytes.length<31||bytes.length>1275000)throw new IOException("Invalid encrypted file.");
            return "K4."+android.util.Base64.encodeToString(bytes,3,bytes.length-3,android.util.Base64.NO_WRAP);
        }
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
    }
}
