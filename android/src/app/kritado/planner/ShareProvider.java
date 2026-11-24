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
    static Uri put(Context app,byte[] bytes) throws IOException {
        File folder=new File(app.getCacheDir(),"shared");
        if(!folder.isDirectory()&&!folder.mkdirs())throw new IOException("Could not prepare the image.");
        File[] old=folder.listFiles();
        if(old!=null)for(File file:old)if(file.getName().matches("[a-f0-9-]{36}\\.png")&&file.lastModified()<System.currentTimeMillis()-86400000)file.delete();
        File file=new File(folder,UUID.randomUUID()+".png");
        try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
        return Uri.parse("content://"+app.getPackageName()+".share/"+file.getName());
    }
    private File path(Uri uri) throws FileNotFoundException{
        if(uri.getPathSegments().size()!=1)throw new FileNotFoundException();
        String name=uri.getLastPathSegment();
        if(name==null||!name.matches("[a-f0-9-]{36}\\.png"))throw new FileNotFoundException();
        File file=new File(new File(getContext().getCacheDir(),"shared"),name);
        if(!file.isFile())throw new FileNotFoundException();
        return file;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return "image/png";}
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
            for(String col:cols)row.add(OpenableColumns.DISPLAY_NAME.equals(col)?"kritado.png":OpenableColumns.SIZE.equals(col)?file.length():null);
        }catch(FileNotFoundException ignored){}
        return result;
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String selection,String[] args){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] args){throw new UnsupportedOperationException();}
}
