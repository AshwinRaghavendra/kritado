package app.kritado.planner;

import java.time.Instant;
import java.time.ZoneId;
import org.json.JSONArray;
import org.json.JSONObject;

/** Calendar imports keep their absolute time until the user replaces that field. */
final class CalendarTimes {
    private CalendarTimes(){}

    static String plannedDay(JSONObject task){
        String day=task.optString("planned");
        JSONObject start=task.optJSONObject("calendarStart");
        if(start!=null&&start.has("instant")&&start.optString("local").equals(day+"T"+task.optString("plannedTime")))
            return localDay(Instant.ofEpochMilli(start.optLong("instant")));
        return day;
    }

    static Instant alarm(JSONObject task,String local){
        JSONArray values=task.optJSONArray("calendarAlarms");
        if(values!=null)for(int i=0;i<values.length();i++){
            JSONObject item=values.optJSONObject(i);
            if(item!=null&&item.has("instant")&&local.equals(item.optString("local")))return Instant.ofEpochMilli(item.optLong("instant"));
        }
        return null;
    }

    static boolean remindsOn(JSONObject task,String raw,String day){
        Instant absolute=alarm(task,raw);
        return absolute==null?raw.startsWith(day):localDay(absolute).equals(day);
    }
    private static String localDay(Instant at){return at.atZone(ZoneId.systemDefault()).toLocalDate().toString();}
}
