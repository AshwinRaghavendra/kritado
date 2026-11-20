package app.daybook.planner;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.database.Cursor;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.*;

public final class MainActivity extends Activity {
    private static final String HOST = "https://daybook.local/";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private WebView web;
    private WebMessagePort channel;
    private PermissionRequest mediaRequest;
    private android.speech.SpeechRecognizer speech;
    private static java.lang.ref.WeakReference<MainActivity> active=new java.lang.ref.WeakReference<>(null);
    static void workspaceChanged(){
        MainActivity app=active.get();
        if(app!=null){
            try{app.emit(new JSONObject().put("event","workspaceChanged"));}catch(JSONException ignored){}
        }
    }
    private JSONObject launchEvent;
    private final java.util.ArrayDeque<JSONObject> pendingShares=new java.util.ArrayDeque<>();
    private boolean ready;
    private android.print.PrintJob checklistJob;
    private PendingFile pendingFile;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        active=new java.lang.ref.WeakReference<>(this);
        acceptLaunch(getIntent());
        web = new WebView(this);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web.setBackgroundColor(Color.WHITE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !request.getUrl().toString().equals(HOST + "index.html");
            }
            @Override public void onPageFinished(WebView view, String url) {
                if(!url.equals(HOST+"index.html"))return;
                if(channel!=null)channel.close();
                WebMessagePort[] ports=view.createWebMessageChannel();
                channel=ports[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage message) {
                        if(port==channel && (HOST+"index.html").equals(web.getUrl()))send(message.getData());
                    }
                });
                view.postWebMessage(new WebMessage("daybook-bridge",new WebMessagePort[]{ports[1]}),Uri.parse("https://daybook.local"));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl();
                String path=uri.getEncodedPath();
                if (!"GET".equals(request.getMethod()) || uri.getEncodedQuery()!=null || !"https".equals(uri.getScheme()) || !"daybook.local".equals(uri.getHost()) ||
                    uri.getPort()!=-1 || path==null || !path.matches("/(?:index\\.html|app\\.css|(?:app|model|native|phase1|drafts|handoff)\\.js|fonts/[A-Za-z0-9_-]+\\.ttf)")) {
                    return blocked();
                }
                try {
                    String type=path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":path.endsWith(".ttf")?"font/ttf":"text/html";
                    return new WebResourceResponse(type,"UTF-8",200,"OK",
                        java.util.Collections.singletonMap("X-Content-Type-Options","nosniff"),getAssets().open("app"+path));
                } catch(IOException e) {
                    return blocked();
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] resources=request.getResources();
                Uri origin=request.getOrigin();
                if(mediaRequest!=null || !"https".equals(origin.getScheme()) || !"daybook.local".equals(origin.getHost()) ||
                    origin.getPort()!=-1 || !(HOST+"index.html").equals(web.getUrl()) || resources.length!=1){request.deny();return;}
                String permission=PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])?Manifest.permission.RECORD_AUDIO:
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])?Manifest.permission.CAMERA:null;
                if(permission==null){request.deny();return;}
                if(checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED){request.grant(resources);return;}
                mediaRequest=request;
                requestPermissions(new String[]{permission},8);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if(mediaRequest==request)mediaRequest=null;
            }
        });

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.addView(web, new FrameLayout.LayoutParams(-1,-1));
        if (Build.VERSION.SDK_INT>=30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets edges=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                root.setPadding(edges.left,edges.top,edges.right,edges.bottom);
                return WindowInsets.CONSUMED;
            });
        } else root.setFitsSystemWindows(true);
        setContentView(root);
        web.loadUrl(HOST+"index.html");
        registerQuickAddShortcut();
        worker.execute(() -> {ReminderReceiver.refresh(this);Proximity.sync(this,false);AgendaWidget.requestRefresh(this);});
    }
    private void registerQuickAddShortcut(){
        android.content.pm.ShortcutManager shortcuts=getSystemService(android.content.pm.ShortcutManager.class);
        if(shortcuts==null)return;
        try{
            for(android.content.pm.ShortcutInfo entry:shortcuts.getDynamicShortcuts())
                if("quick-add".equals(entry.getId())&&"Add a Kritado task".equals(String.valueOf(entry.getLongLabel())))return;
            Intent add=new Intent(this,MainActivity.class).setAction("app.daybook.QUICK_ADD");
            android.content.pm.ShortcutInfo shortcut=new android.content.pm.ShortcutInfo.Builder(this,"quick-add")
                .setShortLabel("Quick add").setLongLabel("Add a Kritado task")
                .setIcon(android.graphics.drawable.Icon.createWithResource(this,R.drawable.app_icon)).setIntent(add).build();
            shortcuts.addDynamicShortcuts(java.util.Collections.singletonList(shortcut));
        }catch(RuntimeException unavailable){android.util.Log.w("Kritado","Launcher shortcut unavailable.");}
    }
    @Override protected void onResume(){
        super.onResume();
        if(ready){try{emit(new JSONObject().put("event","resumed"));}catch(JSONException ignored){}}
        if(!worker.isShutdown())worker.execute(() -> {ReminderReceiver.refresh(this);Proximity.sync(this,false);});
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);setIntent(intent);acceptLaunch(intent);
        if(ready && launchEvent!=null){emit(launchEvent);launchEvent=null;}
    }
    private void acceptLaunch(Intent intent) {
        if(intent==null)return;
        try {
            if("app.daybook.QUICK_ADD".equals(intent.getAction()))launchEvent=new JSONObject().put("event","quickAdd");
            else if(Intent.ACTION_VIEW.equals(intent.getAction())){
                String link=intent.getDataString(), prefix="daybook-task://open/";
                if(link!=null&&link.startsWith(prefix)){
                    String taskId=link.substring(prefix.length());
                    if(taskId.matches("[A-Za-z0-9:_-]{1,100}"))
                        launchEvent=new JSONObject().put("event","showTask").put("id",taskId);
                }
            }
            else if("app.daybook.OPEN_FOCUS".equals(intent.getAction()))launchEvent=new JSONObject().put("event","openFocus");
            else if("app.daybook.OPEN_WIDGET".equals(intent.getAction())) {
                String source=intent.getStringExtra("source");
                if(source!=null&&source.matches("today|(?:list|filter)/[A-Za-z0-9:_-]{1,100}"))
                    launchEvent=new JSONObject().put("event","openWidget").put("source",source);
            } else if("app.daybook.SHOW_TASK".equals(intent.getAction())) {
                String id=intent.getStringExtra("id");
                if(id!=null && id.matches("[A-Za-z0-9:_-]{1,100}")) launchEvent=new JSONObject().put("event","showTask").put("id",id);

            } else if(Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
                CharSequence text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if(text!=null)launchEvent=new JSONObject().put("event","quickAdd").put("text",text.subSequence(0,Math.min(15000,text.length())).toString());
            } else if(Intent.ACTION_SEND.equals(intent.getAction())&&IncomingShare.accepts(intent.getType())) {
                Uri shared=Build.VERSION.SDK_INT>=33?intent.getParcelableExtra(Intent.EXTRA_STREAM,Uri.class):intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if(shared==null&&intent.getClipData()!=null&&intent.getClipData().getItemCount()==1)shared=intent.getClipData().getItemAt(0).getUri();
                stageShared(shared,intent.getType());
            }
        } catch(RuntimeException|JSONException ignored){}
    }

    private void stageShared(Uri uri,String type){
        worker.execute(()->{
            try{
                JSONObject file=IncomingShare.stage(this,uri,type);
                shareEvent(new JSONObject().put("event","sharedFile").put("file",file));
            }catch(Exception error){
                try{shareEvent(new JSONObject().put("event","shareError").put("message",
                    error instanceof IOException&&!(error instanceof FileNotFoundException)&&error.getMessage()!=null?
                    error.getMessage():"The shared file could not be read."));}catch(JSONException ignored){}
            }
        });
    }
    private void shareEvent(JSONObject event){
        runOnUiThread(()->{if(ready)emit(event);else pendingShares.addLast(event);});
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private void send(String raw) {
            if(raw==null || raw.length()>Store.MESSAGE_LIMIT || worker.isShutdown())return;
            worker.execute(() -> {
                int id=0;
                try {
                    JSONObject req=new JSONObject(raw);
                    id=req.getInt("id");
                    if(id<=0)return;
                    JSONObject d=req.getJSONObject("data");
                    Store store=Store.get(MainActivity.this);
                    switch(req.getString("command")) {
                        case "load": reply(id,store.load(false));break;
                        case "all": reply(id,store.load(true));break;
                        case "asset": reply(id,store.asset(d.getString("id")));break;
                        case "missedReminders": reply(id,store.missedReminders(ReminderReceiver.missedCutoff()));break;
                        case "widgetPreview":
                            if((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)==0)throw new IllegalArgumentException("Invalid operation.");
                            Store.WidgetCatalog catalog=store.widgetCatalog();
                            WidgetSource source=catalog.source(d.optString("source"));
                            JSONArray widgetRows=new JSONArray();
                            for(JSONObject task:store.widgetTasks(java.time.LocalDate.now().toString(),source,catalog))
                                widgetRows.put(new JSONObject().put("id",task.optString("id")).put("completed",task.optLong("completed")!=0));
                            reply(id,new JSONObject().put("source",source.key).put("rows",widgetRows));break;
                        case "dismissMissed":
                            store.dismissMissed(d.getString("id"),ReminderReceiver.missedCutoff());
                            reply(id,store.missedReminders(ReminderReceiver.missedCutoff()));break;
                        case "attachmentSize": reply(id,store.attachmentSize());break;
                        case "discardShared":
                            IncomingShare.discard(MainActivity.this,d.getString("id"));reply(id,true);break;
                        case "commit":
                            java.util.List<String> staged=IncomingShare.prepareCommit(MainActivity.this,d);
                            store.commit(d);
                            for(String file:staged)try{IncomingShare.discard(MainActivity.this,file);}catch(IOException ignored){}
                            reply(id,true);
                            android.app.NotificationManager notificationManager=getSystemService(android.app.NotificationManager.class);
                            if(d.optBoolean("replace"))notificationManager.cancelAll();
                            else {
                                JSONArray updates=d.getJSONArray("upsert"), drops=d.getJSONArray("drop");
                                for(int index=0;index<updates.length();index++){
                                    JSONObject row=updates.getJSONObject(index);
                                    if(!"task".equals(row.optString("kind")))continue;
                                    JSONObject task=row.getJSONObject("value");
                                    if(task.optLong("completed")!=0||task.optLong("deleted")!=0||task.optLong("skipped")!=0)
                                        notificationManager.cancel(task.getString("id"),1);
                                }
                                for(int index=0;index<drops.length();index++){
                                    JSONObject row=drops.getJSONObject(index);
                                    if("task".equals(row.optString("kind")))notificationManager.cancel(row.getString("id"),1);
                                }
                            }
                            ReminderReceiver.refresh(MainActivity.this);
                            AgendaWidget.requestRefresh(MainActivity.this);
                            Proximity.sync(MainActivity.this,false);
                            break;
                        case "ready": {
                            final int ticket=id;
                            runOnUiThread(() -> {
                                ready=true;reply(ticket,launchEvent);launchEvent=null;
                                while(!pendingShares.isEmpty())emit(pendingShares.removeFirst());
                            });break;
                        }
                        case "notifications": {
                            final int ticket=id;
                            runOnUiThread(() -> notificationStatus(ticket));break;
                        }
                        case "pick": {
                            final int ticket=id; final String purpose=d.getString("purpose");
                            runOnUiThread(() -> pick(ticket,purpose));break;
                        }
                        case "export": {
                            final int ticket=id;
                            String name=cleanName(d.getString("name"));
                            byte[] bytes=d.has("base64")?Base64.decode(d.getString("base64"),Base64.DEFAULT):d.getString("text").getBytes(StandardCharsets.UTF_8);
                            if(bytes.length>Store.BACKUP_LIMIT)throw new IOException("The export is larger than the supported file limit.");
                            runOnUiThread(() -> save(ticket,name,bytes));break;
                        }
                        case "printChecklist": {
                            final int ticket=id;
                            runOnUiThread(()->printChecklist(ticket));break;
                        }
                        case "calendarEvent": {
                            final int ticket=id;
                            String title=d.getString("title"), notes=d.optString("notes");
                            long start=d.getLong("start"),end=d.getLong("end");
                            if(title.trim().isEmpty()||title.length()>500||notes.length()>40000||end<=start||end-start>27*60*60*1000L)
                                throw new IllegalArgumentException("Choose a valid event title and time.");
                            Intent calendar=new Intent(Intent.ACTION_INSERT,android.provider.CalendarContract.Events.CONTENT_URI)
                                .putExtra(android.provider.CalendarContract.Events.TITLE,title)
                                .putExtra(android.provider.CalendarContract.EXTRA_EVENT_BEGIN_TIME,start)
                                .putExtra(android.provider.CalendarContract.EXTRA_EVENT_END_TIME,end)
                                .putExtra(android.provider.CalendarContract.EXTRA_EVENT_ALL_DAY,d.getBoolean("allDay"));
                            if(!notes.isEmpty())calendar.putExtra(android.provider.CalendarContract.Events.DESCRIPTION,notes);
                            runOnUiThread(()->{
                                try{startActivity(calendar);reply(ticket,true);}
                                catch(android.content.ActivityNotFoundException unavailable){reply(ticket,false);}
                                catch(SecurityException unavailable){reply(ticket,false);}
                            });
                            break;
                        }
                        case "locationStatus": {
                            final int ticket=id;
                            runOnUiThread(() -> locationStatus(ticket));break;
                        }
                        case "locate": {
                            final int ticket=id;
                            runOnUiThread(() -> locate(ticket));break;
                        }
                        case "dictation": {
                            final int ticket=id;
                            runOnUiThread(() -> dictation(ticket));break;
                        }
                        case "openLink": {
                            final int ticket=id;
                            String text=d.getString("url");
                            Uri uri=Uri.parse(text);
                            if(text.length()>2048||!text.matches("[^\\p{Cntrl}\\s]+")||!"https".equals(uri.getScheme())||
                                uri.getHost()==null||uri.getUserInfo()!=null)throw new IllegalArgumentException("Choose a valid HTTPS link.");
                            runOnUiThread(()->{
                                try{
                                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE),"Open link"));
                                    reply(ticket,null);
                                }catch(android.content.ActivityNotFoundException error){fail(ticket,"No browser is available.");}
                            });
                            break;
                        }
                        case "copyText": {
                            final int ticket=id; final String text=d.getString("text");
                            if(text.length()>40000)throw new IllegalArgumentException("This note is too long to copy.");
                            runOnUiThread(()->{
                                android.content.ClipData clip=android.content.ClipData.newPlainText("Kritado note",text);
                                if(Build.VERSION.SDK_INT>=33){
                                    android.os.PersistableBundle flags=new android.os.PersistableBundle();
                                    flags.putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE,true);
                                    clip.getDescription().setExtras(flags);
                                }
                                getSystemService(android.content.ClipboardManager.class).setPrimaryClip(clip);
                                reply(ticket,null);
                            });
                            break;
                        }
                        case "shareText": {
                            final int ticket=id; final String text=d.getString("text");
                            if(text.length()>250000)throw new IOException("Choose fewer tasks to share.");
                            runOnUiThread(() -> {
                                try {
                                    Intent share=new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text);
                                    startActivity(Intent.createChooser(share,"Share tasks"));reply(ticket,null);
                                } catch(Exception e){fail(ticket,"No sharing app is available.");}
                            });break;
                        }
                        case "shareImage": {
                            final int ticket=id; byte[] bytes=Base64.decode(d.getString("base64"),Base64.DEFAULT);
                            if(bytes.length>Store.FILE_LIMIT)throw new IOException("The share image is too large.");
                            final Uri uri=ShareProvider.put(MainActivity.this,bytes);
                            runOnUiThread(() -> {
                                try {
                                    Intent share=new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM,uri)
                                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                    share.setClipData(android.content.ClipData.newRawUri("Kritado",uri));
                                    startActivity(Intent.createChooser(share,"Share tasks"));reply(ticket,null);
                                } catch(Exception e){fail(ticket,"No sharing app is available.");}
                            });break;
                        }
                        default: fail(id,"Unsupported operation.");
                    }
                } catch (Exception error) {
                    android.util.Log.w("Kritado","Local operation failed: "+error.getClass().getSimpleName());
                    if(id>0)fail(id,error instanceof IOException||error instanceof IllegalArgumentException?error.getMessage():"The local operation could not be completed.");
                }
            });
    }
    private boolean preciseLocation(){
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED)return true;
        requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION},10);
        return false;
    }
    private void locationStatus(int id){
        if(!preciseLocation()){reply(id,"Allow precise location, then check permissions again.");return;}
        if(Proximity.allowed(this)){reply(id,"Location reminders are enabled. Android may delay arrival detection.");return;}
        if(Build.VERSION.SDK_INT>=30){
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));
                reply(id,"Under Permissions, choose Location and Allow all the time for arrival reminders.");
            }catch(android.content.ActivityNotFoundException error){fail(id,"Open the Android app settings to allow background location.");}
        }else{
            requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION},11);
            reply(id,"Allow background location in Android for arrival reminders.");
        }
    }
    private void locate(int id){
        if(!preciseLocation()){fail(id,"Allow precise location, then try again.");return;}
        android.location.LocationManager manager=getSystemService(android.location.LocationManager.class);
        if(manager==null){fail(id,"This device has no location service.");return;}
        try{
            if(Build.VERSION.SDK_INT>=30){
                android.os.CancellationSignal timeout=new android.os.CancellationSignal();
                android.os.Handler handler=new android.os.Handler(getMainLooper());
                Runnable expired=()->{timeout.cancel();fail(id,"No GPS fix yet. Try again outdoors or enter coordinates.");};
                handler.postDelayed(expired,12000);
                manager.getCurrentLocation(android.location.LocationManager.GPS_PROVIDER,timeout,getMainExecutor(),fix->{
                    handler.removeCallbacks(expired);locationReply(id,fix);
                });
            }else locationReply(id,manager.getLastKnownLocation(android.location.LocationManager.GPS_PROVIDER));
        }catch(RuntimeException error){fail(id,"GPS is unavailable. Enter coordinates or enable Android location.");}
    }
    private void locationReply(int id,android.location.Location fix){
        if(fix==null||!fix.hasAccuracy()||fix.getAccuracy()>300||System.currentTimeMillis()-fix.getTime()>120000){
            fail(id,"A recent GPS fix is unavailable. Enter coordinates or try again outdoors.");return;
        }
        try{reply(id,new JSONObject().put("latitude",fix.getLatitude()).put("longitude",fix.getLongitude()));}
        catch(JSONException error){fail(id,"Could not read the coordinates.");}
    }
    private void dictation(int id) {
        if(Build.VERSION.SDK_INT<31||!android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(this)){
            fail(id,"On-device dictation is unavailable on this device.");return;
        }
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},9);
            fail(id,"Allow microphone access, then try Dictate again.");return;
        }
        if(speech!=null){fail(id,"Finish the current dictation first.");return;}
        speech=android.speech.SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
        speech.setRecognitionListener(new android.speech.RecognitionListener(){
            @Override public void onResults(Bundle result){
                java.util.ArrayList<String> matches=result.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION);
                reply(id,matches==null||matches.isEmpty()?"":matches.get(0));clear();
            }
            @Override public void onError(int error){fail(id,"On-device dictation could not recognize speech.");clear();}
            private void clear(){if(speech!=null){speech.destroy();speech=null;}}
            @Override public void onReadyForSpeech(Bundle b){}
            @Override public void onBeginningOfSpeech(){}
            @Override public void onRmsChanged(float value){}
            @Override public void onBufferReceived(byte[] buffer){}
            @Override public void onEndOfSpeech(){}
            @Override public void onPartialResults(Bundle b){}
            @Override public void onEvent(int type,Bundle b){}
        });
        try{
            speech.startListening(new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE,true).putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS,1));
        }catch(RuntimeException error){speech.destroy();speech=null;fail(id,"On-device dictation could not start.");}
    }
    private void printChecklist(int id){
        if(checklistJob!=null&&!checklistJob.isCompleted()&&!checklistJob.isCancelled()&&!checklistJob.isFailed()){
            fail(id,"Close or finish the current print job first.");return;
        }
        try{
            android.print.PrintManager print=getSystemService(android.print.PrintManager.class);
            if(print==null){fail(id,"Printing is unavailable on this device.");return;}
            checklistJob=print.print("Kritado checklist",web.createPrintDocumentAdapter("Kritado checklist"),
                new android.print.PrintAttributes.Builder().setColorMode(android.print.PrintAttributes.COLOR_MODE_MONOCHROME).build());
            reply(id,true);
        }catch(RuntimeException error){fail(id,"Could not open the print preview.");}
    }
    private void notificationStatus(int id) {
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},7);
            reply(id,"Allow notifications in Android to receive reminders.");
            return;
        }
        NotificationManager nm=getSystemService(NotificationManager.class);
        if(!ReminderReceiver.notificationsEnabled(nm))reply(id,"Task reminders are disabled in Android notification settings.");
        else {
            android.app.AlarmManager am=getSystemService(android.app.AlarmManager.class);
            reply(id,Build.VERSION.SDK_INT>=31&&!am.canScheduleExactAlarms()
                ?"Reminders are enabled. Android may deliver them late when precise alarms are unavailable."
                :"Reminders are enabled.");
        }
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result){
        super.onRequestPermissionsResult(request,permissions,result);
        if(request==7)worker.execute(() -> ReminderReceiver.refresh(this));
        if(request==8&&mediaRequest!=null){
            if(result.length>0&&result[0]==PackageManager.PERMISSION_GRANTED&&(HOST+"index.html").equals(web.getUrl()))
                mediaRequest.grant(mediaRequest.getResources());
            else mediaRequest.deny();
            mediaRequest=null;
        }
    }
    private void pick(int id, String purpose){
        boolean backup="backup".equals(purpose), tasks="tasks".equals(purpose)||"calendar".equals(purpose), photo="photo".equals(purpose);
        if(pendingFile!=null){fail(id,"Finish the open file dialog first.");return;}
        pendingFile=new PendingFile(id,backup?Store.BACKUP_LIMIT:tasks?2*1024*1024:Store.FILE_LIMIT,null);
        if(photo&&Build.VERSION.SDK_INT>=33){
            Intent photos=new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            try{startActivityForResult(photos,21);return;}catch(android.content.ActivityNotFoundException ignored){}
        }
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(backup?"application/json":photo?"image/*":"*/*");
        if(backup)i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/plain","application/octet-stream"});
        try{startActivityForResult(i,21);}catch(Exception e){pendingFile=null;fail(id,"The file picker is unavailable.");}
    }
    private void save(int id,String name,byte[] bytes){
        if(pendingFile!=null){fail(id,"Finish the open file dialog first.");return;}
        pendingFile=new PendingFile(id,0,bytes);
        Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(name.endsWith(".json")?"application/json":name.endsWith(".png")?"image/png":name.endsWith(".csv")?"text/csv":name.endsWith(".ics")?"text/calendar":"application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE,name);
        try{startActivityForResult(i,22);}catch(Exception e){pendingFile=null;fail(id,"The file picker is unavailable.");}
    }
    @Override protected void onActivityResult(int code,int result,Intent i){
        super.onActivityResult(code,result,i);
        if((code!=21&&code!=22)||pendingFile==null)return;
        PendingFile p=pendingFile;pendingFile=null;
        if(result!=RESULT_OK||i==null||i.getData()==null){reply(p.id,null);return;}
        Uri uri=i.getData();
        if(!"content".equals(uri.getScheme())){fail(p.id,"Choose a document from the system file picker.");return;}
        worker.execute(() -> {
            try {
                if(code==22){
                    try(OutputStream stream=getContentResolver().openOutputStream(uri,"wt")){
                        if(stream==null)throw new IOException();
                        stream.write(p.bytes);
                    }
                    reply(p.id,true);
                }else{
                    String name="File",mime=getContentResolver().getType(uri);
                    if(!java.util.Arrays.asList("image/png","image/jpeg","image/webp","application/pdf","text/plain","text/csv").contains(mime))mime="application/octet-stream";
                    try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                        if(c!=null&&c.moveToFirst()){
                            name=cleanName(c.getString(0));
                            if(!c.isNull(1)&&c.getLong(1)>p.limit)throw new IOException("The file is larger than the supported limit.");
                        }
                    }
                    try(InputStream in=getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
                        if(in==null)throw new IOException();
                        byte[] buf=new byte[32768]; int n;
                        while((n=in.read(buf))!=-1){
                            if(out.size()+n>p.limit)throw new IOException("The file is larger than the supported limit.");
                            out.write(buf,0,n);
                        }
                        reply(p.id,new JSONObject().put("name",name).put("mime",mime).put("content",Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)));
                    }
                }
            } catch(Exception e){fail(p.id,e instanceof IOException&&"The file is larger than the supported limit.".equals(e.getMessage())?e.getMessage():"Could not read or save the selected file.");}
        });
    }
    static String cleanName(String name){
        if(name==null)return "File";
        String safe=name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]","_").trim();
        return safe.isEmpty()?"File":safe.substring(0,Math.min(180,safe.length()));
    }
    private void emit(JSONObject json){
        runOnUiThread(() -> {
            if(isFinishing()||isDestroyed())return;
            if(channel!=null&&(HOST+"index.html").equals(web.getUrl()))channel.postMessage(new WebMessage(json.toString()));
        });
    }
    private void reply(int id,Object value){
        try{emit(new JSONObject().put("id",id).put("ok",true).put("value",value==null?JSONObject.NULL:value));}catch(JSONException ignored){}
    }
    private void fail(int id,String error){
        try{emit(new JSONObject().put("id",id).put("ok",false).put("error",error==null?"The operation failed.":error));}catch(JSONException ignored){}
    }
    @Override protected void onDestroy(){
        if(channel!=null){channel.close();channel=null;}
        if(speech!=null){speech.destroy();speech=null;}
        if(mediaRequest!=null){mediaRequest.deny();mediaRequest=null;}
        if(active.get()==this)active.clear();
        web.destroy();worker.shutdown();super.onDestroy();
    }
    private static final class PendingFile{
        final int id,limit;final byte[] bytes;
        PendingFile(int id,int limit,byte[] bytes){this.id=id;this.limit=limit;this.bytes=bytes;}
    }
}
