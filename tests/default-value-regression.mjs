// Regression v3.23, calmer since v3.52: tracking stays per field, but
// "not yours yet" shows only where a card is edited and only until the
// first change. Lists, chips, Cards and prints are never marked.
import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
for (const needle of ['--default-text:#6b4a00', '--default-text:#f2c96d',
  '.is-default-value', '.default-badge', '.default-legend',
  'forced-colors:active'])
  if (!css.includes(needle)) throw new Error('css missing ' + needle);
for (const needle of ['id="f-default-legend"',
  'data-default-badge-editor="f:title"',
  'data-default-badge-editor="f:front"'])
  if (!html.includes(needle)) throw new Error('html missing ' + needle);

class El {
  constructor(id = '') {
    this.id = id; this.dataset = {}; this.style = {}; this.hidden = false;
    this.disabled = false; this.value = ''; this.textContent = '';
    this.innerHTML = ''; this.className = ''; this.open = false; this.checked = false;
    this.classList = { _s: new Set(),
      add: (...c) => c.forEach((x) => this.classList._s.add(x)),
      remove: (...c) => c.forEach((x) => this.classList._s.delete(x)),
      toggle: (c, v) => { v ? this.classList._s.add(c) : this.classList._s.delete(c); },
      contains: (c) => this.classList._s.has(c) };
  }
  addEventListener() {} setAttribute(k, v) { this[k] = v; }
  removeAttribute(k) { delete this[k]; }
  querySelector() { return new El(); } querySelectorAll() { return []; }
  focus() {} scrollIntoView() {}
  getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 40, width: 100, height: 40 }; }
}
const els = new Map(); const store = new Map(); const badges = new Map();
const ctx = { console, process, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise,
  document: {
    getElementById: (id) => { if (!els.has(id)) els.set(id, new El(id)); return els.get(id); },
    querySelector: (sel) => {
      if (!badges.has(sel)) badges.set(sel, new El(sel));
      return badges.get(sel);
    },
    querySelectorAll: () => [], addEventListener() {},
    createElement: () => new El(), activeElement: null, scrollingElement: new El('scroll') },
  window: { matchMedia: () => ({ matches: false }),
    getSelection: () => ({ toString: () => '' }),
    scrollX: 0, scrollY: 0, scrollTo() {}, addEventListener() {} },
  matchMedia: () => ({ matches: false }),
  navigator: { languages: ['en'], language: 'en', storage: {} },
  localStorage: { getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  location: { origin: 'http://x' }, crypto: { randomUUID: () => 'id-' + Math.random() },
  CSS: { escape: (s) => String(s) }, Blob: class {}, URL };
ctx.globalThis = ctx; vm.createContext(ctx);
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
const driver = `
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  allLocales = { en: locale };
  state = normalizeState({ onboarded: true, settings: { gamesDefaultV34: true },
    cards: templateCards() });
  if (state.schemaVersion!==17) throw new Error('schema not 17');
  const game = state.cards.find((c) => c.templateId === 'template-3');
  for (const f of ['title', 'front', 'back', 'obstacle', 'ifThen'])
    if (!isDefaultField(game, f)) throw new Error('template field not default: ' + f);
  if (isDefaultField(game, 'category')) throw new Error('category must not be marked');
  // Untouched example: marked where it is edited, nowhere else.
  if (!isUntouchedCard(game)) throw new Error('example should be untouched');
  let detail = cardDetailHtml(game, { hideClose: true });
  if (!detail.includes('class="is-default-value" rows="2" data-detail-card="' + game.id + '" data-detail-field="front"') ||
      !/data-default-legend="[^"]+" data-tip="tip.defaultValue">/.test(detail))
    throw new Error('untouched detail not marked');
  selectedGameId = game.id; renderGameCards(); cardsViewId = game.id;
  for (const html of [document.getElementById('game-list').innerHTML, cardsViewHtml(),
    linkedChips(game, [game], 'game', 'role-game')]) if (/default-value|default-badge|has-default/.test(html))
    throw new Error('marks leaked outside editing');
  const first = detailDraft(game);
  if (!isUntouchedDraft(game, first)) throw new Error('fresh draft should be untouched');
  first.draft = { ...first.draft, back: 'mine' };
  if (isUntouchedDraft(game, first)) throw new Error('one typed change should clear marks');
  detailDrafts.delete(game.id);
  // Editing one field makes only that field real.
  const fields = { ...displayText(game).fields, title: 'My main game' };
  commitCardText(game, fields);
  if (isDefaultField(game, 'title')) throw new Error('edited title still default');
  if (!isDefaultField(game, 'front') || !isDefaultField(game, 'back'))
    throw new Error('untouched example fields lost marking after title edit');
  // One edit: the whole card is calm, though tracking is still per field.
  detail = cardDetailHtml(game, { hideClose: true });
  if (detail.includes('is-default-value') || !/data-default-legend="[^"]+" data-tip="tip.defaultValue" hidden>/.test(detail))
    throw new Error('edited card still marked');
  // Draft refresh logic: changing front in draft unmarks it, reverting remarks.
  const draft = detailDraft(game);
  if (!isDraftDefaultField(game, draft, 'front', draft.draft.front))
    throw new Error('draft front should start default');
  if (isDraftDefaultField(game, draft, 'front', 'My own front'))
    throw new Error('draft edited front still default');
  // Empty + untitled user card.
  const blank = normalizeCard({ id: 'blank', sourceLocale: 'en',
    texts: { en: { title: '', category: 'Purpose', whyMatters: '', front: 'Real front',
      back: '', obstacle: '', ifThen: '' } } });
  if (!isDefaultField(blank, 'title') || !isDefaultField(blank, 'whyMatters') ||
      !isDefaultField(blank, 'back') || isDefaultField(blank, 'front'))
    throw new Error('empty/untitled marking wrong');
  // Dialog: untouched marked, one change clears all, a new card is plain.
  const el = (id) => document.getElementById(id);
  const other = state.cards.find((c) => c.templateId && isGameCard(c));
  const of = displayText(other).fields;
  el('f-category').value = 'Game';
  for (const [k, id] of Object.entries(EDITOR_INPUTS.f)) if (k !== 'category') el(id).value = of[k];
  const marked = () => ['f-title', 'f-front', 'f-back'].map((id) => el(id).classList.contains('is-default-value')).join();
  refreshEditorDefaultUi('f', cleanFields(of), other.defaultFields);
  if (marked() !== 'true,true,true' || el('f-default-legend').hidden) throw new Error('dialog not marked');
  el('f-front').value = 'Mine now';
  refreshEditorDefaultUi('f', cleanFields(of), other.defaultFields);
  if (marked() !== 'false,false,false' || !el('f-default-legend').hidden) throw new Error('dialog still marked');
  for (const id of Object.values(EDITOR_INPUTS.f)) el(id).value = '';
  refreshEditorDefaultUi('f', cleanFields({}), null);
  if (marked() !== 'false,false,false') throw new Error('new card marked');
  // Round-trip preserves per-field marking.
  const round = normalizeState(JSON.parse(JSON.stringify(
    { cards: state.cards, checkins: {}, settings: state.settings, onboarded: true })));
  const rg = round.cards.find((c) => c.id === game.id);
  if (isDefaultField(rg, 'title') || !isDefaultField(rg, 'front'))
    throw new Error('round-trip defaultFields wrong');
  console.log('default-value regression: PASS');
})().catch((e) => { console.error(e); process.exit(1); });`;
vm.runInContext(source + driver, ctx, { filename: 'app.js' });

const codes = ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'];
const keySets = codes.map((code) => {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of ['card.defaultValue', 'card.defaultLegend', 'tip.defaultValue'])
    if (!d[k]) throw new Error(code + ' missing ' + k);
  if (!d['app.version'].includes('3.54.0')) throw new Error(code + ' version');
  return Object.keys(d).sort().join(',');
});
if (!keySets.every((k) => k === keySets[0])) throw new Error('locale key parity');
