const COVER = /\b(cover|covered by|karaoke|instrumental|off[\s-]?vocal|nightcore|sped[\s-]?up|slowed|remix|reaction)\b|歌ってみた|カバー|カラオケ|伴奏/i;
const LYRICS = /\b(lyrics?|lyric video)\b|歌詞|가사|歌词|字幕/i;
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const words = s => new Set(norm(s).split(/\s+/).filter(x=>x.length>1));
function score(video, song) {
  const title = norm(video.title), original = norm(song.title), artist = norm(song.detail);
  const tw = words(title), ow = [...words(original)];
  const overlap = ow.length ? ow.filter(w=>tw.has(w)).length/ow.length : 0;
  const artistMatch = artist && title.includes(artist);
  if (overlap < 0.45) return -1000;
  let n = overlap*60 + (artistMatch?25:0);
  if (LYRICS.test(video.title)) n += 45;
  if (COVER.test(video.title)) n -= 180;
  if (video.detail && artist && norm(video.detail).includes(artist)) n += 12;
  return n;
}
export async function activate(api) {
  let busy = false;
  const handled = new Set();
  const fallbackVideoIds = new Set();
  const saved = key => {
    try { return JSON.parse(api.storage.get(key) || 'null'); } catch { return null; }
  };
  async function tryPlay(song, id) {
    // Mark before invoking playback so a failed candidate cannot recursively
    // trigger another fallback event for itself.
    fallbackVideoIds.add(id);
    api.storage.set(`fallback-source:${id}`, song.id);
    const result = await api.invoke('play_online_song', {song:{
      id, title:song.title, detail:song.detail || '', cover:song.cover || ''
    }});
    if (result?.error) throw new Error(String(result.error));
  }
  async function fallback(song) {
    if (busy || !song?.id || handled.has(song.id) || fallbackVideoIds.has(song.id) || saved(`fallback-source:${song.id}`)) return;
    busy = true; handled.add(song.id);
    try {
      const key = `binding:${song.id}`;
      const binding = saved(key);
      if (binding?.videoId) {
        try {
          await tryPlay(song, binding.videoId);
          api.log('Reused saved public YouTube match for', song.title);
          return;
        } catch (e) {
          api.log('Saved match unavailable; searching again', e);
          api.storage.remove(key);
        }
      }
      const query = `${song.title} ${song.detail || ''} lyrics`;
      const results = await api.invoke('search_youtube_videos',{query});
      const candidates = (Array.isArray(results)?results:[])
        .filter(v=>v && typeof v.id==='string' && typeof v.title==='string' && !COVER.test(v.title))
        .map(v=>({video:v,score:score(v,song)}))
        .filter(x=>x.score>=48)
        .sort((a,b)=>b.score-a.score);
      for (const item of candidates.slice(0,8)) {
        try {
          await tryPlay(song,item.video.id);
          api.storage.set(key,JSON.stringify({videoId:item.video.id,title:item.video.title,savedAt:Date.now()}));
          api.log('Saved a publicly playable alternative for',song.title);
          return;
        } catch (e) {
          api.log('Alternative could not be played; trying next candidate',e);
        }
      }
      api.log('No suitable public alternative found for',song.title);
    } catch (e) {
      api.log('Fallback failed',e);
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
    void fallback(song);
  });
  api.log('YouTube Smart Fallback enabled. It only selects publicly playable videos.');
  return () => { off(); };
}
