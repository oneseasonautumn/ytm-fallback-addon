"""Exercise the production frontend and the real add-on using mock Tauri IPC."""
import json
import os
import pathlib
import sys
from playwright.sync_api import sync_playwright
root=pathlib.Path(sys.argv[1])
plugin=root/'addons/ytm-smart-fallback'
source=json.dumps({'manifest':json.loads((plugin/'manifest.json').read_text()),'source':(plugin/'index.js').read_text()})
config=json.loads((root/'src-tauri/tauri.conf.json').read_text())
def serve(route):
    from urllib.parse import urlparse
    url=urlparse(route.request.url)
    if url.hostname!='localhost': return route.abort()
    path=root/'build'/(url.path.strip('/') or 'index.html')
    if not path.is_file(): return route.abort()
    return route.fulfill(path=path,headers={'Content-Security-Policy':config['app']['security']['csp']})
with sync_playwright() as pl:
    browser=pl.chromium.launch(executable_path=os.environ.get('CHROMIUM'),headless=True,args=['--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1280,'height':850})
    page.route('**/*',serve)
    page.on('console',lambda m:print(m.type,m.text[:200]) if 'addon' in m.text.lower() or 'add-on' in m.text.lower() or m.type=='error' else None)
    page.on('pageerror',lambda err: print('page error',str(err)[:130]))
    page.add_init_script('window.pluginData='+source+';'+r"""
      localStorage.setItem('next-language','en');
      window.isTauri=true;
      let cid=0, handlers={};
      window.events={};window.calls=[];
      const state={queue:[],index:null,position:0,duration:null,playing:false,ended:false,hasNext:false,volume:.75,
        repeatOne:false,repeatAll:false,shuffle:false,restoreQueue:true,queuePreferences:{preventDuplicates:false,keepShuffle:false,shuffleEntireQueue:false},
        speed:1,audioEffects:{speed:1,pitch:0,reverb:'off'}, lyrics:[],error:null};
      window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}};
      window.__TAURI_INTERNALS__={
        metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
        transformCallback(fn){handlers[++cid]=fn;return cid},
        unregisterCallback(){},
        async invoke(cmd,args={}) {
          calls.push([cmd,args]);
          switch(cmd) {
            case 'plugin:event|listen':events[args.event]=handlers[args.handler];return args.handler;
            case 'plugin:app|version':return '1.1.6';
            case 'addons_enabled_sources':return [pluginData];
            case 'addons_list':return [pluginData.manifest];
            case 'playback_state':case 'control_playback':return state;
            case 'storage_breakdown':return {offlineBytes:0};
            case 'desktop_status':return {preferences:{},autoStart:false};
            case 'search_youtube_videos':return [{id:'lyrics00001',title:'Test Beacon Lyrics',detail:'Sample Band'}];
            case 'switch_current_audio_to_video':if(args.videoId==='removed0001') throw Error('Not available'); return true;
            case 'enable_smart_fallback':return;
            case 'plugin:window|is_maximized':return false;
            case 'plugin:window|is_visible':return true;
            default: throw Error('Mock '+cmd);
          }
        }
      };
    """)
    page.goto('http://localhost/')
    page.wait_for_timeout(1200)

    page.wait_for_function("calls.some(([k,v])=>k==='enable_smart_fallback' && v.enabled)",timeout=5000)
    page.evaluate("""() => events['smart-fallback-request']({payload:{requestId:'play1',song:{id:'original001',title:'Test Beacon',detail:'Sample Band'},binding:'removed0001'}})""")
    page.wait_for_function("""localStorage.getItem('ytm-addon:ytm-smart-fallback:binding_original001')?.includes('lyrics00001')""",timeout=4000)
    print('fallback cmds',page.evaluate("calls.filter(([k])=>k.includes('youtube')||k.includes('switch_current'))"))
    assert page.evaluate("calls.filter(([k])=>k==='search_youtube_videos').length===3")
    assert page.evaluate("calls.filter(([k])=>k==='switch_current_audio_to_video').length===2")
    assert not page.evaluate("calls.some(([k])=>k==='queue_collection' || k==='play_online_song')")
    print('Runtime bridge passed.')
    page.locator('button[title="Settings"],button[aria-label="Settings"],button[aria-label="设置"]').first.click(timeout=4000)
    page.get_by_text('Add-ons',exact=True).first.click(timeout=4000)
    page.get_by_text('YouTube Smart Fallback',exact=False).first.wait_for(timeout=4000)
    page.get_by_role('button',name='Disable',exact=True).wait_for(timeout=4000)
    print("Settings opened and the add-on is enabled.")
    browser.close()
