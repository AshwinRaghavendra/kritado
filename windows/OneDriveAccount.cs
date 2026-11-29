using System;
using System.IO;
using System.Linq;

using System.Threading;
using System.Threading.Tasks;
using Microsoft.Identity.Client;
using Microsoft.Identity.Client.Broker;

namespace Kritado {
    internal sealed class OneDriveAccount {
        private const string ClientId="42fdad43-6ebc-411d-8b78-e119f6703c53";
        private static readonly string[] Scopes={"https://graph.microsoft.com/Files.ReadWrite.AppFolder"};
        private readonly string settingsPath,cachePath;
        private IPublicClientApplication client;

        internal OneDriveAccount(string profile){
            settingsPath=Path.Combine(profile,"onedrive-account.bin");
            cachePath=Path.Combine(profile,"onedrive-msal.bin");
        }
        private static string ReadProtected(string path){
            return File.Exists(path)?LocalProtection.Decrypt(File.ReadAllText(path)):null;
        }
        private static void SaveProtected(string path,string value){
            string temp=path+".new";
            if(String.IsNullOrEmpty(value)){File.Delete(temp);File.Delete(path);return;}
            File.WriteAllText(temp,LocalProtection.Encrypt(value));
            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
        }
        internal string Read(){return ReadProtected(settingsPath);}
        internal void Save(string value){
            if(value.Length>65536)throw new ArgumentException("Invalid OneDrive connection.");
            if(value.Length==0){client=null;SaveProtected(cachePath,null);}
            SaveProtected(settingsPath,value);
        }
        private IPublicClientApplication Broker(bool persist=true){
            if(persist&&client!=null)return client;
            var builder=PublicClientApplicationBuilder.Create(ClientId)
                .WithAuthority(AadAuthorityAudience.PersonalMicrosoftAccount)
                .WithRedirectUri("ms-appx-web://microsoft.aad.brokerplugin/"+ClientId)
                .WithBroker(new BrokerOptions(BrokerOptions.OperatingSystems.Windows));
            if(!builder.IsBrokerAvailable())throw new IOException("The Windows account picker is unavailable. Check Windows account settings and try again.");
            var app=builder.Build();
            if(!persist)return app;
            app.UserTokenCache.SetBeforeAccess(args=>{
                var stored=ReadProtected(cachePath);
                if(stored!=null)args.TokenCache.DeserializeMsalV3(Convert.FromBase64String(stored));
            });
            app.UserTokenCache.SetAfterAccess(args=>{
                if(args.HasStateChanged)SaveProtected(cachePath,Convert.ToBase64String(args.TokenCache.SerializeMsalV3()));
            });
            client=app;return app;
        }
#if TESTING
        // Re-running an isolated live test can reuse the single account that already granted consent.
        internal async Task<object> ResumeTestAccount(IntPtr window){
            var accounts=(await Broker().GetAccountsAsync()).Take(2).ToArray();
            return accounts.Length==1?await Acquire(window,false,accounts[0].HomeAccountId.Identifier,false):null;
        }
#endif
        internal async Task<object> Acquire(IntPtr window,bool interactive,string accountId,bool forceRefresh,bool todoImport=false){
            try{
                var app=Broker(!todoImport);
                AuthenticationResult result;
                if(interactive){
                    using(var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(20))){
                        var scopes=todoImport?new[]{"https://graph.microsoft.com/Tasks.Read"}:Scopes;
                        result=await app.AcquireTokenInteractive(scopes).WithParentActivityOrWindow(window)
                            .WithPrompt(Prompt.SelectAccount).ExecuteAsync(timeout.Token);
                    }
                }else{
                    var account=await app.GetAccountAsync(accountId);
                    if(account==null)throw new IOException("Choose Sign in again to reconnect your Microsoft account.");
                    result=await app.AcquireTokenSilent(Scopes,account).WithForceRefresh(forceRefresh).ExecuteAsync();
                }
                if(!interactive&&result.Account.HomeAccountId.Identifier!=accountId)
                    throw new IOException("Choose the Microsoft account connected to this workspace.");
                return new {access_token=result.AccessToken,expires_in=(long)(result.ExpiresOn-DateTimeOffset.UtcNow).TotalSeconds,
                    brokerAccount=result.Account.HomeAccountId.Identifier};
            }catch(OperationCanceledException){throw new IOException("Microsoft sign-in timed out or was cancelled. Try again.");}
            catch(MsalUiRequiredException){throw new IOException("Choose Sign in again to reconnect your Microsoft account.");}
            catch(MsalException e){throw new IOException("Windows sign-in did not complete ("+e.ErrorCode+").");}
        }
    }
}
