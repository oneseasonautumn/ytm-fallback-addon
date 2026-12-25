# Build fix v3

This update fixes the failure from GitHub Actions run 51722108573:

`glob pattern tools/_internal/**/* path not found or didn't match any files`

The upstream `platform/windows/Compact-Installer.json` references `tools/_internal/**/*`, but the checked-out YTM Desk Next source and its Windows build scripts do not create that directory. `Build-AudioHost.ps1` creates `src-tauri/tools` and generates the app's helper executables there. The workflow now removes only the stale `tools/_internal/**/*` resource entry before running the compact installer. The other installer resources are retained.

The archive includes the existing integration patch from v2 and the corrected workflow. Extract it into the root of `ytm-fallback-addon`, replacing files. Then commit and run the workflow.

This corrects the resource-glob failure; it does not guarantee that later Rust/NSIS stages will succeed without seeing the next build result.
