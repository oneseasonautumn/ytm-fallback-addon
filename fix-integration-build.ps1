$ErrorActionPreference = "Stop"

# The workflow checks out the add-on into "addon-patch" and the app into
# the sibling directory "ytm-desk-next". This script is stored in addon-patch.
$workspace = Split-Path -Parent $PSScriptRoot
$root = Join-Path $workspace "ytm-desk-next"
$src = Join-Path $root "src-tauri\src"

if (-not (Test-Path $src)) {
    throw "Application source folder not found: $src. Check that the app checkout path is 'ytm-desk-next'."
}

function Read-Source([string]$Path) {
    # Normalize line endings so exact patches work on Windows Git checkouts too.
    return ([System.IO.File]::ReadAllText($Path) -replace "`r`n", "`n" -replace "`r", "`n")
}

function Write-Source([string]$Path, [string]$Content) {
    [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

function Replace-Exact([string]$Path, [string]$Old, [string]$New, [string]$Label) {
    $content = Read-Source $Path
    if ($content.Contains($New)) {
        Write-Host "Already fixed: $Label"
        return
    }
    if (-not $content.Contains($Old)) {
        throw "Could not find expected source text for '$Label' in $Path. No patch applied to this file."
    }
    $content = $content.Replace($Old, $New)
    Write-Source $Path $content
    Write-Host "Fixed: $Label"
}

$lib = Join-Path $src "lib.rs"
$libText = Read-Source $lib

if ($libText -notmatch '(?m)^mod secret_store;\s*$') {
    $anchor = "mod scrobble;`n"
    if (-not $libText.Contains($anchor)) { throw "Cannot locate 'mod scrobble;' in $lib" }
    $libText = $libText.Replace($anchor, $anchor + "mod secret_store;`n")
    Write-Host "Registered secret_store module"
} else {
    Write-Host "Already registered: secret_store"
}

if ($libText -notmatch 'fn hide_console_window\s*\(') {
    $anchor = "use tauri::State;`n"
    $helper = @'
use tauri::State;

#[inline]
pub(crate) fn hide_console_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}
'@
    if (-not $libText.Contains($anchor)) { throw "Cannot locate 'use tauri::State;' in $lib" }
    $libText = $libText.Replace($anchor, $helper + "`n")
    Write-Host "Restored hide_console_window helper"
} else {
    Write-Host "Already present: hide_console_window"
}
Write-Source $lib $libText

Replace-Exact `
    (Join-Path $src "native_audio.rs") `
    "            for line in BufReader::new(output).lines() {`n                let Ok(line) = line else { break };" `
    "            for line in BufReader::new(output).lines() {`n                let line: std::io::Result<String> = line;`n                let Ok(line) = line else { break };" `
    "native_audio line reader type"

Replace-Exact `
    (Join-Path $src "phone.rs") `
    "        for line in BufReader::new(stdout).lines().map_while(Result::ok) {" `
    "        for line in BufReader::new(stdout).lines().map_while(|line: std::io::Result<String>| line.ok()) {" `
    "phone line reader type"

Replace-Exact `
    (Join-Path $src "scrobble.rs") `
    '.and_then(|password| serde_json::from_str(&password).ok());' `
    '.and_then(|password: String| serde_json::from_str::<Account>(&password).ok());' `
    "scrobble account deserialization type"

if (-not (Test-Path (Join-Path $src "secret_store.rs"))) {
    throw "The original app checkout is missing src-tauri/src/secret_store.rs; refusing to build an incomplete crate."
}

Write-Host "Rust integration fixes applied. Proceeding to Cargo/Tauri build."
