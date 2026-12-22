// Regression v3.27: theme/CSS + locale layout audit.
// One Nautilus visual system; theme+language sync parent <-> embed;
// en/zh-TW/zh-CN/ja/ko/th parity (RPG + Nautilus); long labels wrap instead
// of truncating; tooltips scroll; muted contrast >= 4.5:1.
// Run: node tests/theme-locale-regression.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = new URL('..', import.meta.url).pathname;
const read = (f) => fs.readFileSync(root + f, 'utf8');
const css = read('css/styles.css'), nauCss = read('nautilus/styles.css');
const source = read('js/app.js'), nauJs = read('nautilus/app.js');
const sw = read('sw.js');
const fail = (m) => { throw new Error(m); };

// Locale parity + placeholders, both dictionaries.
const codes = ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'];
const loc = Object.fromEntries(codes.map((c) =>
  [c, JSON.parse(read(`locales/${c}.json`))]));
const keys = Object.keys(loc.en).sort().join(',');
for (const c of codes) {
  if (Object.keys(loc[c]).sort().join(',') !== keys) fail(c + ' parity');
  if (!loc[c]['app.version'].includes('3.51.0')) fail(c + ' version');
  for (const k of Object.keys(loc.en)) {
    const ph = (v) => [...String(v).matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1]).sort().join(',');
    if (typeof loc.en[k] === 'string' && ph(loc[c][k]) !== ph(loc.en[k]))
      fail(`${c} placeholder ${k}`);
  }
}
const nau = require(root + 'nautilus/translations.js').dictionaries;
const nauKeys = Object.keys(nau.en).sort().join(',');
for (const c of codes)
  if (Object.keys(nau[c]).sort().join(',') !== nauKeys)
    fail('nautilus ' + c + ' parity');

// Theme/language bridge both ways, no echo loop.
for (const need of ['rpg-nautilus-preferences', 'sendPreferencesToNautilus',
  'applyNautilusPreferences', 'nauPreferences()'])
  if (!source.includes(need)) fail('parent bridge missing ' + need);
if (!nauJs.includes('"rpg-nautilus-preferences"'))
  fail('nautilus preferences handler missing');
if (!source.includes('...nauPreferences()'))
  fail('seed does not apply parent preferences');

// Locale typography in both stylesheets.
for (const sheet of [css, nauCss]) {
  for (const lang of ['zh-TW', 'zh-CN', 'ja', 'ko', 'th'])
    if (!sheet.includes(`[lang="${lang}"]`)) fail('lang css ' + lang);
  if (!sheet.includes('Noto Sans Thai')) fail('thai font stack');
  if (!/overflow-wrap:anywhere/.test(sheet)) fail('wrap-anywhere missing');
}
// Wrapping, not truncation, on primary bars; tooltip scrolls.
if (css.includes('.today-actions') || css.includes('.self-actions'))
  fail('removed session action bars remain in CSS');
if (!/\.tooltip\{[^}]*overflow-y:auto/.test(css.slice(css.indexOf('v3.27'))))
  fail('tooltip does not scroll');
if (!css.includes('.tabs button{min-width:0')) fail('tabs min-width');
// Nautilus muted contrast on canvas (was #73807b = 3.65:1).
if (nauCss.includes('--muted: #73807b')) fail('low-contrast muted remains');
if (!nauCss.includes('--muted:#44554e')) fail('muted contrast fix missing');
if (!nauCss.includes('html.embedded #settings-button{position:static}'))
  fail('embedded gear still fixed on mobile');
// Dark theme variables exist in both sheets.
for (const sheet of [css, nauCss])
  if (!sheet.includes('#111816') || !sheet.includes('#63c7ba'))
    fail('dark Nautilus palette missing');
// Version / cache.
if (!source.includes("const APP_VERSION = '3.51.0'")) fail('APP_VERSION');
if (!sw.includes("const CACHE = 'rpg-deck-v3-51-0'")) fail('SW cache');
console.log('theme-locale regression: PASS');
