package app.kritado.planner;

import org.json.JSONArray;
import org.json.JSONObject;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

final class WidgetSource {
    final String key,label,title;
    private final String listId,status;
    private final boolean important,carryPlans;
    private final String[] terms;
    private final int minutes;
    private final boolean includeUnknown;
    private WidgetSource(String key,String label,String title,String listId,String status,boolean important,String query,boolean carryPlans,JSONObject filter){
        minutes=filter==null?0:filter.optInt("minutes");
        includeUnknown=filter!=null&&filter.optBoolean("includeUnknown");
        this.key=key;this.label=label;this.title=title;this.listId=listId;this.status=status;this.important=important;
        this.carryPlans=carryPlans;
        String normalized=normalize(query).trim();
        terms=normalized.isEmpty()?new String[0]:normalized.split("\\s+");
    }
    static List<WidgetSource> sources(Map<String,String> lists,JSONObject settings){
        List<WidgetSource> choices=new ArrayList<>();
        choices.add(new WidgetSource("today","Today","Today","","open",false,"",!"hide".equals(settings.optString("carry")),null));
        for(Map.Entry<String,String> list:lists.entrySet()){
            choices.add(new WidgetSource("list/"+list.getKey(),"List · "+list.getValue(),list.getValue(),list.getKey(),"open",false,"",false,null));
        }
        JSONArray filters=settings.optJSONArray("filters");
        if(filters!=null)for(int i=0;i<Math.min(filters.length(),20);i++){
            JSONObject filter=filters.optJSONObject(i);
            if(filter==null)continue;
            String id=filter.optString("id"), name=filter.optString("name"), list=filter.optString("listId");
            if(id.isEmpty()||name.isEmpty())continue;
            if(!list.isEmpty()&&!"inbox".equals(list)&&!lists.containsKey(list))continue;
            choices.add(new WidgetSource("filter/"+id,"Filter · "+name,name,list,filter.optString("status"),filter.optBoolean("important"),filter.optString("query"),!"hide".equals(settings.optString("carry")),filter));
        }
        return choices;
    }
    boolean matches(JSONObject task,Map<String,String> lists,String today,String nextWeek,boolean showOverdue){
        if(this==MISSING)return false;
        boolean done=task.optLong("completed")!=0;
        if(task.optLong("deleted")!=0||task.optLong("skipped")!=0||("open".equals(status)&&done)||("done".equals(status)&&!done)||
            (important&&!task.optBoolean("priority")))return false;
        String taskList=task.optString("listId");
        if(!listId.isEmpty()&&("inbox".equals(listId)?!taskList.isEmpty():!listId.equals(taskList)))return false;
        String due=task.optString("due"),planned=CalendarTimes.plannedDay(task);
        String checkBack=task.optString("checkBack");
        int duration=task.optInt("duration");
        if(minutes>0&&(done||(duration>0?duration>minutes:!includeUnknown)))return false;
        if("waiting".equals(status)&&(done||checkBack.isEmpty()))return false;
        if("planned".equals(status)&&(done||planned.isEmpty()&&due.isEmpty()))return false;
        if("suggested".equals(status)&&(done||today.equals(task.optString("dailySelection"))||today.equals(task.optString("dismissedDay"))||
            planned.compareTo(today)>=0||!(!due.isEmpty()&&due.compareTo(nextWeek)<=0||due.isEmpty()&&planned.isEmpty()||!planned.isEmpty()&&carryPlans)))return false;
        if("today".equals(key)){
            if(!showOverdue&&!due.isEmpty()&&due.compareTo(today)<0)return false;
            if(!checkBack.isEmpty()&&checkBack.compareTo(today)<=0)return true;
            if(today.equals(task.optString("dailySelection"))||today.equals(planned)||!due.isEmpty()&&due.compareTo(today)<=0||
                carryPlans&&!planned.isEmpty()&&planned.compareTo(today)<0||CalendarTimes.remindsOn(task,task.optString("reminder"),today))return true;
            JSONArray reminders=task.optJSONArray("extraReminders");
            if(reminders!=null)for(int i=0;i<reminders.length();i++)if(CalendarTimes.remindsOn(task,reminders.optString(i),today))return true;
            return false;
        }
        if(terms.length==0)return true;
        String list=lists.get(taskList);
        StringBuilder search=new StringBuilder(task.optString("title")).append(' ').append(list==null?"Inbox":list)
            .append(' ').append(task.optString("notes"));
        JSONArray tags=task.optJSONArray("tags"), steps=task.optJSONArray("steps");
        if(tags!=null)for(int i=0;i<tags.length();i++)search.append(' ').append(tags.optString(i));
        if(steps!=null)for(int i=0;i<steps.length();i++){
            JSONObject step=steps.optJSONObject(i);
            if(step!=null)search.append(' ').append(step.optString("text"));
        }
        String text=normalize(search.toString());
        String[] words=null;
        java.util.Set<String> identifiers=null;
        for(String term:terms) {
            if(NUMBER.matcher(term).find()){
                if(!IDENTIFIER.matcher(term).matches()){if(text.contains(term))continue;return false;}
                if(identifiers==null){
                    identifiers=new java.util.HashSet<>();
                    java.util.regex.Matcher matches=IDENTIFIER.matcher(text);
                    while(matches.find())identifiers.add(matches.group());
                }
                if(!identifiers.contains(term))return false;
                continue;
            }
            if(text.contains(term))continue;
            if(term.length()<=3)return false;
            if(words==null)words=text.split("[^\\p{L}\\p{N}]+");
            boolean matched=false;
            for(String word:words)if(oneEdit(term,word)){matched=true;break;}
            if(!matched)return false;
        }
        return true;
    }
    int compare(JSONObject a,JSONObject b,String today){
        int result=Boolean.compare(a.optLong("completed")!=0,b.optLong("completed")!=0);
        // Both mobile widgets follow the list's manual order, regardless of
        // temporary sorting in the app. Unranked tasks follow in creation order.
        if(key.startsWith("list/")){
            if(result==0)result=Long.compare(rank(a),rank(b));
            if(result==0)result=Long.compare(a.optLong("created"),b.optLong("created"));
            return result!=0?result:a.optString("id").compareTo(b.optString("id"));
        }
        if(result==0&&"today".equals(key))
            result=Boolean.compare(today.equals(b.optString("dailySelection")),today.equals(a.optString("dailySelection")));
        if(result==0)result=Boolean.compare(b.optBoolean("priority"),a.optBoolean("priority"));
        if(result==0){
            String da=a.optString("due"),db=b.optString("due");
            result=(da.isEmpty()?"z":da).compareTo(db.isEmpty()?"z":db);
        }
        return result!=0?result:Long.compare(a.optLong("created"),b.optLong("created"));
    }
    private static long rank(JSONObject task){
        long value=task.optLong("rank");
        return value>0?value:Long.MAX_VALUE;
    }
    private static final java.util.regex.Pattern MARKS=java.util.regex.Pattern.compile("\\p{M}+");
    private static final java.util.regex.Pattern NUMBER=java.util.regex.Pattern.compile("\\p{N}");
    private static final java.util.regex.Pattern IDENTIFIER=java.util.regex.Pattern.compile("[\\p{L}\\p{M}\\p{N}_-]+");
    static final WidgetSource MISSING=new WidgetSource("","","Choose a list","","",false,"",false,null);
    private static String normalize(String value){return MARKS.matcher(Normalizer.normalize(value,Normalizer.Form.NFD)).replaceAll("").toLowerCase(Locale.ROOT);}
    private static boolean oneEdit(String a,String b){
        if(Math.abs(a.length()-b.length())>1)return false;
        if(a.length()>b.length()){String smaller=b;b=a;a=smaller;}
        int i=0,j=0,edits=0;
        while(i<a.length()&&j<b.length()){
            if(a.charAt(i)==b.charAt(j)){i++;j++;continue;}
            if(++edits>1)return false;
            if(a.length()==b.length())i++;
            j++;
        }
        return edits+(i<a.length()||j<b.length()?1:0)<=1;
    }
}
