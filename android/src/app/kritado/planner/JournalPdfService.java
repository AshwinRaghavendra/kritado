package app.kritado.planner;

import android.app.Service;
import android.content.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.os.*;
import android.util.Base64;
import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/** Only file descriptors cross into the isolated PDF renderer. */
public final class JournalPdfService extends Service {
    private static final int PAGE=IBinder.FIRST_CALL_TRANSACTION;
    private final Binder renderer=new Binder(){
        @Override protected boolean onTransact(int code, Parcel request, Parcel reply, int flags) throws RemoteException {
            if(code!=PAGE)return super.onTransact(code,request,reply,flags);
            int page=request.readInt(), edge=request.readInt();
            if(page<0||edge<64||edge>1600)throw new IllegalArgumentException("Invalid PDF page.");
            Handler watchdog=new Handler(Looper.getMainLooper());
            Runnable stop=()->android.os.Process.killProcess(android.os.Process.myPid());
            watchdog.postDelayed(stop,12000);
            try(ParcelFileDescriptor in=request.readFileDescriptor();
                ParcelFileDescriptor output=request.readFileDescriptor();
                PdfRenderer doc=new PdfRenderer(ParcelFileDescriptor.dup(in.getFileDescriptor()));
                PdfRenderer.Page item=doc.openPage(page);
                FileOutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(output.getFileDescriptor()))){
                int width=item.getWidth(),height=item.getHeight();
                if(Math.min(width,height)<=0)throw new IOException("Invalid PDF dimensions.");
                double scale=(double)edge/Math.max(width,height);
                Bitmap bmp=Bitmap.createBitmap(Math.max(1,(int)Math.round(width*scale)),Math.max(1,(int)Math.round(height*scale)),Bitmap.Config.ARGB_8888);
                try{
                    bmp.eraseColor(Color.WHITE);
                    item.render(bmp,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    if(!bmp.compress(Bitmap.CompressFormat.JPEG,88,out))throw new IOException("Cannot render page.");
                }finally{bmp.recycle();}
                reply.writeNoException();reply.writeInt(doc.getPageCount());
            }catch(Exception error){reply.writeException(new IllegalArgumentException("PDF preview unavailable."));}
            finally{watchdog.removeCallbacks(stop);}
            return true;
        }
    };
    @Override public IBinder onBind(Intent intent){return renderer;}

    static JSONObject page(Context app,Store store,JSONObject data) throws Exception {
        String id=data.getString("id");
        int page=data.getInt("page"),edge=data.getInt("edge");
        if(page<0||edge<64||edge>1600)throw new IOException("Invalid PDF request.");
        JSONObject saved=store.asset(id);
        boolean large=saved==null?AttachmentParts.staged(app,id):saved.has("byteLength");
        String encoded=large?null:saved==null?DraftFiles.read(app,id):saved.optString("content");
        if(large){
            byte[] head=AttachmentParts.part(app,id,0,saved==null);
            if(head.length<8||!new String(head,0,8,java.nio.charset.StandardCharsets.US_ASCII).matches("%PDF-(1[.][0-9]|2[.]0)"))
                throw new IOException("PDF unavailable.");
        }else if(encoded==null||!encoded.startsWith("JVBERi0")||encoded.length()>6990508)throw new IOException("PDF unavailable.");
        CountDownLatch ready=new CountDownLatch(1);
        AtomicReference<IBinder> service=new AtomicReference<>();
        ServiceConnection connection=new ServiceConnection(){
            public void onServiceConnected(ComponentName name,IBinder binder){service.set(binder);ready.countDown();}
            public void onServiceDisconnected(ComponentName name){service.set(null);ready.countDown();}
            public void onNullBinding(ComponentName name){ready.countDown();}
        };
        if(!app.bindService(new Intent(app,JournalPdfService.class),connection,Context.BIND_AUTO_CREATE))
            throw new IOException("Cannot open PDF reader.");
        try{
            if(!ready.await(5,TimeUnit.SECONDS)||service.get()==null)throw new IOException("PDF reader unavailable.");
            File input=File.createTempFile("journal-", ".pdf",app.getCacheDir());
            try{
                File output=File.createTempFile("page-", ".jpg",app.getCacheDir());
                try(FileOutputStream bytesIn=new FileOutputStream(input);
                    ParcelFileDescriptor src=ParcelFileDescriptor.open(input,ParcelFileDescriptor.MODE_READ_ONLY);
                    ParcelFileDescriptor dst=ParcelFileDescriptor.open(output,ParcelFileDescriptor.MODE_WRITE_ONLY);
                    FileInputStream result=new FileInputStream(output)){
                    if(!input.delete()||!output.delete())throw new IOException("Cannot secure preview files.");
                    if(large)AttachmentParts.export(app,id,saved==null,bytesIn);
                    else bytesIn.write(Base64.decode(encoded,Base64.DEFAULT));
                    Parcel request=Parcel.obtain(),reply=Parcel.obtain();
                    try{
                        request.writeInt(page);request.writeInt(edge);
                        request.writeFileDescriptor(src.getFileDescriptor());request.writeFileDescriptor(dst.getFileDescriptor());
                        if(!service.get().transact(PAGE,request,reply,0))throw new IOException("PDF renderer unavailable.");
                        reply.readException();
                        int count=reply.readInt();
                        long size=result.getChannel().size();
                        if(size<1||size>5*1024*1024)throw new IOException("Invalid PDF preview size.");
                        byte[] bytes=new byte[(int)size];new DataInputStream(result).readFully(bytes);
                        return new JSONObject().put("pages",count).put("image",Base64.encodeToString(bytes,Base64.NO_WRAP));
                    }finally{request.recycle();reply.recycle();}
                }finally{output.delete();}
            }finally{input.delete();}
        }finally{app.unbindService(connection);}
    }
}
