// Regression v3.31.0: real-browser click-through fixes.
// 1) [hidden] must beat author display rules (button inline-flex,
//    desktop #view-settings grid) or hidden controls/views render.
// 2) Picker options must not flex-shrink below content height
//    (long titles overlapped neighbouring rows).
// 3) Nautilus link chip must not squeeze todo text on narrow rows.
// Run: node tests/clickthrough-fixes-regression.mjs
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const nauCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
const fail = (m) => { throw new Error(m); };

if (!/\[hidden\]\{display:none !important\}/.test(css))
  fail('[hidden] guard missing');
const pickerOption = css.match(/\.picker-option\{[^}]*\}/)?.[0] || '';
if (!/flex:none/.test(pickerOption)) fail('picker-option flex:none missing');
if (!/\.picker-group\{flex:none\}/.test(css)) fail('picker-group flex:none missing');
if (!nauCss.includes('minmax(140px, 1fr) minmax(0, auto)'))
  fail('nautilus chip row text minimum missing');
if (!nauCss.includes('.block-row.has-rpg-chip{grid-template-columns:44px 44px minmax(0,1fr) auto}'))
  fail('nautilus chip row small-screen reflow missing');
const chip = nauCss.match(/\.rpg-link-chip \{[^}]*\}/)?.[0] || '';
if (!/min-width: 0/.test(chip)) fail('rpg-link-chip min-width:0 missing');
if (!source.includes("const APP_VERSION = '3.51.0'")) fail('APP_VERSION');
if (!sw.includes("const CACHE = 'rpg-deck-v3-51-0'")) fail('SW cache');
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  if (!d['app.version'].includes('3.51.0')) fail(code + ' version');
}
console.log('clickthrough-fixes regression: PASS');
