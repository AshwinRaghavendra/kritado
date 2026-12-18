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

public class AgendaWidget extends AppWidgetProvider {
    public static final class Next extends AgendaWidget { }
    private static final int MAX_ROWS=8;
    private static final int ROW_HEIGHT=40;
    private static final int HEADER_AND_PADDING=76;
    private static final String PINNED="app.kritado.LIST_PINNED";
    static PendingIntent pinCallback(Context context,String source,String scope){
        if(!source.matches("list/[A-Za-z0-9:_-]{1,100}"))return null;
        // Only the launcher-assigned widget id is supplied at delivery.
        Uri data=new Uri.Builder().scheme("kritado").authority("list-pin")
            .appendPath(java.util.UUID.randomUUID().toString()).appendPath(scope).appendPath(source).build();
        Intent success=new Intent(context,AgendaWidget.class).setAction(PINNED).setData(data);
        return PendingIntent.getBroadcast(context,0,success,PendingIntent.FLAG_ONE_SHOT|
            (android.os.Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
    }
    @Override public void onReceive(Context context,Intent intent){
        if(!PINNED.equals(intent.getAction())){super.onReceive(context,intent);return;}
        Uri data=intent.getData();
        if(data==null||!"list-pin".equals(data.getAuthority())||data.getPathSegments().size()!=3)return;
        int id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
        PendingResult pending=goAsync();
        new Thread(()->{
            try{
                AppWidgetProviderInfo info=AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
                if(info!=null&&new ComponentName(context,AgendaWidget.class).equals(info.provider)&&
                    Store.get(context).selectTaskWidget(id,data.getLastPathSegment(),true,data.getPathSegments().get(1),true))
                    refresh(context,id);
            }catch(org.json.JSONException|RuntimeException unavailable){
                android.util.Log.w("Kritado","Tap the widget to choose a list.");
            }finally{pending.finish();}
        },"Kritado pin list").start();
    }
    // Both sizes use the same pool of task selections and one pass through task records.
    private static int[] allIds(Context context,AppWidgetManager manager){
        int[] list=manager.getAppWidgetIds(new ComponentName(context,AgendaWidget.class));
        int[] next=manager.getAppWidgetIds(new ComponentName(context,Next.class));
        if(next.length==0)return list;
        int[] ids=java.util.Arrays.copyOf(list,list.length+next.length);
        System.arraycopy(next,0,ids,list.length,next.length);
        return ids;
    }
    @Override public void onDeleted(Context context,int[] ids){
        PendingResult result=goAsync();
        new Thread(()->{
            try{for(int id:ids)Store.get(context).removeTaskWidget(id);}
            finally{result.finish();}
        },"Kritado remove widget").start();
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
    // Retry the display only. Read current selections and titles again on retry
    // so a revoked grant can never be revived from a cached RemoteViews.
    static void deliver(Runnable display){
        try{display.run();}
        catch(RuntimeException unavailable){
            android.util.Log.w("Kritado","Widget display unavailable. Retrying.");
            try{
                updates.schedule(()->{
                    try{display.run();}
                    catch(RuntimeException ignored){android.util.Log.w("Kritado","Widget display unavailable.");}
                },1,java.util.concurrent.TimeUnit.SECONDS);
            }catch(java.util.concurrent.RejectedExecutionException ignored){}
        }
    }
    private static java.util.concurrent.ScheduledFuture<?> pending;
    static synchronized void requestRefresh(Context context){
        Context app=context.getApplicationContext();
        if(pending!=null)pending.cancel(false);
        pending=updates.schedule(()->refreshAll(app),180,java.util.concurrent.TimeUnit.MILLISECONDS);
    }
    static void refreshAll(Context context){
        deliver(()->{
            AppWidgetManager manager=AppWidgetManager.getInstance(context);
            render(context,manager,allIds(context,manager));
        });
    }
    private static PendingIntent openTask(Context context,String id){
        return PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class)
            .setAction("app.kritado.SHOW_TASK").putExtra("id",id).setData(Uri.parse("kritado://task/"+id)),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static RemoteViews nextTask(Context context,int layout,Store.WidgetSelection selection,PendingIntent openSource){
        RemoteViews view=new RemoteViews(context.getPackageName(),layout);
        JSONObject first=selection.rows.isEmpty()?null:selection.rows.get(0);
        // WidgetSource sorts all open rows before completed rows, even in saved filters.
        boolean hasTask=first!=null&&first.optLong("completed")==0;
        String title=hasTask?first.optString("title").replaceAll("\\s+"," "):
            selection.source==WidgetSource.MISSING?"Choose a list":"No open tasks";
        String detail=selection.source==WidgetSource.MISSING?"Tap to configure":selection.source.title;
        if(hasTask&&!first.optString("due").isEmpty()){
            try{
                LocalDate due=LocalDate.parse(first.getString("due"));
                detail="Due "+due.format(java.time.format.DateTimeFormatter.ofPattern("MMM d"))+" · "+detail;
            }catch(org.json.JSONException|java.time.DateTimeException invalid){}
        }
        view.setTextViewText(R.id.next_title,title);
        view.setTextViewText(R.id.next_context,detail);
        view.setOnClickPendingIntent(R.id.next_root,hasTask?openTask(context,first.optString("id")):openSource);
        return view;
    }
    private static synchronized void render(Context context,AppWidgetManager manager,int[] ids){
        if(ids.length==0)return;
        try{
            Store store=Store.get(context);
            String scope=store.widgetScope();
            Store.WidgetCatalog catalog=store.widgetCatalog();
            int layout=R.layout.agenda_widget,rowLayout=R.layout.agenda_widget_row,next=R.layout.next_widget;
            switch(catalog.fontFamily){
                case "noto":layout=R.layout.agenda_widget_noto;rowLayout=R.layout.agenda_widget_row_noto;next=R.layout.next_widget_noto;break;
                case "tiro":layout=R.layout.agenda_widget_tiro;rowLayout=R.layout.agenda_widget_row_tiro;next=R.layout.next_widget_tiro;break;
                case "atkinson":layout=R.layout.agenda_widget_atkinson;rowLayout=R.layout.agenda_widget_row_atkinson;next=R.layout.next_widget_atkinson;break;
            }
            String today=LocalDate.now().toString();
            Map<String,Store.WidgetSelection> selections=new HashMap<>();
            Map<Integer,Store.WidgetSelection> widgets=new HashMap<>();
            for(int id:ids){
                Store.WidgetSelection saved=store.taskWidget(id,catalog);
                WidgetSource source=saved.source;
                boolean showOverdue=!"today".equals(source.key)||saved.showOverdue;
                String selection=showOverdue?source.key:"today/hide-overdue";
                widgets.put(id,selections.computeIfAbsent(selection,key->new Store.WidgetSelection(source,showOverdue)));
            }
            selections.remove("");
            store.widgetTasks(today,selections.values(),catalog,MAX_ROWS+1);
            if(!scope.equals(store.widgetScope()))return; // Replacement triggers a clean render.
            for(int id:ids){
                WidgetSource source=widgets.get(id).source;
                AppWidgetProviderInfo info=manager.getAppWidgetInfo(id);
                if(info==null)continue;
                Intent open=new Intent(context,MainActivity.class).setAction("app.kritado.OPEN_WIDGET")
                    .putExtra("source",source.key).setData(Uri.parse("kritado://widget/"+id)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                Intent config=new Intent(context,WidgetConfigActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id);
                PendingIntent configure=PendingIntent.getActivity(context,id,config,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                PendingIntent openList=source==WidgetSource.MISSING?configure:PendingIntent.getActivity(context,3,open,
                    PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                if(new ComponentName(context,Next.class).equals(info.provider)){
                    manager.updateAppWidget(id,nextTask(context,next,widgets.get(id),openList));
                    continue;
                }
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
                    PendingIntent action=done?openTask(context,taskId):ReminderReceiver.widgetComplete(context,taskId,task.optLong("created"));
                    line.setOnClickPendingIntent(row,action);
                    view.addView(R.id.widget_rows,line);
                }
                view.setViewVisibility(R.id.widget_empty,tasks.isEmpty()?View.VISIBLE:View.GONE);
                view.setTextViewText(R.id.widget_empty,source==WidgetSource.MISSING?"Tap to choose a list.":"today".equals(source.key)?"No open tasks for today.":"No matching tasks.");
                Intent add=new Intent(context,MainActivity.class).setAction("app.kritado.QUICK_ADD");
                view.setTextViewCompoundDrawablesRelative(R.id.widget_title,0,0,tasks.size()>rows?R.drawable.widget_arrow_up_right:0,0);
                view.setContentDescription(R.id.widget_title,"Open "+source.title+" in Kritado");
                view.setOnClickPendingIntent(R.id.widget_title,openList);
                view.setOnClickPendingIntent(R.id.widget_root,openList);
                view.setOnClickPendingIntent(R.id.widget_add,PendingIntent.getActivity(context,4,add,PendingIntent.FLAG_IMMUTABLE));
                view.setOnClickPendingIntent(R.id.widget_settings,configure);
                if(source==WidgetSource.MISSING){
                    view.setContentDescription(R.id.widget_title,"Choose a list for this widget");
                }
                manager.updateAppWidget(id,view);
            }
        }catch(Exception e){android.util.Log.w("Kritado","Could not refresh widget: "+e.getClass().getSimpleName());}
    }
}
