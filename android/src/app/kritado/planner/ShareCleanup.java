package app.kritado.planner;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class ShareCleanup extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        ShareProvider.cleanup(context);
    }
}
