package app.kritado.planner;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import com.googlecode.tesseract.android.TessBaseAPI;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Base64;

/** Offline English OCR. Only decoded, size-bounded grayscale pixels reach the OCR engine. */
final class ScreenText {
    private ScreenText(){}

    private static Bitmap sample(Context app,JSONObject data) throws Exception {
        if(data.optBoolean("draft")){
            if(data.has("content"))throw new IOException("Ambiguous screenshot source.");
            return AttachmentParts.sampleImage(app,data.getString("id"),true,3200,4000000);
        }
        byte[] bytes;
        if(data.has("id")){
            if(data.has("content"))throw new IOException("Ambiguous screenshot source.");
            bytes=IncomingShare.imageBytes(app,data.getString("id"));
        }else{
            String encoded=data.getString("content");
            if(encoded.length()>4*((Store.FILE_LIMIT+2)/3))throw new IOException("Screenshot too large.");
            bytes=Base64.getDecoder().decode(encoded);
        }
        if(bytes.length<12||bytes.length>Store.FILE_LIMIT)throw new IOException("Invalid screenshot.");
        BitmapFactory.Options options=AttachmentParts.imageOptions(bytes,3200,4000000);
        if(!data.has("id")&&!options.outMimeType.equals(data.getString("mime")))throw new IOException("Unsupported image.");
        return BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
    }

    static String recognize(Context app,JSONObject data) throws Exception {
        Bitmap bitmap=sample(app,data);
        if(bitmap==null)throw new IOException("Image unavailable.");
        byte[] gray;
        int width,height;
        try{
            width=bitmap.getWidth();
            height=bitmap.getHeight();
            if(width<16||height<16||width>3200||height>3200||width*height>4000000)
                throw new IOException("Invalid dimensions.");
            gray=grayscale(bitmap,width,height);
        }finally{bitmap.recycle();}

        String root=modelDirectory(app);
        TessBaseAPI engine=new TessBaseAPI();
        try{
            if(!engine.init(root,"eng"))throw new IOException("Recognition unavailable.");
            engine.setVariable("debug_file","/dev/null");
            engine.setPageSegMode(TessBaseAPI.PageSegMode.PSM_SINGLE_COLUMN);
            engine.setImage(gray,width,height,1,width);
            String text=engine.getUTF8Text();
            if(text==null)return "";
            if(text.length()<=40000)return text;
            return text.substring(0,Character.isHighSurrogate(text.charAt(39999))?39999:40000);
        }finally{engine.recycle();}
    }

    private static byte[] grayscale(Bitmap bitmap,int width,int height){
        int[] row=new int[width];
        byte[] pixels=new byte[width*height];
        int dark=0;
        for(int y=0;y<height;y++){
            bitmap.getPixels(row,0,width,0,y,width,1);
            for(int x=0;x<width;x++){
                int p=row[x];
                int luminance=(77*((p>>16)&255)+150*((p>>8)&255)+29*(p&255))>>8;
                int value=255-(255-luminance)*(p>>>24)/255;
                if(value<128)dark++;
                pixels[y*width+x]=(byte)value;
            }
        }
        // Dark-mode mail and messaging screenshots typically have white text.
        if(dark>pixels.length/2)for(int i=0;i<pixels.length;i++)pixels[i]=(byte)~pixels[i];
        return pixels;
    }

    // Tesseract requires a filesystem path. Only the bundled model is copied to the cache.
    private static synchronized String modelDirectory(Context app) throws IOException {
        File root=new File(app.getCacheDir(),"ocr-eng-4.1.0");
        File model=new File(root,"tessdata/eng.traineddata");
        if(model.length()!=4113088L){
            Files.createDirectories(model.getParentFile().toPath());
            File temp=File.createTempFile("eng-", ".part",root);
            try(InputStream stream=app.getAssets().open("tessdata/eng.traineddata")){
                Files.copy(stream,temp.toPath(),StandardCopyOption.REPLACE_EXISTING);
                Files.move(temp.toPath(),model.toPath(),StandardCopyOption.ATOMIC_MOVE);
            }finally{temp.delete();}
        }
        return root.getAbsolutePath();
    }
}
