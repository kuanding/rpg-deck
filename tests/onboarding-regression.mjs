/* First steps: four questions -> linked cards + one todo. Added to the
   deck, never replacing it; same titles reused; 9/3/3 respected. */
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const read = (f) => fs.readFileSync(root + f, 'utf8');
const source = read('js/app.js'), html = read('index.html'), css = read('css/styles.css');
const codes = ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'];
const locales = Object.fromEntries(codes.map((c) => [c, JSON.parse(read(`locales/${c}.json`))]));

/* ideas: same shape everywhere, unique inside a language, no empty text */
for (const code of codes) {
  const areas = locales[code]['start.areas'];
  assert.equal(areas.length, 8, code);
  const seen = { role: [], purpose: [], game: [] };
  areas.forEach((a, i) => {
    const en = locales.en['start.areas'][i];
    assert.ok(a.want && a.role, code); seen.role.push(a.role);
    assert.equal(a.purposes.length, 2); seen.purpose.push(...a.purposes);
    assert.equal(a.games.length, 3);
    a.games.forEach(([title, step, minutes], g) => {
      assert.ok(title && step, code); seen.game.push(title);
      assert.equal(minutes, en.games[g][2], `${code} minutes`);
      assert.ok([5, 10, 15, 20, 30, 45, 60].includes(minutes));
    });
  });
  for (const [k, list] of Object.entries(seen)) {
    assert.ok(list.every((x) => x.trim() && x.length <= 120), `${code} ${k}`);
    assert.equal(new Set(list).size, list.length, `${code} duplicate ${k}`);
  }
  for (const k of ['onboarding.title', 'onboarding.body', 'onboarding.guidedNote'])
    assert.ok(!/Nautilus/.test(locales[code][k]), `${code} ${k} names Nautilus`);
  assert.ok(locales[code]['start.purpose.hint'].includes('{role}'));
  assert.ok(locales[code]['start.game.hint'].includes('{max}'));
}
/* every start.* key used in code or markup exists */
for (const [, key] of (source + html).matchAll(/['"](start\.[a-zA-Z0-9.]+)['"]/g))
  if (key !== 'start.areas' && key !== 'start.unsure') assert.ok(key in locales.en, key);
for (const step of ['role', 'purpose', 'game', 'step']) for (const part of ['title', 'hint', 'placeholder'])
  assert.ok(locales.en[`start.${step}.${part}`], step + part);
for (const id of ['btn-start-guided', 'start-language', 'start-flow', 'btn-find-role', 'btn-find-role-help'])
  assert.ok(html.includes(`id="${id}"`), id);
assert.ok(html.indexOf('btn-start-guided') < html.indexOf('btn-start-template'), 'guided first');
assert.ok(css.includes('#view-onboarding:not([hidden])) .tabs{display:none}'));

class El { constructor() { this.dataset = {}; this.style = {}; this.value = ''; this.innerHTML = '';
  this.textContent = ''; this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; }
  addEventListener() {} setAttribute() {} removeAttribute() {} querySelector() { return new El(); }
  querySelectorAll() { return []; } focus() {} scrollIntoView() {} }
const els = new Map(), store = new Map();
const ctx = { console, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise, crypto: globalThis.crypto,
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  navigator: { language: 'en', languages: ['en'] }, requestAnimationFrame() {},
  document: { getElementById: (id) => { if (!els.has(id)) els.set(id, new El()); return els.get(id); },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: new El(),
    body: new El(), createElement: () => new El() } };
ctx.window = { addEventListener() {}, scrollTo() {}, innerWidth: 390, innerHeight: 800 };
vm.createContext(ctx);
vm.runInContext(source, ctx);
ctx.assert = assert; ctx.LOC = locales;
await vm.runInContext(`(async () => {
  allLocales = LOC; locale = LOC.en; localeCode = 'en'; state = emptyState();
  save = async () => {};
  const answer = (role, purpose, games, todo = '', todoGame = '', minutes = 10) =>
    { start = { step: 3, role, purpose, games, todo, todoGame, minutes }; startDone = null; };
  const area = startAreas()[0];
  const titles = (kind) => liveCards().filter((c) => categoryKind(c) === kind).map((c) => c.title);

  // first run: a chain, one todo, no demo plan, tour not needed
  answer(area.role, area.purposes[0], [area.games[0][0], 'My own game'], 'Walk', 'My own game', 15);
  await finishStart(true);
  assert.equal(state.onboarded, true);
  assert.equal(state.cards.length, 4);
  const [role, purpose, g1, g2] = state.cards;
  assert.deepEqual([...purpose.links.roleIds], [role.id]);
  assert.deepEqual([...g1.links.purposeIds, ...g2.links.purposeIds], [purpose.id, purpose.id]);
  let blocks = nau().journals[todayKey()].blocks;
  assert.deepEqual(blocks.map((b) => [b.text, b.rpg.cardId]).flat(), ['Walk 15m', g2.id]);
  assert.ok(JSON.parse(localStorage.getItem(NAU_LS_KEY)).journals[todayKey()], 'real today, so no demo todos');
  assert.ok(localStorage.getItem(LS_GUIDE)); assert.equal(localStorage.getItem(LS_START), null);
  assert.ok(isDefaultField(role, 'front') && !isDefaultField(role, 'title'), 'title is theirs, blanks stay marked');

  // same answers again (other case/spacing): nothing doubled
  answer('  ' + area.role.toUpperCase(), area.purposes[0], [area.games[0][0]], 'Walk 15m', area.games[0][0]);
  start.role = startText(start.role);
  await finishStart(true);
  assert.equal(state.cards.length, 4);
  // skipping the step still works
  answer(area.role, area.purposes[1], [area.games[1][0]]);
  await finishStart(false);
  assert.equal(state.cards.length, 6); assert.equal(startDone.todo, '');

  // limits: 3 Games per Purpose, 3 Purposes per Role, 9 Roles
  answer(area.role, area.purposes[0], ['a', 'b']);
  assert.equal(startGameRoom(), 1); assert.equal(startProblem('game'), limitMessage('gameFull'));
  state.cards.push(normalizeCard({ title: 'Third', category: 'Purpose', links: { roleIds: [role.id] } }, 9));
  answer(area.role, 'Fourth', ['a']);
  assert.equal(startProblem('purpose'), limitMessage('purposeFull'));
  const count = state.cards.length;
  await finishStart(true);
  assert.equal(state.cards.length, count, 'nothing half-made when a limit is hit');
  for (let i = 0; i < 8; i += 1) state.cards.push(normalizeCard({ title: 'R' + i, category: 'Role' }, 20 + i));
  answer('Tenth', 'x', ['a']);
  assert.equal(startProblem('role'), limitMessage('roleFull'));
  start.role = 'R3'; assert.equal(startProblem('role'), '');

  // changing the role drops suggestions for the old one, keeps typed words
  answer(area.role, area.purposes[0], [area.games[0][0], 'Typed']);
  setStartAnswer('role', startAreas()[3].role);
  assert.equal(start.purpose, ''); assert.deepEqual([...start.games], ['Typed']);
  answer(area.role, 'Typed why', ['Typed']); setStartAnswer('role', 'Other');
  assert.equal(start.purpose, 'Typed why');
  // ideas follow the area, in any language; own words get one per area
  answer(LOC.ja['start.areas'][2].role, '', []);
  assert.equal(startIdeasFor('purpose')[0].text, startAreas()[2].purposes[0]);
  answer('Own words', '', []); assert.equal(startIdeasFor('purpose').length, 8);

  // draft: survives a refresh, never opens past a missing answer, bad data ignored
  answer('Me', '', []); saveStartDraft(); assert.equal(readStartDraft().step, 1);
  answer('Me', 'Why', ['a', 'b', 'c', 'd']); saveStartDraft();
  assert.equal(readStartDraft().step, 3); assert.equal(readStartDraft().games.length, 3);
  for (const bad of ['{', '[]', '"x"', '{"role":5,"games":"x","step":"z"}', '{"step":3}']) {
    localStorage.setItem(LS_START, bad); readStartDraft();
  }
  assert.equal(readStartDraft(), null);

  // examples: added next to them, untouched ones can be put away
  state = emptyState(); state.cards = templateCards(); state.onboarded = true;
  answer(area.role, area.purposes[0], [area.games[0][0]]);
  await finishStart(false);
  assert.equal(state.cards.length, 16); assert.equal(untouchedExamples().length, 13);
  const game = state.cards.find((c) => c.templateId && isGameCard(c) && c.links.purposeIds.length);
  checkin().selfRatings[game.id] = { rating: 5 };
  const left = untouchedExamples().map((c) => c.id);
  assert.ok(!left.includes(game.id) && !left.includes(game.links.purposeIds[0]), 'used example keeps its parents');
  await archiveExamples();
  assert.ok(!cardById(game.id).archived && left.every((id) => cardById(id).archived));
  assert.equal(state.cards.length, 16, 'archived, never deleted');
  startDone = null; start = null;
})()`, ctx);
console.log('onboarding regression passed');
