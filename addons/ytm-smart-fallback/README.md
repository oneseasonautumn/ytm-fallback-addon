# YouTube Smart Fallback

- Searches public YouTube uploads after a playback error.
- Prefers lyric videos and rejects likely covers, karaoke, remixes, instrumentals and alternate edits.
- Reuses saved alternative video IDs and searches again if a saved match stops working.
- Keeps the original YT Music title, artist/detail and album artwork when playing an alternative.
- When the host supplies a complete online album/playlist queue, replaces only the current queue entry. Remaining tracks, order, current index and shuffle setting are retained, so next/previous and subsequent tracks continue through the original queue.
- If a complete queue snapshot is unavailable, safely uses single-track playback rather than guessing at missing queue entries.

This does not unlock Premium content or access members-only videos. It only attempts a separate publicly playable YouTube upload.

Requires YTM Desk Next with the add-on framework patch. Restart the app after installing or enabling the add-on.
