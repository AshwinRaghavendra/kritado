package app.kritado.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONException;
import org.json.JSONObject;

public final class TagJournalWidget extends AppWidgetProvider {
    static final String OPEN="app.kritado.OPEN_JOURNAL_TAG";
    private static final int[] ROWS={R.id.tag_entry1,R.id.tag_entry2,R.id.tag_entry3};
    private static final int[] TITLES={R.id.tag_title1,R.id.tag_title2,R.id.tag_title3};
    private static final int[] DATES={R.id.tag_day1,R.id.tag_day2,R.id.tag_day3};

    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){
        PendingResult pending=goAsync();
        new Thread(()->{try{refreshAll(context);}finally{pending.finish();}},"Kritado journal tag").start();
    }
    static void refreshAll(Context context){
        AgendaWidget.deliver(()->render(context));
    }
    private static synchronized void render(Context context){
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        if(manager==null)return;
        int[] ids=manager.getAppWidgetIds(new ComponentName(context,TagJournalWidget.class));
        if(ids.length==0)return;
        String tag="";
        String[] titles=new String[3],dates=new String[3];
        int count=0,layout=R.layout.tag_journal;
        try{
            Store store=Store.get(context);
            SQLiteDatabase db=store.getReadableDatabase();
            switch(store.settings().optString("fontFamily")){
                case "noto":layout=R.layout.tag_journal_noto;break;
                case "tiro":layout=R.layout.tag_journal_tiro;break;
                case "atkinson":layout=R.layout.tag_journal_atkinson;break;
            }
            // A single read snapshot prevents a revoked label being paired with a replacement tag's rows.
            String sql="SELECT w.tag,e.day,r.payload FROM tag_widget w LEFT JOIN "+
                "(SELECT * FROM tag_widget_entries ORDER BY day DESC,created DESC,id DESC LIMIT 3) e ON 1=1 "+
                "LEFT JOIN records r ON r.kind='journal' AND r.id=e.id ORDER BY e.day DESC,e.created DESC,e.id DESC";
            java.time.format.DateTimeFormatter dateFormat=java.time.format.DateTimeFormatter.ofPattern("MMM d");
            try(Cursor rows=db.rawQuery(sql,null)){
                while(count<3&&rows.moveToNext()){
                    tag=rows.getString(0);
                    if(rows.isNull(2))continue;
                    String title=new JSONObject(rows.getString(2)).optString("title").trim();
                    int end=title.offsetByCodePoints(0,Math.min(64,title.codePointCount(0,title.length())));
                    titles[count]=end==0?"Journal entry":title.substring(0,end);
                    dates[count]=java.time.LocalDate.parse(rows.getString(1)).format(dateFormat);
                    count++;
                }
            }
        }catch(RuntimeException|JSONException unavailable){tag="";count=0;}
        RemoteViews view=new RemoteViews(context.getPackageName(),layout);
        view.setTextViewText(R.id.tag_heading,tag.isEmpty()?"Journal tag":"#"+tag);
        view.setTextViewText(R.id.tag_empty,tag.isEmpty()?"Choose a tag in Kritado.":"No matching entries yet.");
        view.setViewVisibility(R.id.tag_empty,count==0?View.VISIBLE:View.GONE);
        for(int i=0;i<3;i++){
            view.setTextViewText(TITLES[i],i<count?titles[i]:"");
            view.setTextViewText(DATES[i],i<count?dates[i]:"");
            view.setViewVisibility(ROWS[i],i<count?View.VISIBLE:View.GONE);
        }
        Intent open=new Intent(context,MainActivity.class).setAction(OPEN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.tag_root,PendingIntent.getActivity(context,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
        manager.updateAppWidget(ids,view);
    }
}
