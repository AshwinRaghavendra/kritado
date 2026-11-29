# Use the isolated --test build. The fixture edits a copy of the icon in that build and restores it.
param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference='Stop'
$exe=(Resolve-Path -LiteralPath $Executable).Path
$testDir=Split-Path -Parent $exe
if((Split-Path -Leaf $testDir) -ne 'Kritado-Windows-test'){throw 'Use the isolated Windows test package.'}
$assembly=[Reflection.Assembly]::LoadFrom($exe)
$open=$assembly.GetType('Kritado.PackagedWeb',$true).GetMethod('Open',[Reflection.BindingFlags]'Static,NonPublic')
function Read-Asset([string]$uri){
    $parameters=[object[]]@($uri,$null)
    $stream=$open.Invoke($null,$parameters)
    if($null -eq $stream){return $false}
    $stream.Dispose()
    return $true
}
if(!(Read-Asset '/index.html') -or !(Read-Asset '/windows-zones.js')){throw 'Expected packaged resources.'}
$sample='sample-'+[guid]::NewGuid().ToString('N')+'.js'
$sampleFile=Join-Path (Join-Path $testDir 'app') $sample
[IO.File]::WriteAllText($sampleFile,'// Additional local QA file.')
try{
    if(Read-Asset ('/'+$sample)){throw 'Unexpected resource admitted.'}
}finally{[IO.File]::Delete($sampleFile)}
$icon=Join-Path $testDir 'app/kritado-mark.svg'
$original=[IO.File]::ReadAllBytes($icon)
try{
    $different=[byte[]]$original.Clone()
    $different[0]=32
    [IO.File]::WriteAllBytes($icon,$different)
    if(Read-Asset '/kritado-mark.svg'){throw 'Modified packaged icon was admitted.'}
}finally{[IO.File]::WriteAllBytes($icon,$original)}
if(!(Read-Asset '/kritado-mark.svg')){throw 'Original packaged icon failed verification.'}
Write-Output 'Packaged assets passed integrity and exact-path checks.'
