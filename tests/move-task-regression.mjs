// Regression v3.56: move a task to tomorrow, the weekend or next Monday.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
// Values come from another JavaScript context, so compare their content.
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const root = new URL('..', import.meta.url).pathname;
const require = createRequire(import.meta.url);
const src = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const css = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const i18n = require(root + 'nautilus/translations.js');

// A planner whose "now" can be set, with its private parts within reach.
let now = '2026-12-26T09:00:00';
class FakeDate extends Date {
  constructor(...a) { super(...(a.length ? a : [now])); }
}
function load(file, extra = {}) {
  const ctx = { console, Date: FakeDate, Intl, Math, JSON, Map, Set, setTimeout: () => 0,
    clearTimeout() {}, module: { exports: {} }, require: () => i18n, ...extra };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(file, ctx);
  return ctx;
}
assert.ok(src.includes('  const api = {'));
const planner = load(src.replace('  const api = {', `  const api = {
    use(next) { state = next; }, get state() { return state; },
    ensureJournal, moveToDay, undoMove,`)).module.exports;
const T = (id, text, more = {}) => ({ id, text, indent: 0, lineageId: id, ...more });
const start = (blocks) => {
  now = '2026-12-26T09:00:00'; // Saturday
  planner.use(planner.normalizeState({ selectedDate: '2026-12-26',
    journals: { '2026-12-26': { title: '', blocks, rolledOverFrom: null,
      createdAt: '2026-12-26T09:00:00' } } }));
};
const day = (key) => planner.state.journals[key]?.blocks.map((b) => b.text);
const arrive = (key) => { now = key + 'T09:00:00'; planner.ensureJournal(key);
  planner.state.selectedDate = key; };

// Every weekday: three later dates, never the same one twice.
for (let i = 0; i < 7; i += 1) {
  const today = planner.shiftDateKey('2026-12-21', i); // Monday onward
  const list = planner.moveChoices(today), at = (l) => list.find((c) => c.label === l)?.key;
  const wd = (key) => new Date(key + 'T12:00:00').getDay();
  assert.equal(list.length, 3); assert.equal(new Set(list.map((c) => c.key)).size, 3);
  assert.ok(list.every((c) => c.key > today));
  assert.equal(at('moveTomorrow'), planner.shiftDateKey(today, 1));
  assert.equal(wd(at('moveMonday')), 1);
  assert.ok([0, 6].includes(wd(at('moveWeekend') || at('moveNextWeekend'))));
}
const keys = (...a) => planner.moveChoices(...a).map((c) => c.key.slice(5)).join();
assert.equal(keys('2026-12-23'), '12-24,12-26,12-28');  // Wednesday
assert.equal(keys('2026-12-25'), '12-26,12-27,12-28');  // Friday: weekend = Sunday
assert.equal(keys('2026-12-26'), '12-27,12-28,01-02');  // Saturday: next weekend
assert.equal(planner.moveChoices('2026-12-26', '2026-12-28')[0].label, 'moveToday');

// The same block moves: link, history and lineage stay; progress is reset.
start([T('a', 'Fix bike 45m d50%', { rpg: { cardId: 'g', kind: 'game' }, todoJournal: { added: true } }),
  T('a1', 'Buy tube', { indent: 1 }), T('a2', 'DONE Find pump', { indent: 1 }), T('b', 'Other')]);
let undo = planner.moveToDay('a', '2026-12-28');
same([day('2026-12-26'), day('2026-12-28')],
  [['DONE Find pump', 'Other'], ['Fix bike 45m', 'Buy tube']]);
const moved = planner.state.journals['2026-12-28'].blocks[0];
assert.equal(moved.lineageId, 'a'); assert.equal(moved.rpg.cardId, 'g');
assert.equal(moved.todoJournal.added, true);

// Undo puts everything back where it was, and drops the day it made.
assert.equal(planner.undoMove(undo), true);
same(day('2026-12-26'), ['Fix bike 45m d50%', 'Buy tube', 'DONE Find pump', 'Other']);
assert.equal(day('2026-12-28'), undefined);
assert.equal(planner.undoMove(undo), false);

// It waits: not in Sunday, once on Monday, together with what was carried.
planner.moveToDay('a', '2026-12-28');
planner.ensureJournal('2026-12-28');                    // looked at early
same(day('2026-12-28'), ['Fix bike 45m', 'Buy tube']);
arrive('2026-12-27'); same(day('2026-12-27'), ['Other']);
arrive('2026-12-28'); same(day('2026-12-28'), ['Other', 'Fix bike 45m', 'Buy tube']);
planner.ensureJournal('2026-12-28'); assert.equal(day('2026-12-28').length, 3);

// Moved to Sunday, but the app is next opened on Tuesday: nothing is lost.
start([T('a', 'Fix bike'), T('b', 'Other')]);
planner.moveToDay('a', '2026-12-27');
arrive('2026-12-29'); same(day('2026-12-29').sort(), ['Fix bike', 'Other']);

// Back from a later day to Today, never twice.
start([T('a', 'Fix bike')]);
planner.moveToDay('a', '2026-12-28'); planner.state.selectedDate = '2026-12-28';
planner.moveToDay('a', '2026-12-26');
same([day('2026-12-26'), day('2026-12-28')], [['Fix bike'], []]);

// The page around the planner follows the same carry rules.
const app = fs.readFileSync(root + 'js/app.js', 'utf8');
const el = () => ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} },
  querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, setAttribute() {} });
const page = load(app.replace("document.addEventListener('DOMContentLoaded', init);", '') +
  '\n;globalThis.x = { set(j) { state = emptyState(); state.nautilus = normalizeNautilus(j); }, nau, ensureNauJournal };',
  { document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, createElement: el, body: el(), documentElement: el() },
  window: { matchMedia: () => ({ matches: false }), addEventListener() {} }, Promise, URL,
  navigator: { languages: ['en'] }, crypto: { randomUUID: () => 'u' + Math.random() },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} } }).x;
start([T('a', 'Fix bike'), T('b', 'Other')]);
planner.moveToDay('a', '2026-12-27');
page.set(JSON.parse(JSON.stringify(planner.state)));
const pageDay = (key) => [...page.nau().journals[key].blocks].map((b) => b.text);
page.ensureNauJournal('2026-12-27'); same(pageDay('2026-12-27'), ['Fix bike']);
now = '2026-12-29T09:00:00'; page.ensureNauJournal('2026-12-29');
same(pageDay('2026-12-29').sort(), ['Fix bike', 'Other']);

// Reachable by keyboard and on phones; text in all six languages.
assert.match(src, /dataset\.hotkey = "Alt\+M"/); assert.match(src, /e\.code === "KeyM"/);
assert.match(css, /\.block-move:not\(\[hidden\]\) \+ \.block-delete\{display:none\}/);
assert.match(css, /\.move-choices \.move-delete\{display:flex\}/);
for (const l of i18n.supported) for (const k of ['moveTask', 'moveToday', 'moveTomorrow',
  'moveWeekend', 'moveNextWeekend', 'moveMonday', 'movedToast', 'undo', 'tipMove']) {
  assert.ok(i18n.dictionaries[l][k], `${l} ${k}`);
  if (l !== 'en') assert.notEqual(i18n.dictionaries[l][k], i18n.dictionaries.en[k]);
}
console.log('PASS move task to another day');
