package app.kritado.planner;

import android.icu.lang.UCharacter;
import android.icu.lang.UProperty;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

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
    // Capture a single local minute for a complete scan, including the preview and tap checks.
    static final class Minute {
        final String today,time,nextWeek;
        Minute(java.time.LocalDateTime now){
            today=now.toLocalDate().toString();
            time=now.toLocalTime().withSecond(0).withNano(0).toString();
            nextWeek=now.toLocalDate().plusDays(7).toString();
        }
    }
    boolean includesCompleted(){
        return minutes<=0&&!"open".equals(status)&&!"waiting".equals(status)&&!"planned".equals(status)&&!"suggested".equals(status);
    }
    boolean matches(JSONObject task,Map<String,String> lists,Minute now,boolean showOverdue){
        if(this==MISSING)return false;
        String today=now.today,nextWeek=now.nextWeek;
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
            String time=task.optString("dueTime");
            if(!showOverdue&&!due.isEmpty()&&(due.compareTo(today)<0||
                due.equals(today)&&!time.isEmpty()&&time.compareTo(now.time)<0))return false;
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
            if(words==null)words=text.split("[^\\p{L}\\p{M}\\p{N}]+");
            boolean matched=false;
            for(String word:words)if(oneEdit(term,word)){matched=true;break;}
            if(!matched)return false;
        }
        return true;
    }
    private static String sectionId(String value){
        return value.substring(0,Math.min(60,value.length())).trim();
    }
    // A list can require every open row to find its first root. Keep only widget fields,
    // never a list's worth of notes, steps, reminders and other task payloads.
    static final class Row {
        final String id,parentId,section,title,due,dueTime;
        final long created,rank;
        final boolean completed,priority,picked;
        Row(JSONObject task,String today){
            id=task.optString("id");parentId=task.optString("parentId");section=sectionId(task.optString("section"));
            title=task.optString("title");due=task.optString("due");dueTime=task.optString("dueTime");
            created=task.optLong("created");rank=task.optLong("rank")>0?task.optLong("rank"):Long.MAX_VALUE;
            completed=task.optLong("completed")!=0;priority=task.optBoolean("priority");
            picked=today.equals(task.optString("dailySelection"));
        }
    }
    // A deadline becomes overdue on the following local minute. Re-evaluate also at
    // midnight or a clock transition that skips or repeats a range of local times.
    static long nextRefresh(java.time.ZonedDateTime now,List<Row> rows){
        String today=now.toLocalDate().toString();
        java.time.Instant next=now.toLocalDate().plusDays(1).atStartOfDay(now.getZone()).toInstant();
        java.time.zone.ZoneOffsetTransition change=now.getZone().getRules().nextTransition(now.toInstant());
        if(change!=null&&change.getInstant().isBefore(next))next=change.getInstant();
        for(Row row:rows){
            if(!today.equals(row.due)||row.dueTime.isEmpty())continue;
            try{
                java.time.Instant after=now.with(java.time.LocalTime.parse(row.dueTime)).plusMinutes(1).toInstant();
                if(after.isAfter(now.toInstant())&&after.isBefore(next))next=after;
            }catch(java.time.DateTimeException invalid){}
        }
        return next.toEpochMilli();
    }
    int compare(Row a,Row b){
        int result=Boolean.compare(a.completed,b.completed);
        if(result==0&&"today".equals(key))
            result=Boolean.compare(b.picked,a.picked);
        if(result==0)result=Boolean.compare(b.priority,a.priority);
        if(result==0)result=(a.due.isEmpty()?"z":a.due).compareTo(b.due.isEmpty()?"z":b.due);
        return result!=0?result:Long.compare(a.created,b.created);
    }
    private static final Comparator<Row> MANUAL=Comparator.comparingLong((Row row)->row.rank)
        .thenComparingLong(row->row.created).thenComparing(row->row.id);

    // Like orderedList and listHierarchy, only an open parent in this list owns a branch.
    // The cursor supplies rows in id order so cycle breaking is deterministic.
    static void orderList(List<Row> rows,JSONArray sections,int limit){
        Map<String,Integer> groups=new HashMap<>();
        if(sections!=null)for(int i=0;i<sections.length();i++){
            // Legacy lists store the section label itself as its permanent id.
            Object section=sections.opt(i);
            String id=section instanceof JSONObject?((JSONObject)section).optString("id"):section instanceof String?(String)section:"";
            id=sectionId(id);
            if(!id.isEmpty())groups.put(id,i+1);
        }
        Map<String,Row> byId=new HashMap<>();
        for(Row row:rows)byId.put(row.id,row);
        Set<Row> detached=new HashSet<>();
        Map<Row,Row> tracedFrom=new HashMap<>();
        for(Row start:rows){
            Row row=start;
            while(row!=null&&!row.parentId.isEmpty()){
                Row previous=tracedFrom.putIfAbsent(row,start);
                if(previous!=null){
                    if(previous==start)detached.add(row);
                    break;
                }
                row=byId.get(row.parentId);
            }
        }
        Map<String,List<Row>> children=new HashMap<>();
        List<Row> pending=new ArrayList<>();
        for(Row row:rows){
            if(detached.contains(row)||!byId.containsKey(row.parentId))pending.add(row);
            else children.computeIfAbsent(row.parentId,key->new ArrayList<>()).add(row);
        }
        // Pop in display order, with unsectioned roots first and sibling ranks local to their parent.
        pending.sort(Comparator.comparingInt((Row row)->groups.getOrDefault(row.section,0)).thenComparing(MANUAL).reversed());
        rows.clear();
        while(!pending.isEmpty()&&rows.size()<limit){
            Row row=pending.remove(pending.size()-1);
            rows.add(row);
            List<Row> branch=children.get(row.id);
            if(branch!=null){branch.sort(MANUAL.reversed());pending.addAll(branch);}
        }
    }
    private static final java.util.regex.Pattern NUMBER=java.util.regex.Pattern.compile("\\p{N}");
    private static final java.util.regex.Pattern IDENTIFIER=java.util.regex.Pattern.compile("[\\p{L}\\p{M}\\p{N}_-]+");
    static final WidgetSource MISSING=new WidgetSource("","","Choose a list","","",false,"",false,null);
    private static String normalize(String value){
        // Match the app's Diacritic property. Removing every combining mark
        // also removes vowel signs and merges distinct words and references.
        String text=Normalizer.normalize(value,Normalizer.Form.NFD);
        StringBuilder folded=new StringBuilder(text.length());
        for(int i=0;i<text.length();){
            int code=text.codePointAt(i);
            if(!UCharacter.hasBinaryProperty(code,UProperty.DIACRITIC))folded.appendCodePoint(code);
            i+=Character.charCount(code);
        }
        return folded.toString().toLowerCase(Locale.ROOT);
    }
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
