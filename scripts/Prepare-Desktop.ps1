#Requires -Version 7.0
[CmdletBinding()]
param([switch]$Install,[switch]$SkipBuild,[System.Collections.Generic.List[string]]$AssetList)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cache = Join-Path $root '.cache'
$destination = Join-Path $env:LOCALAPPDATA 'com.fasttalk.app/.cache'
$program = Join-Path $env:LOCALAPPDATA 'Programs/FastTalk Desktop'

function Get-FastTalkArtifact([string]$Relative, [string]$Url, [string]$Digest) {
    $file = Join-Path $cache $Relative
    if (!(Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $Digest) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $file) | Out-Null
        $partial = "$file.partial"
        curl.exe --fail --silent --show-error --location --retry 3 --output $partial $Url
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $partial).Hash -ne $Digest) {
            throw "Could not verify $Relative"
        }
        Move-Item -LiteralPath $partial -Destination $file -Force
    }
    if ($null -ne $AssetList) { $AssetList.Add($Relative) }
    if ($Install) {
        $copy = Join-Path $destination $Relative
        if (!(Test-Path -LiteralPath $copy) -or (Get-FileHash -LiteralPath $copy).Hash -ne $Digest) {
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copy) | Out-Null
            Copy-Item -LiteralPath $file -Destination $copy
        }
    }
}

$potion = 'https://huggingface.co/minishlab/potion-base-8M/resolve/bf8b056651a2c21b8d2565580b8569da283cab23'
Get-FastTalkArtifact 'potion/model.safetensors' "$potion/model.safetensors" 'f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2'
Get-FastTalkArtifact 'potion/vocab.txt' "$potion/vocab.txt" '1394523a67ddd404a825428018c0582a6998bcfa044ecbcbf1f4d71adb94c61c'
$vision = 'https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/52d6c8ffea26cc873ac5ad116f8631268d7eb503'
Get-FastTalkArtifact 'Qwen3VL-2B-Instruct-Q4_K_M.gguf' "$vision/Qwen3VL-2B-Instruct-Q4_K_M.gguf" '089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae'
Get-FastTalkArtifact 'mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf' "$vision/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf" 'f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82'
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'config/models.manifest.json') | ConvertFrom-Json
foreach ($model in $manifest.models) {
    if ($model.id -notin @('silero-vad','smart-turn','parakeet-ctc','kokoro')) { continue }
    Write-Host "Checking $($model.displayName)"
    foreach ($asset in $model.artifacts) {
        $relative = Join-Path ($model.legacyRoot -replace '^\.cache/', '') $asset.path
        $url = "https://huggingface.co/$($model.repository)/resolve/$($model.revision)/$($asset.remotePath)"
        Get-FastTalkArtifact $relative $url $asset.sha256
    }
}

if (!$Install) { return }
foreach ($worker in @('llm/llama-server.exe','asr/nemo-speech.exe','tts/kokoro-worker.exe')) {
    if (!(Test-Path -LiteralPath (Join-Path $root "runtime/$worker"))) {
        throw "Missing runtime/$worker. Prepare the native FastTalk runtimes first."
    }
}
if (!$SkipBuild) {
    $redist = Join-Path $root 'app/src-tauri/windows/redist/vc_redist.x64.exe'
    if (!(Test-Path -LiteralPath $redist)) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $redist) | Out-Null
        $download = Join-Path $cache 'vc_redist.x64.exe.download'
        Invoke-WebRequest -Uri 'https://aka.ms/vc14/vc_redist.x64.exe' -OutFile $download
        $signature = Get-AuthenticodeSignature -LiteralPath $download
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike '*Microsoft Corporation*') {
            throw 'Invalid Microsoft Visual C++ redistributable signature'
        }
        Move-Item -LiteralPath $download -Destination $redist
    }
    Push-Location $root
    try {
        npm --prefix app ci
        if ($LASTEXITCODE -ne 0) { throw 'Frontend install failed' }
        npm --prefix app run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
        cargo build --release --locked --features custom-protocol -p fasttalk-app --bin fasttalk-app
        if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed' }
    } finally { Pop-Location }
}
$exe = Join-Path $program 'FastTalk.exe'
New-Item -ItemType Directory -Force -Path $program | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'target/release/fasttalk-app.exe') -Destination $exe
Copy-Item -LiteralPath (Join-Path $root 'MODEL-LICENSES.md'),(Join-Path $root 'THIRD-PARTY-NOTICES.md') -Destination $program -Force
Copy-Item -LiteralPath (Join-Path $root 'runtime') -Destination $program -Recurse -Force
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @('Desktop','Programs')) {
    $file = Join-Path ([Environment]::GetFolderPath($folder)) 'FastTalk Desktop.lnk'
    $link = $shell.CreateShortcut($file)
    if ($link.TargetPath -and $link.TargetPath -ne $exe) { throw "Shortcut belongs to another installation: $file" }
    $link.TargetPath = $exe
    $link.WorkingDirectory = $program
    $link.Save()
}
Write-Host "Installed $exe"
