using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Windows.Forms;

namespace Kritado {
    internal sealed partial class Store {
        internal static bool HideFromWidgets(Dictionary<string,object> entry){return Number(entry,"deleted")!=0||Flag(entry,"bookOnly");}

        internal Dictionary<string,object> PinJournal(string id){
            lock(mutex){
                var rows=Query("SELECT payload FROM records WHERE kind='journal' AND id=?",Id(id));
                var entry=rows.Count==0?null:DecodeRecord(rows[0][0]);
                if(entry==null||HideFromWidgets(entry))throw new ArgumentException("Choose a saved journal entry to pin.");
                Execute("INSERT OR IGNORE INTO journal_pins(id) VALUES(?)",id);
                return entry;
            }
        }
        internal List<Dictionary<string,object>> PinnedJournals(){
            lock(mutex){
                var entries=new List<Dictionary<string,object>>();
                foreach(var row in Query("SELECT r.payload FROM journal_pins p JOIN records r ON r.kind='journal' AND r.id=p.id ORDER BY p.rowid")){
                    var entry=DecodeRecord(row[0]);
                    if(!HideFromWidgets(entry))entries.Add(entry);
                }
                return entries;
            }
        }
        internal void UnpinJournal(string id){
            lock(mutex)Execute("DELETE FROM journal_pins WHERE id=?",id);
        }
        internal string StickyStyle(string value=null){
            lock(mutex){
                if(value!=null){
                    Execute("INSERT OR REPLACE INTO local_state(name,value) VALUES('stickyStyle',?)",value);
                    return value;
                }
                var rows=Query("SELECT value FROM local_state WHERE name='stickyStyle'");
                return rows.Count==0?"butter":rows[0][0];
            }
        }
        internal string JournalWidgetTag(){
            lock(mutex){
                var rows=Query("SELECT value FROM local_state WHERE name='journalWidgetTag'");
                return rows.Count==0?"":LocalProtection.Decrypt(rows[0][0]);
            }
        }
        internal List<TagJournalRow> TagRows(string tag,bool change){
            lock(mutex){
                var rows=new List<TagJournalRow>();
                if(tag.Length>32||tag.Trim()!=tag||tag.Any(Char.IsControl))throw new ArgumentException("Invalid journal tag.");
                if(tag.Length!=0){
                    using(var records=new Statement(this,"SELECT payload FROM records WHERE kind='journal'")){
                        foreach(var row in records.ReadRows(new string[0])){
                            var preview=TagJournalRow.From(DecodeRecord(row[0]),tag);
                            if(preview!=null)rows.Add(preview);
                        }
                    }
                    if(change&&rows.Count==0)throw new ArgumentException("Choose a tag on a saved journal entry.");
                }
                if(change){
                    if(tag.Length==0)Execute("DELETE FROM local_state WHERE name='journalWidgetTag'");
                    else Execute("INSERT OR REPLACE INTO local_state(name,value) VALUES('journalWidgetTag',?)",LocalProtection.Encrypt(tag));
                }
                return rows;
            }
        }
    }

    internal sealed class TagJournalRow {
        internal string Id,Day,Title;
        internal double Created;
        private static string Key(string value){return value.Normalize(NormalizationForm.FormKC).ToLowerInvariant();}
        internal static TagJournalRow From(Dictionary<string,object> entry,string tag){
            object labels,created;
            if(Store.HideFromWidgets(entry)||!entry.TryGetValue("tags",out labels)||!(labels is IList)||
                !((IList)labels).OfType<string>().Any(label=>Key(label)==Key(tag)))return null;
            string title=Store.Read(entry,"title").Trim();
            if(title.Length>64)title=title.Substring(0,Char.IsHighSurrogate(title[63])?63:64);
            return new TagJournalRow{Id=Store.Read(entry,"id"),Day=Store.Read(entry,"day"),Title=title,
                Created=entry.TryGetValue("created",out created)?Convert.ToDouble(created):0};
        }
    }

    internal sealed class StickyJournalWindows : IDisposable {
        private readonly Dictionary<string,StickyJournalWindow> windows=new Dictionary<string,StickyJournalWindow>();
        private readonly AppFonts fonts;
        private readonly Store store;
        private readonly Form host;
        private readonly Action<string> open;
        private StickyJournalWindow tagWindow;
        private string tag="";
        private readonly Dictionary<string,TagJournalRow> tagRows=new Dictionary<string,TagJournalRow>();

        private string paper;
        private bool titleOnly;
        internal StickyJournalWindows(AppFonts fonts,Store store,Form host,Action<string> open){
            this.fonts=fonts;
            this.store=store;this.host=host;this.open=open;
            string style=store.StickyStyle();
            titleOnly=style.EndsWith(":title",StringComparison.Ordinal);
            paper=style.Split(':')[0];
        }
        internal object Style(Dictionary<string,object> options){
            if(options.ContainsKey("paper")||options.ContainsKey("titleOnly")){
                string choice=Store.Read(options,"paper");
                if(!options.ContainsKey("titleOnly")||!(options["titleOnly"] is bool))throw new ArgumentException("Choose a preview.");
                if(choice!="butter"&&choice!="sky"&&choice!="peach"&&choice!="linen")throw new ArgumentException("Choose a paper.");
                bool hide=Store.Flag(options,"titleOnly");
                if(choice!=paper||hide!=titleOnly){
                    store.StickyStyle(choice+(hide?":title":""));
                    paper=choice;titleOnly=hide;
                    if(windows.Count>0)foreach(var entry in store.PinnedJournals()){
                        StickyJournalWindow window;
                        if(windows.TryGetValue(Store.Read(entry,"id"),out window))window.Display(entry,paper,titleOnly);
                    }
                }
            }
            return new{paper,titleOnly};
        }

        internal void ShowTag(string selection,List<TagJournalRow> rows){
            tag=selection;tagRows.Clear();
            if(tag.Length==0){
                if(tagWindow!=null){tagWindow.Dispose();tagWindow=null;}
                return;
            }
            foreach(var row in rows)tagRows[row.Id]=row;
            if(tagWindow==null){
                tagWindow=new StickyJournalWindow(fonts,()=>open(""),Screen.FromControl(host).WorkingArea,windows.Count){Icon=host.Icon,Font=host.Font};
                tagWindow.FormClosing+=(s,e)=>{
                    if(e.CloseReason!=CloseReason.UserClosing)return;
                    try{store.TagRows("",true);tag="";tagRows.Clear();}
                    catch(System.IO.IOException error){e.Cancel=true;MessageBox.Show(tagWindow,error.Message,"Kritado");}
                };
                tagWindow.FormClosed+=(s,e)=>tagWindow=null;
            }
            RefreshTag();
            if(!tagWindow.Visible)tagWindow.Show();
        }
        private void RefreshTag(){
            var rows=tagRows.Values.OrderByDescending(row=>row.Day,StringComparer.Ordinal).ThenByDescending(row=>row.Created)
                .ThenByDescending(row=>row.Id,StringComparer.Ordinal).Take(3);
            tagWindow.DisplayTag(tag,String.Join(Environment.NewLine,rows.Select(row=>row.Day+(row.Title.Length==0?"":" · "+row.Title))));
        }

        internal void Show(Dictionary<string,object> entry,bool activate){
            string id=Store.Read(entry,"id");
            StickyJournalWindow window;
            if(!windows.TryGetValue(id,out window)){
                window=new StickyJournalWindow(fonts,()=>open(id),Screen.FromControl(host).WorkingArea,windows.Count){Icon=host.Icon,Font=host.Font};
                window.FormClosing+=(s,e)=>{
                    // The caption Close command unpins. Session shutdown and host disposal keep the pin.
                    if(e.CloseReason!=CloseReason.UserClosing)return;
                    try{store.UnpinJournal(id);}
                    catch(System.IO.IOException error){e.Cancel=true;MessageBox.Show(window,error.Message,"Kritado");}
                };
                window.FormClosed+=(s,e)=>windows.Remove(id);
                windows.Add(id,window);
            }
            window.Display(entry,paper,titleOnly);
            if(!window.Visible)window.Show();
            if(activate)window.Activate();
        }

        internal void Update(Dictionary<string,object> commit){
            if(windows.Count==0&&tagWindow==null)return;
            if(Store.Flag(commit,"replace")){Dispose();return;}
            foreach(var item in (IList)commit["drop"]){
                var row=Store.Object(item);
                if(Store.Read(row,"kind")=="journal"){Remove(Store.Read(row,"id"));tagRows.Remove(Store.Read(row,"id"));}
            }
            foreach(var item in (IList)commit["upsert"]){
                var row=Store.Object(item);
                if(Store.Read(row,"kind")!="journal")continue;
                var entry=Store.Object(row["value"]);
                string id=Store.Read(entry,"id");
                if(tagWindow!=null){
                    var preview=TagJournalRow.From(entry,tag);
                    if(preview==null)tagRows.Remove(id);else tagRows[id]=preview;
                }
                StickyJournalWindow window;
                if(!windows.TryGetValue(id,out window))continue;
                if(Store.HideFromWidgets(entry))Remove(id);
                else window.Display(entry,paper,titleOnly);
            }
            if(tagWindow!=null)RefreshTag();
        }
        internal void SetFont(Font font){foreach(var window in windows.Values)window.Font=font;if(tagWindow!=null)tagWindow.Font=font;}
        private void Remove(string id){
            StickyJournalWindow window;
            if(windows.TryGetValue(id,out window)){windows.Remove(id);window.Dispose();}
        }
        public void Dispose(){
            if(tagWindow!=null){tagWindow.Dispose();tagWindow=null;}tagRows.Clear();tag="";
            foreach(var window in new List<StickyJournalWindow>(windows.Values))window.Dispose();
            windows.Clear();
        }
    }

    internal sealed class StickyJournalWindow : Form {
        private readonly Label heading=new Label{AutoEllipsis=true,UseMnemonic=false,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft};
        private readonly Label excerpt=new Label{AutoEllipsis=true,UseMnemonic=false,Dock=DockStyle.Fill,Padding=new Padding(0,5,0,3)};
        private readonly Button edit=new Button{Text="Open entry",AccessibleName="Open journal entry in Kritado",AutoSize=true,FlatStyle=FlatStyle.Flat,Anchor=AnchorStyles.Left};
        private Font headingFont;
        private readonly AppFonts fonts;
        protected override bool ShowWithoutActivation {get{return true;}}

        internal StickyJournalWindow(AppFonts fonts,Action open,Rectangle area,int index){
            this.fonts=fonts;
            heading.TextChanged+=(s,e)=>UpdateHeadingFont();
            excerpt.TextChanged+=(s,e)=>excerpt.Font=fonts.ForText(excerpt.Text);
            Text="Kritado · Sticky journal note";ShowInTaskbar=true;
            FormBorderStyle=FormBorderStyle.Sizable;StartPosition=FormStartPosition.Manual;
            MinimumSize=new Size(245,175);ClientSize=new Size(318,192);MaximizeBox=false;
            int offset=(index%6)*24;
            Location=new Point(Math.Max(area.Left,area.Right-Width-24-offset),Math.Max(area.Top,area.Bottom-Height-36-offset));
            BackColor=SystemInformation.HighContrast?SystemColors.Window:Color.FromArgb(225,239,255);
            ForeColor=SystemInformation.HighContrast?SystemColors.WindowText:Color.FromArgb(21,47,78);
            edit.ForeColor=SystemInformation.HighContrast?SystemColors.HotTrack:Color.FromArgb(0,76,151);
            edit.FlatAppearance.BorderSize=SystemInformation.HighContrast?1:0;
            edit.Margin=Padding.Empty;edit.Click+=(s,e)=>open();AcceptButton=edit;
            foreach(var label in new[]{heading,excerpt}){
                label.Margin=Padding.Empty;label.Cursor=Cursors.Hand;label.Click+=(s,e)=>open();
            }
            var page=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=3,Padding=new Padding(16,9,16,9)};
            page.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            page.RowStyles.Add(new RowStyle(SizeType.Absolute,36));
            page.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            page.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            page.Controls.Add(heading,0,0);page.Controls.Add(excerpt,0,1);page.Controls.Add(edit,0,2);
            Controls.Add(page);UpdateHeadingFont();
        }
        protected override void OnFontChanged(EventArgs e){
            base.OnFontChanged(e);
            if(fonts==null)return;
            UpdateHeadingFont();
            excerpt.Font=fonts.ForText(excerpt.Text);
        }
        private void UpdateHeadingFont(){
            Font previous=headingFont;
            var face=fonts.ForText(heading.Text)??Font;
            var family=face.FontFamily;
            var style=family.IsStyleAvailable(FontStyle.Bold)?FontStyle.Bold:FontStyle.Regular;
            float size=(Font.SizeInPoints+3)*(face.SizeInPoints/Font.SizeInPoints);
            headingFont=new Font(family,size,style);heading.Font=headingFont;
            if(previous!=null)previous.Dispose();
        }
        internal void DisplayTag(string tag,string rows){
            Text="Kritado · Journal tag";heading.Text=tag;excerpt.Text=rows.Length==0?"No matching entries yet.":rows;
            edit.Text="Open collection";edit.AccessibleName="Open tagged entries in Kritado";
        }
        internal void Display(Dictionary<string,object> entry,string paper,bool titleOnly){
            if(!SystemInformation.HighContrast){
                BackColor=ColorTranslator.FromHtml(paper=="sky"?"#dceaff":paper=="peach"?"#ffdcca":paper=="linen"?"#faf5e7":"#fff0ad");
                ForeColor=ColorTranslator.FromHtml(paper=="sky"?"#1e385c":paper=="peach"?"#592f20":paper=="linen"?"#3d3932":"#483515");
                edit.ForeColor=ForeColor;
            }
            string title=Store.Read(entry,"title").Trim();
            DateTime day;
            if(title.Length==0&&DateTime.TryParseExact(Store.Read(entry,"day"),"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out day))
                title=day.ToLongDateString();
            heading.Text=title.Length==0?"Journal entry":title;
            excerpt.Visible=!titleOnly;
            if(titleOnly){excerpt.Text="";return;}
            string body=Store.Read(entry,"body").Trim();
            if(body.Length>600){
                int end=Char.IsHighSurrogate(body[599])?599:600;
                body=body.Substring(0,end).TrimEnd()+"…";
            }
            excerpt.Text=body.Length==0?"Open this entry in your journal.":body;
        }
        protected override void Dispose(bool disposing){base.Dispose(disposing);if(disposing&&headingFont!=null){headingFont.Dispose();headingFont=null;}}
    }
}
