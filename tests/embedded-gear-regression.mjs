// Regression v3.32: embedded Nautilus settings gear overlays the
// corner instead of reserving an empty topbar row.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const html = fs.readFileSync(root + 'nautilus/index.html', 'utf8');
const app = fs.readFileSync(root + 'js/app.js', 'utf8');
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
const fail = (m) => { throw new Error(m); };
const tail = css.slice(css.lastIndexOf('v3.32'));
if (!tail.includes('html.embedded .topbar{')) fail('embedded topbar rule');
if (!tail.includes('position:absolute;top:8px;right:12px')) fail('topbar overlays corner');
if (!tail.includes('min-height:0;height:44px')) fail('no reserved row height');
if (!tail.includes('padding:0;border:0;background:transparent')) fail('empty bar chrome removed');
if (!tail.includes('html.embedded .workspace{min-height:100vh}')) fail('workspace reclaims height');
if (!tail.includes('flex:0 0 44px;width:44px;height:44px')) fail('gear 44px target');
if (!tail.includes('html.embedded .now-summary{margin-right:64px}')) fail('NOW clearance');
if (!tail.includes(':has(#today-button:not([hidden]))')) fail('Today-button clearance');
if (!tail.includes('html.embedded .mobile-settings-button{display:none')) fail('single gear on mobile');
// Drawer + gear wiring preserved.
for (const id of ['settings-button', 'settings-drawer', 'today-button'])
  if (!html.includes(`id="${id}"`)) fail('missing ' + id);
if (!html.includes('aria-controls="settings-drawer"')) fail('gear controls drawer');
if (!app.includes("const APP_VERSION = '3.49.0'")) fail('APP_VERSION');
if (!sw.includes("const CACHE = 'rpg-deck-v3-49-0'")) fail('SW cache');
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + 'locales/' + code + '.json', 'utf8'));
  if (!d['app.version'].includes('3.49.0')) fail(code + ' version');
}
console.log('embedded-gear regression: PASS');
