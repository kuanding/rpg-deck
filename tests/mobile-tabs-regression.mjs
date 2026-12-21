// Regression v3.34: mobile widths — six tabs one row, gear touch
// target, Cards actions wrap without overflow.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const fail = (m) => { throw new Error(m); };
const tabs = [...html.matchAll(/data-view="([^"]+)"/g)].map((m) => m[1]);
if (tabs.join(',') !== 'today,cards,role,purpose,game,settings') fail('tabs ' + tabs);
const mobile = css.slice(css.lastIndexOf('Mobile nav:'));
for (const need of ['@media (max-width:760px)', 'flex-wrap:nowrap',
  '.tabs button{flex:1 1 0;min-width:0;min-height:48px',
  '.tabs .tab-settings-icon{flex:0 0 48px',
  '.today-cards-actions button{flex:1 1 42%;min-height:48px}',
  '@media (max-width:360px)', '.tabs .tab-settings-icon{flex-basis:44px}'])
  if (!mobile.includes(need)) fail('mobile css missing ' + need);
if (!html.includes('class="tab-settings-icon"') ||
    !html.includes('data-i18n-aria-label="nav.settings"'))
  fail('settings icon tab');
console.log('mobile-tabs regression: PASS');
