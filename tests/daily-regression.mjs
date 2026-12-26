// Regression v3.54: daily check-in, "Did it move?" and Looking Back.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const src = fs.readFileSync(root + 'js/app.js', 'utf8');
const nau = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const locales = Object.fromEntries(['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'].map((l) =>
  [l, JSON.parse(fs.readFileSync(root + `locales/${l}.json`, 'utf8'))]));
const el = () => ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} },
  innerHTML: '', value: 'replace', querySelector: () => null, querySelectorAll: () => [],
  contains: () => false, addEventListener() {}, setAttribute() {}, removeAttribute() {}, focus() {} });
const els = new Map(), store = new Map();
const ctx = { console, setTimeout: (f) => 0, clearTimeout() {}, Intl, Date, Math, JSON, Map, Set, Promise,
  assert, document: { getElementById: (id) => els.get(id) || els.set(id, el()).get(id),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    createElement: el, body: el(), documentElement: el(), activeElement: null },
  window: { matchMedia: () => ({ matches: false }) }, navigator: { languages: ['en'] },
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k) },
  crypto: { randomUUID: () => 'id-' + (ctx.n = (ctx.n || 0) + 1) }, CSS: { escape: String }, URL, Blob: class {} };
vm.createContext(ctx);
await vm.runInContext(src.replace("document.addEventListener('DOMContentLoaded', init);", '') + `
;(async () => {
  locale = ${JSON.stringify(locales.en)}; localeCode = 'en'; allLocales = { en: locale };
  state = emptyState(); state.onboarded = true;
  const T = todayKey(), Y = addDaysKey(T, -1), stars = () =>
    nau().journals[T].blocks.filter((b) => b.text.startsWith('★'));
  ensureNauJournal(T).blocks.push(normalizeNauBlock({ id: 'x', text: 'Other' }));

  // The step is one starred todo at the top; rewording never adds a second.
  setDailyThing('My bok'); writeDay(T).step = 'Write a line'; syncStepTodo();
  assert.equal(nau().journals[T].blocks[0].text, '★ Write a line');
  writeDay(T).step = 'Write two lines'; syncStepTodo();
  assert.equal(stars().length, 1); assert.equal(stars()[0].text, '★ Write two lines');
  setDailyThing('My book'); assert.equal(state.things.length, 1); // typo fixed

  // Ticking the star counts; an answer given by hand wins.
  assert.equal(didMove(T), false);
  stars()[0].text = 'DONE ★ Write two lines'; assert.equal(dayMoved(T), 'little');
  setMoved(T, 'none'); assert.equal(didMove(T), false);
  setMoved(T, 'done'); assert.equal(state.things[0].doneAt, T); assert.equal(state.focus, '');
  setMoved(T, 'lot'); assert.equal(state.things[0].doneAt, ''); assert.equal(state.focus, state.things[0].id);

  // An unfinished star carried from yesterday is reworded, not doubled.
  state.nautilus = normalizeNautilus({ journals: { [Y]: { blocks: [{ id: 'a', lineageId: 'L', text: '★ Old step' }] } } });
  state.daily = { [Y]: { ...blankDay(), thingId: state.things[0].id, step: 'Old step', todoId: 'L' } };
  ensureNauJournal(T); assert.equal(carriedStep().day.step, 'Old step');
  writeDay(T).step = 'New step'; syncStepTodo();
  assert.equal(stars().length, 1); assert.equal(readDay(T).todoId, 'L');
  // Another title, once the first has a history, is another thing.
  setDailyThing('Get fit'); assert.equal(state.things.length, 2);
  assert.ok(dailyHtml().includes('daily-before') && dailyHtml().includes('data-daily-move'));

  // Looking back: counted from the first check-in, compared like with like.
  state.daily = {};
  for (let i = 0; i < 6; i++) state.daily[addDaysKey(T, -i)] =
    { ...blankDay(), grateful: ['G' + i], moved: i % 2 ? 'none' : 'little', step: 'S' + i };
  assert.deepEqual([backMomentum(14).moved, backMomentum(14).days.length, backMomentum(14).before], [3, 6, null]);
  assert.deepEqual([backMomentum(3).moved, backMomentum(3).before], [2, 1]);
  backRange = 3; assert.equal((backGratefulHtml(backDays()).match(/G\\d/g) || []).join(), 'G0,G1,G2');
  state.daily[T].grateful = ['<img src=x>']; assert.ok(!backGratefulHtml(backDays()).includes('<img'));

  // Backups carry it; a file from before the check-in never erases it.
  const file = (o) => ({ text: async () => JSON.stringify(o) });
  const full = JSON.parse(JSON.stringify(buildSharedBackup()));
  const old = JSON.parse(JSON.stringify(full)); for (const k of ['daily', 'things', 'focus']) delete old.rpg[k];
  const days = () => Object.keys(state.daily).length;
  await importBackup(file(old), 'replace'); assert.equal(days(), 6);
  state.daily = {}; state.things = []; await importBackup(file(full), 'replace');
  assert.equal(days(), 6); assert.equal(state.things.length, 2);
  state.daily = { [T]: { ...blankDay(), grateful: ['mine'] } }; await importBackup(file(full), 'merge');
  assert.equal(days(), 6); assert.equal(state.daily[T].grateful[0], 'mine');
  await startWith([]); assert.equal(days(), 6);

  // v3.55: three boxes that save by themselves, no button to press, and
  // an open writing space that keeps paragraphs.
  state.daily = {}; dailyFold = null;
  const page = dailyHtml();
  assert.ok(!page.includes('class="primary"') && !page.includes('type="submit"'));
  assert.equal(page.split('class="daily-part').length - 1, 3);
  assert.equal(page.split('data-daily-saved').length - 1, 3);
  assert.ok(!/<textarea data-daily-field="mind"[^>]*hidden/.test(page));
  const long = 'One\\n\\n' + 'x'.repeat(3000);
  assert.equal(normalizeDaily({ [T]: { mind: long } })[T].mind, long);
  // Folded by hand, or on reopening with all three filled; one is not enough.
  const folded = (d) => { state.daily = { [T]: { ...blankDay(), ...d } }; dailyFold = null; return !dailyIsOpen(T); };
  assert.equal(folded({ mind: 'a' }), false);
  assert.equal(folded({ mind: 'a', grateful: ['b'], step: 'c' }), true);
  assert.equal(folded({ done: true }), true);
  // While typing, a linked step waits to be finished before it is journaled.
  state.cards = [normalizeCard({ id: 'g', sourceLocale: 'en', texts: { en: { title: 'G', category: 'Game' } } })];
  state.things = []; state.focus = ''; state.daily = {}; state.nautilus = normalizeNautilus({});
  setDailyThing('Book'); state.things[0].cardId = 'g';
  writeDay(T).step = 'Wri'; syncStepTodo({ typing: true }); assert.equal(cardById('g').journal.length, 0);
  writeDay(T).step = 'Write'; syncStepTodo(); assert.equal(stars().length, 1); assert.equal(stars()[0].rpg.cardId, 'g');
  assert.ok(JSON.stringify(cardById('g').journal).includes('Write'));

  // Damaged data is cleaned, not trusted.
  const bad = normalizeDaily({ nope: {}, [T]: { mood: ['ok', 'x'], grateful: ['a', '', 'b', 'c', 'd'], moved: 'x' } });
  assert.equal(JSON.stringify([Object.keys(bad).length, bad[T].mood, bad[T].grateful, bad[T].moved]),
    JSON.stringify([1, ['ok'], ['a', 'b', 'c'], '']));
  await storageClear(); assert.equal(localStorage.getItem('rpg-nautilus-shared-rpg'), null);
})()`, ctx);
assert.ok(nau.includes('data.first ? "unshift" : "push"') && nau.includes('data.update'));
for (const k of Object.keys(locales.en).filter((x) => /^(daily|back|life)\./.test(x)))
  for (const l in locales) assert.deepEqual((locales[l][k].match(/\{\w\}/g) || []).sort(),
    (locales.en[k].match(/\{\w\}/g) || []).sort(), l + ' ' + k);
console.log('daily regression passed');
