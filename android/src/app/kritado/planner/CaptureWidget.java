package app.kritado.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public abstract class CaptureWidget extends AppWidgetProvider {
    private final int layout;
    private final String action;

    private CaptureWidget(int layout, String action) {
        this.layout = layout;
        this.action = action;
    }

    public static final class Task extends CaptureWidget {
        public Task() { super(R.layout.widget_add_task, "app.kritado.QUICK_ADD"); }
    }

    public static final class Journal extends CaptureWidget {
        public Journal() { super(R.layout.widget_write_journal, "app.kritado.WRITE_JOURNAL"); }
    }

    public static final class Both extends AppWidgetProvider {
        @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){
            RemoteViews views=new RemoteViews(context.getPackageName(),R.layout.widget_capture);
            views.setOnClickPendingIntent(R.id.capture_task,open(context,"app.kritado.QUICK_ADD"));
            views.setOnClickPendingIntent(R.id.capture_journal,open(context,"app.kritado.WRITE_JOURNAL"));
            manager.updateAppWidget(ids,views);
        }
    }

    private static PendingIntent open(Context context,String action){
        Intent open = new Intent(context, MainActivity.class).setAction(action)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context,0,open,PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setOnClickPendingIntent(R.id.capture_action,open(context,action));
        manager.updateAppWidget(ids, views);
    }
}
