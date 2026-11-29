# Offline checks against the compiled Windows app and the Android transport source.
param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$assembly=[Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Executable))
$transport=$assembly.GetType('Kritado.OneDriveHttp',$true)
$flags=[Reflection.BindingFlags]'Static,NonPublic'
$urlPolicy=$transport.GetMethod('DownloadAllowed',$flags)
$refreshPolicy=$transport.GetMethod('RefreshFormAllowed',$flags)
$client='42fdad43-6ebc-411d-8b78-e119f6703c53'
$scope='https%3A%2F%2Fgraph.microsoft.com%2FFiles.ReadWrite.AppFolder+offline_access'
$refresh="client_id=$client&scope=$scope&grant_type=refresh_token&refresh_token=fixture"
$code="client_id=$client&scope=$scope&grant_type=authorization_code&code=fixture&redirect_uri=msal${client}%3A%2F%2Fauth&code_verifier="+('A'*43)
$checks=@(
    @('url','https://example.files.1drv.com/fixture',$true,$true),
    @('url','https://my.microsoftpersonalcontent.com/fixture',$true,$true),
    @('url','https://storage.live.com/fixture',$true,$true),
    @('url','http://example.files.1drv.com/fixture',$false,$false),
    @('url','https://unrelated.example/fixture',$false,$false),
    @('form',$refresh,$true,$true),
    @('form',$code,$false,$true),
    @('form',$code.Replace($scope,'https%3A%2F%2Fgraph.microsoft.com%2FTasks.Read'),$false,$true),
    @('form',$refresh.Replace($scope,'https%3A%2F%2Fgraph.microsoft.com%2FTasks.Read'),$false,$false),
    @('form',$refresh.Replace($client,'another-client'),$false,$false),
    @('form',($refresh+'&scope=other'),$false,$false),
    @('form',$code.Replace('A'*43,'short'),$false,$false)
)
foreach($check in $checks){
    if($check[0] -eq 'url'){$allowed=$urlPolicy.Invoke($null,@([uri]$check[1]))}
    else{$allowed=$refreshPolicy.Invoke($null,@($check[1]))}
    if($allowed -ne $check[2]){throw "Unexpected Windows $($check[0]) policy result."}
}
$sdk=Join-Path $env:ANDROID_HOME 'platforms/android-36/android.jar'
$java=Join-Path $env:JAVA_HOME 'bin/java.exe'
$javac=Join-Path $env:JAVA_HOME 'bin/javac.exe'
$source=Join-Path $root 'android/src/app/kritado/planner'
$build=(Resolve-Path (Join-Path $root '.build')).Path
$scratch=[string](Join-Path $build ('transport-'+[guid]::NewGuid().ToString('N')))
$null=New-Item -ItemType Directory -Path $scratch
try{
    $accountType=$assembly.GetType('Kritado.OneDriveAccount',$true)
    $constructor=$accountType.GetConstructor([Reflection.BindingFlags]'Instance,NonPublic',$null,[type[]]@([string]),$null)
    $account=$constructor.Invoke(@($scratch))
    $cacheFiles=@('onedrive-msal.bin','onedrive-msal.bin.new','onedrive-account.bin','onedrive-account.bin.new')
    foreach($name in $cacheFiles){[IO.File]::WriteAllText((Join-Path $scratch $name),'synthetic interrupted write')}
    $null=$accountType.GetMethod('Save',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($account,@(''))
    foreach($name in $cacheFiles){if(Test-Path -LiteralPath (Join-Path $scratch $name)){throw 'Disconnect left a cache file behind.'}}
    Add-Type -AssemblyName System.Web.Extensions
    $json=New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $storeType=$assembly.GetType('Kritado.Store',$true)
    $methods=[Reflection.BindingFlags]'Instance,NonPublic'
    $constructor=$storeType.GetConstructor($methods,$null,[type[]]@([string]),$null)
    $db=$constructor.Invoke(@([string](Join-Path $scratch 'fixture.sqlite3')))
    try{
        $read=$storeType.GetMethod('SyncRead',$methods)
        $commit=$storeType.GetMethod('Commit',$methods)
        $load=$storeType.GetMethod('Load',$methods)
        $argsRead=$json.DeserializeObject('{"workspace":"fixture","keys":[],"names":[]}')
        $state=$read.Invoke($db,@($argsRead))
        $txn=@{workspace='fixture';rev=$state.rev;clock=1;pending='';seen='';shadows=@()}
        $update=@{upsert=@(@{kind='task';value=@{id='local';title='Original note'}});drop=@();syncTxn=$txn}
        $null=$commit.Invoke($db,@($json.DeserializeObject(($update | ConvertTo-Json -Depth 8 -Compress))))
        $state=$read.Invoke($db,@($argsRead))
        $txn.rev=$state.rev
        $txn.shadows=@(@{key='other/local';shadow='{}'})
        $update.upsert[0].value.title='Uncommitted edit'
        $rejected=$false
        try{$null=$commit.Invoke($db,@($json.DeserializeObject(($update | ConvertTo-Json -Depth 8 -Compress))))}
        catch [System.Management.Automation.MethodInvocationException]{$rejected=$true}
        $after=$read.Invoke($db,@($argsRead))
        $rows=$load.Invoke($db,@($false))
        if(!$rejected -or $after.rev -ne $state.rev -or $rows[0].value['title'] -ne 'Original note'){
            throw 'Invalid sync metadata must roll back its record change and revision.'
        }
    }finally{$db.Dispose()}
    $fixture=Join-Path $scratch 'TransportChecks.java'
    [IO.File]::WriteAllText($fixture,@'
package app.kritado.planner;
import java.io.*;
import java.net.URL;
public final class TransportChecks {
    public static void main(String[] args) throws Exception {
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
        int index = 0;
        for (String line; (line = reader.readLine()) != null;) {
            index++;
            String[] fields = line.split("\t",3);
            boolean allowed = fields[0].equals("url") ? OneDriveHttp.downloadAllowed(new URL(fields[1])) : OneDriveHttp.tokenFormAllowed(fields[1]);
            if (allowed != Boolean.parseBoolean(fields[2])) throw new AssertionError("Unexpected Android " + fields[0] + " policy result in case " + index + ".");
        }
    }
}
'@)
    & $javac -cp $sdk -d $scratch (Join-Path $source 'OneDriveAccount.java') (Join-Path $source 'OneDriveHttp.java') $fixture
    if($LASTEXITCODE){throw 'Could not compile the Android transport checks.'}
    $checks | ForEach-Object { @($_[0],$_[1],$_[3]) -join "`t" } | & $java -cp "$scratch;$sdk" app.kritado.planner.TransportChecks
    if($LASTEXITCODE){throw 'Android transport checks failed.'}
    Write-Output "Passed $($checks.Count) token and download-destination checks per platform, Windows disconnect cleanup, and SQLite sync rollback without network access."
}finally{
    $target=(Resolve-Path -LiteralPath $scratch).Path
    if([IO.Path]::GetDirectoryName($target) -eq $build -and [IO.Path]::GetFileName($target) -match '^transport-[a-f0-9]{32}$'){
        Remove-Item -LiteralPath $target -Recurse -Force
    }
}
