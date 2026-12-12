using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Kritado {
    internal sealed class ChecklistWindow : Form {
        private enum WidgetMark { None, Add, Incomplete, Complete }
        private readonly FlowLayoutPanel body=new FlowLayoutPanel();
        private readonly Action add;
        private readonly Action<string> complete,open;
        private readonly ComboBox sources=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Widget source",Width=285};
        private readonly CheckBox overdue=new CheckBox{Text="Show overdue tasks",AutoSize=true,Visible=false};
        private readonly FlowLayoutPanel rows=new FlowLayoutPanel{FlowDirection=FlowDirection.TopDown,WrapContents=false,Width=290,AutoSize=true};
        private string signature;
        private bool hasSource;

        internal ChecklistWindow(Action add,Action<string> complete,Action<string> open,Action<string> changeSource,Action openSource,
            bool showOverdue,Action<bool> changeOverdue) {
            this.add=add;this.complete=complete;this.open=open;
            sources.SelectionChangeCommitted+=(s,e)=>{var selected=sources.SelectedItem as WidgetSource;if(selected!=null)changeSource(selected.Key);};
            Text="Kritado · Widget";TopMost=true;ShowInTaskbar=false;
            FormBorderStyle=FormBorderStyle.SizableToolWindow;StartPosition=FormStartPosition.Manual;
            MinimumSize=new Size(330,220);
            var area=Screen.PrimaryScreen.WorkingArea;
            ClientSize=new Size(322,277);Location=new Point(area.Right-340,area.Bottom-327);
            body.Dock=DockStyle.Fill;body.AutoScroll=true;body.FlowDirection=FlowDirection.TopDown;
            body.WrapContents=false;body.Padding=new Padding(12);
            body.BackColor=SystemColors.Window;
            body.Controls.Add(sources);
            overdue.Checked=showOverdue;overdue.CheckedChanged+=(s,e)=>changeOverdue(overdue.Checked);body.Controls.Add(overdue);
            var actions=new FlowLayoutPanel{AutoSize=true,WrapContents=false,Margin=Padding.Empty};
            var addTask=Button("Add task",()=>this.add(),WidgetMark.Add);addTask.Width=139;
            var openList=Button("Open in Kritado",()=>{if(hasSource)openSource();else sources.DroppedDown=true;});openList.Width=139;
            actions.Controls.Add(addTask);actions.Controls.Add(openList);body.Controls.Add(actions);
            body.Controls.Add(rows);
            Controls.Add(body);
        }
        internal void ClearPreview(){
            hasSource=false;
            signature=null;
            sources.Items.Clear();
            while(rows.Controls.Count>0)rows.Controls[0].Dispose();
        }
        internal void ShowTasks(Store.WidgetData data) {
            string next=String.Join("\n",data.Sources.ConvertAll(x=>x.Key+"\u0000"+x.Label));
            if(next!=signature){
                sources.BeginUpdate();
                sources.Items.Clear();
                foreach(var source in data.Sources)sources.Items.Add(source);
                sources.EndUpdate();
                signature=next;
            }
            sources.SelectedIndex=data.Sources.FindIndex(source=>source.Key==data.Selected);
            hasSource=sources.SelectedIndex>=0;
            overdue.Visible=data.Selected=="today";
            var tasks=data.Tasks;
            body.SuspendLayout();
            try {
                while(rows.Controls.Count>0)rows.Controls[0].Dispose();
                if(tasks.Count==0)rows.Controls.Add(new Label{Text=!hasSource?"Choose a list":data.Selected=="today"?"No open tasks for today.":"No matching tasks.",AutoSize=true,Margin=new Padding(4,12,0,0)});
                foreach(var task in tasks) {
                    var button=Button(task.Title,()=>{if(task.Completed)open(task.Id);else complete(task.Id);},
                        task.Completed?WidgetMark.Complete:WidgetMark.Incomplete);
                    button.AccessibleName=(task.Completed?"Open ":"Complete ")+task.Title;
                    rows.Controls.Add(button);
                }
            }finally{body.ResumeLayout();}
        }
        private static Button Button(string title,Action run,WidgetMark mark=WidgetMark.None) {
            var button=new Button{Text=title,AutoEllipsis=true,UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft,
                Width=285,Height=37,FlatStyle=FlatStyle.Flat,BackColor=SystemColors.Window,ForeColor=SystemColors.WindowText};
            button.FlatAppearance.BorderSize=SystemInformation.HighContrast?1:0;
            if(mark!=WidgetMark.None){
                button.Padding=new Padding(26,0,0,0);
                button.Paint+=(s,e)=>DrawMark(button,e.Graphics,mark);
            }
            button.Click+=(s,e)=>run();
            return button;
        }
        private static void DrawMark(Button button,Graphics graphics,WidgetMark mark) {
            // The same 24-unit Lucide plus, circle and circle-check geometry as the app.
            float size=Math.Min(button.Padding.Left-6,18*graphics.DpiX/96);
            var state=graphics.Save();
            try {
                graphics.SmoothingMode=SmoothingMode.AntiAlias;
                graphics.TranslateTransform(3,(button.ClientSize.Height-size)/2);
                graphics.ScaleTransform(size/24,size/24);
                using(var pen=new Pen(button.ForeColor,1.8f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
                    if(mark==WidgetMark.Add){
                        graphics.DrawLine(pen,5,12,19,12);
                        graphics.DrawLine(pen,12,5,12,19);
                    }else{
                        graphics.DrawEllipse(pen,2,2,20,20);
                        if(mark==WidgetMark.Complete)graphics.DrawLines(pen,new[]{new PointF(16,9),new PointF(10.5f,14.5f),new PointF(8,12)});
                    }
                }
            }finally{graphics.Restore(state);}
        }
    }

    internal sealed class ReminderWindow : Form {
        private readonly Timer dismiss=new Timer{Interval=30000};
        private readonly ListBox items=new ListBox{AccessibleName="Due tasks",BorderStyle=BorderStyle.None,HorizontalScrollbar=true,IntegralHeight=false};
        protected override bool ShowWithoutActivation {get{return true;}}
        internal ReminderWindow(List<Store.Reminder> due,Action<Store.Reminder> open,Action<Store.Reminder> snooze,Action<Store.Reminder> complete) {
            Text="Kritado reminder";TopMost=true;ShowInTaskbar=false;
            FormBorderStyle=FormBorderStyle.FixedToolWindow;StartPosition=FormStartPosition.Manual;
            var area=Screen.PrimaryScreen.WorkingArea;
            int height=112+Math.Min(7,due.Count-1)*24;
            ClientSize=new Size(367,height);Location=new Point(area.Right-385,area.Bottom-height-53);
            items.SetBounds(12,12,342,height-73);
            foreach(var task in due)items.Items.Add(task);
            items.SelectedIndex=0;
            items.DoubleClick+=(s,e)=>InvokeSelected(open);
            Controls.Add(items);
            Add("Open",12,open);Add("Snooze 10 min",114,snooze);Add("Complete",244,complete);
            dismiss.Tick+=(s,e)=>Close();dismiss.Start();
        }
        private void Add(string name,int x,Action<Store.Reminder> run){
            var button=new Button{Text=name,Left=x,Top=ClientSize.Height-54,Width=104,Height=36};
            button.Click+=(s,e)=>InvokeSelected(run);
            Controls.Add(button);
        }
        private void InvokeSelected(Action<Store.Reminder> run){
            int index=items.SelectedIndex;
            if(index<0)return;
            var selected=(Store.Reminder)items.Items[index];
            items.Items.RemoveAt(index);
            if(items.Items.Count==0)Close();
            else items.SelectedIndex=Math.Min(index,items.Items.Count-1);
            run(selected);
        }
        internal void Reconcile(Dictionary<string,object> changes){
            if(Store.Flag(changes,"replace")){Close();return;}
            foreach(string kind in new[]{"upsert","drop"}){
                foreach(object raw in (System.Collections.IList)changes[kind]){
                    var row=Store.Object(raw);
                    var value=kind=="drop"?row:Store.Object(row["value"]);
                    if(Store.Read(row,"kind")=="settings"&&Store.Flag(value,"reminderPrivacy")){Close();return;}
                    if(Store.Read(row,"kind")!="task")continue;
                    for(int i=items.Items.Count-1;i>=0;i--){
                        var task=(Store.Reminder)items.Items[i];
                        if(task.Id!=Store.Read(value,"id"))continue;
                        if(kind=="drop"||Store.Number(value,"completed")!=0||Store.Number(value,"deleted")!=0||Store.Number(value,"skipped")!=0)items.Items.RemoveAt(i);
                    }
                }
            }
            if(items.Items.Count==0)Close();
            else if(items.SelectedIndex<0)items.SelectedIndex=0;
        }
        protected override void Dispose(bool disposing){if(disposing)dismiss.Dispose();base.Dispose(disposing);}
    }
}
