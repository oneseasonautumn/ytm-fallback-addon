<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { open } from '@tauri-apps/plugin-dialog';
  import { onMount } from 'svelte';
  import { Download, Puzzle, RefreshCw, Trash2 } from '@lucide/svelte';
  import type { Translate } from '../i18n';

  type Addon = { id:string; name:string; version:string; description:string; enabled:boolean };
  let { translate:t }: { translate:Translate } = $props();
  let addons = $state<Addon[]>([]);
  let busy = $state(false);
  let message = $state('');
  async function refresh() {
    addons = await invoke<Addon[]>('addons_list');
  }
  onMount(() => { void refresh().catch(e=>message=String(e)); });
  async function install() {
    const selected = await open({directory:true,multiple:false,title:'Select add-on folder'});
    if (typeof selected !== 'string') return;
    busy=true; message='';
    try { await invoke('addons_install',{sourceDir:selected}); await refresh(); message='Add-on installed. Restart the app to load it.'; }
    catch(e) { message=String(e); }
    finally { busy=false; }
  }
  async function toggle(item:Addon) {
    busy=true; message='';
    try { await invoke('addons_set_enabled',{id:item.id,enabled:!item.enabled}); await refresh(); message='Restart the app to apply the change.'; }
    catch(e) { message=String(e); }
    finally { busy=false; }
  }
  async function remove(item:Addon) {
    if (!confirm(`Remove ${item.name}? Its add-on files will be deleted. Its add-on-specific browser storage may remain.`)) return;
    busy=true; message='';
    try { await invoke('addons_remove',{id:item.id}); await refresh(); message='Add-on removed. Restart the app if it was active.'; }
    catch(e) { message=String(e); }
    finally { busy=false; }
  }
</script>

<div class="settings-stack">
  <div class="setting-row">
    <span><strong>{t('本机插件')}</strong><small>{t('插件与设置保存在本机应用数据目录，不会随应用安装目录更新而覆盖。')}</small></span>
    <button class="setting-action" disabled={busy} onclick={install}><Download size={16}/>{t('安装插件文件夹')}</button>
  </div>
  {#if addons.length === 0}
    <div class="empty-state"><Puzzle size={24}/><strong>{t('尚未安装插件')}</strong><small>{t('选择包含 manifest.json 和入口脚本的插件文件夹。')}</small></div>
  {:else}
    {#each addons as addon (addon.id)}
      <div class="setting-row">
        <span><strong>{addon.name} <small>v{addon.version}</small></strong><small>{addon.description || addon.id}</small></span>
        <div class="setting-actions">
          <button class="setting-action" disabled={busy} onclick={()=>void toggle(addon)}>{addon.enabled?t('停用'):t('启用')}</button>
          <button class="setting-action danger" disabled={busy} aria-label={`Remove ${addon.name}`} onclick={()=>void remove(addon)}><Trash2 size={16}/></button>
        </div>
      </div>
    {/each}
  {/if}
  {#if message}<p class="settings-message" role="status">{message}</p>{/if}
  <p class="settings-note">{t('安全提示：插件脚本会在应用内运行。只安装你信任来源的插件。启用、停用或安装后请重新启动应用。')}</p>
</div>

<style>
  .settings-stack{display:flex;flex-direction:column;gap:12px}
  .setting-actions{display:flex;gap:8px;align-items:center}
  .setting-action{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;padding:8px 10px;background:var(--surface-2,rgba(255,255,255,.06));color:inherit;cursor:pointer}
  .setting-action:disabled{opacity:.5;cursor:wait}
  .danger{color:#e88b8b}
  .empty-state{display:flex;flex-direction:column;align-items:center;gap:8px;padding:32px;color:var(--text-secondary, #999)}
  .settings-note{font-size:12px;opacity:.7}
</style>
