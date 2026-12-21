// Regression v3.33: real-browser click-through fixes.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const shellCss = fs.readFileSync(root + 'css/styles.css', 'utf8');
const nauCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const nau = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const fail = (m) => { throw new Error(m); };
// Guide card must not be trapped in a stacking context under highlight (71)
if (/\.guide\{[^}]*z-index/.test(shellCss)) fail('guide stacking context traps card');
if (!shellCss.includes('.guide-backdrop{position:fixed; inset:0; z-index:70')) fail('backdrop z70');
if (!shellCss.includes('z-index:73; width:min(360px')) fail('guide card z73');
// add-block: ensureJournal returns meta, journal read from state
if (nau.includes('const journal = ensureJournal')) fail('add-block journal lookup');
if (!nau.includes('const journal = state.journals[data.dateKey]')) fail('add-block journal from state');
// Spiral labels: top layer + 34px separation + halo
if (!nau.includes('spiral-labels')) fail('label layer');
if (!nau.includes('side[index - 1].y + 34')) fail('label separation 34');
if (!nauCss.includes('paint-order:stroke')) fail('label halo');
// Phone embedded back-to-Today visible (hidden attr still wins via !important rule)
if (!nauCss.includes('html.embedded #today-button{display:inline-flex')) fail('phone today button');
if (!nauCss.includes('#today-button[hidden]{display:none !important}')) fail('today hidden rule');
const shell = fs.readFileSync(root + 'js/app.js', 'utf8');
if (!shell.includes('hierPurposeId')) fail('hierarchy selection separate');
if (!nau.includes('if (saveTimer) saveState(true)')) fail('beforeunload flush only pending');
if (!nau.includes('getClientRects().length')) fail('textarea hidden resize guard');
console.log('clickthrough-v333 regression: PASS');
