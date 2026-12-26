import { invoke, isTauri } from '@tauri-apps/api/core';

import { listen } from '@tauri-apps/api/event';
import { setAlbumArtFallback } from '../artwork';

const smartId = 'ytm-smart-fallback';
const smartCommands = new Set(['enable_smart_fallback', 'switch_current_audio_to_video', 'finish_smart_fallback']);

type AddonManifest = { id:string; name:string; version:string; description:string };
type AddonSource = { manifest:AddonManifest; source:string };
type AddonApi = {
  app: { name:string; version:string };
  invoke: (command:string, args?:Record<string,unknown>)=>Promise<unknown>;
  storage: { get:(key:string)=>string|null; set:(key:string,value:string)=>void; remove:(key:string)=>void };
  on: (event:string, callback:(detail:unknown)=>void)=>()=>void;
  emit: (event:string, detail?:unknown)=>void;
  log: (...values:unknown[])=>void;
};
const allowedCommands = new Set([
  'playback_state','control_playback','search_music','search_youtube_videos','play_online_song',
  'queue_collection','lyrics_cache_info','song_lyrics'
]);
const cleanKey = (key:string) => key.replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,100);
const active = new Map<string, {dispose?:()=>void; url:string}>();
let removeBridge:(()=>void)|undefined;

export async function startAddons():Promise<()=>void> {
  if (!isTauri()) return () => {};
  const items = await invoke<AddonSource[]>('addons_enabled_sources');
  const unlisten = items.some(item => item.manifest.id === smartId)
    ? await listen('smart-fallback-request', event => {
        window.dispatchEvent(new CustomEvent(`ytm-addon:${smartId}:fallback-request`, { detail: event.payload }));
      })
    : undefined;
  const bridge=(event:Event)=>{
    const detail=(event as CustomEvent).detail;
    for (const id of active.keys()) window.dispatchEvent(new CustomEvent(`ytm-addon:${id}:host-playback-state`,{detail}));
  };
  window.addEventListener('ytm-addon:host-playback-state',bridge);
  removeBridge=()=>{
    window.removeEventListener('ytm-addon:host-playback-state',bridge);
    unlisten?.();
    setAlbumArtFallback(false);
  };
  for (const item of items) {
    const id = item.manifest.id;
    if (active.has(id)) continue;
    const listeners = new Set<()=>void>();
    const api:AddonApi = {
      app:{name:'YTM Desk Next',version:'1.1.6'},
      async invoke(command,args={}) {
        if (id === smartId && smartCommands.has(command)) {
          const result = await invoke(command, args);
          if (command === 'enable_smart_fallback') setAlbumArtFallback(args.enabled === true);
          return result;
        }
        if (!allowedCommands.has(command)) return Promise.reject(new Error(`Command not exposed to add-ons: ${command}`));
        return invoke(command,args);
      },
      storage:{
        get:key=>localStorage.getItem(`ytm-addon:${id}:${cleanKey(key)}`),
        set:(key,value)=>localStorage.setItem(`ytm-addon:${id}:${cleanKey(key)}`,String(value)),
        remove:key=>localStorage.removeItem(`ytm-addon:${id}:${cleanKey(key)}`)
      },
      on(event,callback) {
        const name=event==='host-playback-state'?`ytm-addon:${id}:host-playback-state`:`ytm-addon:${id}:${cleanKey(event)}`;
        const handler=(e:Event)=>callback((e as CustomEvent).detail);
        window.addEventListener(name,handler);
        const off=()=>window.removeEventListener(name,handler);
        listeners.add(off);
        return ()=>{off();listeners.delete(off);};
      },
      emit(event,detail) {
        window.dispatchEvent(new CustomEvent(`ytm-addon:${id}:${cleanKey(event)}`,{detail}));
      },
      log(...values){console.info(`[YTM add-on:${id}]`,...values);}
    };
    const blob = new Blob([item.source],{type:'text/javascript'});
    const url = URL.createObjectURL(blob);
    try {
      const module = await import(/* @vite-ignore */ url);
      const activate = module.activate ?? module.default;
      if (typeof activate !== 'function') throw new Error('Add-on must export activate(api)');
      const result = await activate(api);
      active.set(id,{url, dispose() {
        try { if (typeof result === 'function') result(); }
        finally { for (const off of listeners) off(); }
      }});
      console.info(`[YTM Desk] Loaded add-on ${item.manifest.name} ${item.manifest.version}`);
    } catch (error) {
      for (const off of listeners) off();
      URL.revokeObjectURL(url);
      console.error(`[YTM Desk] Failed to load add-on ${id}`,error);
    }
  }
  return stopAddons;
}
export function stopAddons() {
  removeBridge?.(); removeBridge=undefined;
  for (const [id,item] of active) {
    try { item.dispose?.(); } catch(error) { console.error(`[YTM add-on:${id}] dispose failed`,error); }
    URL.revokeObjectURL(item.url);
  }
  active.clear();
}
