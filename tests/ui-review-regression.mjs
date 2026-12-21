// Regression v3.30: UI review — one Today, type rebalance, no
// checkbox/text overlap, save-state wrap, NOW dark contrast,
// spiral label collision pass.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const nauCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const shellCss = fs.readFileSync(root + 'css/styles.css', 'utf8');
const child = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const fail = (m) => { throw new Error(m); };
const tail = nauCss.slice(nauCss.lastIndexOf('v3.30'));
if (!tail.includes('.today-pill{display:none')) fail('pill hidden');
if (!child.includes('getElementById("date-label").hidden = true')) fail('pill JS hidden');
if (!child.includes('getElementById("today-button").hidden')) fail('today button conditional');
if (!tail.includes('grid-template-columns:44px 44px')) fail('grid matches 44px targets');
if (!tail.includes('.task-toggle::before')) fail('checkbox visual inside hit area');
if (!tail.includes('background:var(--paper);color:var(--ink)')) fail('NOW card theme bg');
if (!tail.includes('.save-state{') || !tail.includes('overflow-wrap:anywhere')) fail('save wrap');
if (!tail.includes('clamp(30px,3vw,40px)')) fail('h1 rebalanced');
if (!shellCss.includes('font-size:16px')) fail('shell base 16');
if (!child.includes('placements') || !child.includes('side[index - 1].y + 34'))
  fail('spiral label collision pass');
if (!child.includes('598')) fail('spiral labels clamped in viewBox');
console.log('ui-review regression: PASS');
const shellJs = fs.readFileSync(root + 'js/app.js', 'utf8');
if (shellJs.includes("['f', 'ie']")) fail('dead ie wiring crashes init');
