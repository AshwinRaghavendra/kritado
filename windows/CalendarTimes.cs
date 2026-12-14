using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;

namespace Kritado {
    // An imported time remains absolute only while its original civil field matches.
    internal static class CalendarTimes {
        internal static string PlannedDay(Dictionary<string,object> task){
            string day=Store.Read(task,"planned");
            object raw;
            if(!task.TryGetValue("calendarStart",out raw))return day;
            var date=Match(raw,day+"T"+Store.Read(task,"plannedTime"));
            return date.HasValue?Day(date.Value):day;
        }
        internal static DateTimeOffset? Alarm(Dictionary<string,object> task,string local){
            object values;
            if(task.TryGetValue("calendarAlarms",out values)&&values is IList)
                foreach(object item in (IList)values){
                    var date=Match(item,local);
                    if(date.HasValue)return date;
                }
            return null;
        }
        internal static bool RemindsOn(Dictionary<string,object> task,string raw,string day){
            var date=Alarm(task,raw);
            return date.HasValue?Day(date.Value)==day:raw.StartsWith(day,StringComparison.Ordinal);
        }
        private static string Day(DateTimeOffset date){
            return date.LocalDateTime.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
        }
        private static DateTimeOffset? Match(object raw,string local){
            var item=raw as Dictionary<string,object>;
            if(item==null||Store.Read(item,"local")!=local||!item.ContainsKey("instant"))return null;
            double stamp=Store.Number(item,"instant");
            if(stamp < -62135596800000d || stamp > 253402300799999d)return null;
            return DateTimeOffset.FromUnixTimeMilliseconds((long)stamp);
        }
    }
}
