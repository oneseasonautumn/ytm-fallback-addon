# YouTube Smart Fallback 1.1.0

Use this folder with the integrated YTM Desk Next 1.1.6 build. On a fresh launch the host installs the bundled add-on. Open Settings → Add-ons to check its version and enabled state. To reinstall, choose Install from folder and select the folder containing this file, index.js and manifest.json. Fully quit the app and reopen it.

The stock Zuucha release and older add-on hosts lack the recovery commands. Updating only this folder on either build will not activate fallback.

When the app reports a failed online track, this add-on tries a remembered video, then ranks public YouTube search results for the title and artist. It prefers lyric uploads and skips known restrictions, covers and karaoke. Only the audio is switched. The player retains the original title, artwork and position. Different uploads may have a different intro, timing or arrangement.

The add-on sends searches to YouTube and saves successful ID mappings locally. Disable it and restart to turn off automatic recovery. The app's offline mode also prevents online recovery.
