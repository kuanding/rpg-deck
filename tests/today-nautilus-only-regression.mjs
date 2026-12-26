// Regression v3.31/v3.34: Today = Nautilus + evening strip; Cards is its own tab. No card
// session/flip/self/summary/auto-advance UI, code, locales or extra tab;
// legacy session imports are ignored; exports omit session.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const html = fs.readFileSync(root + 'index.html', 'utf8');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const fail = (m) => { throw new Error(m); };
const tabs = [...html.matchAll(/data-view="([^"]+)"/g)].map((m) => m[1]);
if (tabs.join(',') !== 'today,cards,role,purpose,game,settings') fail('tabs ' + tabs);
const today = html.slice(html.indexOf('id="view-today"'),
  html.indexOf('id="view-cards"'));
for (const need of ['id="nautilus-frame"', 'id="nautilus-evening"'])
  if (!today.includes(need)) fail('today missing ' + need);
if (!(today.indexOf('nautilus-frame') < today.indexOf('nautilus-evening')) ||
    today.includes('cards-view') || today.includes('today-cards'))
  fail('today order / Cards leaked into Today');
for (const gone of ['today-card-session', 'today-self',
  'today-summary', 'btn-prev', 'btn-next', 'btn-flip', 'btn-skip',
  'setting-auto-advance', 'session-order', 'session-scope'])
  if (html.includes(gone)) fail('session UI remains: ' + gone);
for (const gone of ['buildSessionQueue', 'currentSessionCard',
  'normalizeSession', 'renderCardFace', 'rotationInfo', 'rotationCounts',
  'autoAdvance', 'state.session', 'sessionOrder', 'sessionScope'])
  if (source.includes(gone)) fail('session code remains: ' + gone);
for (const gone of ['.today-self', '.session-controls',
  '#today-card-session'])
  if (css.includes(gone)) fail('session css remains: ' + gone);
// Kept: evening rating, Game detail rating/journal, rotation, todo form.
for (const need of ['nauEveningStripHtml', 'gameSelfRateHtml',
  'journalHtml', 'COOLDOWN_DAYS = 2', 'cardTodoFormHtml',
  'addTodoFromCard'])
  if (!source.includes(need)) fail('kept feature missing: ' + need);
// Exports omit session in both apps; DATA_FORMAT documents legacy ignore.
const child = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
if (/session\s*:/.test(source.slice(source.indexOf('function buildSharedBackup'),
    source.indexOf('function buildSharedBackup') + 1200)))
  fail('parent export writes session');
const fmt = fs.readFileSync(root + 'DATA_FORMAT.md', 'utf8');
if (!/session/i.test(fmt) || !/legacy|ignored/i.test(fmt))
  fail('DATA_FORMAT legacy session note missing');
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of Object.keys(d))
    if (/^session\.|^today\.(flip|self|summary)/.test(k))
      fail(code + ' dead locale key ' + k);
  if (!d['app.version'].includes('3.56.0')) fail(code + ' version');
}
console.log('today-nautilus-only regression: PASS');
