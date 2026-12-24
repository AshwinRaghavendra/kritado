package app.kritado.planner;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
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
import static android.view.WindowManager.LayoutParams.FLAG_SECURE;
import android.webkit.*;
import android.widget.FrameLayout;
import android.database.Cursor;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.*;

public final class MainActivity extends Activity {
    private static final String HOST = "https://kritado.local/";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    // External content providers can take arbitrarily long to return. Keep workspace writes independent.
    private final ExecutorService shareReader=Executors.newSingleThreadExecutor();
    private JournalPdfService.Document previewPDF;
    private final java.util.Set<JournalPdfService.Document> pdfThumbnails=new java.util.HashSet<>();
    private volatile boolean pdfPaused;
    private volatile long pdfGeneration;
    // Never queue large screenshots or delay saves behind a recognition request.
    private final ExecutorService recognition=new java.util.concurrent.ThreadPoolExecutor(
        0,1,15,java.util.concurrent.TimeUnit.SECONDS,new java.util.concurrent.SynchronousQueue<>());
    private final java.util.Set<String> sharedThisSession=java.util.concurrent.ConcurrentHashMap.newKeySet();
    private final GoogleGrant googleGrant=new GoogleGrant(this);
    private final ExecutorService syncNetwork=Executors.newSingleThreadExecutor();
    private final ExecutorService graphNetwork=Executors.newFixedThreadPool(8);
    private WebView web;
    private WebMessagePort channel;
    private PermissionRequest mediaRequest;
    private int notificationTicket;
    private boolean notificationFocus;
    private android.speech.SpeechRecognizer speech;
    private static volatile java.lang.ref.WeakReference<MainActivity> active=new java.lang.ref.WeakReference<>(null);
    private final AssistantAccess assistant=new AssistantAccess(this);
    static Runnable assistantRequest(JSONObject request,java.util.function.Consumer<JSONObject> callback)throws JSONException{
        MainActivity app=active.get();
        if(app==null||!app.ready||app.isFinishing()||app.isDestroyed())throw new SecurityException();
        return app.assistant.start(request,callback,app::emit);
    }
    static void requireAssistantTicket(String ticket){
        MainActivity app=active.get();
        if(app==null)throw new SecurityException();
        app.assistant.require(ticket);
    }
    static void workspaceChanged(){
        MainActivity app=active.get();
        if(app!=null){
            try{app.emit(new JSONObject().put("event","workspaceChanged"));}catch(JSONException ignored){}
        }
    }
    private JSONObject launchEvent;
    private String shareReceipt;
    private boolean shareHandled;
    private final java.util.ArrayDeque<JSONObject> pendingShares=new java.util.ArrayDeque<>();
    private static final int MAX_INCOMING_SHARES=8;
    private int readingShares;
    private boolean shareQueueFull;
    private AlertDialog shareConfirmation;
    private boolean ready;
    private android.print.PrintJob checklistJob;
    private final BackupTransfer.Pool transfers=new BackupTransfer.Pool();
    private SyncBlobs syncBlobs;
    private PendingFile pendingFile;
    private int signInTicket;
    private String signInState;
    private final android.os.Handler signInHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable cancelSignIn=()->{
        if(signInTicket!=0)fail(signInTicket,"Microsoft sign-in ended. Try again.");
        signInTicket=0;signInState=null;
    };
    private void startSignIn(int ticket,JSONObject data,boolean todo){
        if(signInTicket!=0){fail(ticket,"A Microsoft sign-in is already open.");return;}
        try{
            android.net.Uri url=android.net.Uri.parse(data.getString("url"));
            String state=data.getString("state");
            if(!OneDriveAccount.authorizationAllowed(url,state,todo))
                throw new IllegalArgumentException();
            signInHandler.removeCallbacks(cancelSignIn);signInTicket=ticket;signInState=state;
            startActivity(new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE));
            signInHandler.postDelayed(cancelSignIn,1200000);
        }catch(Exception error){signInTicket=0;signInState=null;fail(ticket,"Could not open Microsoft sign-in in your browser.");}
    }
    private boolean returnFromSignIn(Intent intent){
        android.net.Uri uri=intent.getData();
        if(!OneDriveAccount.isCallback(uri))return false;
        if(signInTicket!=0&&uri.toString().length()<=32768&&uri.getQueryParameters("state").size()==1&&
            signInState.equals(uri.getQueryParameter("state"))){
            int ticket=signInTicket;signInTicket=0;signInState=null;signInHandler.removeCallbacks(cancelSignIn);
            String code=uri.getQueryParameter("code");
            if(uri.getQueryParameters("code").size()!=1||uri.getQueryParameter("error")!=null||code==null||code.isEmpty()||code.length()>16384)
                fail(ticket,"Microsoft sign-in was cancelled or declined.");
            else try{reply(ticket,new JSONObject().put("code",code).put("state",uri.getQueryParameter("state")));}
            catch(JSONException e){fail(ticket,"Invalid Microsoft sign-in response.");}
        }
        return true;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        syncBlobs=new SyncBlobs(getApplicationContext());
        if(Build.VERSION.SDK_INT>=33)setRecentsScreenshotEnabled(false);
        active=new java.lang.ref.WeakReference<>(this);
        boolean restoring=state!=null&&state.containsKey("shareReceipt");
        if(restoring){
            shareReceipt=state.getString("shareReceipt");
            shareHandled=state.getBoolean("shareHandled");
        }
        // A theme change recreates this activity with its original intent. Only
        // retry a pending share or a shortcut the previous WebView never took.
        if(!restoring || (isIncomingShare(getIntent())
                ? shareReceipt!=null&&!shareHandled : state.getBoolean("launchPending"))){
            acceptLaunch(getIntent());
        }
        web = new WebView(this);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web.setBackgroundColor(Color.WHITE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // Allow system pinch zoom without floating controls over the editor.
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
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
                if(channel!=null){closePDF(null);channel.close();}
                WebMessagePort[] ports=view.createWebMessageChannel();
                channel=ports[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage message) {
                        if(port==channel && (HOST+"index.html").equals(web.getUrl()))send(message.getData());
                    }
                });
                view.postWebMessage(new WebMessage("kritado-bridge",new WebMessagePort[]{ports[1]}),Uri.parse("https://kritado.local"));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl();
                String path=uri.getEncodedPath();
                if (!"GET".equals(request.getMethod()) || uri.getEncodedQuery()!=null || uri.getEncodedUserInfo()!=null || !"https".equals(uri.getScheme()) || !"kritado.local".equals(uri.getHost()) ||
                    uri.getPort()!=-1 || path==null || !path.matches("/(?:index\\.html|(?:app|nakshatra)\\.css|(?:kritado-mark|nakshatra-border|nakshatra-corner)\\.svg|[a-z][a-z0-9-]*\\.js|fonts/[A-Za-z0-9_-]+\\.(?:ttf|otf))")) {
                    return blocked();
                }
                try {
                    String type=path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":path.endsWith(".ttf")?"font/ttf":path.endsWith(".otf")?"font/otf":path.endsWith(".svg")?"image/svg+xml":"text/html";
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
                if(mediaRequest!=null || !"https".equals(origin.getScheme()) || !"kritado.local".equals(origin.getHost()) ||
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
        registerCaptureShortcuts();
        worker.execute(() -> {ReminderReceiver.refresh(this);AgendaWidget.requestRefresh(this);});
    }
    private void registerCaptureShortcuts(){
        android.content.pm.ShortcutManager shortcuts=getSystemService(android.content.pm.ShortcutManager.class);
        if(shortcuts==null)return;
        try{
            long appUpdate=getPackageManager().getPackageInfo(getPackageName(),0).lastUpdateTime;
            android.content.SharedPreferences branding=getSharedPreferences("launcher_shortcuts",MODE_PRIVATE);
            if(branding.getLong("lastUpdate",0)==appUpdate){
                java.util.Set<String> ids=new java.util.HashSet<>();
                for(android.content.pm.ShortcutInfo shortcut:shortcuts.getDynamicShortcuts())ids.add(shortcut.getId());
                if(ids.contains("quick-add")&&ids.contains("write-journal"))return;
            }
            android.content.pm.ShortcutInfo task=captureShortcut("quick-add","Quick add","Add a Kritado task","app.kritado.QUICK_ADD",0);
            android.content.pm.ShortcutInfo journal=captureShortcut("write-journal","Write in journal","Write in today's journal","app.kritado.WRITE_JOURNAL",1);
            if(shortcuts.addDynamicShortcuts(java.util.Arrays.asList(task,journal)))
                branding.edit().putLong("lastUpdate",appUpdate).apply();
        }catch(RuntimeException|PackageManager.NameNotFoundException unavailable){android.util.Log.w("Kritado","Launcher shortcut unavailable.");}
    }
    private android.content.pm.ShortcutInfo captureShortcut(String id,String label,String description,String action,int rank){
        return new android.content.pm.ShortcutInfo.Builder(this,id)
            .setShortLabel(label).setLongLabel(description).setRank(rank)
            .setIcon(android.graphics.drawable.Icon.createWithResource(this,R.drawable.app_icon))
            .setIntent(new Intent(this,MainActivity.class).setAction(action)).build();
    }

    private boolean backEnabled;
    private android.window.OnBackInvokedCallback appBackCallback;

    private void updateBackNavigation(boolean enabled){
        if(backEnabled==enabled)return;
        backEnabled=enabled;
        if(android.os.Build.VERSION.SDK_INT>=33){
            if(appBackCallback==null)appBackCallback=()->appEvent("systemBack");
            if(enabled)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,appBackCallback);
            else getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(appBackCallback);
        }
    }

    private void appEvent(String event){
        if(ready)try{emit(new JSONObject().put("event",event));}catch(JSONException ignored){}
    }

    @Override public void onBackPressed(){
        if(backEnabled){appEvent("systemBack");return;}
        super.onBackPressed();
    }

    private synchronized JournalPdfService.Document pdfDocument(JSONObject data,long generation)throws Exception{
        if(generation!=pdfGeneration||pdfPaused||getSystemService(android.app.KeyguardManager.class).isDeviceLocked())
            throw new IOException("PDF preview unavailable.");
        String file=Store.id(data.getString("id"));
        if(!data.has("session")){
            JournalPdfService.Document thumb=new JournalPdfService.Document(file,"");
            pdfThumbnails.add(thumb);
            return thumb;
        }
        String session=Store.id(data.getString("session"));
        if(previewPDF==null||!previewPDF.matches(file,session)){
            if(previewPDF!=null)previewPDF.close();
            previewPDF=new JournalPdfService.Document(file,session);
        }
        return previewPDF;
    }
    private synchronized void closePDF(String session){
        if(session==null){
            pdfGeneration++;
            for(JournalPdfService.Document thumb:pdfThumbnails)thumb.close();
            pdfThumbnails.clear();
        }
        if(previewPDF!=null&&(session==null||previewPDF.session.equals(session))){
            previewPDF.close();
            previewPDF=null;
        }
    }
    // Recheck on the UI thread after rendering and serializing. The activity
    // may have paused or replaced its workspace while delivery was queued.
    private synchronized void finishPDF(WebMessagePort port,int ticket,JournalPdfService.Document doc,String payload){
        boolean current=pdfThumbnails.remove(doc)||previewPDF==doc;
        if(port!=channel)return;
        if(!current||payload==null||doc.isClosed()||pdfPaused||getSystemService(android.app.KeyguardManager.class).isDeviceLocked())
            fail(ticket,"PDF preview unavailable.");
        else postPayload(payload);
    }
    private boolean securedForRecents;
    @Override protected void onPause(){
        // Before API 33 the system may capture Recents before this callback.
        // Protect the paused window without changing an existing secure flag.
        if(Build.VERSION.SDK_INT<33&&(getWindow().getAttributes().flags&FLAG_SECURE)==0){
            getWindow().addFlags(FLAG_SECURE);
            securedForRecents=true;
        }
        pdfPaused=true;
        closePDF(null);
        assistant.foreground(false);
        if(backEnabled)appEvent("flushJournal");
        super.onPause();
    }

    @Override protected void onResume(){
        super.onResume();
        if(securedForRecents){
            getWindow().clearFlags(FLAG_SECURE);
            securedForRecents=false;
        }
        pdfPaused=false;
        assistant.foreground(true);
        if(ready&&!shareReader.isShutdown())shareReader.execute(()->replayShares(false));
        if(ready){try{emit(new JSONObject().put("event","resumed"));}catch(JSONException ignored){}}
        if(!worker.isShutdown())worker.execute(() -> {ReminderReceiver.refresh(this);StickyNoteWidget.refreshAll(this);});
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);if(returnFromSignIn(intent))return;
        shareReceipt=null;shareHandled=false;setIntent(intent);acceptLaunch(intent);
        if(ready && launchEvent!=null)emit(takeLaunch());
    }
    @Override protected void onSaveInstanceState(Bundle state){
        super.onSaveInstanceState(state);
        state.putString("shareReceipt",shareReceipt);
        state.putBoolean("shareHandled",shareHandled);
        state.putBoolean("launchPending",launchEvent!=null);
    }
    private static boolean isIncomingShare(Intent intent){
        return intent!=null&&(Intent.ACTION_SEND.equals(intent.getAction())||Intent.ACTION_VIEW.equals(intent.getAction())
            &&intent.getData()!=null&&"content".equals(intent.getData().getScheme()));
    }
    private JSONObject takeLaunch(){
        JSONObject event=launchEvent;
        launchEvent=null;
        if(event!=null&&"writeJournal".equals(event.optString("event")))web.requestFocus();
        return event;
    }
    private void acceptLaunch(Intent intent) {
        if(intent==null)return;
        try {
            if("app.kritado.QUICK_ADD".equals(intent.getAction()))launchEvent=new JSONObject().put("event","quickAdd");
            else if("app.kritado.WRITE_JOURNAL".equals(intent.getAction()))launchEvent=new JSONObject().put("event","writeJournal");
            else if(TagJournalWidget.OPEN.equals(intent.getAction()))launchEvent=new JSONObject().put("event","showJournalTag");
            else if(StickyNoteWidget.OPEN.equals(intent.getAction())){
                String id=intent.getStringExtra("id");
                if(StickyNoteWidget.validId(id))launchEvent=new JSONObject().put("event","showJournalEntry").put("id",id);
            }
            else if(Intent.ACTION_VIEW.equals(intent.getAction())&&intent.getData()!=null&&"content".equals(intent.getData().getScheme())){
                receiveShare(intent,intent.getData());
            }else if(Intent.ACTION_VIEW.equals(intent.getAction())){
                String link=intent.getDataString(), prefix="kritado-task://open/";
                if(link!=null&&link.startsWith(prefix)){
                    String taskId=link.substring(prefix.length());
                    if(taskId.matches("[A-Za-z0-9:_-]{1,100}"))
                        launchEvent=new JSONObject().put("event","showTask").put("id",taskId);
                }
            }
            else if("app.kritado.OPEN_FOCUS".equals(intent.getAction()))launchEvent=new JSONObject().put("event","openFocus");
            else if("app.kritado.OPEN_WIDGET".equals(intent.getAction())) {
                String source=intent.getStringExtra("source");
                if(source!=null&&source.matches("today|(?:list|filter)/[A-Za-z0-9:_-]{1,100}"))
                    launchEvent=new JSONObject().put("event","openWidget").put("source",source);
            } else if("app.kritado.SHOW_TASK".equals(intent.getAction())) {
                String id=intent.getStringExtra("id");
                if(id!=null && id.matches("[A-Za-z0-9:_-]{1,100}")) launchEvent=new JSONObject().put("event","showTask").put("id",id);

            } else if(Intent.ACTION_SEND.equals(intent.getAction())) {
                Uri shared=Build.VERSION.SDK_INT>=33?intent.getParcelableExtra(Intent.EXTRA_STREAM,Uri.class):intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if(shared==null&&intent.getClipData()!=null&&intent.getClipData().getItemCount()==1)shared=intent.getClipData().getItemAt(0).getUri();
                receiveShare(intent,shared);
            }
        } catch(RuntimeException|JSONException ignored){}
    }

    private void receiveShare(Intent intent,Uri uri){
        if(readingShares+pendingShares.size()>=MAX_INCOMING_SHARES){
            if(!shareQueueFull)android.widget.Toast.makeText(this,"Finish the current shares, then share this item again.",android.widget.Toast.LENGTH_LONG).show();
            shareQueueFull=true;
            return;
        }
        shareQueueFull=false;
        if(shareReceipt==null)shareReceipt=java.util.UUID.randomUUID().toString();
        final String receipt=shareReceipt;
        final String type=intent.getType()==null?"text/plain":intent.getType().toLowerCase(java.util.Locale.ROOT);
        final String subject=intent.getStringExtra(Intent.EXTRA_SUBJECT);
        CharSequence supplied=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if(supplied==null&&intent.getClipData()!=null&&intent.getClipData().getItemCount()==1)supplied=intent.getClipData().getItemAt(0).getText();
        final String html=intent.getStringExtra(Intent.EXTRA_HTML_TEXT);
        final String caption=supplied==null?null:supplied.toString();
        readingShares++;
        shareReader.execute(()->{
            try{
                if(sharedThisSession.contains(receipt)){runOnUiThread(()->readingShares--);return;}
                JSONObject saved=ShareReceipts.retained(this,receipt)?recoverShare(receipt):null;
                if(saved!=null){shareEvent(saved);return;}
                JSONObject event=new JSONObject().put("event","sharedContent").put("id",receipt);
                if(subject!=null)event.put("subject",subject.substring(0,Math.min(500,subject.length())));
                if(caption!=null&&caption.length()>2*1024*1024)throw new IOException("Choose a shorter text excerpt.");
                boolean genericCopy=uri!=null&&("application/octet-stream".equals(type)||"application/json".equals(type))
                    &&IncomingShare.isCopyDocument(this,uri);
                if(uri!=null&&("application/vnd.kritado.copy".equals(type)||genericCopy)){
                    event.put("event","sharedCopy").put("text",IncomingShare.readText(this,uri,16*1024*1024));
                }else if(uri!=null&&IncomingShare.accepts(type)){
                    try{IncomingShare.pruneOrphans(this,LocalDrafts.read(this));}
                    catch(Exception deferred){android.util.Log.w("Kritado","Shared draft cleanup deferred.");}
                    try(ShareConsent consent=new ShareConsent()){
                        IncomingShare.stage(this,uri,type,event.put("text",caption==null?"":caption),consent);
                    }
                }else if(uri!=null&&(type.startsWith("text/")||type.equals("message/rfc822")||type.equals("application/ics"))){
                    event.put("mime",type).put("text",IncomingShare.readText(this,uri));
                }else if(caption!=null||html!=null){
                    String body=caption!=null?caption:html;
                    if(body.length()>2*1024*1024)throw new IOException("Choose a shorter text excerpt.");
                    event.put("mime",caption==null?"text/html":type.equals("text/html")&&html!=null?"text/plain":type).put("text",body);
                }else throw new IOException("Share text, a link, a calendar event, an email, a photo, or a PDF.");
                if("sharedContent".equals(event.optString("event"))){
                    if(!event.has("file"))ShareReceipts.keep(this,event);
                    sharedThisSession.add(receipt);
                }
                shareEvent(event);
            }catch(java.util.concurrent.CancellationException cancelled){
                runOnUiThread(()->{
                    readingShares--;
                    if(receipt.equals(shareReceipt))shareHandled=true;
                });
            }catch(Exception error){
                try{shareEvent(new JSONObject().put("event","shareError").put("message",
                    error instanceof IOException&&!(error instanceof FileNotFoundException)&&error.getMessage()!=null?
                    error.getMessage():"The shared file could not be read."));}catch(JSONException ignored){}
            }
        });
    }
    // Only the external share reader waits here. The UI and workspace writer stay free.
    final class ShareConsent implements AutoCloseable {
        private final java.util.concurrent.CountDownLatch decision=new java.util.concurrent.CountDownLatch(1);
        private boolean approved;
        private volatile boolean cancelled;
        private AlertDialog prompt;
        void request(String display,long bytes)throws InterruptedException{
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed()){cancelled=true;decision.countDown();return;}
                String detail=bytes>0?android.text.format.Formatter.formatFileSize(MainActivity.this,bytes):
                    "Size unknown. Only copy files from an app you trust.";
                ScriptFonts fonts=new ScriptFonts(MainActivity.this);
                prompt=shareConfirmation=new AlertDialog.Builder(MainActivity.this)
                    .setTitle("Copy this file to Kritado?")
                    .setMessage(fonts.style(display+"\n"+detail))
                    .setNegativeButton(android.R.string.cancel,(d,w)->cancelled=true)
                    .setPositiveButton("Copy",null)
                    .setOnCancelListener(d->cancelled=true)
                    .setOnDismissListener(d->decision.countDown()).show();
                View copy=prompt.getButton(AlertDialog.BUTTON_POSITIVE);
                copy.setFilterTouchesWhenObscured(true);
                copy.setOnClickListener(v->{
                    prompt.setTitle("Copying shared file");
                    prompt.setMessage(fonts.style(display));
                    v.setVisibility(View.GONE);
                    approved=true;
                    decision.countDown();
                });
            });
            decision.await();
            if(!approved)throw new java.util.concurrent.CancellationException();
            check();
        }
        void check(){
            if(cancelled||Thread.currentThread().isInterrupted())throw new java.util.concurrent.CancellationException();
        }
        @Override public void close(){
            runOnUiThread(()->{
                if(prompt!=null)prompt.dismiss();
                if(shareConfirmation==prompt)shareConfirmation=null;
            });
        }
    }
    private void shareEvent(JSONObject event){
        runOnUiThread(()->{
            readingShares--;
            if(isDestroyed()||isFinishing())return;
            if(ready)emit(event);else pendingShares.addLast(event);
        });
    }
    private JSONObject recoverShare(String id)throws JSONException{
        JSONObject event=ShareReceipts.recover(this,id);
        if(event!=null&&!event.optBoolean("locked"))sharedThisSession.add(id);
        return event;
    }
    private void replayShares(boolean launch){
        try{
            IncomingShare.finishReplacement(this,Store.get(this).getWritableDatabase());
            if(launch)try{AttachmentParts.prune(this,LocalDrafts.read(this));}
            catch(Exception deferred){android.util.Log.w("Kritado","File cleanup deferred.");}
            for(File file:ShareReceipts.pending(this)){
                String id=file.getName();
                if(sharedThisSession.contains(id))continue;
                try{
                    JSONObject pending=recoverShare(id);
                    if(pending!=null)emit(pending);
                }catch(Exception failure){
                    emit(ShareReceipts.failure(id,true));
                }
            }
        }catch(Exception failure){android.util.Log.w("Kritado","Pending shares could not be checked.");}
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private String requestWidget(String kind,String entryId,String source,String scope){
        Class<?> provider;
        switch(kind){
            case "task": provider=CaptureWidget.Task.class;break;
            case "journal": provider=CaptureWidget.Journal.class;break;
            case "agenda": provider=AgendaWidget.class;break;
            case "next": provider=AgendaWidget.Next.class;break;
            case "capture": provider=CaptureWidget.Both.class;break;
            case "sticky": provider=StickyNoteWidget.class;break;
            case "tag": provider=TagJournalWidget.class;break;
            default: return "Choose a Kritado widget.";
        }
        android.appwidget.AppWidgetManager manager=android.appwidget.AppWidgetManager.getInstance(this);
        if(manager!=null&&manager.isRequestPinAppWidgetSupported()){
            try{
                PendingIntent callback=provider==StickyNoteWidget.class?StickyNoteWidget.pinCallback(this,entryId,scope):
                    provider==AgendaWidget.class?AgendaWidget.pinCallback(this,source,scope):null;
                if(manager.requestPinAppWidget(new ComponentName(this,provider),null,callback))
                    return "Confirm Add when your launcher asks to pin the widget.";
            }catch(IllegalStateException|SecurityException unavailable){}
        }
        return provider==StickyNoteWidget.class?"Long-press your home screen, choose Widgets, then Kritado → Sticky note and choose your entry.":
            "Long-press your home screen, choose Widgets, then add Kritado.";
    }

    private void send(String raw) {
            if(raw==null || raw.length()>Store.MESSAGE_LIMIT || worker.isShutdown())return;
            final long generation=pdfGeneration;
            final WebMessagePort port=channel;
            worker.execute(() -> {
                int id=0;
                try {
                    JSONObject req=new JSONObject(raw);
                    id=req.getInt("id");
                    if(id<=0)return;
                    JSONObject d=req.getJSONObject("data");
                    Store store=Store.get(MainActivity.this);
                    switch(req.getString("command")) {
                        case "assistantInfo":reply(id,assistant.info(store.getWritableDatabase()));break;
                        case "assistantConfigure":{
                            if(Build.VERSION.SDK_INT<36||!assistant.unlocked())throw new SecurityException();
                            String state=d.getString("state");
                            runOnUiThread(assistant::cancel);
                            AssistantAccess.save(store.getWritableDatabase(),state);
                            assistant.activate(state);
                            reply(id,true);
                            break;
                        }
                        case "assistantReply":{
                            String ticket=d.getString("ticket");
                            JSONObject result=d.getJSONObject("result");
                            runOnUiThread(()->assistant.finish(ticket,result));
                            reply(id,true);
                            break;
                        }
                        case "googleDriveCapability":reply(id,googleGrant.available());break;
                        case "googleDriveAuthorize":{
                            final int ticket=id;runOnUiThread(()->googleGrant.authorize(ticket,d.optBoolean("interactive")));break;
                        }
                        case "googleDriveDisconnect":googleGrant.clear();reply(id,true);break;
                        case "googleDriveRequest":{
                            final int ticket=id;syncNetwork.execute(()->{
                                try{
                                    JSONObject response=GoogleDriveHttp.send(d,googleGrant.token(),syncBlobs);
                                    if(response.getInt("status")==401)googleGrant.clear();
                                    reply(ticket,response);
                                }catch(Exception e){fail(ticket,"Google Drive request failed. Your changes are saved on this device.");}
                            });break;
                        }
                        case "oneDriveRead":reply(id,OneDriveAccount.read(this));break;
                        case "oneDriveSave":OneDriveAccount.save(this,d.getString("value"));reply(id,true);break;
                        case "oneDriveCancel":{
                            final int ticket=id;runOnUiThread(()->{signInHandler.removeCallbacks(cancelSignIn);cancelSignIn.run();reply(ticket,true);});break;
                        }
                        case "oneDriveSignIn":case "microsoftTodoSignIn":{
                            final int ticket=id;boolean todo=req.getString("command").equals("microsoftTodoSignIn");
                            runOnUiThread(()->startSignIn(ticket,d,todo));break;
                        }
                        case "oneDriveHttp":case "microsoftTodoRead":{
                            final int ticket=id;boolean todo=req.getString("command").equals("microsoftTodoRead");graphNetwork.execute(()->{
                                try{reply(ticket,OneDriveHttp.send(d,(getApplicationInfo().flags&ApplicationInfo.FLAG_DEBUGGABLE)!=0,todo,syncBlobs));}
                                catch(Exception error){fail(ticket,OneDriveHttp.failure(error));}
                            });break;
                        }
                        case "syncFileInfo":reply(id,syncBlobs.info(d));break;
                        case "syncFileCheck":syncBlobs.check(d);reply(id,true);break;
                        case "syncBlobPack":reply(id,syncBlobs.pack(d));break;
                        case "syncBlobRead":reply(id,syncBlobs.read(d));break;
                        case "syncBlobDrop":syncBlobs.drop(d.getString("body"));reply(id,true);break;
                        case "syncChunk":reply(id,SyncStore.chunk(store.getWritableDatabase(),d));break;
                        case "syncLinkInfo":reply(id,SyncStore.scalar(store.getReadableDatabase(),"SELECT workspace FROM sync_control"));break;
                        case "syncRead":reply(id,SyncStore.read(store.getWritableDatabase(),d));break;
                        case "syncDisconnect":SyncStore.disconnect(store.getWritableDatabase());reply(id,true);break;
                        case "load": reply(id,store.load());break;
                        case "readDrafts":reply(id,LocalDrafts.read(this));break;
                        case "draftFilePut":DraftFiles.put(this,d.getString("id"),d.getString("content"));reply(id,true);break;
                        case "draftFileRead":reply(id,DraftFiles.read(this,d.getString("id")));break;
                        case "draftFileRemove":DraftFiles.remove(this,d.getString("id"));reply(id,true);break;
                        case "stagePart":AttachmentParts.append(this,d);reply(id,true);break;
                        case "filePart":{
                            byte[] part=AttachmentParts.part(this,d.getString("id"),d.getLong("index"),d.optBoolean("draft"));
                            reply(id,Base64.encodeToString(part,Base64.NO_WRAP));break;
                        }
                        case "writeDrafts":LocalDrafts.write(this,d.getString("drafts"));reply(id,true);break;
                        case "recovery":{
                            final int ticket=id;
                            shareReader.execute(()->{
                                try{reply(ticket,RecoveryPoints.run(this,d,transfers));}
                                catch(Exception failure){fail(ticket,"Could not verify or access this recovery point.");}
                            });
                            break;
                        }
                        case "backupSnapshot":{
                            BackupTransfer t=transfers.create(this,"snapshot");
                            try{
                                boolean metadataOnly=d.optBoolean("metadataOnly");
                                JSONArray inline=store.snapshot(t,metadataOnly);
                                if(metadataOnly&&t.count==0){
                                    transfers.end(t.token);
                                    reply(id,inline);
                                }else{
                                    t.file.seek(0);
                                    reply(id,new JSONObject().put("token",t.token).put("count",t.count));
                                }
                            }
                            catch(Exception error){transfers.end(t.token);throw error;}
                            break;
                        }
                        case "backupRows":reply(id,transfers.get(d.getString("token"),"snapshot").page());break;
                        case "backupBegin":{
                            String purpose=d.getString("purpose");
                            if(!"restore".equals(purpose)&&!"document".equals(purpose))throw new IOException("Invalid backup transfer.");
                            reply(id,transfers.create(this,purpose).token);break;
                        }
                        case "backupAppendRows":{
                            BackupTransfer t=transfers.get(d.getString("token"),"restore");
                            JSONArray rows=d.getJSONArray("rows");
                            if(rows.length()>250)throw new IOException("Too many backup rows in one page.");
                            for(int i=0;i<rows.length();i++)t.add(rows.getJSONObject(i));
                            reply(id,true);break;
                        }
                        case "backupAppendBytes":{
                            String chunk=d.getString("chunk");
                            if(chunk.length()>1024*1024)throw new IOException("Backup page exceeds the limit.");
                            transfers.get(d.getString("token"),"document").append(Base64.decode(chunk,Base64.NO_WRAP));
                            reply(id,true);break;
                        }
                        case "backupReadBytes":reply(id,transfers.get(d.getString("token"),"picked").documentPage());break;
                        case "backupEnd":transfers.end(d.getString("token"));reply(id,true);break;
                        case "appearance":{
                            final int ticket=id;
                            final String color=d.getString("background");
                            if(!color.matches("#[0-9a-fA-F]{6}"))throw new IllegalArgumentException("Invalid theme color.");
                            final int bg=Color.parseColor(color);final boolean dark=d.getBoolean("dark");
                            runOnUiThread(()->{
                                android.view.Window window=getWindow();View decor=window.getDecorView();
                                ((View)web.getParent()).setBackgroundColor(bg);web.setBackgroundColor(bg);
                                window.setStatusBarColor(bg);window.setNavigationBarColor(bg);
                                int flags=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                                int old=decor.getSystemUiVisibility();decor.setSystemUiVisibility(dark?(old&~flags):(old|flags));
                                reply(ticket,true);
                            });break;
                        }
                        case "pdfClose":closePDF(Store.id(d.getString("session")));reply(id,true);break;
                        case "pdfPage":{
                            final int ticket=id;
                            JournalPdfService.Document doc=pdfDocument(d,generation);
                            shareReader.execute(()->{
                                try{
                                    String payload=success(ticket,doc.page(this,store,d)).toString();
                                    runOnUiThread(()->finishPDF(port,ticket,doc,payload));
                                }catch(Exception failure){runOnUiThread(()->finishPDF(port,ticket,doc,null));}
                            });
                            break;
                        }
                        case "imagePreview":{
                            final int ticket=id;
                            shareReader.execute(()->{
                                try{reply(ticket,AttachmentParts.imagePreview(this,d.getString("id"),d.optBoolean("draft"),d.getInt("edge")));}
                                catch(Exception failed){fail(ticket,"Image preview unavailable.");}
                            });
                            break;
                        }
                        case "asset": reply(id,store.asset(d.getString("id"),d.optBoolean("stream")));break;
                        case "missedReminders": reply(id,store.missedReminders(ReminderReceiver.missedCutoff()));break;
                        case "widgetPreview":
                            if((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)==0)throw new IllegalArgumentException("Invalid operation.");
                            Store.WidgetCatalog catalog=store.widgetCatalog();
                            WidgetSource source=catalog.source(d.optString("source"));
                            JSONArray widgetRows=new JSONArray();
                            int previewLimit=Math.max(1,Math.min(256,d.optInt("limit",3)));
                            Store.WidgetSelection preview=new Store.WidgetSelection(source,d.optBoolean("showOverdue",true));
                            store.widgetTasks(new WidgetSource.Minute(java.time.LocalDateTime.now()),java.util.Collections.singleton(preview),catalog,previewLimit);
                            for(WidgetSource.Row task:preview.rows)
                                widgetRows.put(new JSONObject().put("id",task.id).put("completed",task.completed));
                            reply(id,new JSONObject().put("source",source.key).put("rows",widgetRows));break;
                        case "dismissMissed":
                            store.dismissMissed(d.getString("id"),ReminderReceiver.missedCutoff());
                            reply(id,store.missedReminders(ReminderReceiver.missedCutoff()));break;
                        case "attachmentSize": reply(id,store.attachmentSize());break;
                        case "storageUpgrade":reply(id,store.storageUpgrade(Boolean.TRUE.equals(d.opt("apply"))));break;
                        case "retryShared":reply(id,recoverShare(d.getString("id")));break;
                        case "discardSharedReceipt":
                        case "shareHandled":{
                            final String receipt=d.getString("id");final int ticket=id;
                            if(req.getString("command").equals("discardSharedReceipt"))ShareReceipts.discardUnreadable(this,receipt);
                            else ShareReceipts.handled(this,receipt);
                            sharedThisSession.remove(receipt);
                            runOnUiThread(()->{if(receipt.equals(shareReceipt))shareHandled=true;reply(ticket,true);});
                            break;
                        }
                        case "discardShared":
                            IncomingShare.discard(MainActivity.this,d.getString("id"));reply(id,true);break;
                        case "commit":
                            java.util.List<String> staged=IncomingShare.prepareCommit(MainActivity.this,d);
                            BackupTransfer restoreTransfer=d.has("restoreToken")?transfers.get(d.getString("restoreToken"),"restore"):null;
                            if(restoreTransfer!=null){
                                if(restoreTransfer.count!=d.getInt("restoreCount"))throw new IOException("Backup transfer is incomplete.");
                                restoreTransfer.file.seek(0);
                            }
                            Store.Commit committed;
                            if(d.optBoolean("replace"))closePDF(null);
                            // A receiver must finish presenting the previous workspace before this
                            // commit can change a title, privacy setting or delivery history.
                            synchronized(ReminderReceiver.class){
                                committed=store.commit(d,restoreTransfer);
                                if(d.optBoolean("replace")||committed.changed.contains("alarms")||committed.changed.contains("settings"))
                                    ReminderReceiver.refresh(this,d.optBoolean("replace"));
                            }
                            if(!d.optBoolean("replace")&&committed.changed.contains("attachment"))closePDF(null);
                            try{
                                if(d.optBoolean("replace")){
                                    runOnUiThread(assistant::cancel);
                                    assistant.activate(null);
                                }
                                for(String file:staged)try{IncomingShare.discard(MainActivity.this,file);}catch(IOException ignored){}
                            }catch(RuntimeException deferred){android.util.Log.w("Kritado","Workspace saved. Cleanup deferred.");}
                            reply(id,committed.result);
                            try{
                                java.util.Set<String> changed=committed.changed;
                                if(d.optBoolean("replace")||changed.contains("journal")||changed.contains("widgetFont")){
                                    StickyNoteWidget.refreshAll(this);TagJournalWidget.refreshAll(this);
                                }
                                if(d.optBoolean("replace"))AgendaWidget.refreshAll(this);
                                else if(changed.contains("task")||changed.contains("widgetFilters")||changed.contains("widgetFont")||changed.contains("list"))AgendaWidget.requestRefresh(this);
                            }catch(RuntimeException deferred){
                                android.util.Log.w("Kritado","Workspace saved. Widget refresh deferred.");
                                runOnUiThread(()->appEvent("refreshError"));
                            }
                            break;
                        case "showKeyboard":{
                            final int ticket=id;
                            runOnUiThread(()->{
                                android.view.inputmethod.InputMethodManager ime=getSystemService(android.view.inputmethod.InputMethodManager.class);
                                reply(ticket,ime!=null&&ime.showSoftInput(web,android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT));
                            });
                            break;
                        }
                        case "handleBack": {
                            final int ticket=id;
                            final boolean enabled=d.optBoolean("enabled");
                            runOnUiThread(()->{updateBackNavigation(enabled);reply(ticket,true);});
                            break;
                        }
                        case "completionHaptic":{
                            final int ticket=id;
                            runOnUiThread(()->{
                                int effect=Build.VERSION.SDK_INT>=30?android.view.HapticFeedbackConstants.CONFIRM:
                                    android.view.HapticFeedbackConstants.VIRTUAL_KEY;
                                reply(ticket,web.hasWindowFocus()&&web.performHapticFeedback(effect));
                            });
                            break;
                        }
                        case "stickyStyle":reply(id,StickyNoteWidget.style(this,d));break;
                        case "journalWidgetTag":reply(id,Store.tag(store.getReadableDatabase()));break;
                        case "setJournalWidgetTag":
                            store.setWidgetTag(d.getString("tag"));TagJournalWidget.refreshAll(this);reply(id,true);break;
                        case "widget": {
                            final int ticket=id;
                            String kind=d.optString("kind","agenda");
                            String entryId=d.optString("id","");
                            String pinSource=d.optString("source","");
                            String scope=store.widgetScope();
                            if(!pinSource.isEmpty()&&(!"agenda".equals(kind)||!pinSource.startsWith("list/")||
                                store.widgetCatalog().source(pinSource)==WidgetSource.MISSING))
                                throw new IllegalArgumentException("Choose an existing list.");
                            if("sticky".equals(kind)&&!entryId.isEmpty()&&store.stickyNote(entryId)==null)
                                throw new IllegalArgumentException("Choose a saved journal entry first.");
                            runOnUiThread(()->reply(ticket,requestWidget(kind,entryId,pinSource,scope)));
                            break;
                        }
                        case "ready": {
                            if(Build.VERSION.SDK_INT>=36)try{assistant.info(store.getWritableDatabase());}
                            catch(Exception unavailable){android.util.Log.w("Kritado","Assistant access unavailable.");}
                            final int ticket=id;
                            runOnUiThread(() -> {
                                ready=true;reply(ticket,takeLaunch());
                                while(!pendingShares.isEmpty())emit(pendingShares.removeFirst());
                                if(!shareReader.isShutdown())shareReader.execute(()->replayShares(true));
                            });break;
                        }
                        case "notifications": {
                            final int ticket=id;
                            runOnUiThread(() -> notificationStatus(ticket,d.optBoolean("focus")));break;
                        }
                        case "recognizeImage": {
                            final int ticket=id;
                            try{
                                recognition.execute(()->{
                                    try{reply(ticket,ScreenText.recognize(getApplicationContext(),d));}
                                    catch(Exception|LinkageError|OutOfMemoryError failure){
                                        fail(ticket,"Couldn’t read this screenshot. Try a cropped PNG, JPEG or WebP, or paste the text.");
                                    }
                                });
                            }catch(java.util.concurrent.RejectedExecutionException busy){
                                fail(ticket,"Finish reading the current screenshot first.");
                            }
                            break;
                        }
                        case "pick": {
                            final int ticket=id; final String purpose=d.getString("purpose");
                            runOnUiThread(() -> pick(ticket,purpose));break;
                        }
                        case "export": {
                            final int ticket=id;
                            if(d.has("assetId")){
                                boolean readable=d.optBoolean("draft")&&d.getString("name").endsWith(".json");
                                String name=exportName(d.getString("name"),!readable);
                                String asset=Store.id(d.getString("assetId"));
                                runOnUiThread(()->save(ticket,name,out->AttachmentParts.export(this,asset,d.optBoolean("draft"),out),true));
                                break;
                            }
                            boolean fileTransfer=d.has("documentToken");
                            String name=exportName(d.getString("name"),fileTransfer?d.getBoolean("binary"):d.has("base64"));
                            if(fileTransfer){
                                BackupTransfer file=transfers.get(d.getString("documentToken"),"document");
                                runOnUiThread(()->save(ticket,name,file::copyTo,false));break;
                            }
                            byte[] bytes=d.has("base64")?Base64.decode(d.getString("base64"),Base64.DEFAULT):d.getString("text").getBytes(StandardCharsets.UTF_8);
                            if(bytes.length>Store.BACKUP_LIMIT)throw new IOException("The export is larger than the supported file limit.");
                            runOnUiThread(() -> save(ticket,name,out->out.write(bytes),false));break;
                        }
                        case "printChecklist": {
                            final int ticket=id;
                            final boolean journal=d.optBoolean("journal");
                            runOnUiThread(()->printChecklist(ticket,journal));break;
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
                            if(text.length()>250000)throw new IllegalArgumentException("Choose fewer tasks to copy.");
                            runOnUiThread(()->{
                                android.content.ClipData clip=android.content.ClipData.newPlainText("Kritado",text);
                                if(Build.VERSION.SDK_INT>=33){
                                    android.os.PersistableBundle flags=new android.os.PersistableBundle();
                                    flags.putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE,true);
                                    clip.getDescription().setExtras(flags);
                                }
                                getSystemService(android.content.ClipboardManager.class).setPrimaryClip(clip);
                                reply(ticket,"Copied to clipboard");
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
                        case "shareCopy":
                        case "sharePdf":
                        case "shareImage": {
                            final int ticket=id;
                            boolean pdf="sharePdf".equals(req.getString("command"));
                            boolean copy="shareCopy".equals(req.getString("command"));
                            String ext=pdf?"pdf":"png";
                            byte[] bytes;
                            if(copy){
                                String name=d.getString("name");
                                if(!java.util.Arrays.asList("Book.kritadobook","Entry.kritadoentry","List.kritadolist").contains(name))throw new IOException("Unsupported shared file.");
                                ext=name.substring(name.indexOf('.')+1);
                                bytes=d.getString("text").getBytes(StandardCharsets.UTF_8);
                                if(bytes.length>16*1024*1024)throw new IOException("Choose a smaller copy.");
                            }else if(pdf){
                                bytes=ChecklistPdf.render(MainActivity.this,d);
                            }else{
                                // Only the app-rendered checklist PNG goes through this bridge.
                                // Original photos and screenshots use the attachment streams.
                                String png=d.getString("base64");
                                if(png.length()>4*((Store.FILE_LIMIT+2)/3)||!png.startsWith("iVBORw0KGgo"))
                                    throw new IOException("Could not share the checklist image. Try sharing a PDF.");
                                bytes=Base64.decode(png,Base64.NO_WRAP);
                            }
                            final Uri uri=ShareProvider.put(MainActivity.this,bytes,ext);
                            runOnUiThread(() -> {
                                try {
                                    Intent share=new Intent(Intent.ACTION_SEND).setType(getContentResolver().getType(uri)).putExtra(Intent.EXTRA_STREAM,uri)
                                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                    share.setClipData(android.content.ClipData.newRawUri("Kritado",uri));
                                    startActivity(Intent.createChooser(share,copy?"Share a copy":pdf?"Share PDF":"Share tasks"));reply(ticket,null);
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
    private void printChecklist(int id,boolean journal){
        if(checklistJob!=null&&!checklistJob.isCompleted()&&!checklistJob.isCancelled()&&!checklistJob.isFailed()){
            fail(id,"Close or finish the current print job first.");return;
        }
        try{
            android.print.PrintManager print=getSystemService(android.print.PrintManager.class);
            if(print==null){fail(id,"Printing is unavailable on this device.");return;}
            String title=journal?"Kritado journal":"Kritado checklist";
            checklistJob=print.print(title,web.createPrintDocumentAdapter(title),
                new android.print.PrintAttributes.Builder().setColorMode(android.print.PrintAttributes.COLOR_MODE_MONOCHROME).build());
            reply(id,true);
        }catch(RuntimeException error){fail(id,"Could not open the print preview.");}
    }
    private void notificationStatus(int id,boolean focus) {
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            if(notificationTicket!=0){
                notificationReply(id,"pending","Allow notifications when Android asks.");
                return;
            }
            notificationTicket=id;
            notificationFocus=focus;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},7);
            return;
        }
        reportNotificationAccess(id,focus);
    }
    private void reportNotificationAccess(int id,boolean focus){
        NotificationManager nm=getSystemService(NotificationManager.class);
        String channel=focus?"Focus sessions":"Task reminders";
        if(!nm.areNotificationsEnabled())notificationReply(id,"disabled","Allow notifications for Kritado in Android Settings.");
        else if(!ReminderReceiver.notificationsEnabled(nm,focus))notificationReply(id,"disabled","Enable "+channel+" in Android notification settings.");
        else if(Build.VERSION.SDK_INT>=31&&!getSystemService(android.app.AlarmManager.class).canScheduleExactAlarms())
            notificationReply(id,"delayed","Android may delay alerts. Allow Alarms & reminders for Kritado in Settings.");
        else notificationReply(id,"enabled",channel+" notifications are enabled.");
    }
    private void notificationReply(int id,String status,String message){
        try{reply(id,new JSONObject().put("status",status).put("message",message));}
        catch(JSONException error){fail(id,"Could not check notification access.");}
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result){
        super.onRequestPermissionsResult(request,permissions,result);
        if(request==7){
            int ticket=notificationTicket;
            notificationTicket=0;
            if(ticket!=0){
                if(result.length==0)notificationReply(ticket,"pending","Check notification access in Android Settings.");
                else if(result[0]!=PackageManager.PERMISSION_GRANTED)notificationReply(ticket,"disabled","Allow notifications for Kritado in Android Settings.");
                else reportNotificationAccess(ticket,notificationFocus);
            }
            worker.execute(() -> ReminderReceiver.refresh(this));
        }
        if(request==8&&mediaRequest!=null){
            if(result.length>0&&result[0]==PackageManager.PERMISSION_GRANTED&&(HOST+"index.html").equals(web.getUrl()))
                mediaRequest.grant(mediaRequest.getResources());
            else mediaRequest.deny();
            mediaRequest=null;
        }
    }
    private void pick(int id, String purpose){
        boolean backup="backup".equals(purpose), todo="microsoftTodo".equals(purpose), tasks="tasks".equals(purpose)||"calendar".equals(purpose);
        boolean photo="photo".equals(purpose)||"captureImage".equals(purpose);
        if(pendingFile!=null){fail(id,"Finish the open file dialog first.");return;}
        boolean attachment="attachment".equals(purpose)||photo;
        pendingFile=new PendingFile(id,"sharedCopy".equals(purpose)?16*1024*1024:todo?32*1024*1024:backup?Store.BACKUP_LIMIT:tasks?2*1024*1024:Store.FILE_LIMIT,null,attachment);
        if(photo&&Build.VERSION.SDK_INT>=33){
            Intent photos=new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            try{startActivityForResult(photos,21);return;}catch(android.content.ActivityNotFoundException ignored){}
        }
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(photo?"image/*":"*/*");
        if(backup||todo)i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/plain","application/octet-stream"});
        try{startActivityForResult(i,21);}catch(Exception e){pendingFile=null;fail(id,"The file picker is unavailable.");}
    }
    private void save(int id,String name,DocumentWriter writer,boolean attachment){
        if(pendingFile!=null){fail(id,"Finish the open file dialog first.");return;}
        pendingFile=new PendingFile(id,0,writer,attachment);
        Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(name.matches(".*\\.kritado(book|entry|list)")?"application/vnd.kritado.copy":name.endsWith(".json")?"application/json":name.endsWith(".png")?"image/png":name.endsWith(".csv")?"text/csv":name.endsWith(".ics")?"text/calendar":name.endsWith(".txt")?"text/plain":name.endsWith(".md")?"text/markdown":name.endsWith(".html")?"text/html":"application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE,name);
        try{startActivityForResult(i,22);}catch(Exception e){pendingFile=null;fail(id,"The file picker is unavailable.");}
    }
    @Override protected void onActivityResult(int code,int result,Intent i){
        super.onActivityResult(code,result,i);
        if(code==91){googleGrant.result(result,i);return;}
        if((code!=21&&code!=22)||pendingFile==null)return;
        PendingFile p=pendingFile;pendingFile=null;
        if(result!=RESULT_OK||i==null||i.getData()==null){reply(p.id,null);return;}
        Uri uri=i.getData();
        if(!"content".equals(uri.getScheme())){fail(p.id,"Choose a document from the system file picker.");return;}
        (p.attachment||p.limit==Store.BACKUP_LIMIT?shareReader:worker).execute(() -> {
            try {
                if(code==22){
                    try(OutputStream stream=getContentResolver().openOutputStream(uri,"wt")){
                        if(stream==null)throw new IOException();
                        p.writer.write(stream);
                    }
                    reply(p.id,true);
                }else{
                    String name="File",mime=getContentResolver().getType(uri);
                    if(!java.util.Arrays.asList("image/png","image/jpeg","image/webp","application/pdf","audio/webm","text/plain","text/csv","text/markdown").contains(mime))mime="application/octet-stream";
                    long reportedSize=-1;
                    try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                        if(c!=null&&c.moveToFirst()){
                            name=cleanName(c.getString(0));
                            if(!c.isNull(1))reportedSize=c.getLong(1);
                            if(!p.attachment&&p.limit!=Store.BACKUP_LIMIT&&reportedSize>p.limit)throw new FileTooLarge();
                        }
                    }
                    if(p.attachment){
                        try(InputStream in=getContentResolver().openInputStream(uri)){
                            if(in==null)throw new IOException();
                            JSONObject file=AttachmentParts.pick(this,in,reportedSize,java.util.UUID.randomUUID().toString());
                            reply(p.id,file.put("name",name).put("mime",mime));
                        }
                        return;
                    }
                    if(p.limit==Store.BACKUP_LIMIT){
                        try(InputStream source=getContentResolver().openInputStream(uri)){
                            if(source==null)throw new IOException("Could not read the file.");
                            PushbackInputStream in=new PushbackInputStream(source,8);
                            byte[] header=new byte[8];int bytes=AttachmentParts.fill(in,header);in.unread(header,0,bytes);
                            if(java.util.Arrays.equals(header,new byte[]{'K','R','I','T','A','D','O',3})||
                                java.util.Arrays.equals(header,"{\"v\":3,\"".getBytes(StandardCharsets.US_ASCII))){
                                JSONObject staged=AttachmentParts.stage(this,in,java.util.UUID.randomUUID().toString());
                                reply(p.id,staged.put("name",name).put("mime",mime));
                                return;
                            }
                            BackupTransfer file=transfers.create(this,"picked");
                            try{
                                byte[] buf=new byte[65536];int n;
                                while((n=in.read(buf))!=-1){
                                    if(file.file.length()+n>p.limit)throw new FileTooLarge();
                                    file.file.write(buf,0,n);
                                }
                                file.file.seek(0);
                                reply(p.id,new JSONObject().put("name",name).put("mime",mime).put("documentToken",file.token).put("size",file.file.length()));
                            }catch(Exception error){transfers.end(file.token);throw error;}
                        }
                        return;
                    }
                    try(InputStream in=getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
                        if(in==null)throw new IOException();
                        byte[] buf=new byte[32768]; int n;
                        while((n=in.read(buf))!=-1){
                            if(out.size()+n>p.limit)throw new FileTooLarge();
                            out.write(buf,0,n);
                        }
                        reply(p.id,new JSONObject().put("name",name).put("mime",mime).put("content",Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)));
                    }
                }
            } catch(FileTooLarge e){
                fail(p.id,"Choose a file up to "+(p.limit/1024/1024)+" MiB.");
            } catch(Exception e){
                fail(p.id,e.getCause() instanceof android.system.ErrnoException&&((android.system.ErrnoException)e.getCause()).errno==android.system.OsConstants.ENOSPC?
                    "Free up space and try again.":"Could not read or save the selected file.");
            }
        });
    }
    static String cleanName(String name){
        if(name==null)return "File";
        String safe=name.replaceAll("[\\\\/:*?\"<>|\\p{Cc}\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]","_").trim().replaceFirst("[. ]+$","");
        if(safe.matches("(?i)^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\\..*)?$"))safe="_"+safe;
        if(safe.length()<=180)return safe.isEmpty()?"File":safe;
        int dot=safe.lastIndexOf('.');
        int ext=dot<0?0:safe.length()-dot;
        return ext>=1&&ext<=16?safe.substring(0,180-ext)+safe.substring(dot):"File";
    }
    static String exportName(String name,boolean binary){
        String safe=cleanName(name);
        int dot=safe.lastIndexOf('.');
        String ext=dot<0?"":safe.substring(dot+1).toLowerCase(java.util.Locale.ROOT);
        if(ext.matches("txt|md|csv")||ext.matches(binary?"png|jpg|jpeg|webp|pdf|webm|kritado|bin":"ics|json|html|kritadobook|kritadoentry|kritadolist"))return safe;
        return binary?"Attachment.bin":"Export.txt";
    }
    private void postPayload(String payload){
        if(isFinishing()||isDestroyed())return;
        if(channel!=null&&(HOST+"index.html").equals(web.getUrl()))channel.postMessage(new WebMessage(payload));
    }
    private void emit(JSONObject json){
        final String payload=json.toString();
        runOnUiThread(()->postPayload(payload));
    }
    private static JSONObject success(int id,Object value)throws JSONException{
        return new JSONObject().put("id",id).put("ok",true).put("value",value==null?JSONObject.NULL:value);
    }
    void reply(int id,Object value){
        try{emit(success(id,value));}catch(JSONException ignored){}
    }
    void fail(int id,String error){
        try{emit(new JSONObject().put("id",id).put("ok",false).put("error",error==null?"The operation failed.":error));}catch(JSONException ignored){}
    }
    @Override protected void onDestroy(){
        pdfPaused=true;
        closePDF(null);
        signInHandler.removeCallbacks(cancelSignIn);
        if(shareConfirmation!=null)shareConfirmation.dismiss();
        syncNetwork.shutdownNow();
        graphNetwork.shutdownNow();
        shareReader.shutdownNow();
        recognition.shutdownNow();
        if(channel!=null){channel.close();channel=null;}
        if(speech!=null){speech.destroy();speech=null;}
        if(mediaRequest!=null){mediaRequest.deny();mediaRequest=null;}
        if(active.get()==this)active.clear();
        web.destroy();worker.execute(transfers::close);worker.execute(syncBlobs::close);worker.shutdown();super.onDestroy();
    }
    private static final class FileTooLarge extends IOException {}
    private interface DocumentWriter { void write(OutputStream out)throws Exception; }
    private static final class PendingFile{
        final int id,limit;final DocumentWriter writer;final boolean attachment;
        PendingFile(int id,int limit,DocumentWriter writer,boolean attachment){this.id=id;this.limit=limit;this.writer=writer;this.attachment=attachment;}
    }
}
