package app.kritado.planner;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.UUID;

public final class ShareProvider extends ContentProvider {
    static Uri put(Context app,byte[] bytes,String ext) throws IOException {
        if(!ext.matches("png|pdf|kritadobook|kritadoentry|kritadolist"))throw new IOException("Unsupported file.");
        File folder=new File(app.getCacheDir(),"shared");
        if(!folder.isDirectory()&&!folder.mkdirs())throw new IOException("Could not prepare the share.");
        File[] old=folder.listFiles(f->f.getName().matches("[a-f0-9-]{36}\\.(png|pdf|kritadobook|kritadoentry|kritadolist)"));
        if(old!=null){
            java.util.Arrays.sort(old,(a,b)->Long.compare(b.lastModified(),a.lastModified()));
            for(int i=0;i<old.length;i++)if(i>=15||old[i].lastModified()<System.currentTimeMillis()-86400000L)old[i].delete();
        }
        File file=new File(folder,UUID.randomUUID()+"."+ext);
        try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
        return Uri.parse("content://"+app.getPackageName()+".share/"+file.getName());
    }
    private File path(Uri uri) throws FileNotFoundException{
        if(uri.getPathSegments().size()!=1)throw new FileNotFoundException();
        String name=uri.getLastPathSegment();
        if(name==null||!name.matches("[a-f0-9-]{36}\\.(png|pdf|kritadobook|kritadoentry|kritadolist)"))throw new FileNotFoundException();
        File file=new File(new File(getContext().getCacheDir(),"shared"),name);
        if(!file.isFile())throw new FileNotFoundException();
        return file;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return uri.toString().endsWith(".pdf")?"application/pdf":uri.toString().endsWith(".png")?"image/png":"application/vnd.kritado.copy";}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException{
        if(!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(path(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String sort){
        String[] cols=projection!=null?projection:new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor result=new MatrixCursor(cols);
        try{
            File file=path(uri);
            MatrixCursor.RowBuilder row=result.newRow();
            for(String col:cols)row.add(OpenableColumns.DISPLAY_NAME.equals(col)?displayName(file.getName()):OpenableColumns.SIZE.equals(col)?file.length():null);
        }catch(FileNotFoundException ignored){}
        return result;
    }
    private static String displayName(String file){
        if(file.endsWith(".kritadobook"))return "Book.kritadobook";
        if(file.endsWith(".kritadoentry"))return "Entry.kritadoentry";
        if(file.endsWith(".kritadolist"))return "List.kritadolist";
        return file.endsWith(".pdf")?"Kritado checklist.pdf":"Kritado.png";
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String selection,String[] args){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] args){throw new UnsupportedOperationException();}
}
