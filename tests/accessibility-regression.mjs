// Regression v3.29: accessibility layer in shell + Nautilus — type
// scale, contrast tokens, 44px targets, focus, zoom reflow, reduced
// motion, forced colors, tab keyboard, drawer trap, tooltip highlight.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const nauCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const child = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const nauHtml = fs.readFileSync(root + 'nautilus/index.html', 'utf8');
const fail = (m) => { throw new Error(m); };
for (const [name, sheet] of [['shell', css], ['nautilus', nauCss]]) {
  if (!sheet.includes('font-size:17px')) fail(name + ' base type');
  if (!sheet.includes('@media (min-width:1600px)') ||
      !sheet.includes('font-size:18px')) fail(name + ' hi-res 18px');
  if (!sheet.includes('@media (min-width:2200px)') ||
      !sheet.includes('font-size:20px')) fail(name + ' hi-res 20px');
  if ((sheet.match(/min-(height|width):44px/g) || []).length < 2)
    fail(name + ' 44px targets');
  if (!sheet.includes(':focus-visible') ||
      !sheet.includes('outline:3px')) fail(name + ' focus ring');
  if (!sheet.includes('prefers-reduced-motion')) fail(name + ' reduced motion');
  if (!sheet.includes('forced-colors')) fail(name + ' forced colors');
  if (!sheet.includes('.tip-active')) fail(name + ' tooltip highlight');
  if (!sheet.includes('has-tip-active')) fail(name + ' surrounding dim');
  // No tiny text below 0.72rem in the a11y layer tail.
  const tail = sheet.slice(sheet.lastIndexOf('font-size:17px'));
  for (const m of tail.matchAll(/font-size:\s*\.(\d+)rem/g))
    if (Number('0.' + m[1]) < 0.72) fail(name + ' tiny text .' + m[1] + 'rem');
}
// Tablist semantics + arrow/Home/End keyboard.
for (const need of ['role="tablist"', 'role="tabpanel"', 'aria-controls',
  'aria-labelledby'])
  if (!html.includes(need)) fail('tab semantics ' + need);
for (const need of ["'ArrowRight'", "'ArrowLeft'", "'Home'", "'End'"])
  if (!source.includes(need)) fail('tab keyboard ' + need);
// Nautilus drawer focus trap + return, tooltip role + aria-describedby.
if (!child.includes('settingsOpener') && !child.includes('opener'))
  fail('drawer focus return');
if (!/Tab/.test(child) || !child.includes('Escape')) fail('drawer trap keys');
if (!nauHtml.includes('role="tooltip"')) fail('nautilus tooltip role');
for (const [name, js] of [['shell', source], ['nautilus', child]]) {
  if (!js.includes('aria-describedby')) fail(name + ' aria-describedby');
  if (!js.includes('tip-active')) fail(name + ' tip-active wiring');
  if (!js.includes('pointerdown')) fail(name + ' touch tooltip');
}
console.log('accessibility regression: PASS');
