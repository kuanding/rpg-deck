// Regression v3.48: action toast on narrow screens stacks text over
// the action button at full width; the row pill squeezed a long card
// title into a screen-covering column at 320px (click-through audit).
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const fail = (m) => { throw new Error(m); };
const block = css.slice(css.indexOf('@media (max-width:420px)'));
for (const need of ['#toast{flex-direction:column', 'width:calc(100vw - 32px)',
  'border-radius:18px'])
  if (!block.includes(need)) fail('toast mobile css missing ' + need);
console.log('toast-mobile regression: PASS');
