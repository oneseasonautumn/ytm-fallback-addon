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

  async function tryPlay(song, video) {
    const id = video.id;
    triedVideoIds.add(id);
    // Set this before invoking playback so a later asynchronous playback-state
    // error for this candidate cannot recursively start a second fallback.
    api.storage.set(`fallback-source:${id}`, song.id);
    try {
      const result = await api.invoke('play_online_song', {
        song: { id, title: song.title, detail: song.detail || '', cover: song.cover || '' }
      });
      if (result?.error) throw new Error(String(result.error));
      return true;
    } catch (error) {
      api.storage.remove(`fallback-source:${id}`);
      throw error;
    }
  }

  async function fallback(song) {
    if (busy || !song?.id || handled.has(song.id) || saved(`fallback-source:${song.id}`)) return;
    busy = true;
    handled.add(song.id);
    try {
      const key = `binding:${song.id}`;
      const binding = saved(key);
      if (binding?.videoId && !triedVideoIds.has(binding.videoId)) {
        try {
          await tryPlay(song, { id: binding.videoId });
          api.log('Reused saved YouTube alternative for', song.title);
          return;
        } catch (error) {
          api.log('Saved alternative failed; searching for another public video:', error);
          api.storage.remove(key);
        }
      }

      const query = `${song.title} ${song.detail || ''} lyrics`;
      const results = await api.invoke('search_youtube_videos', { query });
      const candidates = (Array.isArray(results) ? results : [])
        .filter(video => video && typeof video.id === 'string' &&
          video.id.length === 11 && typeof video.title === 'string' &&
          !COVER.test(video.title) && !triedVideoIds.has(video.id))
        .map(video => ({ video, score: score(video, song) }))
        .filter(item => item.score >= 48)
        .sort((a, b) => b.score - a.score);

      if (!candidates.length) {
        api.log('YouTube search returned no suitable lyric/public-alternative candidates for', song.title, results);
        return;
      }

      for (const item of candidates.slice(0, 10)) {
        try {
          await tryPlay(song, item.video);
          api.storage.set(key, JSON.stringify({
            videoId: item.video.id,
            title: item.video.title,
            savedAt: Date.now()
          }));
          api.log('Started public YouTube alternative for', song.title, '->', item.video.title);
          return;
        } catch (error) {
          api.log('Candidate was not playable; trying the next YouTube result:', item.video.title, error);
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
    // A fallback candidate is already being tested; do not treat its failure
    // as a new original-track request. tryPlay handles synchronous rejections.
    if (saved(`fallback-source:${song.id}`)) return;
    void fallback(song);
  });

  api.log('YouTube Smart Fallback enabled. Premium/member errors trigger a search for public YouTube alternatives; no access controls are bypassed.');
  return () => off();
}
