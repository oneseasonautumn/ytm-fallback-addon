# Windows Rust test startup fix

The workflow now updates the checked-out YTM Desk Next v1.1.6 lockfile to
`tauri-build 2.8.1` before running the native fallback tests.

The checked-out upstream lockfile pins `tauri-build 2.7.6`. That version
links the Windows Common Controls v6 application manifest to the application
binary but not to Rust test harnesses. On Windows, the test executable can
therefore exit before running any tests with `0xc0000139
(STATUS_ENTRYPOINT_NOT_FOUND)`.

Tauri-build 2.8.0 introduced the upstream fix: embed the Windows resource
manifest into all package targets, including test binaries. Version 2.8.1
contains that fix. The workflow performs the lockfile update in its disposable
GitHub Actions checkout; it does not modify the upstream desktop repository.
