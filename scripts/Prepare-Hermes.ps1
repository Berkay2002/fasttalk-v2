#Requires -Version 7.0
# Optional, repo-local ACP runtime for the developer preview and the isolated integration lab.
[CmdletBinding()]
param([ValidatePattern('^[0-9a-f]{40}$')][string]$Revision = 'f1e2b102fa7e955008cf4bf2fa33eccaf80a692e')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$repo = Join-Path $root '.cache/reference-hermes-agent'
$environment = Join-Path $root '.cache/hermes314'
$python = Join-Path $root '.cache/hermes-python'
$oldHome = $env:HERMES_HOME
$oldEnvironment = $env:UV_PROJECT_ENVIRONMENT
$oldPython = $env:UV_PYTHON_INSTALL_DIR
try {
    if (!(Test-Path -LiteralPath $repo)) {
        git clone --depth 1 https://github.com/NousResearch/hermes-agent.git $repo
        if ($LASTEXITCODE) { throw 'Hermes clone failed' }
    }
    if (!(Test-Path -LiteralPath "$repo/uv.lock")) { throw "Expected a full Hermes checkout in $repo" }
    # Keep upstream edits and auto-updates out of the running preview. Hermes requires
    # a source tree for editable installs. Export the selected revision without .git.
    $source = Join-Path $root ".cache/hermes-src/$Revision"
    if (!(Test-Path -LiteralPath "$source/.fasttalk-ready")) {
        git -C $repo cat-file -e "$Revision^{commit}" 2>$null
        if ($LASTEXITCODE) {
            git -C $repo fetch --no-tags --depth=1 origin $Revision
            if ($LASTEXITCODE) { throw 'Could not fetch the requested Hermes revision' }
        }
        $zip = Join-Path $root ".cache/hermes-$Revision.zip"
        git -C $repo archive --format=zip --output=$zip $Revision
        if ($LASTEXITCODE) { throw 'Hermes source export failed' }
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $source, $true)
        [IO.File]::WriteAllText("$source/.fasttalk-ready", $Revision)
        Remove-Item -LiteralPath $zip
    }
    Write-Output "Preparing Hermes $Revision"
    $env:HERMES_HOME = Join-Path $root '.cache/hermes-build-check'
    $env:UV_PROJECT_ENVIRONMENT = $environment
    $env:UV_PYTHON_INSTALL_DIR = $python
    uv sync --project $source --frozen --extra acp --no-dev --python 3.14
    if ($LASTEXITCODE) { throw 'Hermes setup failed' }
    & "$environment/Scripts/hermes-acp.exe" --check
    if ($LASTEXITCODE) { throw 'Hermes ACP check failed' }
} finally {
    $env:HERMES_HOME = $oldHome
    $env:UV_PROJECT_ENVIRONMENT = $oldEnvironment
    $env:UV_PYTHON_INSTALL_DIR = $oldPython
}
