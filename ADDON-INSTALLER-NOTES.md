# Single-installer add-on integration

This source includes the add-on host and the YouTube Smart Fallback add-on in the
YTM Desk Next application itself. There is no second add-on installer.

- The built-in add-on is embedded at compile time and copied to the Tauri app-data
  directory on first launch.
- Existing add-on data is not overwritten on later launches or app updates.
- The add-on searches ordinary YouTube video results, prefers lyric uploads, and
  remembers a successful alternative locally.
- It uses the app's normal playback path. It does not bypass membership, private,
  age, or regional restrictions; a candidate must be publicly playable.

## Build one Windows setup EXE

On Windows, from an x64 Visual Studio Developer PowerShell with Node.js, Rust,
NSIS, and 7-Zip installed, run:

```powershell
npm ci
npm run check
npm run build:installer
```

The existing `platform/windows/Build-CompactInstaller.ps1` builds the app and
creates one NSIS setup executable in `preview/`. The included GitHub Actions
workflow (`Build YTM Desk Next + Smart Fallback installer`) runs the same process
on a Windows runner and uploads that setup EXE as an artifact.
