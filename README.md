# Smart Fallback 1.1.0 for YTM Desk Next 1.1.6

This is a source update for [ytm-fallback-addon](https://github.com/oneseasonautumn/ytm-fallback-addon/tree/fd10997d435859c7295aaac7095130ce48525b1a). It ports the working changes in [oneseasonautumn's desktop fork](https://github.com/oneseasonautumn/ytm-desk-next/tree/0e1f6abd58f2d5851314abe54472045f16928657) relative to [Zuucha v1.1.6](https://github.com/zuucha-gg/ytm-desk-next/tree/bef6d55cfe3f7dc17aee31a3746e505464a613af). The desktop version stays at 1.1.6. Smart Fallback has its own version, 1.1.0.

## Run the Windows package

1. Quit any running copy of YTM Desk Next, including the tray icon. The desktop app permits only one running instance.
2. Extract the entire Windows x64 ZIP to a new folder. Keep the executable, WebView2Loader.dll and resource directories together. Launch ytm-desk-next.exe on Windows 10 or 11 with Microsoft Edge WebView2 Runtime installed.
3. Check Settings → Add-ons → YouTube Smart Fallback. A Disable button means it is enabled. Enable it if necessary and fully restart the app after changing the setting.
4. The same application data directory is shared with the original client. Back up your app data first if you want to preserve a separate copy. Upgrading through the stock updater may replace this custom build.

The host installs the bundled script on first use. Recognized unmodified 1.0.0 scripts are upgraded with their enabled state preserved. Custom scripts and explicit removals are respected. To replace an older customized script, back it up, select Install from folder and choose the extracted `addons/ytm-smart-fallback` folder. A stock Zuucha installation has no add-on loader. It needs the integrated executable.

## Features and limits

| Area | Behavior |
| --- | --- |
| Start and queue | Individual tracks, collections, automatic advances and resumed online tracks use the original source first. A failed source gets a recovery request tied to that selection. |
| Stream interruptions | A native stream failure can trigger recovery at the prior position. Pausing or seeking during the search updates the pending playback. Superseded requests cannot change the active queue slot. |
| Matching | The add-on searches for the track and artist with “lyrics”, “歌詞” and no suffix. It considers up to 12 results per query and tries at most 12 newly ranked candidates per request. Artist and lyric matches score higher. Very short or long videos score lower. Known non-public, adult-only, live, cover, karaoke and edited uploads are filtered. Missing availability metadata still requires a successful normal playback attempt. |
| Identity | Audio opens from the alternative's own cache path. The original queue key, track ID, metadata, artwork, playlist order, repeat and shuffle remain intact, even if that alternative is already in the queue. |
| Storage | Existing fork bindings in `youtube-fallback-bindings.json` and legacy add-on storage are recognized. Successful matches are remembered on this device. The disk audio cache also recognizes MP3. |
| Artwork | Videos prefer a supplied album cover or a matching song's cover from the same search. The title and artist must match for inferred artwork. Offline artwork stays first when requested. |
| Access | Recovery uses normal public YouTube search and the host's existing playback tools and proxy. Offline mode prevents online recovery. Recovery stops after 150 seconds per request. Searches can fail, match another performance or differ in timing. |
| Audius | The fork's final revision removed the Audius module registration. Its unused source file is excluded from this port. |

When enabled, search terms and requested video IDs go to YouTube. Only install add-ons you trust. Add-on JavaScript runs in the application webview. Disable Smart Fallback and restart to return to the standard source selection behavior.

## Update an existing add-on repository

The outer source archive contains a full updated add-on repository and a Git patch. Use either the complete folder or the patch. To apply the patch, start from add-on commit `fd10997d435859c7295aaac7095130ce48525b1a` and run the following in a clean checkout, adjusting the path to the extracted patch.

```sh
git apply --check ../smart-fallback-1.1.0.patch
git apply ../smart-fallback-1.1.0.patch
```

The updated GitHub Actions workflow pins the desktop repository to the full v1.1.6 commit. It builds and verifies one Windows installer. It does not publish a release. Obsolete manual patch files and the later-version source repair script are retired.

## Build locally on Windows

Use a Visual Studio x64 Developer PowerShell with Git, Node 24, Rust stable for MSVC, WebView2, NSIS and 7-Zip. Run from this add-on repository. The integration script checks the exact desktop commit and protects local edits to the files it copies. Use a fresh sibling checkout.

```powershell
git clone --depth 1 --branch v1.1.6 https://github.com/zuucha-gg/ytm-desk-next.git ../ytm-116
node --test tests/fallback.test.mjs
node scripts/integrate.mjs ../ytm-116
./scripts/prepare-tools.ps1 -AppDir ../ytm-116
Set-Location ../ytm-116
npm ci --no-audit --no-fund
npm run check
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib smart_fallback
npm run build:installer
```

The setup executable goes into `preview`. The helper script verifies the official Zuucha v1.1.6 installer against SHA-256 `84e49df39795b1e65cdd387c75f4c49b5a39cf9ee542bf8031abe49c2e8388f9` and extracts its yt-dlp, QuickJS, accompanying runtime directory and notices. The upstream Windows scripts build the native audio and media helpers.

For a browser check after the frontend build, run `python tests/smoke.py ../ytm-116` from this repository with Python Playwright and Chromium installed. Set CHROMIUM to a browser executable if needed. The check uses simulated Tauri responses and local assets only.

## Windows x64 ZIP build notes

The accompanying unsigned ZIP was cross-compiled with Rust 1.101.0, MinGW-w64 and the locked dependency versions. The build checkout used only the rlib crate type to avoid linking an unused Windows DLL. Release optimization was set to 1 with 16 codegen units, LTO off and symbols stripped. The upstream MSVC workflow retains the upstream crate types and optimization settings.

The ZIP contains the resulting GUI executable, its matching x64 WebView2 loader and the tools, browser-sync and connect resources extracted from the verified Zuucha installer. It omits the optional libmpv download and includes the Windows native audio helper. The third-party license notices remain with the respective tools.
