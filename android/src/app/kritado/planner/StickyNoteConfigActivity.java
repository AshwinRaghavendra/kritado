package app.kritado.planner;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.SearchView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class StickyNoteConfigActivity extends Activity {
    private int widgetId;
    private String scope;
    private List<StickyNoteWidget.Note> all=new ArrayList<>();
    private ArrayAdapter<StickyNoteWidget.Note> adapter;
    private TextView status;
    private ListView list;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        setResult(RESULT_CANCELED);
        widgetId=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
        if(!StickyNoteWidget.owns(this,widgetId)){finish();return;}
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad=Math.round(20*getResources().getDisplayMetrics().density);
        form.setPadding(pad,pad,pad,pad);
        form.setOnApplyWindowInsetsListener((v,insets)->{
            v.setPadding(pad+insets.getSystemWindowInsetLeft(),pad+insets.getSystemWindowInsetTop(),
                pad+insets.getSystemWindowInsetRight(),pad+insets.getSystemWindowInsetBottom());
            return insets;
        });
        TextView title=new TextView(this);title.setText(R.string.sticky_choose);title.setTextSize(24);
        if(android.os.Build.VERSION.SDK_INT>=28)title.setAccessibilityHeading(true);
        form.addView(title);
        TextView hint=new TextView(this);
        hint.setText(getSharedPreferences("sticky_style",MODE_PRIVATE).getBoolean("titleOnly",false)
            ?"Select an entry to show its title on your home screen."
            :"Select an entry to show its title and text on your home screen.");
        form.addView(hint);
        SearchView search=new SearchView(this);search.setIconifiedByDefault(false);search.setQueryHint("Find an entry");
        form.addView(search);
        status=new TextView(this);status.setText("Loading entries…");form.addView(status);
        list=new ListView(this);list.setDivider(null);
        ScriptFonts fonts=new ScriptFonts(this);
        adapter=new ArrayAdapter<StickyNoteWidget.Note>(this,android.R.layout.simple_list_item_2,android.R.id.text1){
            @Override public View getView(int position,View convertView,ViewGroup parent){
                View row=super.getView(position,convertView,parent);
                StickyNoteWidget.Note note=getItem(position);
                TextView label=row.findViewById(android.R.id.text1),detail=row.findViewById(android.R.id.text2);
                label.setText(fonts.style(note.toString()));label.setSingleLine(true);label.setEllipsize(android.text.TextUtils.TruncateAt.END);
                detail.setText(fonts.style(note.excerpt));detail.setSingleLine(true);detail.setEllipsize(android.text.TextUtils.TruncateAt.END);
                return row;
            }
        };
        list.setAdapter(adapter);
        list.setOnItemClickListener((view,row,position,item)->select(adapter.getItem(position)));
        form.addView(list,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(form);
        search.setOnQueryTextListener(new SearchView.OnQueryTextListener(){
            public boolean onQueryTextSubmit(String query){search.clearFocus();return true;}
            public boolean onQueryTextChange(String query){filter(query);return true;}
        });
        new Thread(()->{
            try{
                scope=Store.get(this).widgetScope();
                List<StickyNoteWidget.Note> notes=Store.get(this).stickyNoteChoices();
                runOnUiThread(()->{if(!isFinishing()&&!isDestroyed()){all=notes;filter(search.getQuery().toString());}});
            }catch(Exception error){runOnUiThread(()->status.setText("Could not load journal entries."));}
        },"Kritado journal choices").start();
    }
    private void filter(String query){
        String key=query.trim().toLowerCase(Locale.ROOT);
        List<StickyNoteWidget.Note> matching=new ArrayList<>();
        for(StickyNoteWidget.Note note:all)
            if(key.isEmpty()||(note.toString()+" "+note.excerpt).toLowerCase(Locale.ROOT).contains(key))matching.add(note);
        adapter.setNotifyOnChange(false);adapter.clear();adapter.addAll(matching);adapter.notifyDataSetChanged();
        status.setText(all.isEmpty()?"Write a journal entry or save a note in Kritado first.":"No matching entries.");
        status.setVisibility(matching.isEmpty()?View.VISIBLE:View.GONE);
    }
    private void select(StickyNoteWidget.Note note){
        if(note==null)return;
        list.setEnabled(false);
        new Thread(()->{
            boolean saved=false;
            try{saved=StickyNoteWidget.select(this,widgetId,note.id,scope,false);}catch(Exception ignored){}
            final boolean ok=saved;
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed())return;
                if(ok){setResult(RESULT_OK,new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,widgetId));finish();}
                else{status.setText(R.string.sticky_unavailable);status.setVisibility(View.VISIBLE);list.setEnabled(true);}
            });
        },"Kritado select note").start();
    }
}
