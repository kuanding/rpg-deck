// Regression v3.53: do first, edit second; evening review folded by day.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const src = fs.readFileSync(root + 'js/app.js', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const pick = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

// Doing (todo) comes before editing (fields) on every card page.
assert.ok(!/cardDetailFieldsHtml\((role|purpose|game|card)\)\}\s*\$\{cardTodoFormHtml/.test(src));
assert.equal(src.match(/cardTodoFormHtml\((role|purpose|game|card)\)\}\s*\$\{cardDetailFieldsHtml/g).length, 4);

// Back, obstacle and plan stay on the page inside one group.
const fields = pick('function cardDetailFieldsHtml', 'function gameSelfRateHtml');
const more = fields.slice(fields.indexOf('data-card-more'), fields.indexOf('card-detail-links'));
for (const f of ["field('back'", "field('obstacle'", "field('ifThen'"]) assert.ok(more.includes(f), f);
for (const f of ["'whyMatters'", "field('front'", 'data-detail-field="title"'])
  assert.ok(fields.indexOf(f) < fields.indexOf('data-card-more'), f);

// The status bar is hidden only when there is nothing to report.
const idle = vm.runInNewContext(pick('const isIdleDraft', 'function detailSaveBarHtml') + ';isIdleDraft');
const clean = { dirty: false, saving: false, savedAt: '', error: false };
assert.equal(idle(clean), true);
for (const on of [{ dirty: true }, { saving: true }, { savedAt: 'x' }, { error: true }])
  assert.equal(idle({ ...clean, ...on }), false);
assert.ok(css.includes('.detail-save-bar.is-idle{display:none}'));

// Evening: closed by day, open from 17:00, a manual choice lasts until the change.
const ev = vm.runInNewContext('(()=>{' + pick('const EVENING_HOUR', 'function nauEveningStripHtml') +
  ';return{open:eveningIsOpen,choose:(c)=>{eveningChoice=c}}})()');
const at = (h) => new Date(2026, 0, 5, h);
assert.equal(ev.open(at(9)), false); assert.equal(ev.open(at(16)), false);
assert.equal(ev.open(at(17)), true); assert.equal(ev.open(at(23)), true);
ev.choose({ open: true, evening: false }); assert.equal(ev.open(at(10)), true);
ev.choose({ open: false, evening: false }); assert.equal(ev.open(at(18)), true);
ev.choose({ open: false, evening: true }); assert.equal(ev.open(at(18)), false);

// Evening list: ends at six, keeps a row rated here in place, leaves out
// resting Games rated elsewhere, and always shows Games with todos.
{
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'resting'];
  const rated = new Set(['resting']);
  const list = vm.runInNewContext('(()=>{' + pick('const EVENING_GAMES', 'function nauEveningStripHtml') +
    ';return (m)=>eveningGames(new Set(m)).map((c)=>c.id).join("")})()', {
    liveCards: () => ids.map((id) => ({ id })), isGameCard: () => true, todayKey: () => 'k',
    attentionInfo: (card) => ({ card, cooling: rated.has(card.id) }),
    compareAttention: (x, y) => rated.has(x.card.id) - rated.has(y.card.id),
    selfRatingRecord: (id) => rated.has(id) });
  assert.equal(list([]), 'abcdef');
  rated.add('b'); assert.equal(list([]), 'abcdef');
  for (const id of 'acdef') rated.add(id);
  assert.equal(list([]), 'abcdef');
  assert.equal(list(['h']), 'abcdefh');
}

for (const l of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${l}.json`, 'utf8'));
  for (const k of ['card.frontSide', 'card.more', 'hierarchy.changeLinks', 'nau.evening', 'nau.eveningHelp'])
    assert.ok(d[k], l + ' ' + k);
  assert.ok(d['card.moreFilled'].includes('{n}'), l);
  // The tab and its page share one name, and it is not just "cards".
  assert.equal(d['nav.cards'], d['cards.title'], l);
  assert.ok(d['hotkeys.tabs'].includes(d['nav.cards']), l + ' shortcut list');
  assert.ok(!/^(Cards|卡片|カード|카드|การ์ด)$/.test(d['nav.cards']), l);
}
console.log('do-first regression passed');
