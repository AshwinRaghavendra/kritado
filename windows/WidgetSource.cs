using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Kritado {
    internal sealed class WidgetSource {
        internal readonly string Key, Label;
        private readonly string listId, status;
        private readonly bool important, today, carryPlans, includeUnknown;
        private readonly int minutes;
        private readonly string[] terms;
        internal WidgetSource(string key,string label,string listId="",string status="open",bool important=false,string query="",bool carryPlans=false,int minutes=0,bool includeUnknown=false){
            this.minutes=minutes;this.includeUnknown=includeUnknown;
            Key=key;Label=label;this.listId=listId;this.status=status;this.important=important;
            this.carryPlans=carryPlans;
            today=key=="today";
            terms=Normalize(query).Split((char[])null,StringSplitOptions.RemoveEmptyEntries);
        }
        public override string ToString(){return Label;}
        internal bool IncludesOpen {get{return status!="done";}}
        internal bool IncludesDone {get{return minutes<=0&&status!="open"&&status!="planned"&&status!="waiting"&&status!="suggested";}}
        internal bool Matches(Dictionary<string,object> task,Dictionary<string,string> lists,string day,string time,string nextWeek,bool completed,bool showOverdue) {
            if(!(completed?IncludesDone:IncludesOpen)||important&&!Store.Flag(task,"priority"))return false;
            string id=Store.Read(task,"listId");
            if(listId!=""&&(listId=="inbox"?id!="":listId!=id))return false;
            string due=Store.Read(task,"due"), planned=CalendarTimes.PlannedDay(task);
            string checkBack=Store.Read(task,"checkBack");
            double duration=Store.Number(task,"duration");
            if(minutes>0&&(duration>0?duration>minutes:!includeUnknown))return false;
            if(status=="waiting"&&checkBack=="")return false;
            if(status=="planned"&&planned==""&&due=="")return false;
            if(status=="suggested"&&(Store.Read(task,"dailySelection")==day||Store.Read(task,"dismissedDay")==day||
                String.CompareOrdinal(planned,day)>=0||!(due!=""&&String.CompareOrdinal(due,nextWeek)<=0||due==""&&planned==""||planned!=""&&carryPlans)))return false;
            if(today){
                if(!showOverdue&&due!=""){
                    string dueTime=Store.Read(task,"dueTime");
                    if(String.CompareOrdinal(due,day)<0||due==day&&dueTime!=""&&String.CompareOrdinal(dueTime,time)<0)return false;
                }
                if(checkBack!=""&&String.CompareOrdinal(checkBack,day)<=0)return true;
                if(Store.Read(task,"dailySelection")==day||planned==day||due!=""&&String.CompareOrdinal(due,day)<=0||
                    carryPlans&&planned!=""&&String.CompareOrdinal(planned,day)<0||
                    CalendarTimes.RemindsOn(task,Store.Read(task,"reminder"),day))return true;
                object raw;
                if(task.TryGetValue("extraReminders",out raw)&&raw is IList)
                    foreach(object value in (IList)raw)if(value is string&&CalendarTimes.RemindsOn(task,(string)value,day))return true;
                return false;
            }
            if(terms.Length==0)return true;
            string name;
            if(!lists.TryGetValue(id,out name))name="Inbox";
            var parts=new List<string>{Store.Read(task,"title"),name,Store.Read(task,"notes")};
            object values;
            if(task.TryGetValue("tags",out values)&&values is IList)
                foreach(object item in (IList)values)if(item is string)parts.Add((string)item);
            if(task.TryGetValue("steps",out values)&&values is IList)
                foreach(object item in (IList)values)if(item is Dictionary<string,object>)parts.Add(Store.Read(Store.Object(item),"text"));
            string text=Normalize(String.Join(" ",parts));
            string[] words=null;
            HashSet<string> identifiers=null;
            foreach(string term in terms){
                if(Regex.IsMatch(term,@"\p{N}")){
                    if(!Regex.IsMatch(term,@"\A[\p{L}\p{M}\p{N}_-]+\z")){if(text.Contains(term))continue;return false;}
                    if(identifiers==null)identifiers=new HashSet<string>(Regex.Split(text,@"[^\p{L}\p{M}\p{N}_-]+"));
                    if(!identifiers.Contains(term))return false;
                }else if(!text.Contains(term)){
                    if(term.Length<=3)return false;
                    if(words==null)words=Regex.Split(text,@"[^\p{L}\p{M}\p{N}]+");
                    if(!words.Any(word=>OneEdit(term,word)))return false;
                }
            }
            return true;
        }
        private static string Normalize(string input){
            var builder=new StringBuilder();
            string normalized;
            try{normalized=input.Normalize(NormalizationForm.FormD);}
            catch(ArgumentException){normalized=Encoding.UTF8.GetString(Encoding.UTF8.GetBytes(input)).Normalize(NormalizationForm.FormD);}
            foreach(char c in normalized){
                var type=CharUnicodeInfo.GetUnicodeCategory(c);
                if(type!=UnicodeCategory.NonSpacingMark&&type!=UnicodeCategory.SpacingCombiningMark&&type!=UnicodeCategory.EnclosingMark)builder.Append(c);
            }
            return builder.ToString().ToLowerInvariant();
        }
        private static bool OneEdit(string a,string b){
            if(Math.Abs(a.Length-b.Length)>1)return false;
            if(a.Length>b.Length){string shorter=b;b=a;a=shorter;}
            int i=0,j=0,edits=0;
            while(i<a.Length&&j<b.Length){
                if(a[i]==b[j]){i++;j++;continue;}
                if(++edits>1)return false;
                if(a.Length==b.Length)i++;
                j++;
            }
            return edits+(i<a.Length||j<b.Length?1:0)<=1;
        }
    }
}
