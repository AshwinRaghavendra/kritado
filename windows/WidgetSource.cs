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
        private readonly bool important, today;
        private readonly string[] terms;
        internal WidgetSource(string key,string label,string listId="",string status="open",bool important=false,string query=""){
            Key=key;Label=label;this.listId=listId;this.status=status;this.important=important;
            today=key=="today";
            terms=Normalize(query).Split((char[])null,StringSplitOptions.RemoveEmptyEntries);
        }
        public override string ToString(){return Label;}
        internal bool Matches(Dictionary<string,object> task,Dictionary<string,string> lists,string day,bool completed) {
            if((status=="open"&&completed)||(status=="done"&&!completed)||important&&!Store.Flag(task,"priority"))return false;
            string id=Store.Read(task,"listId");
            if(listId!=""&&(listId=="inbox"?id!="":listId!=id))return false;
            if(today){
                string due=Store.Read(task,"due");
                return Store.Read(task,"dailySelection")==day||Store.Read(task,"planned")==day||due!=""&&String.CompareOrdinal(due,day)<=0;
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
            if(terms.All(term=>text.Contains(term)))return true;
            string[] words=Regex.Split(text,@"[^\p{L}\p{N}]+");
            return terms.All(term=>text.Contains(term)||term.Length>3&&words.Any(word=>OneEdit(term,word)));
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
