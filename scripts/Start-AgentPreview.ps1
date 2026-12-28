# Windows developer preview. Uses the repository's existing runtime and models.
[CmdletBinding()]
param([switch]$Build, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$prefix = Join-Path $root '.cache/agent-preview'
$exe = Join-Path $root 'artifacts/dev-app/FastTalk-AgentPreview.exe'
$oldConfig = $env:TAURI_CONFIG
$oldPrefix = $env:FASTTALK_ADAPTER_PREFIX
$oldCodex = $env:CODEX_PATH
$oldClaude = $env:CLAUDE_CODE_EXECUTABLE
$oldHermes = $env:FASTTALK_HERMES_ACP
Push-Location $root
try {
    if ($Build) {
        npm --prefix app run build
        if ($LASTEXITCODE) { throw 'Frontend build failed' }
        $env:TAURI_CONFIG = '{"identifier":"com.fasttalk.agentpreview"}'
        cargo build --locked -p fasttalk-app --bin fasttalk-app --features custom-protocol
        if ($LASTEXITCODE) { throw 'Desktop build failed' }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $exe) | Out-Null
        Copy-Item -LiteralPath 'target/debug/fasttalk-app.exe' -Destination $exe
        npm install --prefix $prefix --ignore-scripts --omit=optional --no-audit --save-exact '@agentclientprotocol/claude-agent-acp@0.120.1' '@agentclientprotocol/codex-acp@2.18.0'
        if ($LASTEXITCODE) { throw 'Adapter setup failed' }
    }
    if (!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath "$prefix/node_modules")) {
        throw 'Run this script with -Build to prepare the preview.'
    }
    # Match the native transport when probing adapters without bundled CLIs.
    if (!$oldCodex) { $env:CODEX_PATH = (Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
    if (!$oldClaude) { $env:CLAUDE_CODE_EXECUTABLE = (Get-Command claude.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
    $hermes = Join-Path $root '.cache/hermes314/Scripts/hermes-acp.exe'
    if (!$oldHermes -and !(Get-Command hermes.exe,hermes-acp.exe -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $hermes)) {
        $env:FASTTALK_HERMES_ACP = $hermes
    }
    if ($CheckOnly) {
        node app/lab/agent-probe.mjs $prefix
        if ($LASTEXITCODE) { throw 'Adapter handshake failed' }
    } else {
        $env:FASTTALK_ADAPTER_PREFIX = $prefix
        Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList '--secondary'
    }
} finally {
    $env:TAURI_CONFIG = $oldConfig
    $env:FASTTALK_ADAPTER_PREFIX = $oldPrefix
    $env:CODEX_PATH = $oldCodex
    $env:CLAUDE_CODE_EXECUTABLE = $oldClaude
    $env:FASTTALK_HERMES_ACP = $oldHermes
    Pop-Location
}
