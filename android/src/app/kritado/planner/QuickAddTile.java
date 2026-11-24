package app.kritado.planner;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.TileService;

public final class QuickAddTile extends TileService {
    @Override public void onClick(){
        super.onClick();
        if(isLocked())unlockAndRun(this::openQuickAdd);
        else openQuickAdd();
    }
    private void openQuickAdd(){
        Intent add=new Intent(this,MainActivity.class).setAction("app.kritado.QUICK_ADD")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if(Build.VERSION.SDK_INT>=34){
            PendingIntent launch=PendingIntent.getActivity(this,71,add,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            startActivityAndCollapse(launch);
        }else startActivityAndCollapse(add);
    }
}
