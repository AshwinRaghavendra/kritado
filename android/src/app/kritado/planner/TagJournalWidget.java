package app.kritado.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.widget.RemoteViews;
import org.json.JSONException;
import org.json.JSONObject;

public final class TagJournalWidget extends AppWidgetProvider {
    static final String OPEN="app.kritado.OPEN_JOURNAL_TAG";

    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){
        PendingResult pending=goAsync();
        new Thread(()->{try{refreshAll(context);}finally{pending.finish();}},"Kritado journal tag").start();
    }
    static synchronized void refreshAll(Context context){
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        if(manager==null)return;
        int[] ids=manager.getAppWidgetIds(new ComponentName(context,TagJournalWidget.class));
        if(ids.length==0)return;
        String tag="",text="";
        int layout=R.layout.sticky_journal;
        try{
            Store store=Store.get(context);
            SQLiteDatabase db=store.getReadableDatabase();
            switch(store.settings().optString("fontFamily")){
                case "noto":layout=R.layout.sticky_journal_noto;break;
                case "tiro":layout=R.layout.sticky_journal_tiro;break;
                case "atkinson":layout=R.layout.sticky_journal_atkinson;break;
            }
            // A single read snapshot prevents a revoked label being paired with a replacement tag's rows.
            String sql="SELECT w.tag,e.day,r.payload FROM tag_widget w LEFT JOIN "+
                "(SELECT * FROM tag_widget_entries ORDER BY day DESC,created DESC,id DESC LIMIT 3) e ON 1=1 "+
                "LEFT JOIN records r ON r.kind='journal' AND r.id=e.id ORDER BY e.day DESC,e.created DESC,e.id DESC";
            StringBuilder lines=new StringBuilder();
            try(Cursor rows=db.rawQuery(sql,null)){
                while(rows.moveToNext()){
                    tag=rows.getString(0);
                    if(rows.isNull(2))continue;
                    String title=new JSONObject(rows.getString(2)).optString("title").trim();
                    int end=title.offsetByCodePoints(0,Math.min(64,title.codePointCount(0,title.length())));
                    if(lines.length()>0)lines.append('\n');
                    lines.append(rows.getString(1));
                    if(end>0)lines.append(" · ").append(title,0,end);
                }
            }
            text=lines.toString();
        }catch(RuntimeException|JSONException unavailable){tag="";text="";}
        RemoteViews view=new RemoteViews(context.getPackageName(),layout);
        view.setTextViewText(R.id.sticky_heading,tag.isEmpty()?"Journal tag":tag);
        view.setTextViewText(R.id.sticky_excerpt,tag.isEmpty()?"Choose a tag in Kritado.":text.isEmpty()?"No matching entries yet.":text);
        Intent open=new Intent(context,MainActivity.class).setAction(OPEN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.sticky_root,PendingIntent.getActivity(context,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
        manager.updateAppWidget(ids,view);
    }
}
