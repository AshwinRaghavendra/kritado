using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace Kritado {
    internal sealed class ChecklistWindow : Form {
        private readonly FlowLayoutPanel body=new FlowLayoutPanel();
        private readonly Action add;
        private readonly Action<string> complete,open;
        private readonly ComboBox sources=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Widget source",Width=285};
        private readonly CheckBox overdue=new CheckBox{Text="Show overdue tasks",AutoSize=true,Visible=false};
        private readonly FlowLayoutPanel rows=new FlowLayoutPanel{FlowDirection=FlowDirection.TopDown,WrapContents=false,Width=290,AutoSize=true};
        private string signature;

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
            var addTask=Button("＋  Add task",()=>this.add());addTask.Width=139;
            var openList=Button("Open in Kritado",openSource);openList.Width=139;
            actions.Controls.Add(addTask);actions.Controls.Add(openList);body.Controls.Add(actions);
            body.Controls.Add(rows);
            Controls.Add(body);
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
            overdue.Visible=data.Selected=="today";
            var tasks=data.Tasks;
            body.SuspendLayout();
            try {
                while(rows.Controls.Count>0)rows.Controls[0].Dispose();
                if(tasks.Count==0)rows.Controls.Add(new Label{Text=data.Selected=="today"?"No open tasks for today.":"No matching tasks.",AutoSize=true,Margin=new Padding(4,12,0,0)});
                foreach(var task in tasks) {
                    var button=Button((task.Completed?"✓  ":"○  ")+task.Title,()=>{if(task.Completed)open(task.Id);else complete(task.Id);});
                    button.AccessibleName=(task.Completed?"Open ":"Complete ")+task.Title;
                    rows.Controls.Add(button);
                }
            }finally{body.ResumeLayout();}
        }
        private static Button Button(string title,Action run) {
            var button=new Button{Text=title,AutoEllipsis=true,UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft,
                Width=285,Height=37,FlatStyle=FlatStyle.Flat,BackColor=SystemColors.Window,ForeColor=SystemColors.WindowText};
            button.FlatAppearance.BorderSize=SystemInformation.HighContrast?1:0;
            button.Click+=(s,e)=>run();
            return button;
        }
    }

    internal sealed class ReminderWindow : Form {
        private readonly Timer dismiss=new Timer{Interval=30000};
        protected override bool ShowWithoutActivation {get{return true;}}
        internal ReminderWindow(Store.Reminder reminder,Action open,Action snooze,Action complete) {
            Text="Kritado reminder";TopMost=true;ShowInTaskbar=false;
            FormBorderStyle=FormBorderStyle.FixedToolWindow;StartPosition=FormStartPosition.Manual;
            var area=Screen.PrimaryScreen.WorkingArea;
            ClientSize=new Size(367,112);Location=new Point(area.Right-385,area.Bottom-165);
            var title=new Label{Text=reminder.Title,AutoEllipsis=true,Left=12,Top=12,Width=342,Height=39};
            Controls.Add(title);
            Add("Open",12,open);Add("Snooze 10 min",114,snooze);Add("Complete",244,complete);
            dismiss.Tick+=(s,e)=>Close();dismiss.Start();
        }
        private void Add(string name,int x,Action run){
            var button=new Button{Text=name,Left=x,Top=58,Width=104,Height=36};
            button.Click+=(s,e)=>{Close();run();};
            Controls.Add(button);
        }
        protected override void Dispose(bool disposing){if(disposing)dismiss.Dispose();base.Dispose(disposing);}
    }
}
