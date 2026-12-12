package app.kritado.planner;

import org.json.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.TreeSet;

final class Occurrences {
    private Occurrences(){}

    static JSONObject next(JSONObject task, LocalDate today, long stamp) throws JSONException {
        String rule=task.optString("repeat","none");
        int occurrence=task.optInt("occurrence");
        int max=task.optInt("repeatCount");
        if(rule.equals("none")||task.optBoolean("repeatPaused")||(max>0&&occurrence+1>=max))return null;
        JSONObject schedule=task.optJSONObject("occurrenceSchedule");
        if(schedule==null)schedule=task;
        String planned=schedule.optString("planned"), due=schedule.optString("due"), reminder=schedule.optString("reminder");
        LocalDate base=parse(due);
        if(base==null)base=parse(planned);
        if(base==null&&reminder.length()>=10)base=parse(reminder.substring(0,10));
        if(base==null)base=parse(task.optString("seed"));
        if(base==null)base=today;
        boolean fromCompletion=task.optString("repeatFrom").equals("completion");
        LocalDate from=fromCompletion?today:base;
        int interval=Math.max(1,Math.min(99,task.optInt("interval",1)));
        int anchor=fromCompletion?from.getDayOfMonth():Math.max(1,Math.min(31,task.optInt("anchor",from.getDayOfMonth())));
        if(task.optInt("anchor")==0)anchor=from.getDayOfMonth();
        TreeSet<Integer> days=new TreeSet<>();
        JSONArray pick=task.optJSONArray("repeatDays");
        if(pick!=null)for(int i=0;i<pick.length();i++){
            int day=pick.optInt(i);
            if(day>=1&&day<=7)days.add(day);
        }
        LocalDate seed=advance(from,rule,interval,anchor,days);
        if(seed==null)return null;
        if(!fromCompletion&&task.optString("missed").equals("next")&&seed.isBefore(today)){
            if(rule.equals("daily"))seed=seed.plusDays(((ChronoUnit.DAYS.between(seed,today)+interval-1)/interval)*interval);
            else for(int i=0;i<40000&&seed.isBefore(today);i++)seed=advance(seed,rule,interval,anchor,days);
        }
        LocalDate until=parse(task.optString("repeatUntil"));
        if(seed.getYear()>9999||(until!=null&&seed.isAfter(until)))return null;
        long offset=ChronoUnit.DAYS.between(base,seed);
        String series=task.optString("series");
        if(series.isEmpty())series=task.getString("id");
        String nextId=series+":"+(occurrence+1);
        if(nextId.length()>100)return null;
        ZonedDateTime created=Instant.ofEpochMilli(stamp).atZone(ZoneId.systemDefault());
        String zone=created.getZone().getId();
        JSONObject next=new JSONObject(task.toString()).put("id",nextId).put("series",series).put("seed",seed.toString())
            .put("anchor",anchor).put("occurrence",occurrence+1).put("completed",0).put("completedLocal",(Object)null).put("deleted",0).put("skipped",0).put("nextId","")
            .put("rank",0).put("agendaRank",0).put("agendaOrderDay","").put("dailySelection","").put("dismissedDay","").put("calendarSource","").put("occurrenceSchedule",JSONObject.NULL).put("history",new JSONArray()).put("focusMinutes",0).put("created",stamp)
            .put("calendarStart",JSONObject.NULL)
            .put("createdZone",new JSONObject().put("name",zone.matches("[A-Za-z0-9_+-]+(?:/[A-Za-z0-9_+-]+)*")?zone:"").put("offsetMinutes",created.getOffset().getTotalSeconds()/60))
            .put("planned",planned.isEmpty()?seed.toString():shift(planned,offset)).put("due",shift(due,offset)).put("reminder",shift(reminder,offset));
        next.remove("calendarAlarms");
        if(task.has("checkBack"))next.put("checkBack","");
        JSONArray steps=next.optJSONArray("steps");
        if(steps!=null)for(int i=0;i<steps.length();i++)steps.getJSONObject(i).put("done",false);
        JSONArray reminders=schedule.optJSONArray("extraReminders");
        ArrayList<String> shifted=new ArrayList<>();
        if(reminders!=null)for(int i=0;i<reminders.length();i++){
            String value=shift(reminders.optString(i),offset);
            if(!value.isEmpty())shifted.add(value);
        }
        return next.put("extraReminders",new JSONArray(shifted));
    }

    private static LocalDate parse(String date){
        try{return LocalDate.parse(date);}catch(DateTimeException invalid){return null;}
    }
    private static String shift(String value,long days){
        if(value.length()<10)return "";
        LocalDate old=parse(value.substring(0,10));
        if(old==null)return "";
        LocalDate changed=old.plusDays(days);
        return changed.getYear()>9999?"":changed.toString()+value.substring(10);
    }
    private static LocalDate advance(LocalDate date,String rule,int interval,int anchor,TreeSet<Integer> days){
        switch(rule){
            case "daily":return date.plusDays(interval);
            case "weekly":
                if(days.isEmpty())return date.plusWeeks(interval);
                int weekday=date.getDayOfWeek().getValue();
                Integer later=days.higher(weekday);
                return date.plusDays(later!=null?later-weekday:7*interval-weekday+days.first());
            case "monthly":case "yearly":
                LocalDate month=date.withDayOfMonth(1).plusMonths(rule.equals("yearly")?12L*interval:interval);
                return month.withDayOfMonth(Math.min(anchor,month.lengthOfMonth()));
            case "weekdays":
                for(int i=0;i<interval;i++){
                    do{date=date.plusDays(1);}while(date.getDayOfWeek().getValue()>5);
                }
                return date;
            default:return null;
        }
    }
}
