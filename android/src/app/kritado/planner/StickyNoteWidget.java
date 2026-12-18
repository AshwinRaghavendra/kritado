package app.kritado.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import java.util.UUID;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

public final class StickyNoteWidget extends AppWidgetProvider {
    static final String OPEN="app.kritado.SHOW_JOURNAL_ENTRY";
    private static final String PINNED="app.kritado.STICKY_PINNED";
    private static final Pattern ID=Pattern.compile("j:[A-Za-z0-9_-]{1,98}");
    private static SharedPreferences preferences(Context context){
        return context.getSharedPreferences("sticky_style",Context.MODE_PRIVATE);
    }
    private static int paper(String key){
        switch(key){
            case "sky":return R.drawable.sticky_sky;
            case "peach":return R.drawable.sticky_peach;
            case "linen":return R.drawable.sticky_linen;
            case "butter":return R.drawable.sticky_background;
            default:throw new IllegalArgumentException("Choose a paper color.");
        }
    }
    static synchronized JSONObject style(Context context,JSONObject change) throws JSONException {
        SharedPreferences prefs=preferences(context);
        if(change.has("paper")||change.has("titleOnly")){
            String shade=change.getString("paper");
            paper(shade); // validate before changing anything
            if(!(change.get("titleOnly") instanceof Boolean))throw new JSONException("Choose a preview.");
            if(!prefs.edit().putString("paper",shade).putBoolean("titleOnly",change.getBoolean("titleOnly")).commit())
                throw new IllegalStateException("Could not save sticky note settings.");
            refreshAll(context);
        }
        return new JSONObject().put("paper",prefs.getString("paper","butter")).put("titleOnly",prefs.getBoolean("titleOnly",false));
    }

    static boolean validId(String id){return id!=null&&ID.matcher(id).matches();}

    static final class Note {
        final String id,day,title,excerpt;
        final long created;
        private Note(String id,String day,String title,String excerpt,long created){
            this.id=id;this.day=day;this.title=title;this.excerpt=excerpt;this.created=created;
        }
        static Note from(String id,JSONObject entry){
            if(!validId(id)||entry.optLong("deleted")!=0||entry.optBoolean("bookOnly"))return null;
            String day=entry.optString("day");
            String title=crop(entry.optString("title").trim(),96);
            return new Note(id,day,title.isEmpty()?(day.isEmpty()?"Journal entry":day):title,
                crop(entry.optString("body").trim(),240),entry.optLong("created"));
        }
        private static String crop(String value,int limit){
            if(value.length()<=limit)return value;
            int end=0;
            for(int n=0;n<limit&&end<value.length();n++)end+=Character.charCount(value.codePointAt(end));
            return end==value.length()?value:value.substring(0,end)+"…";
        }
        @Override public String toString(){return title.equals(day)?title:title+" · "+day;}
    }

    static boolean owns(Context context,int id){
        AppWidgetProviderInfo info=AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info!=null&&new ComponentName(context,StickyNoteWidget.class).equals(info.provider);
    }
    static PendingIntent pinCallback(Context context,String entryId){
        if(!validId(entryId))return null;
        // The launcher supplies the new widget ID. Keep the entry and unique request in immutable base fields.
        Uri data=new Uri.Builder().scheme("kritado").authority("sticky-pin")
            .appendPath(UUID.randomUUID().toString()).appendPath(entryId).build();
        Intent success=new Intent(context,StickyNoteWidget.class).setAction(PINNED).setData(data);
        return PendingIntent.getBroadcast(context,0,success,PendingIntent.FLAG_ONE_SHOT|
            (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
    }
    static synchronized boolean select(Context context,int id,String entryId,boolean onlyIfUnset) throws JSONException {
        if(!owns(context,id)||!Store.get(context).selectStickyNote(id,entryId,onlyIfUnset))return false;
        render(context,AppWidgetManager.getInstance(context),new int[]{id});
        return true;
    }
    @Override public void onReceive(Context context,Intent intent){
        if(!PINNED.equals(intent.getAction())){super.onReceive(context,intent);return;}
        Uri data=intent.getData();
        if(data==null||!"sticky-pin".equals(data.getAuthority())||data.getPathSegments().size()!=2)return;
        String entryId=data.getLastPathSegment();
        int id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
        PendingResult result=goAsync();
        new Thread(()->{
            try{select(context,id,entryId,true);}catch(JSONException|RuntimeException ignored){}
            finally{result.finish();}
        },"Kritado pin note").start();
    }
    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){
        PendingResult result=goAsync();
        new Thread(()->{try{render(context,manager,ids);}finally{result.finish();}},"Kritado sticky note").start();
    }
    @Override public void onDeleted(Context context,int[] ids){
        PendingResult result=goAsync();
        new Thread(()->{
            try{for(int id:ids)Store.get(context).removeStickyWidget(id);}
            finally{result.finish();}
        },"Kritado remove widget").start();
    }
    static void refreshAll(Context context){
        try{
            AppWidgetManager manager=AppWidgetManager.getInstance(context);
            render(context,manager,manager.getAppWidgetIds(new ComponentName(context,StickyNoteWidget.class)));
        }catch(RuntimeException unavailable){
            android.util.Log.w("Kritado","Sticky note refresh unavailable.");
        }
    }
    private static synchronized void render(Context context,AppWidgetManager manager,int[] ids){
        if(ids.length==0)return;
        Store store=Store.get(context);
        int layout=R.layout.sticky_journal;
        try{
            switch(store.settings().optString("fontFamily")){
                case "noto":layout=R.layout.sticky_journal_noto;break;
                case "tiro":layout=R.layout.sticky_journal_tiro;break;
                case "atkinson":layout=R.layout.sticky_journal_atkinson;break;
            }
        }catch(JSONException|RuntimeException ignored){}
        SharedPreferences prefs=preferences(context);
        int background=paper(prefs.getString("paper","butter"));
        boolean titleOnly=prefs.getBoolean("titleOnly",false);
        for(int id:ids){
            Note note=null;
            boolean unavailable=false;
            try{note=store.selectedStickyNote(id);}catch(JSONException|RuntimeException ignored){unavailable=true;}
            RemoteViews views=new RemoteViews(context.getPackageName(),layout);
            String title=note!=null?note.title:context.getString(unavailable?R.string.sticky_unavailable:R.string.sticky_choose);
            // Do not send private text to the launcher in title-only mode, even in a hidden view.
            String excerpt=note==null?context.getString(R.string.sticky_choose_hint):titleOnly?"":note.excerpt;
            views.setInt(R.id.sticky_root,"setBackgroundResource",background);
            views.setInt(R.id.sticky_heading,"setMaxLines",titleOnly?3:2);
            views.setTextViewText(R.id.sticky_heading,title);
            views.setTextViewText(R.id.sticky_excerpt,excerpt);
            views.setViewVisibility(R.id.sticky_excerpt,excerpt.isEmpty()?View.GONE:View.VISIBLE);
            Intent target=note==null?new Intent(context,StickyNoteConfigActivity.class)
                .setAction(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id):
                new Intent(context,MainActivity.class).setAction(OPEN).putExtra("id",note.id).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            target.setData(new Uri.Builder().scheme("kritado").authority("sticky-widget").appendPath(Integer.toString(id)).build());
            views.setOnClickPendingIntent(R.id.sticky_root,PendingIntent.getActivity(context,id,target,
                PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
            manager.updateAppWidget(id,views);
        }
    }
}
