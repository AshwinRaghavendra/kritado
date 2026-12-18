package app.kritado.planner;

import android.app.appfunctions.AppFunctionException;
import android.app.appfunctions.AppFunctionService;
import android.app.appfunctions.ExecuteAppFunctionRequest;
import android.app.appfunctions.ExecuteAppFunctionResponse;
import android.app.appsearch.GenericDocument;
import android.content.pm.SigningInfo;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.OutcomeReceiver;
import org.json.JSONException;
import org.json.JSONObject;

/** API 36 only. The system enforces BIND_APP_FUNCTION_SERVICE. The caller's
 * display name and any identity fields it supplies convey no permissions. */
@android.annotation.TargetApi(36)
public final class AssistantFunctions extends AppFunctionService {
    @Override public void onExecuteFunction(ExecuteAppFunctionRequest input,String caller,SigningInfo signer,
            CancellationSignal signal,OutcomeReceiver<ExecuteAppFunctionResponse,AppFunctionException> output){
        Handler main=new Handler(Looper.getMainLooper());
        main.post(()->{
            try{
                if(signal.isCanceled())throw new SecurityException();
                String tool=input.getFunctionIdentifier();
                if(!tool.matches("[a-z_]{1,64}"))throw new IllegalArgumentException();
                GenericDocument params=input.getParameters();
                JSONObject args=new JSONObject();
                if(params.getPropertyNames().size()>16)throw new IllegalArgumentException();
                for(String name:params.getPropertyNames()){
                    Object value=params.getProperty(name);
                    if(value instanceof String[]&&((String[])value).length==1)args.put(name,((String[])value)[0]);
                    else if(value instanceof long[]&&((long[])value).length==1)args.put(name,((long[])value)[0]);
                    else throw new IllegalArgumentException();
                }
                JSONObject request=new JSONObject().put("tool",tool).put("args",args);
                Runnable cancel=MainActivity.assistantRequest(request,result->{
                    if(signal.isCanceled()){
                        output.onError(new AppFunctionException(AppFunctionException.ERROR_CANCELLED,"Cancelled."));
                    }else if(result==null){
                        output.onError(denied());
                    }else{
                        GenericDocument response=new GenericDocument.Builder<>("",tool,"KritadoResult")
                            .setPropertyString(ExecuteAppFunctionResponse.PROPERTY_RETURN_VALUE,result.toString()).build();
                        output.onResult(new ExecuteAppFunctionResponse(response));
                    }
                });
                signal.setOnCancelListener(()->main.post(cancel));
            }catch(SecurityException unavailable){output.onError(denied());}
            catch(IllegalArgumentException|JSONException invalid){
                output.onError(new AppFunctionException(AppFunctionException.ERROR_INVALID_ARGUMENT,"Invalid input."));
            }
        });
    }

    private static AppFunctionException denied(){
        return new AppFunctionException(AppFunctionException.ERROR_DENIED,"Open and unlock Kritado with assistant access enabled.");
    }
}
