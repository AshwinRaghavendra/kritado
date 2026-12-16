package app.kritado.planner;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONObject;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public final class AgendaWidget extends AppWidgetProvider {
    private static final int MAX_ROWS=8;
    private static final int ROW_HEIGHT=40;
    private static final int HEADER_AND_PADDING=76;
    private static SharedPreferences settings(Context context){return context.getSharedPreferences("widgets",Context.MODE_PRIVATE);}
    static String savedSource(Context context,int id){return settings(context).getString(Integer.toString(id),"today");}
    static boolean showsOverdue(Context context,int id){return settings(context).getBoolean("overdue/"+id,true);}
    static void configure(Context context,int id,String key,boolean showOverdue){
        settings(context).edit().putString(Integer.toString(id),key).putBoolean("overdue/"+id,showOverdue).apply();
    }
    static void workspaceReplaced(Context context){
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        for(int id:manager.getAppWidgetIds(new ComponentName(context,AgendaWidget.class)))
            if(!"today".equals(savedSource(context,id)))configure(context,id,"",true);
    }
    @Override public void onDeleted(Context context,int[] ids){
        SharedPreferences.Editor editor=settings(context).edit();
        for(int id:ids)editor.remove(Integer.toString(id)).remove("overdue/"+id);
        editor.apply();
    }
    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){
        PendingResult result=goAsync();
        new Thread(()->{try{render(context,manager,ids);}finally{result.finish();}},"Kritado widget").start();
    }
    @Override public void onAppWidgetOptionsChanged(Context context,AppWidgetManager manager,int id,android.os.Bundle options){
        onUpdate(context,manager,new int[]{id});
    }
    static void refresh(Context context,int id){
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        render(context,manager,new int[]{id});
    }
    private static final java.util.concurrent.ScheduledExecutorService updates=java.util.concurrent.Executors.newSingleThreadScheduledExecutor();
    private static java.util.concurrent.ScheduledFuture<?> pending;
    static synchronized void requestRefresh(Context context){
        Context app=context.getApplicationContext();
        if(pending!=null)pending.cancel(false);
        pending=updates.schedule(()->refreshAll(app),180,java.util.concurrent.TimeUnit.MILLISECONDS);
    }
    static void refreshAll(Context context){
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        render(context,manager,manager.getAppWidgetIds(new ComponentName(context,AgendaWidget.class)));
    }
    private static synchronized void render(Context context,AppWidgetManager manager,int[] ids){
        if(ids.length==0)return;
        try{
            Store store=Store.get(context);
            Store.WidgetCatalog catalog=store.widgetCatalog();
            int layout=R.layout.agenda_widget,rowLayout=R.layout.agenda_widget_row;
            switch(catalog.fontFamily){
                case "noto":layout=R.layout.agenda_widget_noto;rowLayout=R.layout.agenda_widget_row_noto;break;
                case "tiro":layout=R.layout.agenda_widget_tiro;rowLayout=R.layout.agenda_widget_row_tiro;break;
                case "atkinson":layout=R.layout.agenda_widget_atkinson;rowLayout=R.layout.agenda_widget_row_atkinson;break;
            }
            String today=LocalDate.now().toString();
            Map<String,Store.WidgetSelection> selections=new HashMap<>();
            Map<Integer,Store.WidgetSelection> widgets=new HashMap<>();
            for(int id:ids){
                WidgetSource source=catalog.source(savedSource(context,id));
                boolean showOverdue=!"today".equals(source.key)||showsOverdue(context,id);
                String selection=showOverdue?source.key:"today/hide-overdue";
                widgets.put(id,selections.computeIfAbsent(selection,key->new Store.WidgetSelection(source,showOverdue)));
            }
            selections.remove("");
            store.widgetTasks(today,selections.values(),catalog,MAX_ROWS+1);
            for(int id:ids){
                WidgetSource source=widgets.get(id).source;
                List<JSONObject> tasks=widgets.get(id).rows;
                RemoteViews view=new RemoteViews(context.getPackageName(),layout);
                view.setTextViewText(R.id.widget_title,source.title);
                int height=manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,196);
                int rows=Math.max(1,Math.min(MAX_ROWS,(height-HEADER_AND_PADDING)/ROW_HEIGHT));
                view.removeAllViews(R.id.widget_rows);
                for(int i=0;i<Math.min(rows,tasks.size());i++){
                    JSONObject task=tasks.get(i);String taskId=task.getString("id");
                    RemoteViews line=new RemoteViews(context.getPackageName(),rowLayout);
                    int row=R.id.widget_row;
                    String title=task.optString("title").replaceAll("\\s+"," ");
                    boolean done=task.optLong("completed")!=0;
                    line.setTextViewText(row,title);
                    line.setTextViewCompoundDrawablesRelative(row,done?R.drawable.widget_circle_check:R.drawable.widget_circle,0,0,0);
                    line.setContentDescription(row,(done?"Open ":"Complete ")+title);
                    PendingIntent action=done?PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class)
                        .setAction("app.kritado.SHOW_TASK").putExtra("id",taskId).setData(Uri.parse("kritado://task/"+taskId)),
                        PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT):ReminderReceiver.widgetComplete(context,taskId,task.optLong("created"));
                    line.setOnClickPendingIntent(row,action);
                    view.addView(R.id.widget_rows,line);
                }
                view.setViewVisibility(R.id.widget_empty,tasks.isEmpty()?View.VISIBLE:View.GONE);
                view.setTextViewText(R.id.widget_empty,source==WidgetSource.MISSING?"Tap to choose a list.":"today".equals(source.key)?"No open tasks for today.":"No matching tasks.");
                Intent open=new Intent(context,MainActivity.class).setAction("app.kritado.OPEN_WIDGET")
                    .putExtra("source",source.key).setData(Uri.parse("kritado://widget/"+id)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                Intent add=new Intent(context,MainActivity.class).setAction("app.kritado.QUICK_ADD");
                PendingIntent openList=PendingIntent.getActivity(context,3,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                view.setTextViewCompoundDrawablesRelative(R.id.widget_title,0,0,tasks.size()>rows?R.drawable.widget_arrow_up_right:0,0);
                view.setContentDescription(R.id.widget_title,"Open "+source.title+" in Kritado");
                view.setOnClickPendingIntent(R.id.widget_title,openList);
                Intent config=new Intent(context,WidgetConfigActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id);
                view.setOnClickPendingIntent(R.id.widget_root,openList);
                view.setOnClickPendingIntent(R.id.widget_add,PendingIntent.getActivity(context,4,add,PendingIntent.FLAG_IMMUTABLE));
                PendingIntent configure=PendingIntent.getActivity(context,id,config,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                view.setOnClickPendingIntent(R.id.widget_settings,configure);
                if(source==WidgetSource.MISSING){
                    view.setOnClickPendingIntent(R.id.widget_root,configure);
                    view.setOnClickPendingIntent(R.id.widget_title,configure);
                    view.setContentDescription(R.id.widget_title,"Choose a list for this widget");
                }
                manager.updateAppWidget(id,view);
            }
        }catch(Exception e){android.util.Log.w("Kritado","Could not refresh widget: "+e.getClass().getSimpleName());}
    }
}
