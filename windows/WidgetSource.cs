using System;
using System.Collections;
using System.Collections.Generic;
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
        // .NET Framework cannot match the Unicode Diacritic binary property.
        // Ranges generated from JS /\p{Diacritic}/u, with astral values split
        // into UTF-16 pairs. Do not strip other marks such as Indic vowels.
        private static readonly Regex Diacritics=new Regex(
            @"[\u005e\u0060\u00a8\u00af\u00b4\u00b7-\u00b8\u02b0-\u034e\u0350-\u0357\u035d-\u0362\u0374-\u0375\u037a"+
            @"\u0384-\u0385\u0483-\u0487\u0559\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c5\u05c7\u064b-\u0652"+
            @"\u0657-\u0658\u06df-\u06e0\u06e5-\u06e6\u06ea-\u06ec\u0730-\u074a\u07a6-\u07b0\u07eb-\u07f5\u0818-\u0819"+
            @"\u0898-\u089f\u08c9-\u08d2\u08e3-\u08fe\u093c\u094d\u0951-\u0954\u0971\u09bc\u09cd\u0a3c\u0a4d\u0abc"+
            @"\u0acd\u0afd-\u0aff\u0b3c\u0b4d\u0b55\u0bcd\u0c3c\u0c4d\u0cbc\u0ccd\u0d3b-\u0d3c\u0d4d\u0dca\u0e3a"+
            @"\u0e47-\u0e4c\u0e4e\u0eba\u0ec8-\u0ecc\u0f18-\u0f19\u0f35\u0f37\u0f39\u0f3e-\u0f3f\u0f82-\u0f84"+
            @"\u0f86-\u0f87\u0fc6\u1037\u1039-\u103a\u1063-\u1064\u1069-\u106d\u1087-\u108d\u108f\u109a-\u109b"+
            @"\u135d-\u135f\u1714-\u1715\u1734\u17c9-\u17d3\u17dd\u1939-\u193b\u1a60\u1a75-\u1a7c\u1a7f\u1ab0-\u1abe"+
            @"\u1ac1-\u1acb\u1acf-\u1add\u1ae0-\u1aeb\u1b34\u1b44\u1b6b-\u1b73\u1baa-\u1bab\u1be6\u1bf2-\u1bf3"+
            @"\u1c36-\u1c37\u1c78-\u1c7d\u1cd0-\u1ce8\u1ced\u1cf4\u1cf7-\u1cf9\u1d2c-\u1d6a\u1d9b-\u1dbe\u1dc4-\u1dcf"+
            @"\u1df5-\u1dff\u1fbd\u1fbf-\u1fc1\u1fcd-\u1fcf\u1fdd-\u1fdf\u1fed-\u1fef\u1ffd-\u1ffe\u2cef-\u2cf1\u2e2f"+
            @"\u302a-\u302f\u3099-\u309c\u30fc\ua66f\ua67c-\ua67d\ua67f\ua69c-\ua69d\ua6f0-\ua6f1\ua700-\ua721"+
            @"\ua788-\ua78a\ua7f1\ua7f8-\ua7f9\ua806\ua82c\ua8c4\ua8e0-\ua8f1\ua92b-\ua92e\ua953\ua9b3\ua9c0\ua9e5"+
            @"\uaa7b-\uaa7d\uaabf-\uaac2\uaaf6\uab5b-\uab5f\uab69-\uab6b\uabec-\uabed\ufb1e\ufe20-\ufe2f\uff3e\uff40"+
            @"\uff70\uff9e-\uff9f\uffe3]"+
            @"|\ud800[\udee0]"+
            @"|\ud801[\udf80-\udf85\udf87-\udfb0\udfb2-\udfba]"+
            @"|\ud802[\ude38-\ude3a\ude3f\udee5-\udee6]"+
            @"|\ud803[\udd22-\udd27\udd4e\udd69-\udd6d\udefa\udefd-\udeff\udf46-\udf50\udf82-\udf85]"+
            @"|\ud804[\udc46\udc70\udcb9-\udcba\udd33-\udd34\udd73\uddc0\uddca-\uddcc\ude35-\ude36\udee9-\udeea"+
            @"\udf3b-\udf3c\udf4d\udf66-\udf6c\udf70-\udf74\udfce-\udfd0\udfd2-\udfd3\udfe1-\udfe2]"+
            @"|\ud805[\udc42\udc46\udcc2-\udcc3\uddbf-\uddc0\ude3f\udeb6-\udeb7\udf2b]"+
            @"|\ud806[\udc39-\udc3a\udd3d-\udd3e\udd43\udde0\ude34\ude47\ude99]"+
            @"|\ud807[\udc3f\udd42\udd44-\udd45\udd97\uddd9\udf41-\udf42\udf5a]"+
            @"|\ud80d[\udc47-\udc55]"+
            @"|\ud818[\udd2f]"+
            @"|\ud81a[\udef0-\udef4\udf30-\udf36]"+
            @"|\ud81b[\udd6b-\udd6c\udf8f-\udf9f\udff0-\udff1]"+
            @"|\ud82b[\udff0-\udff3\udff5-\udffb\udffd-\udffe]"+
            @"|\ud833[\udf00-\udf2d\udf30-\udf46]"+
            @"|\ud834[\udd67-\udd69\udd6d-\udd72\udd7b-\udd82\udd85-\udd8b\uddaa-\uddad]"+
            @"|\ud838[\udc30-\udc6d\udd30-\udd36\udeae\udeec-\udeef]"+
            @"|\ud839[\uddee-\uddef]"+
            @"|\ud83a[\udcd0-\udcd6\udd44-\udd46\udd48-\udd4a]");
        private static string Normalize(string input){
            string normalized;
            try{normalized=input.Normalize(NormalizationForm.FormD);}
            catch(ArgumentException){normalized=Encoding.UTF8.GetString(Encoding.UTF8.GetBytes(input)).Normalize(NormalizationForm.FormD);}
            return Diacritics.Replace(normalized,"").ToLowerInvariant();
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
