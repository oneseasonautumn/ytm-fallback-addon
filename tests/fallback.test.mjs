import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activate, rankVideos, queriesFor } from '../addons/ytm-smart-fallback/index.js';
import { artworkSources, setAlbumArtFallback, setOfflineArtworkPreferred, videoAlbumArt } from '../src/artwork.ts';

const song = { id: 'original001', title: 'Test Beacon', detail: 'Song • Sample Band • Demo', cover: 'https://lh3.googleusercontent.com/art' };
const candidate = (id, title = 'Test Beacon', extra = {}) => ({ id, title, ...extra });
const matches = [candidate('normal00001'), candidate('lyrics00001', 'Test Beacon (Lyrics)')];
const flush = () => new Promise(resolve => setImmediate(resolve));

async function harness({ search = () => matches, play = () => true, brokenStorage = false } = {}) {
  const store = new Map(), calls = [], events = new Map();
  const dispose = await activate({
    async invoke(command, args) {
      calls.push({command, ...args});
      if (command === 'search_youtube_videos') return search(args.query);
      if (command === 'switch_current_audio_to_video') return play(args);
    },
    storage: {
      get: key => store.get(key),
      set(key, val) { if (brokenStorage) throw Error('Full'); store.set(key, val); },
      remove: key => store.delete(key)
    },
    on(key, callback) { events.set(key,callback); return () => events.delete(key); },
    log() {}
  });
  return {
    store, calls, dispose,
    send: async (requestId = 'request1', extra = {}) => {
      events.get('fallback-request')?.({ requestId, song, ...extra });
      await flush();
    },
    played: () => calls.filter(x => x.videoId).map(x => x.videoId),
    finished: () => calls.filter(x => x.command === 'finish_smart_fallback')
  };
}

test('queries use the artist, avoid album labels and respect the host limit', () => {
  assert.deepEqual(queriesFor(song), ['Test Beacon Sample Band lyrics','Test Beacon Sample Band 歌詞','Test Beacon Sample Band']);
  assert.ok(queriesFor({...song,title:'長'.repeat(260)}).every(q => [...q].length <= 200));
});

test('ranks lyrics, channel and typical duration across deduplicated batches', () => {
  const rows = [...matches, matches[1], candidate('lyricartist','Test Beacon 歌詞',{detail:'Sample Band'}),
    candidate('short000001','Test Beacon lyrics',{duration:12}),candidate('artist00001','Test Beacon',{detail:'Sample Band'})];
  assert.deepEqual(rankVideos(song,rows).map(v=>v.id),['lyricartist','lyrics00001','artist00001','short000001','normal00001']);
});

test('filters self, invalid IDs, covers, restricted uploads, live streams and false matches', () => {
  const variants = ['cover','covered by','remix','カヴァー','弾いてみた','歌ってみた','カラオケ','翻唱','karaoke','instrumental'];
  const bad = variants.map(label=>candidate('invalid0001','Test Beacon ' + label));
  for (const availability of ['private','premium_only','subscriber_only','needs_auth','unlisted']) {
    bad.push(candidate('invalid0001','Test Beacon',{availability}));
  }
  bad.push(song, candidate('short'), candidate('invalid0001','Wrong Song lyrics'), candidate('invalid0001','Test Beacon',{live:true}),candidate('invalid0/01'));
  assert.deepEqual(rankVideos(song,bad), []);
});

test('matches unsegmented Japanese text and caps the ranked choices at 12', () => {
  const rows = Array.from({length:25},(_,i)=>candidate(String(i).padStart(11,'0'),'仮想バンド星の標識【歌詞】'));
  const result = rankVideos({...song,title:'星の標識'},rows,[rows[0].id]);
  assert.equal(result.length,12);
  assert.equal(result[0].id,rows[1].id);
});

test('reuses a native binding before running any search', async () => {
  const h = await harness();
  await h.send('a',{binding:'binding0001'});
  assert.deepEqual(h.played(),['binding0001']);
  assert.equal(h.calls.length,2);
});

test('retries a stale v1 binding then saves the new winner without queue commands', async () => {
  const h = await harness({play:({videoId})=>{ if (videoId==='binding0001') throw Error('Unavailable'); return true; }});
  h.store.set('binding:'+song.id,JSON.stringify({videoId:'binding0001'}));
  await h.send();
  assert.deepEqual(h.played(),['binding0001','lyrics00001']);
  assert.equal(JSON.parse(h.store.get('binding:'+song.id)).videoId,'lyrics00001');
  assert.ok(h.calls.every(c=>!['queue_collection','play_online_song'].includes(c.command)));
  assert.equal(h.calls.at(-1).songId,song.id);
});

test('failed requests are isolated, and a later play may reuse the same upload',async () => {
  const h = await harness({search: q=>{ if(q.endsWith('lyrics')) throw Error(); return matches; }});
  await h.send('a'); await h.send('a'); await h.send('b');
  assert.deepEqual(h.played(),['lyrics00001','lyrics00001']);
});

test('an upload that failed after opening is skipped for this playback', async () => {
  const h = await harness();
  await h.send('a',{binding:'lyrics00001',rejected:['lyrics00001']});
  assert.deepEqual(h.played(),['normal00001']);
});

test('exhaustion is reported once after trying each eligible candidate', async () => {
  const h = await harness({play:()=>{throw Error('Unavailable');}});
  await h.send(); await h.send();
  assert.deepEqual(h.played(),['lyrics00001','normal00001']);
  assert.equal(h.finished().length,1);
  assert.equal(h.store.size,0);
});

test('a superseded host response never writes storage or starts another candidate', async () => {
  const h = await harness({play:()=>false});
  await h.send();
  assert.deepEqual(h.played(),['lyrics00001']);
  assert.equal(h.store.size,0);
  assert.equal(h.finished().length,0);
});

test('a slow search cannot override a newer request even for the same track', async () => {
  let resolve;
  const delayed = new Promise(r => resolve=r);
  const h = await harness({search:()=>delayed});
  await h.send('older');
  await h.send('newer',{binding:'binding0001'});
  resolve(matches); await flush();
  assert.deepEqual(h.played(),['binding0001']);
});

test('add-on disposal disables native recovery and cancels pending searches', async () => {
  let resolve;
  const delayed = new Promise(r => resolve=r);
  const h = await harness({search:()=>delayed});
  await h.send(); h.dispose(); resolve(matches); await flush();
  assert.deepEqual(h.played(),[]);
  assert.equal(h.calls.at(-1).enabled,false);
});

test('optional storage failure cannot interrupt successful playback', async () => {
  const h = await harness({brokenStorage:true});
  await h.send();
  assert.deepEqual(h.played(),['lyrics00001']);
  assert.equal(h.finished().length,0);
});

test('album art is matched by artist and title, URL checked, and local art wins offline', () => {
  const video = {...song,kind:'video',title:'Test Beacon (Official MV)',cover:'https://i.ytimg.com/vi/original001/hqdefault.jpg'};
  assert.equal(videoAlbumArt(video,[song]),undefined);
  setAlbumArtFallback(true);
  assert.equal(videoAlbumArt(video,[{...song,detail:'Someone else'}]),undefined);
  assert.equal(videoAlbumArt(video,[song]),song.cover);
  assert.equal(videoAlbumArt({...video,albumCover:'https://invalid.example/image'}),undefined);
  const item = {...video, albumCover:song.cover,localCover:'asset://localhost/local.jpg'};
  assert.equal(artworkSources(item)[0], song.cover);
  setOfflineArtworkPreferred(true);
  assert.equal(artworkSources(item)[0],item.localCover);
  setOfflineArtworkPreferred(false); setAlbumArtFallback(false);
  assert.notEqual(artworkSources(item)[0],song.cover);
});

test('all add-on IPC commands are exposed and registered by the pinned host', () => {
  const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const source=read('addons/ytm-smart-fallback/index.js');
  for (const [,name] of source.matchAll(/api\.invoke\('([^']+)'/g)) {
    assert.ok(read('src/addons/runtime.ts').includes("'" + name + "'"),name);
    assert.ok(read('src-tauri/src/lib.rs').includes('::'+name+','),name);
  }
});
