// Only act on a host-issued recovery ticket. A playback error alone could belong
// to a stale selection, a local track, or a different slot in the same playlist.
const ID = /^[\w-]{11}$/;
const EXCLUDED = /\b(?:cover(?:ed)?|karaoke|instrumental|off[\s-]?vocal|nightcore|sped[\s-]?up|slowed|remix|reaction)\b|歌ってみた|弾いてみた|カバー|カヴァー|カラオケ|伴奏|翻唱/iu;
const LYRICS = /\blyrics?\b|歌詞|歌词|字幕|가사/iu;
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const artistOf = detail => String(detail ?? '').split(/[•·]/u).map(s => s.trim())
  .find(s => s && !/^(?:song|video|歌曲|影片|音乐视频|音樂影片)$/iu.test(s)) ?? '';
const cleanTitle = title => String(title ?? '').replace(/[\[(【（](?:official\s*)?(?:music video|audio|mv|pv|lyrics?|lyric video|歌詞|字幕)[\])】）]/giu, ' ').trim();
const valid = id => typeof id === 'string' && ID.test(id);

export function queriesFor(song) {
  const base = Array.from([cleanTitle(song.title), artistOf(song.detail)].filter(Boolean).join(' ')
    .replace(/\s+/gu, ' ')).slice(0, 190).join('').trim();
  return [base + ' lyrics', base + ' 歌詞', base];
}

export function rankVideos(song, results, skip = []) {
  const target = normalize(cleanTitle(song.title));
  if (!target) return [];
  const artist = normalize(artistOf(song.detail));
  const excluded = new Set([song.id, ...skip]);
  const best = new Map();
  for (const video of results) {
    if (!valid(video?.id) || excluded.has(video.id) || typeof video.title !== 'string') continue;
    if ((video.availability != null && video.availability !== 'public') ||
        video.live || EXCLUDED.test(video.title.normalize('NFKC'))) continue;
    const title = normalize(video.title);
    if (!title) continue;
    const channel = normalize(video.detail ?? video.uploader ?? video.channel);
    const artistMatch = !!artist && (title.includes(artist) || channel.includes(artist));
    // Use word boundaries for Latin names, but permit unsegmented CJK titles.
    const exact = (' ' + title + ' ').includes(' ' + target + ' ');
    const compact = target.replaceAll(' ', '');
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(target);
    if (!exact && !((cjk || (artistMatch && compact.length >= 5)) &&
        title.replaceAll(' ', '').includes(compact))) continue;
    if (compact.length < 3 && artist && !artistMatch) continue;
    const abnormal = Number.isFinite(video.duration) && (video.duration < 45 || video.duration > 900);
    const score = 100 + (artistMatch ? 35 : 0) + (LYRICS.test(video.title) ? 50 : 0) - (abnormal ? 30 : 0);
    if (!best.has(video.id) || score > best.get(video.id).score) best.set(video.id, { video, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12).map(item => item.video);
}

export async function activate(api) {
  let active = true;
  let latest = null;

  async function recover({ requestId, song, binding, rejected = [] }) {
    if (!active || !requestId || latest === requestId || !valid(song?.id)) return;
    latest = requestId;
    const current = () => active && requestId === latest;
    const key = 'binding:' + song.id;
    const tried = new Set([song.id, ...rejected]);
    let legacy;
    try { legacy = JSON.parse(api.storage.get(key) || 'null'); } catch { /* optional cache */ }

    async function attempt(video) {
      if (!current() || !valid(video?.id) || tried.has(video.id)) return false;
      tried.add(video.id);
      try {
        const switched = await api.invoke('switch_current_audio_to_video', {
          requestId, songId: song.id, videoId: video.id
        });
        // A false result means that playback has moved on. End this request.
        if (!switched || !current()) return true;
      } catch (error) {
        api.log('Candidate failed', video.id, error);
        return false;
      }
      try {
        api.storage.set(key, JSON.stringify({ videoId: video.id, title: video.title, savedAt: Date.now() }));
      } catch { /* A full webview store must not interrupt successful playback. */ }
      return true;
    }

    try {
      if (await attempt({ id: binding || legacy?.videoId, title: legacy?.title })) return;
      if (!current()) return;
      try { api.storage.remove(key); } catch { /* optional cache */ }
      const batches = await Promise.allSettled(queriesFor(song).map(query =>
        api.invoke('search_youtube_videos', { query })));
      if (!current()) return;
      const results = batches.flatMap(b => b.status === 'fulfilled' && Array.isArray(b.value) ? b.value : []);
      for (const video of rankVideos(song, results, tried)) {
        if (!current() || await attempt(video)) return;
      }
    } catch (error) {
      api.log('Search failed', error);
    }
    if (current()) await api.invoke('finish_smart_fallback', { requestId });
  }

  const off = api.on('fallback-request', request => {
    void recover(request).catch(error => api.log('Recovery ended', error));
  });
  try {
    await api.invoke('enable_smart_fallback', { enabled: true });
  } catch (error) {
    off();
    throw error;
  }
  return () => {
    active = false;
    off();
    void api.invoke('enable_smart_fallback', { enabled: false }).catch(error => api.log(error));
  };
}
