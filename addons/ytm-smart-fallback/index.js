const COVER = /\b(cover|covered by|karaoke|instrumental|off[\s-]?vocal|nightcore|sped[\s-]?up|slowed|remix|reaction)\b|歌ってみた|カバー|カラオケ|伴奏/i;
const LYRICS = /\b(lyrics?|lyric video)\b|歌詞|가사|歌词|字幕/i;
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = s => new Set(norm(s).split(/\s+/).filter(x => x.length > 1));

function score(video, song) {
  const title = norm(video.title);
  const artist = norm(song.detail);
  const tw = words(title);
  const originalWords = [...words(song.title)];
  const overlap = originalWords.length
    ? originalWords.filter(word => tw.has(word)).length / originalWords.length
    : 0;
  if (overlap < 0.45) return -1000;
  let value = overlap * 60;
  if (artist && title.includes(artist)) value += 25;
  if (LYRICS.test(video.title)) value += 45;
  if (COVER.test(video.title)) value -= 180;
  if (video.detail && artist && norm(video.detail).includes(artist)) value += 12;
  return value;
}

export async function activate(api) {
  let busy = false;
  const handled = new Set();
  const triedVideoIds = new Set();
  const saved = key => {
    try { return JSON.parse(api.storage.get(key) || 'null'); }
    catch { return null; }
  };

  async function switchAudioInPlace(song, video) {
    const result = await api.invoke('switch_current_audio_to_video', {
      songId: song.id,
      videoId: video.id
    });
    if (result?.error) throw new Error(String(result.error));
    api.storage.set(`binding:${song.id}`, JSON.stringify({
      videoId: video.id,
      title: video.title,
      savedAt: Date.now()
    }));
    api.log('Switched audio source in the original queue slot:', song.title, '->', video.title);
  }

  async function fallback(song, state) {
    if (busy || !song?.id || handled.has(song.id)) return;
    if (saved(`fallback-source:${song.id}`)) return;

    busy = true;
    handled.add(song.id);
    try {
      const key = `binding:${song.id}`;
      const binding = saved(key);

      if (binding?.videoId && binding.videoId !== song.id && !triedVideoIds.has(binding.videoId)) {
        triedVideoIds.add(binding.videoId);
        try {
          await switchAudioInPlace(song, { id: binding.videoId, title: binding.title || 'Saved alternative' });
          return;
        } catch (error) {
          api.log('Saved alternative is no longer playable; searching again:', error);
          api.storage.remove(key);
        }
      }

      const query = `${song.title} ${song.detail || ''} lyrics`;
      const results = await api.invoke('search_youtube_videos', { query });
      const candidates = (Array.isArray(results) ? results : [])
        .filter(video => video && typeof video.id === 'string' && video.id.length === 11 &&
          video.id !== song.id && typeof video.title === 'string' &&
          !COVER.test(video.title) && !triedVideoIds.has(video.id))
        .map(video => ({ video, score: score(video, song) }))
        .filter(item => item.score >= 48)
        .sort((a, b) => b.score - a.score);

      if (!candidates.length) {
        api.log('No suitable public YouTube alternative found for', song.title);
        return;
      }

      for (const item of candidates.slice(0, 10)) {
        triedVideoIds.add(item.video.id);
        try {
          await switchAudioInPlace(song, item.video);
          return;
        } catch (error) {
          api.log('Alternative could not be played; trying the next result:', item.video.title, error);
        }
      }
      api.log('All suitable YouTube alternatives failed for', song.title);
    } catch (error) {
      api.log('YouTube Smart Fallback failed:', error);
    } finally {
      busy = false;
    }
  }

  const off = api.on('host-playback-state', state => {
    const song = state?.currentSong;
    if (!song?.id) return;
    if (!state.error) {
      handled.delete(song.id);
      return;
    }
    if (saved(`fallback-source:${song.id}`)) return;
    void fallback(song, state);
  });

  api.log('YouTube Smart Fallback enabled. Successful alternatives replace only the active audio source; the original song metadata, artwork, queue position and playlist order remain unchanged.');
  return () => off();
}
