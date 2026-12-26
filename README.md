# YouTube Smart Fallback — in-place audio mapping update

This update changes fallback from replacing the queue entry with a different
YouTube song to switching only the active audio source.

## Behavior
- The original YT Music `Song` object remains attached to the active queue slot.
- Original title, artist/detail and album artwork remain unchanged.
- Queue index, playlist/album order, shuffle state, Next and Previous remain
  controlled by the original queue.
- The current playback position is carried across the audio-source switch.
- The host clears its playback error when the source switch succeeds.
- Saved video bindings are reused; if one stops working, the add-on searches
  again for another candidate.
- Only normally playable public YouTube videos are attempted. No Premium,
  members-only, private-video or other access restriction is bypassed.

## Files
- `addons/ytm-smart-fallback/index.js` — replace the existing add-on file.
- `patches/audio-map-in-place.patch` — apply to the checked-out YTM Desk Next
  source after the add-on integration files have been copied into it.

The patch adds the host command `switch_current_audio_to_video` and registers
it with Tauri. The command downloads the candidate through the host's normal
audio cache, then uses the existing `SwitchCurrentAudio` playback command.
This is the important part that keeps the original song identity and queue
position instead of calling `queue_collection` or `play_online_song`.

## Workflow integration

Also apply `patches/workflow-apply-audio-map.patch` to
`.github/workflows/windows-single-installer.yml`. It inserts a small step
immediately after the existing integration-copy step, so the host patch is
automatically applied on every build. The app-source patch must be present at
`patches/audio-map-in-place.patch` in the add-on repository.

The source patch and add-on file are not a compiled or runtime-tested installer.
