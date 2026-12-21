// Regression v3.31: weekday heading + compact Cards flip view.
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
const today = html.slice(html.indexOf('id="view-today"'), html.indexOf('id="view-role"'));
if (!(today.indexOf('nautilus-frame') < today.indexOf('nautilus-evening') &&
      today.indexOf('nautilus-evening') < today.indexOf('today-cards')))
  fail('Cards view order');
for (const need of ['cardsViewQueue', 'deckHierarchyCards()', 'cardsViewHtml',
  'data-cards-face', "data-cards-act=\"prev\"", "data-cards-act=\"flip\"",
  "data-cards-act=\"next\"", 'gameSelfRateHtml(card)', 'journal-form today-card-journal',
  "f.front", "f.back", "f.obstacle", "f.ifThen", 'renderCardsView()'])
  if (!source.includes(need)) fail('Cards view missing ' + need);
for (const gone of ['session-order', 'session-scope', 'today-card-session',
  'buildSessionQueue', 'state.session'])
  if (html.includes(gone) || source.includes(gone)) fail('session clutter back: ' + gone);
if (!css.includes('.today-card-face')) fail('Cards CSS');
for (const code of ['en', 'zh-TW', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of ['cards.title','cards.flip','cards.previous','cards.next',
    'cards.open','cards.position','cards.empty','cards.emptySide','tip.cardsView'])
    if (!d[k]) fail(code + ' missing ' + k);
  if (!d['app.version'].includes('3.32.0')) fail(code + ' version');
}
console.log('cards-view regression: PASS');
