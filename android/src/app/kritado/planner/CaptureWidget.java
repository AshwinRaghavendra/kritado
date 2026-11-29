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

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Intent open = new Intent(context, MainActivity.class).setAction(action)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setOnClickPendingIntent(R.id.capture_action, PendingIntent.getActivity(
            context, 0, open, PendingIntent.FLAG_IMMUTABLE));
        manager.updateAppWidget(ids, views);
    }
}
