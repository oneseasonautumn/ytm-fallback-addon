// Apply the complete, version-specific source overlay to a disposable checkout.
import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = 'bef6d55cfe3f7dc17aee31a3746e505464a613af';
const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw Error('Pass a clean YTM Desk Next v1.1.6 checkout path.');
const target = resolve(process.argv[2]);
const git = (...args) => execFileSync('git', ['-C', target, ...args], { encoding: 'utf8' }).trim();
if (git('rev-parse','HEAD') !== base || JSON.parse(readFileSync(join(target,'package.json'))).version !== '1.1.6') {
  throw Error('Expected zuucha-gg/ytm-desk-next v1.1.6 at ' + base);
}
const paths = [
  'src-tauri/src/addons.rs', 'src-tauri/src/smart_fallback.rs',
  'src-tauri/src/catalog.rs', 'src-tauri/src/lib.rs', 'src-tauri/src/playback.rs',
  'src-tauri/tauri.conf.json', 'src/addons/runtime.ts', 'src/addons/labels.ts', 'src/artwork.ts',
  'src/routes/+page.svelte', 'src/routes/SettingsDialog.svelte', 'src/routes/AddonsSettings.svelte',
  'addons/ytm-smart-fallback/manifest.json', 'addons/ytm-smart-fallback/index.js',
  'addons/ytm-smart-fallback/README.md'
];
for (const path of paths) {
  const source = readFileSync(join(root, path));
  const dest = join(target, path);
  const tracked = git('ls-files', '--', path);
  if ((tracked || existsSync(dest)) && git('status','--porcelain','--',path) &&
      (!existsSync(dest) || !readFileSync(dest).equals(source))) {
    throw Error('Refusing to overwrite local edits in ' + path + '. Use a fresh checkout.');
  }
}
for (const path of paths) {
  const dest = join(target, path);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(root, path), dest);
}
console.log('Smart Fallback integrated with YTM Desk Next 1.1.6');
