// Regression v3.37: real mobile-browser click-through fixes.
// Headless Chrome at 390/360/320px found: Nautilus html min-width
// 320px overflowing its ~296px iframe at a 320px shell, Role summary
// nowrap sliding under "+ Add role", self-rating 0-9 squeezed to
// ~20px targets, archived Restore breaking mid-word.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const nau = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const app = fs.readFileSync(root + 'js/app.js', 'utf8');
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
const fail = (m) => { throw new Error(m); };
const tail = css.slice(css.lastIndexOf('v3.37'));
for (const need of ['.roles-titleblock{min-width:0}',
  '.roles-titleblock p{white-space:normal',
  '.archived-card-list .hierarchy-row{flex-wrap:wrap}',
  '.archived-card-list .hierarchy-main{flex:1 1 0;min-width:0}',
  '.archived-card-list .hierarchy-row>button:not(.hierarchy-main){white-space:nowrap',
  '@media (max-width:560px)',
  '.attention-self-rate{grid-template-columns:repeat(5,minmax(0,1fr))}',
  '.attention-self-rate>span{grid-column:1/-1}',
  '.attention-rate-btn{min-width:44px}'])
  if (!tail.includes(need)) fail('shell css missing ' + need);
const nauTail = nau.slice(nau.lastIndexOf('v3.37'));
for (const need of ['html{min-width:0}', '@media (max-width:420px)',
  '.editor-panel,.visual-panel{padding-inline:14px}'])
  if (!nauTail.includes(need)) fail('nautilus css missing ' + need);
if (!app.includes("const APP_VERSION = '3.55.0'")) fail('APP_VERSION');
if (!sw.includes("rpg-deck-v3-55-0")) fail('SW cache');
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + 'locales/' + code + '.json', 'utf8'));
  if (!d['app.version'].includes('3.55.0')) fail(code + ' version');
}
console.log('mobile-clickthrough-v337 regression: PASS');
