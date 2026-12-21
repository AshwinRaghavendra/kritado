package app.kritado.planner;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ContextThemeWrapper;
import android.graphics.Typeface;
import android.widget.*;
import java.util.ArrayList;
import java.util.List;

public final class WidgetConfigActivity extends Activity {
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        setResult(RESULT_CANCELED);
        int id=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
        AppWidgetProviderInfo info=AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
        boolean next=info!=null&&new ComponentName(this,AgendaWidget.Next.class).equals(info.provider);
        if(info==null||(!next&&!new ComponentName(this,AgendaWidget.class).equals(info.provider))){finish();return;}
        setTitle("Kritado widget");
        LinearLayout content=new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        int padding=Math.round(24*getResources().getDisplayMetrics().density);
        content.setPadding(padding,padding*2,padding,padding);
        TextView title=new TextView(this);
        title.setText("Choose what to show");title.setTextSize(24);
        if(android.os.Build.VERSION.SDK_INT>=28)title.setAccessibilityHeading(true);
        content.addView(title);
        TextView hint=new TextView(this);
        hint.setText(next?"Next up shows the first open task in this view on your home screen.":"Task titles in this view will appear on your home screen.");
        content.addView(hint);
        Spinner list=new Spinner(this,Spinner.MODE_DIALOG);list.setPrompt("Widget source");list.setContentDescription("Widget source");content.addView(list);
        CheckBox overdue=new CheckBox(this);overdue.setText("Show overdue tasks\nInclude tasks past their due date or time.");
        overdue.setVisibility(View.GONE);content.addView(overdue);
        TextView status=new TextView(this);status.setText("Loading lists…");content.addView(status);
        Button save=new Button(this);save.setText("Save widget");save.setEnabled(false);content.addView(save);
        setContentView(content);
        new Thread(()->{
            try {
                Store store=Store.get(this);
                String scope=store.widgetScope();
                Store.WidgetCatalog catalog=store.widgetCatalog();
                Store.WidgetSelection previous=store.taskWidget(id,catalog);
                List<WidgetSource> sources=new ArrayList<>(catalog.sources);
                sources.add(0,WidgetSource.MISSING);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    int theme=R.style.AppTheme,font=R.font.ubuntu_sans;
                    switch(catalog.fontFamily){
                        case "tiro":theme=R.style.TiroFont;font=R.font.tiro;break;
                        case "atkinson":theme=R.style.AtkinsonFont;font=R.font.atkinson;break;
                        case "noto":theme=R.style.NotoFont;font=R.font.noto;break;
                    }
                    Typeface typeface=getResources().getFont(font);
                    title.setTypeface(typeface);save.setTypeface(typeface);status.setTypeface(typeface);
                    overdue.setTypeface(typeface);hint.setTypeface(typeface);
                    ContextThemeWrapper themed=new ContextThemeWrapper(this,theme);
                    ScriptFonts fonts=new ScriptFonts(this,catalog.fontFamily);
                    List<CharSequence> labels=new ArrayList<>();
                    int selected=0;
                    overdue.setChecked(previous.showOverdue);
                    for(WidgetSource source:sources){
                        if(source==previous.source)selected=labels.size();
                        labels.add(fonts.style(source==WidgetSource.MISSING?source.title:source.label));
                    }
                    ArrayAdapter<CharSequence> adapter=new ArrayAdapter<>(themed,android.R.layout.simple_spinner_item,labels);
                    adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
                    adapter.setDropDownViewTheme(themed.getTheme());
                    list.setAdapter(adapter);list.setSelection(selected);status.setVisibility(View.GONE);save.setEnabled(selected>0);
                    list.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                        public void onItemSelected(AdapterView<?> parent,View view,int position,long key){
                            overdue.setVisibility("today".equals(sources.get(position).key)?View.VISIBLE:View.GONE);
                            save.setEnabled(position>0);
                        }
                        public void onNothingSelected(AdapterView<?> parent){overdue.setVisibility(View.GONE);save.setEnabled(false);}
                    });
                    save.setOnClickListener(view->{
                        int position=list.getSelectedItemPosition();
                        if(position<=0)return;
                        save.setEnabled(false);list.setEnabled(false);
                        boolean showOverdue=overdue.isChecked();
                        new Thread(()->{
                            boolean saved=false;
                            try{
                                AppWidgetProviderInfo current=AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
                                saved=current!=null&&current.provider.equals(info.provider)&&
                                    store.selectTaskWidget(id,sources.get(position).key,showOverdue,scope,false);
                                if(saved)AgendaWidget.refresh(this,id);
                            }catch(org.json.JSONException|RuntimeException ignored){}
                            final boolean ok=saved;
                            runOnUiThread(()->{
                                if(isFinishing()||isDestroyed())return;
                                if(ok){
                                    setResult(RESULT_OK,new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id));
                                    finish();
                                }else{
                                    status.setText("The list is unavailable. Reopen widget settings to choose again.");
                                    status.setVisibility(View.VISIBLE);
                                }
                            });
                        },"Kritado widget").start();
                    });
                });
            }catch(Exception error){runOnUiThread(()->status.setText("Could not load widget sources."));}
        },"Kritado widget sources").start();
    }
}
