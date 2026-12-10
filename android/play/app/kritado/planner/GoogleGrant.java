package app.kritado.planner;

import android.app.Activity;
import android.content.Intent;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

final class GoogleGrant {
    private static final String SCOPE="https://www.googleapis.com/auth/drive.appdata";
    private final MainActivity app;
    private volatile String token="";
    private int pending;
    GoogleGrant(MainActivity app){this.app=app;}
    boolean available(){return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(app)==0;}
    String token(){return token;}
    void clear(){
        String old=token;token="";
        if(!old.isEmpty())Identity.getAuthorizationClient(app).clearToken(ClearTokenRequest.builder().setToken(old).build());
    }
    void authorize(int ticket,boolean interactive){
        if(pending!=0){app.fail(ticket,"Google sign-in is already open.");return;}
        pending=ticket;
        AuthorizationRequest request=AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
        Identity.getAuthorizationClient(app).authorize(request).addOnSuccessListener(result->{
            if(app.isDestroyed())return;
            try{
                if(result.hasResolution()){
                    if(!interactive){fail("Sign in to Google Drive again.");return;}
                    app.startIntentSenderForResult(result.getPendingIntent().getIntentSender(),91,null,0,0,0);
                }else accept(result);
            }catch(Exception e){fail("Could not open Google Drive authorization.");}
        }).addOnFailureListener(e->fail("Google sign-in could not finish. Check your connection and try again."));
    }
    void result(int result,Intent intent){
        if(pending==0)return;
        if(result!=Activity.RESULT_OK||intent==null){fail("Google sign-in was cancelled.");return;}
        try{accept(Identity.getAuthorizationClient(app).getAuthorizationResultFromIntent(intent));}
        catch(Exception e){fail("Could not complete Google sign-in.");}
    }
    private void accept(AuthorizationResult result){
        String value=result.getAccessToken();
        if(value==null||value.isEmpty()||!result.getGrantedScopes().contains(SCOPE)){fail("Grant access to Kritado's Google Drive app data to sync.");return;}
        token=value;int ticket=pending;pending=0;app.reply(ticket,true);
    }
    private void fail(String message){int ticket=pending;pending=0;if(ticket!=0)app.fail(ticket,message);}
}
