package app.kritado.planner;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

public final class SignInReturnActivity extends Activity {
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        Uri uri=getIntent().getData();
        if(Intent.ACTION_VIEW.equals(getIntent().getAction())&&OneDriveAccount.isCallback(uri)){
            startActivity(new Intent(this,MainActivity.class).setAction(Intent.ACTION_VIEW).setData(uri)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }
}
