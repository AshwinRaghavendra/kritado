# Run with Windows PowerShell 5.1 and a compiled Windows test app.
param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference='Stop'
$assembly=[Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Executable))
$incoming=$assembly.GetType('Kritado.IncomingShare',$true)
$methods=[Reflection.BindingFlags]'NonPublic,Static'
$exportName=$assembly.GetType('Kritado.Planner',$true).GetMethod('ExportName',$methods)
foreach($case in @(
    @('photo.jpg',$true,'photo.jpg'),@('older-format.data',$true,'Attachment.bin'),
    @('page.html',$false,'page.html'),@('page.html',$true,'Attachment.bin'),
    @(('family'+[char]0x202e+'photo.png'),$true,'family_photo.png')
)){
    if($exportName.Invoke($null,@($case[0],$case[1])) -cne $case[2]){throw 'Unexpected export filename policy.'}
}
$read=$assembly.GetType('Kritado.FileInput',$true).GetMethod('Read',$methods)
$sample=[IO.MemoryStream]::new([byte[]](1,2,3))
try{
    if($read.Invoke($null,@($sample,3)).Length -ne 3){throw 'A file at the allowed limit should be accepted.'}
    $sample.Position=0
    $rejected=$false
    try{$null=$read.Invoke($null,@($sample,2))}
    catch{if($_.Exception.GetBaseException() -is [IO.IOException]){$rejected=$true}else{throw}}
    if(!$rejected){throw 'An oversized file should be rejected.'}
}finally{$sample.Dispose()}
$stage=$incoming.GetMethod('Stage',$methods)
$pending=$incoming.GetMethod('Pending',$methods)
$discard=$incoming.GetMethod('Discard',$methods)
$profile=[string](Join-Path (Get-Location) ('.build/native-share-'+[guid]::NewGuid().ToString('N')))
$null=New-Item -ItemType Directory -Path $profile
$packageType=[Windows.ApplicationModel.DataTransfer.DataPackage,Windows,ContentType=WindowsRuntime]
$check={
    param($package,$field,$expected)
    $null=$stage.Invoke($null,@($profile.psobject.BaseObject,$package.GetView())).GetAwaiter().GetResult()
    $row=@($pending.Invoke($null,@($profile.psobject.BaseObject)))[0]
    if ($row[$field] -cne $expected) { throw "Unexpected shared $field" }
    $id=$row['id']
    $receipt=Join-Path $profile "incoming-shares/$id.share"
    if ((Get-Content $receipt -Raw).Contains($expected)){throw 'Receipt contains readable share text.'}
    $discard.Invoke($null,@($profile.psobject.BaseObject,$id.psobject.BaseObject))
    if (Test-Path $receipt) { throw 'Receipt was retained after acknowledgement.' }
}
$plain=$packageType::new()
$plain.Properties.Title='Native share example'
$plain.SetText("First line`nSecond line")
& $check $plain 'text' "First line`nSecond line"
$link=$packageType::new()
$link.SetWebLink([uri]'https://example.org/kritado')
& $check $link 'text' 'https://example.org/kritado'
$markup=$packageType::new()
$htmlType=[Windows.ApplicationModel.DataTransfer.HtmlFormatHelper,Windows,ContentType=WindowsRuntime]
$markup.SetHtmlFormat($htmlType::CreateHtmlFormat('<p>Embedded HTML</p>'))
& $check $markup 'mime' 'text/html'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$path=Join-Path $profile 'Test document.pdf'
$bytes=[Text.Encoding]::ASCII.GetBytes("%PDF-1.4`nReceipt test")
[IO.File]::WriteAllBytes($path,$bytes)
$fileType=[Windows.Storage.StorageFile,Windows,ContentType=WindowsRuntime]
$operation=$fileType::GetFileFromPathAsync([IO.Path]::GetFullPath($path))
$file=$asTask.MakeGenericMethod($fileType).Invoke($null,@($operation)).GetAwaiter().GetResult()
$files=$packageType::new()
$items=[Array]::CreateInstance([Windows.Storage.IStorageItem,Windows,ContentType=WindowsRuntime],1)
$items.SetValue($file,0)
$files.SetStorageItems($items,$true)
$null=$stage.Invoke($null,@($profile.psobject.BaseObject,$files.GetView())).GetAwaiter().GetResult()
$row=@($pending.Invoke($null,@($profile.psobject.BaseObject)))[0]
if ($row['file']['mime'] -ne 'application/pdf' -or $row.ContainsKey('content')){throw 'Expected staged PDF metadata.'}
$content=$incoming.GetMethod('Content',$methods).Invoke($null,@($profile.psobject.BaseObject,$row['id'].psobject.BaseObject))
if ($content -ne [Convert]::ToBase64String($bytes)){throw 'The staged PDF changed during transfer.'}
$discard.Invoke($null,@($profile.psobject.BaseObject,$row['id'].psobject.BaseObject))
Write-Output 'Windows DataPackage text, WebLink, HTML and storage items reached protected receipts and were acknowledged.'
