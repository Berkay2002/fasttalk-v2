#Requires -Version 7.0
# Build the unsigned, local Windows kit from an already compiled desktop release.
[CmdletBinding()]
param([string]$MakeNsis = "$env:LOCALAPPDATA\tauri\NSIS\makensis.exe")
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$assets = [System.Collections.Generic.List[string]]::new()
& "$PSScriptRoot\Prepare-Desktop.ps1" -AssetList $assets
if ($assets.Count -lt 6) { throw 'No desktop model inventory' }
$dir = Join-Path $root 'artifacts/release/FastTalk-Desktop'
$stage = Join-Path $root '.cache/kit-build'
New-Item -ItemType Directory -Force -Path $dir,$stage | Out-Null
$payload = Join-Path $dir 'FastTalk.payload'
$zip = [IO.Compression.ZipArchive]::new([IO.File]::Create("$payload.partial"),[IO.Compression.ZipArchiveMode]::Create)
$program = [ordered]@{
  'FastTalk.exe' = "$root\target\release\fasttalk-app.exe"
  'prerequisites/vc_redist.x64.exe' = "$root\app\src-tauri\windows\redist\vc_redist.x64.exe"
  'MODEL-LICENSES.md' = "$root\MODEL-LICENSES.md"
  'THIRD-PARTY-NOTICES.md' = "$root\THIRD-PARTY-NOTICES.md"
}
foreach ($worker in @('llm/llama-server.exe','asr/nemo-speech.exe','tts/kokoro-worker.exe')) {
    if (!(Test-Path -LiteralPath "$root/runtime/$worker")) { throw "Missing $worker" }
}
Get-ChildItem -LiteralPath "$root/runtime" -Recurse -File | Where-Object Extension -In '.exe','.dll' | ForEach-Object {
    $relative = [IO.Path]::GetRelativePath($root,$_.FullName).Replace('\','/')
    $program[$relative] = $_.FullName
}
function Add-KitAsset([string]$Source,[string]$Entry) {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$Source,$Entry,[IO.Compression.CompressionLevel]::NoCompression) | Out-Null
}
try {
    foreach ($item in $program.GetEnumerator()) { Add-KitAsset $item.Value "program/$($item.Key)" }
    foreach ($asset in $assets) { Add-KitAsset "$root/.cache/$asset" ("models/"+$asset.Replace('\','/')) }
} finally { $zip.Dispose() }
Move-Item -LiteralPath "$payload.partial" -Destination $payload -Force
(Get-FileHash -LiteralPath $payload).Hash | Set-Content -LiteralPath "$stage/digest.txt" -Encoding ascii
$remove = foreach ($key in $program.Keys) { 'Delete "$INSTDIR\' + $key.Replace('/','\') + '"' }
$folders = $program.Keys | ForEach-Object { Split-Path -Parent $_ } | Where-Object { $_ } | Sort-Object -Descending -Unique
$remove += foreach ($folder in $folders) { 'RMDir "$INSTDIR\' + $folder.Replace('/','\') + '"' }
$remove += 'RMDir "$INSTDIR\runtime"'
$remove | Set-Content -LiteralPath "$stage/installed-files.nsh" -Encoding utf8
Copy-Item -LiteralPath "$root/app/src-tauri/windows/hooks.nsh","$PSScriptRoot/desktop-installer/Desktop.nsi","$PSScriptRoot/desktop-installer/Payload.cs" -Destination $stage -Force
Push-Location $stage
try {
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /out:VerifyPayload.exe '/resource:digest.txt,digest' /r:System.IO.Compression.dll Payload.cs
    if ($LASTEXITCODE) { throw 'Could not compile installer verifier' }
    & ./VerifyPayload.exe $payload
    if ($LASTEXITCODE) { throw 'Invalid payload' }
    & $MakeNsis /V2 Desktop.nsi
    if ($LASTEXITCODE) { throw 'NSIS compilation failed' }
    Copy-Item -LiteralPath FastTalk-Setup.exe -Destination $dir -Force
    Get-ChildItem -LiteralPath $dir | Select-Object Name,Length
} finally { Pop-Location }
