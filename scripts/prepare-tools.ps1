#Requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$AppDir)
$ErrorActionPreference = 'Stop'
$tools = Join-Path (Resolve-Path $AppDir).Path 'src-tauri/tools'
$seven = (Get-Command 7z.exe -ErrorAction SilentlyContinue).Source
if (-not $seven) { $seven = Join-Path $env:ProgramFiles '7-Zip/7z.exe' }
if (-not (Test-Path -LiteralPath $seven)) { throw '7-Zip is required.' }
$work = Join-Path ([IO.Path]::GetTempPath()) ("ytm-tools-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    # Extract only the matching stock runtimes. The installer is never launched.
    $setup = Join-Path $work 'upstream.exe'
    $url = 'https://github.com/zuucha-gg/ytm-desk-next/releases/download/v1.1.6/YTM-Desk-Next_1.1.6_x64-setup.exe'
    $sha = '84e49df39795b1e65cdd387c75f4c49b5a39cf9ee542bf8031abe49c2e8388f9'
    Invoke-WebRequest -Uri $url -OutFile $setup -UseBasicParsing
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash -ne $sha) {
        throw 'YTM Desk Next v1.1.6 setup checksum mismatch.'
    }
    & $seven x -y "-o$work" $setup 'tools/*' -bso0
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the desktop runtime tools.' }
    $source = Join-Path $work 'tools'
    foreach ($file in @('yt-dlp.exe','qjs.exe','_internal/base_library.zip','_internal/yt_dlp_ejs/yt/solver/core.min.js')) {
        if (!(Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) { throw "Missing runtime file $file" }
    }
    New-Item -ItemType Directory -Force -Path $tools | Out-Null
    foreach ($file in @('yt-dlp.exe','qjs.exe','yt-dlp-licenses.txt','quickjs-license.txt','_internal')) {
        Copy-Item -LiteralPath (Join-Path $source $file) -Destination $tools -Recurse -Force
    }
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
