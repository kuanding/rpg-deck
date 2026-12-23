// Regression v3.31/v3.34: weekday heading + Cards flip view in its own tab.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const html = fs.readFileSync(root + 'index.html', 'utf8');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const nau = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const fail = (m) => { throw new Error(m); };
const heading = nau.slice(nau.indexOf('function formatDateHeading'),
  nau.indexOf('function formatDateFull'));
if (!heading.includes('weekday: "long"') || /year:|month:|\bday:/.test(heading))
  fail('heading is not weekday-only');
if (!nau.includes('const date = formatDateFull(state.selectedDate)'))
  fail('summary lost full date');
if (!nau.includes('document.getElementById("journal-date").value = state.selectedDate'))
  fail('date input lost full date');
const tabs = [...html.matchAll(/data-view="([^"]+)"/g)].map((m) => m[1]);
if (tabs.join(',') !== 'today,cards,role,purpose,game,settings')
  fail('tab order ' + tabs);
const today = html.slice(html.indexOf('id="view-today"'), html.indexOf('id="view-cards"'));
if (!(today.indexOf('nautilus-frame') < today.indexOf('nautilus-evening')) ||
    today.includes('id="cards-view"') || today.includes('id="today-cards"'))
  fail('Today must be Nautilus + evening only');
const cards = html.slice(html.indexOf('id="view-cards"'), html.indexOf('id="view-role"'));
if (!cards.includes('id="cards-view"') || !html.includes('id="tab-cards"') ||
    !html.includes('aria-controls="view-cards"'))
  fail('Cards tab/view missing');
const settingsTab = html.match(/<button[^>]*id="tab-settings"[^>]*>([\s\S]*?)<\/button>/)?.[0] || '';
if (!settingsTab.includes('<svg') || !settingsTab.includes('aria-hidden="true"') ||
    !settingsTab.includes('aria-label="Settings"') ||
    !settingsTab.includes('data-i18n-aria-label="nav.settings"') ||
    !settingsTab.includes('data-tip="tip.settings"') ||
    />\s*Settings\s*</.test(settingsTab) || settingsTab.includes('data-i18n="nav.settings"'))
  fail('Settings tab is not icon-only with aria label/tooltip');
if (!source.includes("if (name === 'cards') renderCardsView();") ||
    !source.includes("'today', 'cards', 'role'") ||
    source.includes("$('today-cards')"))
  fail('Cards routing/render wiring');
for (const need of ['cardsViewQueue', 'deckHierarchyCards()', 'cardsViewHtml',
  'data-cards-face', "data-cards-act=\"prev\"", "data-cards-act=\"flip\"",
  "data-cards-act=\"next\"", 'gameSelfRateHtml(card)', 'journal-form today-card-journal',
  "f.front", "f.back", "f.obstacle", "f.ifThen", 'renderCardsView()'])
  if (!source.includes(need)) fail('Cards view missing ' + need);
for (const gone of ['session-order', 'session-scope', 'today-card-session',
  'buildSessionQueue', 'state.session'])
  if (html.includes(gone) || source.includes(gone)) fail('session clutter back: ' + gone);
if (!css.includes('.today-card-face')) fail('Cards CSS');
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of ['cards.title','cards.flip','cards.previous','cards.next',
    'cards.open','cards.position','cards.empty','cards.emptySide','tip.cardsView','nav.cards','nav.settings'])
    if (!d[k]) fail(code + ' missing ' + k);
  if (!d['app.version'].includes('3.53.0')) fail(code + ' version');
}
console.log('cards-view regression: PASS');
