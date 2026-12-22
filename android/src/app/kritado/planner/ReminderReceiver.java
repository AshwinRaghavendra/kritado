package app.kritado.planner;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.Locale;
import org.json.JSONObject;

public final class ReminderReceiver extends BroadcastReceiver {
    private static final String COMPLETE="app.kritado.COMPLETE_LOCAL", SNOOZE="app.kritado.SNOOZE_LOCAL", WIDGET_COMPLETE="app.kritado.COMPLETE_WIDGET";
    private static final String CHANNEL="task_reminders", FOCUS_CHANNEL="focus_sessions";
    private static final DateTimeFormatter FORMAT=DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm",Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);
    private static final DateTimeFormatter UTC=new java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter(Locale.ROOT);
    static String utc(Instant instant){return UTC.format(instant);}

    static String missedCutoff(){return LocalDateTime.now().minusDays(1).format(FORMAT);}
    static boolean notificationsEnabled(NotificationManager manager,boolean focus){
        NotificationChannel channel=manager.getNotificationChannel(focus?FOCUS_CHANNEL:CHANNEL);
        return manager.areNotificationsEnabled()&&(channel==null||channel.getImportance()!=NotificationManager.IMPORTANCE_NONE);
    }
    static boolean validMoment(String value){
        if(value==null||value.length()!=16)return false;
        try{LocalDateTime.parse(value,FORMAT);return true;}catch(DateTimeException invalid){return false;}
    }
    static final class Alert {
        final String id,origin,title;
        final long created;
        final boolean hidden;
        Alert(StatusBarNotification notice){
            Bundle extras=notice.getNotification().extras;
            id=notice.getTag();
            origin=extras.getString("origin","");
            title=extras.getCharSequence(Notification.EXTRA_TITLE,"").toString();
            hidden=extras.getBoolean("hidden");
            created=extras.getLong("created");
        }
    }
    static PendingIntent widgetComplete(Context context,int widgetId,String binding,WidgetSource.Row row){
        // Extras do not distinguish PendingIntents. A new selection or workspace must get a
        // different intent even when a backup has restored the exact same task and timestamp.
        Uri data=new Uri.Builder().scheme("kritado").authority("complete-widget")
            .appendPath(Integer.toString(widgetId)).appendPath(binding)
            .appendPath(row.id).appendPath(Long.toString(row.created)).build();
        Intent intent=new Intent(context,ReminderReceiver.class).setAction(WIDGET_COMPLETE).setData(data)
            .putExtra("widgetId",widgetId).putExtra("binding",binding).putExtra("id",row.id).putExtra("created",row.created);
        return PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_IMMUTABLE);
    }
    private static PendingIntent action(Context context,String action,String id,String token){
        Intent intent=new Intent(context,ReminderReceiver.class).setAction(action).putExtra("id",id).putExtra("token",token)
            .setData(Uri.parse("kritado://local/"+action+"/"+id+"/"+token));
        return PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static synchronized void applyAction(Context app,String type,String id,Intent intent) throws org.json.JSONException {
        Store store=Store.get(app);
        if(WIDGET_COMPLETE.equals(type)){
            int widgetId=intent.getIntExtra("widgetId",0);
            String binding=intent.getStringExtra("binding");
            if(widgetId>0&&binding!=null&&AgendaWidget.ownsChecklist(app,widgetId)&&
                store.completeWidget(id,intent.getLongExtra("created",-1),widgetId,binding))MainActivity.workspaceChanged();
            return;
        }
        String token=intent.getStringExtra("token");
        if(token==null)return;
        NotificationManager nm=app.getSystemService(NotificationManager.class);
        for(StatusBarNotification notice:nm.getActiveNotifications()){
            if(notice.getId()!=1||!id.equals(notice.getTag())||!token.equals(notice.getNotification().extras.getString("token")))continue;
            Alert alert=new Alert(notice);
            if(COMPLETE.equals(type)){
                if(store.complete(alert))MainActivity.workspaceChanged();
            }else store.snooze(alert,LocalDateTime.now().plusMinutes(10).format(FORMAT));
            nm.cancel(id,1);
            return;
        }
    }
    @Override public void onReceive(Context context,Intent intent){
        final PendingResult pending=goAsync();
        new Thread(() -> {
            try{
                Context app=context.getApplicationContext();
                String type=intent.getAction(), id=intent.getStringExtra("id");
                if((COMPLETE.equals(type)||SNOOZE.equals(type)||WIDGET_COMPLETE.equals(type))&&id!=null&&id.matches("[A-Za-z0-9:_-]{1,100}")){
                    try{applyAction(app,type,id,intent);}
                    finally{
                        // Keep goAsync alive during display, outside the save/reminder monitor.
                        if(!SNOOZE.equals(type))AgendaWidget.refreshAll(app);
                    }
                }
                refresh(app);
                if(Intent.ACTION_TIMEZONE_CHANGED.equals(type)||Intent.ACTION_TIME_CHANGED.equals(type)||
                    Intent.ACTION_BOOT_COMPLETED.equals(type)||Intent.ACTION_MY_PACKAGE_REPLACED.equals(type))AgendaWidget.refreshAll(app);
            }catch(Exception error){android.util.Log.w("Kritado","Reminder action failed: "+error.getClass().getSimpleName());}
            finally{pending.finish();}
        },"Kritado reminders").start();
    }

    static void refresh(Context context){refresh(context,false);}
    static synchronized void refresh(Context context,boolean replacing){
        Context app=context.getApplicationContext();
        Store store=Store.get(app);
        try {
            AlarmManager alarms=app.getSystemService(AlarmManager.class);
            NotificationManager nm=app.getSystemService(NotificationManager.class);
            if(replacing)nm.cancelAll();
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Task reminders",NotificationManager.IMPORTANCE_HIGH));
            PendingIntent alarm=PendingIntent.getBroadcast(app,51,new Intent(app,ReminderReceiver.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            alarms.cancel(alarm);
            JSONObject settings=store.settings();
            boolean privateTitle=settings.optBoolean("reminderPrivacy");
            for(StatusBarNotification notice:nm.getActiveNotifications()){
                if(notice.getId()==1&&notice.getTag()!=null&&!store.currentReminder(new Alert(notice)))
                    nm.cancel(notice.getTag(),notice.getId());
            }
            refreshFocus(app,alarms,nm,settings.optJSONObject("focus"));
            if(!notificationsEnabled(nm,false))return;
            LocalDateTime now=LocalDateTime.now();
            LocalDateTime defer=quietUntil(now,settings);
            if(defer!=null){schedule(alarms,alarm,epoch(defer));return;}
            long next=Long.MAX_VALUE;
            int sent=0;
            LocalDateTime oldest=now.minusDays(1);
            for(boolean absolute:new boolean[]{false,true}){
              String after=absolute?utc(oldest.atZone(ZoneId.systemDefault()).toInstant()):oldest.format(FORMAT);
              try(Cursor c=store.reminderCursor(after,absolute)){
                while(c.moveToNext()){
                    String id=c.getString(0), date=c.getString(2);
                    if(!absolute&&!validMoment(date))continue;
                    long epoch=absolute?Instant.parse(date).toEpochMilli():epoch(LocalDateTime.parse(date,FORMAT));
                    if(epoch>System.currentTimeMillis()){next=Math.min(epoch,next);break;}
                    if(sent>=12){next=Math.min(System.currentTimeMillis()+45000,next);break;}
                    JSONObject task=new JSONObject(c.getString(1));
                    Intent open=new Intent(app,MainActivity.class).setAction("app.kritado.SHOW_TASK").putExtra("id",id)
                        .setData(Uri.parse("kritado://task/"+id)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    PendingIntent tap=PendingIntent.getActivity(app,0,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                    String title=privateTitle?"Task reminder":task.optString("title","Task reminder");
                    String token=java.util.UUID.randomUUID().toString();
                    Bundle extras=new Bundle();
                    extras.putString("token",token);
                    extras.putString("origin",c.getString(3));
                    extras.putLong("created",task.optLong("created"));
                    extras.putBoolean("hidden",privateTitle);
                    nm.notify(id,1,new Notification.Builder(app,CHANNEL).setSmallIcon(R.drawable.app_icon_glyph)
                        .setContentTitle(title).setContentText("Kritado reminder").setVisibility(Notification.VISIBILITY_PRIVATE)
                        .addExtras(extras).setAutoCancel(true).setContentIntent(tap)
                        .addAction(new Notification.Action.Builder(null,"Snooze 10 min",action(app,SNOOZE,id,token)).build())
                        .addAction(new Notification.Action.Builder(null,"Complete",action(app,COMPLETE,id,token)).build()).build());
                    store.delivered(id+"|"+date);sent++;
                }
              }
            }
            if(next!=Long.MAX_VALUE)schedule(alarms,alarm,next);
        }catch(Exception e){android.util.Log.w("Kritado","Could not schedule reminders: "+e.getClass().getSimpleName());}
    }
    private static void refreshFocus(Context app,AlarmManager alarms,NotificationManager nm,JSONObject focus){
        NotificationChannel channel=new NotificationChannel(FOCUS_CHANNEL,"Focus sessions",NotificationManager.IMPORTANCE_DEFAULT);
        nm.createNotificationChannel(channel);
        PendingIntent alarm=PendingIntent.getBroadcast(app,52,new Intent(app,ReminderReceiver.class).setAction("app.kritado.FOCUS_ENDED"),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        alarms.cancel(alarm);
        if(focus==null){nm.cancel("focus",2);return;}
        long end=focus.optLong("until"), now=System.currentTimeMillis();
        if(end<=0||end-now>24*60*60*1000L||now-end>30*60*1000L||!notificationsEnabled(nm,true))return;
        if(end>now){nm.cancel("focus",2);schedule(alarms,alarm,end);return;}
        SharedPreferences delivered=app.getSharedPreferences("focus_session",Context.MODE_PRIVATE);
        if(delivered.getLong("last",0)==end)return;
        Intent open=new Intent(app,MainActivity.class).setAction("app.kritado.OPEN_FOCUS").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(app,52,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify("focus",2,new Notification.Builder(app,FOCUS_CHANNEL).setSmallIcon(R.drawable.app_icon_glyph)
            .setContentTitle("break".equals(focus.optString("mode"))?"Break complete":"Focus session complete")
            .setContentText("Kritado").setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(tap).build());
        delivered.edit().putLong("last",end).apply();
    }
    private static LocalDateTime quietUntil(LocalDateTime now,JSONObject prefs){
        try{
            LocalDate vacation=LocalDate.parse(prefs.optString("vacationUntil"));
            if(!vacation.isBefore(now.toLocalDate())&&vacation.getYear()<9999)return vacation.plusDays(1).atStartOfDay();
        }catch(DateTimeException ignored){}
        try{
            LocalTime start=LocalTime.parse(prefs.optString("quietStart")), end=LocalTime.parse(prefs.optString("quietEnd")), time=now.toLocalTime();
            if(start.isBefore(end) && !time.isBefore(start) && time.isBefore(end))return now.toLocalDate().atTime(end);
            if(start.isAfter(end)){
                if(!time.isBefore(start))return now.toLocalDate().plusDays(1).atTime(end);
                if(time.isBefore(end))return now.toLocalDate().atTime(end);
            }
        }catch(DateTimeException ignored){}
        return null;
    }
    private static long epoch(LocalDateTime dt){return dt.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();}
    private static void schedule(AlarmManager alarms,PendingIntent alarm,long next){
        try {
            if(Build.VERSION.SDK_INT<31||alarms.canScheduleExactAlarms())alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,alarm);
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,alarm);
        }catch(SecurityException e){alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,alarm);}
    }
}
