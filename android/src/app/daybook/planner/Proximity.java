package app.daybook.planner;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import java.util.HashMap;
import java.util.Map;

final class Proximity {
    static final String ARRIVAL="app.daybook.PHYSICAL_ARRIVAL";
    private static final Map<String,Place> registered=new HashMap<>();
    private Proximity(){}

    static boolean allowed(Context context){
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED&&
            (Build.VERSION.SDK_INT<29||context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)==PackageManager.PERMISSION_GRANTED);
    }
    static synchronized void sync(Context context,boolean reinstall){
        Context app=context.getApplicationContext();
        LocationManager manager=app.getSystemService(LocationManager.class);
        if(manager==null)return;
        Map<String,Place> next=allowed(app)?Store.get(app).places():new HashMap<>();
        for(String id:new java.util.ArrayList<>(registered.keySet())){
            if(reinstall||!registered.get(id).same(next.get(id))){
                try{manager.removeProximityAlert(intent(app,id));}catch(SecurityException ignored){}
                registered.remove(id);
            }
        }
        for(Map.Entry<String,Place> item:next.entrySet()){
            String id=item.getKey();Place place=item.getValue();
            if(registered.containsKey(id))continue;
            try{
                manager.addProximityAlert(place.latitude,place.longitude,place.radius,-1,intent(app,id));
                registered.put(id,place);
            }catch(RuntimeException error){android.util.Log.w("Kritado","Location reminder could not register: "+error.getClass().getSimpleName());}
        }
    }
    private static PendingIntent intent(Context app,String id){
        // The location service supplies the enter/exit flag. The receiver and task identity are explicit.
        Intent intent=new Intent(app,ReminderReceiver.class).setAction(ARRIVAL).setData(Uri.parse("daybook://arrival/"+id)).putExtra("id",id);
        return PendingIntent.getBroadcast(app,0,intent,PendingIntent.FLAG_UPDATE_CURRENT|
            (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
    }
    static final class Place {
        final double latitude,longitude;
        final int radius;
        Place(double latitude,double longitude,int radius){this.latitude=latitude;this.longitude=longitude;this.radius=radius;}
        boolean valid(){return Double.isFinite(latitude)&&Double.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180&&radius>=150&&radius<=5000;}
        boolean same(Place other){return other!=null&&latitude==other.latitude&&longitude==other.longitude&&radius==other.radius;}
    }
}
