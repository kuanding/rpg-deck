'use strict';
/* RPG Deck v3.44.0 — Nautilus Today plus local-first Role/Purpose/Game cards.
   No importance rating: only daily self-rating + journal drive ordering.
   Structure limits: max 9 Roles, 3 Purposes per Role, 3 Games per Purpose.
   Legacy card.rating is preserved in storage/export but never shown or used.
   Card text is stored per language (card.texts[locale]); the original is
   Legacy per-language texts are preserved in storage/export, but only
   the UI is translated: user card/journal text is shown exactly as
   written (source/original), never auto-translated. Bundled example
   template cards may show their bundled text in the UI language. */

const APP_VERSION = '3.56.0';
const APP_UPDATED = '2026-12-26'; // release date; bump with APP_VERSION each release
const SUPPORTED = ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'];
const TEXT_FIELDS = ['title', 'category', 'whyMatters', 'front', 'back', 'obstacle', 'ifThen'];
const FIELD_LIMITS = { title: 120, category: 40, whyMatters: 400, front: 600, back: 600, obstacle: 200, ifThen: 200 };
const LS_THEME = 'rpg-deck:theme';
const LS_LANG = 'rpg-deck:lang';
const LS_GUIDE = 'rpg-deck:guide-seen';
const ROLE_SORTS = ['attention', 'self-asc', 'journal-stale', 'name'];
const ATTENTION_FILTERS = ['all', 'role', 'purpose', 'game'];
const MAX_ROLES = 9;
const MAX_PURPOSES_PER_ROLE = 3;
const MAX_GAMES_PER_PURPOSE = 3;
const COOLDOWN_DAYS = 2; // updated cards rest 2 calendar days

let allLocales = {};      // code -> UI strings + template
let locale = {};          // active UI strings
let localeCode = 'en';
let state = null;         // {schemaVersion, cards:[], checkins:{}, onboarded, settings}
let guide = null;         // guided tour {steps, index, returnFocus}
let detailDrafts = new Map(); // cardId -> detail autosave draft {snapshot,draft,dirty,savedAt,saving}
let currentView = 'today';
let rpgMode = 'role'; // last Role/Purpose/Game top tab (legacy RPG destination)
const RPG_MODES = ['role', 'purpose', 'game'];
let selectedRoleId = null;     // hierarchy navigation: chosen Role
let selectedPurposeId = null;  // Purpose tab selection
let hierPurposeId = null;      // Role-view drill-down Purpose (separate:
                               // Purpose-tab default must not hijack Role view)
let hierGameId = null;         // Role-view drill-down Game
let journalQuery = '';         // search filter inside a card's journal
let selectedArchivedId = null; // archived/other card open in Settings
let attentionJournalId = null; // card whose journal quick-add is open in a type-card view

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const clone = (v) => JSON.parse(JSON.stringify(v));
const todayKey = (d = new Date()) => {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
};
function validIso(value) {
  const text = String(value || '').slice(0, 40);
  return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : '';
}
function touchCard(card, at = new Date().toISOString()) {
  if (card) card.updatedAt = validIso(at) || new Date().toISOString();
  return card?.updatedAt || '';
}
function t(key, vars) {
  let s = locale[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', v);
  return s;
}
function langName(code) {
  try { return new Intl.DisplayNames([localeCode], { type: 'language' }).of(code) || code; }
  catch { return code; }
}
let toastTimer;
function toast(msg, action) {
  const el = $('toast');
  $('toast-text').textContent = msg;
  const btn = $('toast-action');
  if (action) {
    btn.textContent = action.label;
    btn.hidden = false;
    btn.onclick = () => { hideToast(); action.run(); };
  } else {
    btn.hidden = true;
    btn.onclick = null;
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 3200);
}
function hideToast() {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
}

/* ---------- storage: IndexedDB with localStorage fallback ---------- */
const DB_NAME = 'rpg-deck', STORE = 'kv', KEY = 'state';
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const MIRROR_KEY = 'rpg-deck:state-mirror';
/* Synchronous write-ahead mirror. IndexedDB saves are async: the open
   + transaction may never run if the tab/browser closes right after an
   edit (600ms autosave debounce made this likely). localStorage writes
   are synchronous, so every save mirrors first; load picks the newest
   copy by savedAt. */
function writeMirrorSync() {
  if (!state) return;
  state.savedAt = Date.now();
  try { localStorage.setItem(MIRROR_KEY,
    JSON.stringify({ t: state.savedAt, state })); } catch { /* quota: IDB still tries */ }
}
function readMirror() {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.t === 'number' && parsed.state ? parsed : null;
  } catch { return null; }
}
async function storageGet() {
  let idbState = null;
  try {
    const db = await idb();
    idbState = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch { /* mirror / legacy fallback below */ }
  const mirror = readMirror();
  let legacy = null;
  try { const raw = localStorage.getItem('rpg-deck:state');
    legacy = raw ? JSON.parse(raw) : null; } catch { /* ignore */ }
  const candidates = [
    idbState && { t: idbState.savedAt || 0, state: idbState },
    mirror,
    legacy && { t: legacy.savedAt || 0, state: legacy },
  ].filter(Boolean).sort((a, b) => b.t - a.t);
  return candidates[0]?.state || null;
}
async function storageSet(value) {
  writeMirrorSync(); // synchronous, survives immediate tab/browser close
  try {
    const db = await idb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, KEY);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.setItem('rpg-deck:state', JSON.stringify(value));
  }
}
async function save() {
  let ok = true;
  try { await storageSet(state); }
  catch { ok = false; toast(t('error.storage')); }
  renderStorageInfo();
  sendCardsToNautilus(); // no-op unless a card title/kind/archived changed
  return ok;
}
function formatSavedTime(iso) {
  try {
    return new Intl.DateTimeFormat(localeCode,
      { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso));
  } catch { return iso; }
}
function saveStateText({ dirty, saving, savedAt, error }) {
  if (error) return t('edit.saveFailed');
  if (saving) return t('edit.saving');
  if (dirty) return t('edit.unsaved');
  if (savedAt) return t('edit.savedAt', { time: formatSavedTime(savedAt) });
  return t('edit.noChanges');
}
async function storageClear() {
  try {
    const db = await idb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = resolve; tx.onerror = resolve;
    });
  } catch { /* fall through */ }
  try { localStorage.removeItem('rpg-deck:state');
    localStorage.removeItem('rpg-nautilus-shared-rpg'); // copy kept for the planner's backup
    localStorage.removeItem(MIRROR_KEY); } catch { /* ignore */ }
}

/* ---------- i18n ---------- */
function detectLocale() {
  const saved = localStorage.getItem(LS_LANG);
  if (saved && saved !== 'system' && SUPPORTED.includes(saved)) return saved;
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    let loc;
    try { loc = new Intl.Locale(tag); } catch { continue; }
    if (loc.language === 'zh') {
      if (loc.script === 'Hant' || ['TW', 'HK', 'MO'].includes(loc.region)) return 'zh-TW';
      return 'zh-CN'; // Hans / CN / SG / MY / bare zh
    }
    if (SUPPORTED.includes(loc.language)) return loc.language;
  }
  return 'en';
}
async function loadAllLocales() {
  await Promise.all(SUPPORTED.map(async (code) => {
    try {
      const res = await fetch('locales/' + code + '.json');
      if (res.ok) allLocales[code] = await res.json();
    } catch { /* handled by fallback below */ }
  }));
  if (!allLocales.en) throw new Error('locales unavailable');
}
async function applyLanguage() {
  localeCode = detectLocale();
  if (!allLocales[localeCode]) localeCode = 'en';
  locale = allLocales[localeCode];
  document.documentElement.lang = localeCode;
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  });
  const updatedEl = $('about-updated');
  if (updatedEl) {
    const [y, m, d] = APP_UPDATED.split('-').map(Number);
    let dateText = APP_UPDATED;
    try { dateText = new Intl.DateTimeFormat(localeCode, { dateStyle: 'medium' }).format(new Date(y, m - 1, d)); } catch { /* ISO fallback */ }
    updatedEl.textContent = t('about.updated', { date: dateText });
  }
  $('setting-language').value = localStorage.getItem(LS_LANG) || 'system';
  if ($('start-language')) $('start-language').value = $('setting-language').value;
  if (state) {
  }
  if (guide) renderGuideStep();
  if (state) sendCardsToNautilus(true);
  sendPreferencesToNautilus(true);
}

/* ---------- theme ---------- */
function applyTheme() {
  const saved = localStorage.getItem(LS_THEME) || 'system';
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;
  $('setting-theme').value = saved;
  sendPreferencesToNautilus(true);
}

/* ---------- card text model (per-language) ---------- */
function cleanFields(raw) {
  const out = {};
  for (const f of TEXT_FIELDS) out[f] = String(raw?.[f] ?? '').slice(0, FIELD_LIMITS[f]);
  return out;
}
const DEFAULT_VALUE_FIELDS = TEXT_FIELDS.filter((f) => f !== 'category');
function cleanDefaultFields(raw) {
  return [...new Set((Array.isArray(raw) ? raw : [])
    .filter((f) => DEFAULT_VALUE_FIELDS.includes(f)))];
}
function isUntitledValue(value) {
  const text = String(value || '').trim();
  return !text || SUPPORTED.some((code) =>
    text === String(allLocales[code]?.['card.untitled'] || '').trim());
}
function templateMatchesFor(fields, templateId = null) {
  const wantedIndex = templateIndexOf(templateId);
  let best = [];
  for (const code of SUPPORTED) {
    const templates = allLocales[code]?.template || [];
    templates.forEach((tpl, i) => {
      if (wantedIndex >= 0 && i !== wantedIndex) return;
      const clean = cleanFields(tpl);
      const matches = DEFAULT_VALUE_FIELDS.filter((f) =>
        String(fields?.[f] || '').trim() && fields[f] === clean[f]);
      if (matches.length > best.length) best = matches;
    });
  }
  return best;
}
function inferDefaultFields(raw, card) {
  if (Array.isArray(raw?.defaultFields)) return cleanDefaultFields(raw.defaultFields);
  const fields = card.texts[card.sourceLocale] || cleanFields(card);
  const defaults = new Set(DEFAULT_VALUE_FIELDS.filter((f) =>
    f === 'title' ? isUntitledValue(fields[f]) : !String(fields[f] || '').trim()));
  const fromTemplate = !!card.templateId ||
    Object.values(card.texts || {}).some((entry) => entry.origin === 'template');
  const matches = templateMatchesFor(fields, card.templateId);
  // A known/edited example card: every field still matching bundled text
  // is default, field by field. An unknown card needs at least two exact
  // matches to the same example before we call its text an example.
  if (fromTemplate || matches.length >= 2) matches.forEach((f) => defaults.add(f));
  return [...defaults];
}
function relevantDefaultFields(card) {
  return DEFAULT_VALUE_FIELDS.filter((f) =>
    f !== 'whyMatters' || categoryKind(card) === 'purpose');
}
function isDefaultField(card, field, value) {
  if (!card || !DEFAULT_VALUE_FIELDS.includes(field)) return false;
  const current = value === undefined ? displayText(card).fields[field] : value;
  if (field === 'title' ? isUntitledValue(current) : !String(current || '').trim()) return true;
  return cleanDefaultFields(card.defaultFields).includes(field);
}
/* "Not yours yet" is shown only where a card is edited, and only while
   nothing on it has been changed. One edit makes the whole card yours;
   lists, chips, the Cards tab and prints stay plain. */
function isUntouchedCard(card, values) {
  return relevantDefaultFields(card).every((f) =>
    isDefaultField(card, f, values ? values[f] : undefined));
}
function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    ...cleanFields(raw),
    origin: ['original', 'template', 'machine', 'manual'].includes(raw.origin) ? raw.origin : 'manual',
    stale: raw.stale === true,
    updatedAt: String(raw.updatedAt || '').slice(0, 40) || new Date().toISOString(),
  };
}
function templateIndexOf(templateId) {
  const m = /^template-(\d+)$/.exec(templateId || '');
  return m ? Number(m[1]) : -1;
}
function seedTemplateTexts(card) {
  const idx = templateIndexOf(card.templateId);
  if (idx < 0) return;
  for (const code of SUPPORTED) {
    const tpl = allLocales[code]?.template?.[idx];
    if (tpl && !card.texts[code]) {
      card.texts[code] = { ...cleanFields(tpl), origin: 'template', stale: false,
        updatedAt: new Date().toISOString() };
    } else if (tpl && card.texts[code]?.origin === 'template' &&
        !card.texts[code].whyMatters && tpl.whyMatters) {
      // v3.5: untouched example Purpose cards gain the new field in place.
      card.texts[code].whyMatters = cleanFields(tpl).whyMatters;
    }
  }
}
function matchLegacyTemplate(fields) {
  // v1 template cards carry no templateId; recognise exact bundled text so
  // they gain the other languages for free instead of machine translation.
  const order = [localeCode, ...SUPPORTED.filter((c) => c !== localeCode)];
  for (const code of order) {
    const templates = allLocales[code]?.template || [];
    for (let i = 0; i < templates.length; i++) {
      const tpl = cleanFields(templates[i]);
      if (TEXT_FIELDS.every((f) => tpl[f] === fields[f] || (f === 'whyMatters' && !fields[f]))) return { templateId: 'template-' + i, code };
    }
  }
  return null;
}
function cleanLinks(raw) {
  const ids = (v) => [...new Set((Array.isArray(v) ? v : [])
    .filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 120)))];
  return { roleIds: ids(raw?.roleIds), purposeIds: ids(raw?.purposeIds) };
}
const JOURNAL_MOODS = ['', 'great', 'okay', 'tough'];
const HISTORY_FIELDS = [...TEXT_FIELDS, 'archived', 'selfRating', 'links', 'created'];
function cleanHistoryValue(value) {
  if (value == null || typeof value === 'boolean') return value ?? null;
  if (Number.isFinite(value)) return value;
  return String(value).slice(0, 1000);
}
function cleanHistoryChanges(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((c) => c && typeof c === 'object' && HISTORY_FIELDS.includes(c.field))
    .slice(0, 50).map((c) => {
      const change = { field: c.field,
        from: cleanHistoryValue(c.from), to: cleanHistoryValue(c.to) };
      if (c.field === 'links') {
        change.action = c.action === 'removed' ? 'removed' : 'added';
        change.targetKind = ['role', 'purpose', 'game', 'other'].includes(c.targetKind)
          ? c.targetKind : 'other';
        change.targetId = String(c.targetId || '').slice(0, 120);
        change.targetTitle = String(c.targetTitle || '').slice(0, 200);
      }
      if (c.field === 'created') {
        change.category = String(c.category || '').slice(0, 40);
      }
      return change;
    }).filter((c) => c.field === 'created' || c.field === 'links' ||
      JSON.stringify(c.from) !== JSON.stringify(c.to));
}
function cleanJournal(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e) => e && typeof e === 'object').slice(0, 2000).map((e) => {
    const texts = {};
    if (e.texts && typeof e.texts === 'object') {
      for (const code of SUPPORTED) {
        const x = e.texts[code];
        if (x && typeof x.text === 'string' && x.text.trim()) {
          texts[code] = { text: x.text.slice(0, 2000),
            origin: ['original', 'machine', 'manual'].includes(x.origin) ? x.origin : 'manual',
            stale: x.stale === true,
            updatedAt: String(x.updatedAt || '').slice(0, 40) || new Date().toISOString() };
        }
      }
    }
    let sourceLocale = SUPPORTED.includes(e.sourceLocale) ? e.sourceLocale : null;
    if (!Object.keys(texts).length && typeof e.text === 'string' && e.text.trim()) {
      sourceLocale = sourceLocale || localeCode;
      texts[sourceLocale] = { text: e.text.slice(0, 2000), origin: 'original',
        stale: false, updatedAt: new Date().toISOString() };
    }
    const changes = cleanHistoryChanges(e.changes);
    sourceLocale = sourceLocale || Object.keys(texts)[0] || localeCode;
    if (!texts[sourceLocale] && !changes.length) return null;
    return {
      id: typeof e.id === 'string' && e.id ? e.id : uid(),
      createdAt: String(e.createdAt || '').slice(0, 40) || new Date().toISOString(),
      updatedAt: String(e.updatedAt || '').slice(0, 40) || new Date().toISOString(),
      sourceLocale, texts,
      // Legacy fields: preserved when present, never shown/edited/set anew.
      ...(JOURNAL_MOODS.includes(e.mood) && e.mood ? { mood: e.mood } : {}),
      ...(Number.isFinite(e.progress)
        ? { progress: Math.min(100, Math.max(0, Math.round(e.progress))) } : {}),
      kind: ['daily-self-rating', 'reflection', 'card-update', 'card-created', 'todo'].includes(e.kind)
        ? e.kind : (changes.length ? 'card-update' : ''),
      dateKey: /^\d{4}-\d{2}-\d{2}$/.test(e.dateKey || '') ? e.dateKey : '',
      selfRating: Number.isFinite(e.selfRating)
        ? Math.min(9, Math.max(0, e.selfRating)) : null,
      ...(changes.length ? { changes } : {}),
      ...(e.kind === 'todo' && e.todoLineage ? { todoLineage: String(e.todoLineage).slice(0, 120), todoEvent: ['added','started','completed'].includes(e.todoEvent) ? e.todoEvent : 'added' } : {}),
    };
  }).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function syncLegacy(card) {
  const src = card.texts[card.sourceLocale];
  if (src) for (const f of TEXT_FIELDS) card[f] = src[f];
}
function normalizeCard(raw, i) {
  if (!raw || typeof raw !== 'object') return null;
  const legacy = cleanFields(raw);
  const texts = {};
  if (raw.texts && typeof raw.texts === 'object') {
    for (const code of SUPPORTED) {
      const entry = cleanEntry(raw.texts[code]);
      if (entry) texts[code] = entry;
    }
  }
  let sourceLocale = SUPPORTED.includes(raw.sourceLocale) ? raw.sourceLocale : null;
  let templateId = templateIndexOf(raw.templateId) >= 0 ? raw.templateId : null;
  if (!Object.keys(texts).length) {
    const match = templateId ? null : matchLegacyTemplate(legacy);
    if (match) { templateId = match.templateId; sourceLocale = sourceLocale || match.code; }
    sourceLocale = sourceLocale || localeCode;
    texts[sourceLocale] = { ...legacy, origin: templateId ? 'template' : 'original',
      stale: false, updatedAt: new Date().toISOString() };
  }
  sourceLocale = sourceLocale || (texts[localeCode] ? localeCode : Object.keys(texts)[0]);
  if (!texts[sourceLocale]) {
    texts[sourceLocale] = { ...legacy, origin: 'original', stale: false,
      updatedAt: new Date().toISOString() };
  }
  const card = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    ...legacy,
    rating: Number.isFinite(raw.rating) ? Math.min(9, Math.max(0, raw.rating)) : null,
    active: raw.active !== false, // legacy daily/parking flag: preserved, never shown/used
    archived: raw.archived === true,
    order: Number.isFinite(raw.order) ? raw.order : i,
    createdAt: String(raw.createdAt || '').slice(0, 40) || new Date().toISOString(),
    updatedAt: validIso(raw.updatedAt),
    sourceLocale, templateId, texts, links: cleanLinks(raw.links),
    journal: cleanJournal(raw.journal),
  };
  seedTemplateTexts(card);
  if (!card.texts[card.sourceLocale].title) card.texts[card.sourceLocale].title = t('card.untitled');
  card.defaultFields = inferDefaultFields(raw, card);
  syncLegacy(card);
  return card;
}
function emptyState() {
  return { schemaVersion: 17, savedAt: 0, cards: [], checkins: {},
    daily: {}, things: [], focus: '', onboarded: false,
    nautilus: normalizeNautilus(null),
    settings: { roleSort: 'attention', attentionFilter: 'game', rpgMode: 'role' } };
}
function migrateRpgMode(rawMode, attentionFilter) {
  if (RPG_MODES.includes(rawMode)) return rawMode;
  if (['structure', 'hierarchy', 'roles', 'cards', 'deck', 'all'].includes(rawMode)) return 'role';
  if (rawMode === 'attention') return RPG_MODES.includes(attentionFilter) ? attentionFilter : 'game';
  return 'role';
}
function normalizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  s.cards = (Array.isArray(raw.cards) ? raw.cards : []).map(normalizeCard).filter(Boolean);
  inferLinks(s.cards);
  pruneLinks(s.cards);
  s.checkins = normalizeCheckins(raw.checkins);
  s.daily = normalizeDaily(raw.daily);
  s.things = normalizeThings(raw.things);
  s.focus = normalizeFocus(raw.focus, s.things);
  s.onboarded = raw.onboarded === true;
  s.savedAt = typeof raw.savedAt === 'number' ? raw.savedAt : 0;
  if (ROLE_SORTS.includes(raw.settings?.roleSort)) s.settings.roleSort = raw.settings.roleSort;
  // v3 migration: old importance-rating sorts/orders fall back to attention.
  else if (String(raw.settings?.roleSort || '').startsWith('rating')) s.settings.roleSort = 'attention';
  if (ATTENTION_FILTERS.includes(raw.settings?.attentionFilter)) {
    s.settings.attentionFilter = raw.settings.attentionFilter;
  }
  // v3.12: Role / Purpose / Game are individual top tabs.
  // Legacy Structure/Cards open Role; legacy Attention opens the
  // card type its filter was showing (Games by default).
  s.settings.rpgMode = migrateRpgMode(raw.settings?.rpgMode,
    s.settings.attentionFilter);
  rpgMode = s.settings.rpgMode;
  s.nautilus = normalizeNautilus(raw.nautilus);
  return s;
}
function templateCards() {
  const cards = (locale.template || []).map((c, i) => normalizeCard({
    title: c.title, category: c.category,
    rating: null, // legacy importance field: preserved on old cards, unused
    whyMatters: c.whyMatters || '', front: c.front, back: c.back,
    obstacle: c.obstacle || '', ifThen: c.ifThen || '',
    order: i,
    sourceLocale: localeCode, templateId: 'template-' + i,
  }, i));
  inferLinks(cards); // bundled template indices demonstrate the hierarchy
  pruneLinks(cards);
  return cards;
}
const sortedCards = () => [...state.cards].sort((a, b) => a.order - b.order);
const liveCards = () => sortedCards().filter((c) => !c.archived);

function cleanIdList(raw) {
  return [...new Set((Array.isArray(raw) ? raw : [])
    .filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 120)))];
}
function normalizeCheckins(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [date, value] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !value || typeof value !== 'object') continue;
    const selfRatings = {};
    if (value.selfRatings && typeof value.selfRatings === 'object') {
      for (const [cardId, record] of Object.entries(value.selfRatings)) {
        if (!record || typeof record !== 'object' ||
            !(Number.isFinite(record.rating) || record.rating === null)) continue;
        selfRatings[String(cardId).slice(0, 120)] = {
          rating: Number.isFinite(record.rating)
            ? Math.min(9, Math.max(0, record.rating)) : null,
          journalEntryId: typeof record.journalEntryId === 'string'
            ? record.journalEntryId.slice(0, 120) : '',
          updatedAt: String(record.updatedAt || '').slice(0, 40) || new Date().toISOString(),
        };
      }
    }
    // reviewed/done are legacy completion history: preserved verbatim in
    // storage/export, but no longer drive Today progress or UI.
    out[date] = { reviewed: cleanIdList(value.reviewed), done: cleanIdList(value.done),
      skipped: cleanIdList(value.skipped), selfRatings };
  }
  return out;
}
function checkin(date = todayKey()) {
  if (!state.checkins[date]) {
    state.checkins[date] = { reviewed: [], done: [], skipped: [], selfRatings: {} };
  }
  const c = state.checkins[date];
  c.reviewed = cleanIdList(c.reviewed); c.done = cleanIdList(c.done);
  c.skipped = cleanIdList(c.skipped);
  if (!c.selfRatings || typeof c.selfRatings !== 'object') c.selfRatings = {};
  return c;
}
const selfRatingRecord = (cardId, date = todayKey()) => {
  const record = state?.checkins?.[date]?.selfRatings?.[cardId] || null;
  return record && Number.isFinite(record.rating) ? record : null;
};
function latestSelfRating(cardId) {
  let best = null;
  for (const [date, day] of Object.entries(state?.checkins || {})) {
    const record = day?.selfRatings?.[cardId];
    if (record && Number.isFinite(record.rating) && (!best || date > best.date)) {
      best = { date, rating: record.rating, journalEntryId: record.journalEntryId || '' };
    }
  }
  if (best) return best;
  const card = state?.cards?.find((c) => c.id === cardId);
  const entry = journalEntries(card).find((e) => e.kind === 'daily-self-rating' &&
    Number.isFinite(e.selfRating) &&
    state?.checkins?.[e.dateKey || e.createdAt.slice(0, 10)]
      ?.selfRatings?.[cardId]?.rating !== null);
  return entry ? { date: entry.dateKey || entry.createdAt.slice(0, 10),
    rating: entry.selfRating, journalEntryId: entry.id } : null;
}
function selfRatingBadge(card) {
  const kind = categoryKind(card);
  if (kind === 'purpose' || kind === 'role') {
    // Derived only: legacy direct Purpose/Role ratings stay in storage
    // but never drive the displayed score.
    const info = attentionSelfInfo(card);
    if (info.average == null) return '';
    const rating = formatRatingValue(info.average, true);
    return ` <span class="badge self-badge" title="${esc(t('self.derivedBadgeTitle',
      { rating, count: info.childCount }))}">${esc(t('self.derivedBadge', { rating }))}</span>`;
  }
  const latest = latestSelfRating(card.id);
  if (!latest) return '';
  const rating = formatRatingValue(latest.rating, false);
  const label = t('self.badge', { rating });
  return ` <span class="badge self-badge" title="${esc(t('self.badgeTitle',
    { rating, date: latest.date }))}">${esc(label)}</span>`;
}
// Ordering is locked to needs-attention / last-update.
const roleSortMode = () => 'attention';
const attentionFilterMode = () => ATTENTION_FILTERS.includes(state?.settings?.attentionFilter)
  ? state.settings.attentionFilter : 'game'; // default Games: one chain, not Role+Purpose+Game x3

/* Display text: user cards/journal always show the source/original
   exactly as written, whatever the UI language. Only untouched
   bundled template cards may show their bundled UI-language text.
   Legacy localized texts stay in storage/export, unused. */
function displayText(card, code = localeCode) {
  const tpl = card.templateId ? card.texts[code] : null;
  if (tpl && tpl.origin === 'template') {
    return { fields: tpl, exact: true, origin: 'template' };
  }
  const src = card.texts[card.sourceLocale] || cleanFields(card);
  return { fields: src, exact: code === card.sourceLocale, origin: 'original' };
}
function journalText(entry) {
  return { text: journalEntryText(entry), exact: true };
}
const journalEntries = (card) => [...(card?.journal || [])]
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
function latestJournal(card) { return journalEntries(card)[0] || null; }
/* Card update history lives in the same append-only journal stream.
   Changes are stored structured (field + old/new user values) so UI
   labels can localize while the user's own text is never translated. */
function historyKindLabel(kind) {
  return t({ role: 'attention.kindRole', purpose: 'attention.kindPurpose',
    game: 'attention.kindGame', other: 'attention.kindOther' }[kind] || 'attention.kindOther');
}
function historyFieldLabel(field) {
  const label = t({ title: 'card.title', category: 'card.category', whyMatters: 'card.whyMatters',
    front: 'card.front', back: 'card.back', obstacle: 'card.obstacle',
    ifThen: 'card.ifThen', archived: 'card.archived',
    selfRating: 'journal.historySelfRating' }[field] || 'journal.historyEntry');
  return label.split(' — ')[0]; // short field name, not the editor descriptor
}
function historyValueText(value, field) {
  if (value == null || value === '') return t('journal.historyEmpty');
  if (field === 'selfRating' && Number.isFinite(value)) return `${value}/9`;
  if (typeof value === 'boolean') return value ? t('journal.historyYes') : t('journal.historyNo');
  return String(value);
}
function historyChangeText(change) {
  if (change.field === 'created') {
    return t('journal.historyCreated', {
      title: historyValueText(change.to, 'title'),
      category: change.category || t('journal.historyEmpty') });
  }
  if (change.field === 'links') {
    return t(change.action === 'removed' ? 'journal.historyLinkRemoved' : 'journal.historyLinkAdded', {
      kind: historyKindLabel(change.targetKind),
      title: change.targetTitle || t('card.untitled') });
  }
  if (change.field === 'archived') {
    return t(change.to ? 'journal.historyArchived' : 'journal.historyRestored');
  }
  return `${historyFieldLabel(change.field)}: ` +
    `${historyValueText(change.from, change.field)} → ${historyValueText(change.to, change.field)}`;
}
function journalEntryText(entry) {
  if (entry?.changes?.length) return entry.changes.map(historyChangeText).join('\n');
  return entry?.texts?.[entry.sourceLocale]?.text || '';
}
function appendCardHistory(card, changes, at = new Date().toISOString(), kind = 'card-update') {
  if (!card) return null;
  const clean = cleanHistoryChanges(changes);
  if (!clean.length) return null;
  const when = validIso(at) || new Date().toISOString();
  const entry = { id: uid(), createdAt: when, updatedAt: when,
    sourceLocale: localeCode, texts: {}, kind, dateKey: '', selfRating: null,
    changes: clean };
  card.journal = card.journal || [];
  card.journal.unshift(entry);
  touchCard(card, when);
  return entry;
}
function fieldHistoryChanges(before, after) {
  const a = cleanFields(before || {}), b = cleanFields(after || {});
  return TEXT_FIELDS.filter((field) => a[field] !== b[field])
    .map((field) => ({ field, from: a[field], to: b[field] }));
}
function linkSnapshotById(cards = state?.cards || []) {
  return Object.fromEntries(cards.map((c) => [c.id, clone(c.links || { roleIds: [], purposeIds: [] })]));
}
function titleSnapshotById(cards = state?.cards || []) {
  return Object.fromEntries(cards.map((c) => [c.id, displayText(c).fields.title]));
}
function collectLinkHistory(beforeLinks, beforeTitles = {}) {
  const grouped = new Map();
  const add = (cardId, change) => {
    if (!cardId) return;
    if (!grouped.has(cardId)) grouped.set(cardId, []);
    grouped.get(cardId).push(change);
  };
  for (const child of state?.cards || []) {
    for (const field of ['roleIds', 'purposeIds']) {
      const before = new Set(beforeLinks?.[child.id]?.[field] || []);
      const after = new Set(child.links?.[field] || []);
      for (const parentId of [...after].filter((id) => !before.has(id))) {
        const parent = cardById(parentId);
        add(child.id, { field: 'links', action: 'added',
          targetKind: parent ? categoryKind(parent) : 'other', targetId: parentId,
          targetTitle: parent ? displayText(parent).fields.title : beforeTitles[parentId] || '' });
        if (parent) add(parent.id, { field: 'links', action: 'added',
          targetKind: categoryKind(child), targetId: child.id,
          targetTitle: displayText(child).fields.title });
      }
      for (const parentId of [...before].filter((id) => !after.has(id))) {
        const parent = cardById(parentId);
        add(child.id, { field: 'links', action: 'removed',
          targetKind: parent ? categoryKind(parent) : 'other', targetId: parentId,
          targetTitle: parent ? displayText(parent).fields.title : beforeTitles[parentId] || '' });
        if (parent) add(parent.id, { field: 'links', action: 'removed',
          targetKind: categoryKind(child), targetId: child.id,
          targetTitle: beforeTitles[child.id] || displayText(child).fields.title });
      }
    }
  }
  return grouped;
}
function recordGroupedHistory(grouped, at = new Date().toISOString()) {
  const entries = [];
  for (const [cardId, changes] of grouped || []) {
    const entry = appendCardHistory(cardById(cardId), changes, at);
    if (entry) entries.push(entry);
  }
  return entries;
}
function recordLinkHistory(beforeLinks, beforeTitles, at, extraByCard = new Map()) {
  const grouped = collectLinkHistory(beforeLinks, beforeTitles);
  for (const [cardId, changes] of extraByCard) {
    grouped.set(cardId, [...changes, ...(grouped.get(cardId) || [])]);
  }
  return recordGroupedHistory(grouped, at);
}
function recordSelfRatingHistory(card, from, to, at = new Date().toISOString()) {
  if (!card || from === to) return null;
  return appendCardHistory(card, [{ field: 'selfRating', from: from ?? null, to: to ?? null }], at);
}
function recordArchiveHistory(card, from, to, at = new Date().toISOString()) {
  if (!card || from === to) return null;
  return appendCardHistory(card, [{ field: 'archived', from, to }], at);
}
function copyCardButtonHtml(card) {
  return `<button type="button" class="copy-card-btn" data-copy-card="${esc(card.id)}"
    data-tip="tip.fieldCopyCard" aria-label="${esc(t('card.copyMarkdown'))}"
    title="${esc(t('card.copyMarkdown'))}">⧉</button>`;
}
function linkedCardsForMarkdown(card) {
  const kind = categoryKind(card);
  const live = (cards) => cards.filter((c) => c && !c.archived);
  if (kind === 'role') return [
    ['Purpose', live(purposesForRole(card.id))],
    ['Game', live(purposesForRole(card.id).flatMap((p) => gamesForPurpose(p.id)))],
  ];
  if (kind === 'purpose') return [
    ['Role', live((card.links.roleIds || []).map(cardById))],
    ['Game', live(gamesForPurpose(card.id))],
  ];
  if (kind === 'game') return [
    ['Purpose', live((card.links.purposeIds || []).map(cardById))],
    ['Role', live([...new Map((card.links.purposeIds || []).map(cardById)
      .filter(Boolean).flatMap((p) => (p.links.roleIds || []).map(cardById))
      .filter(Boolean).map((r) => [r.id, r])).values()])],
  ];
  return [];
}
function cardMarkdown(card, exportedAt = new Date()) {
  const f = displayText(card).fields;
  const kind = categoryKind(card);
  const lines = [`# ${kind[0].toUpperCase() + kind.slice(1)}: ${f.title}`, '',
    `- Exported: ${exportedAt.toISOString()}`,
    `- Type: ${kind}`,
    `- Archived: ${card.archived ? 'yes' : 'no'}`,
    `- Last updated: ${card.updatedAt || 'never'}`];
  const section = (title, value) => {
    if (String(value || '').trim()) lines.push('', `## ${title}`, '', String(value).trim());
  };
  section('Why this matters', f.whyMatters);
  section('Front', f.front); section('Back', f.back);
  section('Obstacle', f.obstacle); section('If–then plan', f.ifThen);
  lines.push('', '## Linked cards', '');
  const groups = linkedCardsForMarkdown(card);
  if (!groups.some(([, cards]) => cards.length)) lines.push('- None');
  for (const [label, cards] of groups) {
    const names = [...new Map(cards.map((c) => [c.id, c])).values()]
      .map((c) => displayText(c).fields.title);
    if (names.length) lines.push(`- ${label}: ${names.join('; ')}`);
  }
  const ratings = Object.entries(state?.checkins || {})
    .map(([date, day]) => [date, day?.selfRatings?.[card.id]])
    .filter(([, r]) => r && Number.isFinite(r.rating))
    .sort(([a], [b]) => a.localeCompare(b));
  lines.push('', '## Self-ratings', '');
  if (ratings.length) {
    for (const [date, r] of ratings)
      lines.push(`- ${date}${r.updatedAt ? ' ' + r.updatedAt : ''}: ${r.rating}/9`);
  } else lines.push('- None recorded');
  const entries = [...(card.journal || [])]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  lines.push('', '## Journal and card history', '');
  if (!entries.length) lines.push('- None recorded');
  for (const entry of entries) {
    const meta = [entry.kind,
      Number.isFinite(entry.selfRating) ? `self-rating ${entry.selfRating}/9` : '']
      .filter(Boolean).join(' · ');
    lines.push(`### ${entry.createdAt}${meta ? ' — ' + meta : ''}`, '',
      journalText(entry).text || '(empty)', '');
  }
  return lines.join('\n').trim() + '\n';
}
async function copyCardMarkdown(card) {
  if (!card) return false;
  const text = cardMarkdown(card);
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('clipboard unavailable');
  } catch {
    const area = document.createElement('textarea');
    area.value = text; area.setAttribute('readonly', '');
    area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    if (!ok) { toast(t('toast.copyFailed')); return false; }
  }
  toast(t('toast.copiedCard'));
  return true;
}
/* Editing writes the card's original text. A manually edited template
   card stops being a template card, so its text stays as written in
   every UI language. */
function commitCardText(card, fields) {
  const clean = cleanFields(fields);
  if (!clean.title) clean.title = t('card.untitled');
  const code = card.sourceLocale;
  const prev = card.texts[code];
  const changed = !prev || TEXT_FIELDS.some((f) => prev[f] !== clean[f]);
  // Default/example tracking is per field: editing one field makes only
  // that field real; untouched default fields stay marked.
  const defaults = new Set(cleanDefaultFields(card.defaultFields));
  for (const f of DEFAULT_VALUE_FIELDS) {
    if (!prev || prev[f] !== clean[f]) defaults.delete(f);
    if (f === 'title' ? isUntitledValue(clean[f]) : !String(clean[f] || '').trim()) {
      defaults.add(f);
    }
  }
  card.defaultFields = [...defaults];
  card.texts[code] = { ...clean, origin: 'original',
    stale: prev?.stale === true, updatedAt: new Date().toISOString() };
  if (changed) { card.templateId = null; touchCard(card); }
  syncLegacy(card);
  return changed;
}

/* ---------- views ---------- */
function showView(name) {
  flushAllDetailDrafts();
  // Legacy Print destination opens Settings at the Print section.
  const focusPrint = name === 'print';
  if (focusPrint) name = 'settings';
  // Legacy RPG destinations open the matching Role/Purpose/Game tab.
  // Bare 'rpg' returns to whichever of the three was last open.
  if (name === 'rpg') name = RPG_MODES.includes(rpgMode) ? rpgMode : 'role';
  else if (name === 'attention') {
    name = RPG_MODES.includes(state?.settings?.attentionFilter)
      ? state.settings.attentionFilter : 'game';
  } else if (['roles', 'deck', 'structure', 'hierarchy', 'all'].includes(name)) {
    name = 'role';
  }
  currentView = name;
  holdTooltips();
  if (RPG_MODES.includes(name)) setRpgMode(name);
  for (const v of ['onboarding', 'today', 'cards', 'role', 'purpose', 'game', 'settings']) {
    $('view-' + v).hidden = v !== name;
  }
  document.querySelectorAll('.tabs [data-view]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === name));
  });
  if (name === 'onboarding') renderStart();
  if (name === 'today') {
    renderToday();
    // Frame may have re-rendered while hidden; let it re-measure
    // block textarea heights now that it is visible again.
    postToNautilus({ type: 'rpg-nautilus-shown' });
  }
  if (name === 'cards') renderCardsView();
  if (RPG_MODES.includes(name)) renderRpg();
  if (name === 'settings') { renderStorageInfo(); renderPrintSummary(); renderArchivedSettings(); }
  if (focusPrint) {
    const printSection = $('settings-print');
    if ($('settings-advanced')) $('settings-advanced').open = true;
    if (printSection) { printSection.open = true; printSection.scrollIntoView({ block: 'start' }); }
  }
  if (name === 'today') maybeAutoGuide();
}
function gotoCard(card) {
  if (!card) return;
  if (card.archived || categoryKind(card) === 'other') {
    selectedArchivedId = card.id; showView('settings');
    const archivedSection = $('settings-archived');
    if ($('settings-advanced')) $('settings-advanced').open = true;
    if (archivedSection) archivedSection.open = true;
    return;
  }
  const kind = categoryKind(card);
  if (!RPG_MODES.includes(kind)) return;
  if (kind === 'role') { selectedRoleId = card.id; hierPurposeId = null; hierGameId = null; }
  if (kind === 'purpose') selectedPurposeId = card.id;
  if (kind === 'game') selectedGameId = card.id;
  showView(kind);
  document.querySelector(`[data-card-row="${CSS.escape(card.id)}"]`)
    ?.scrollIntoView({ block: 'center' });
}

/* Updating a card re-sorts it to the bottom (last-update order). Keep
   the viewport where the user was — the top of the list/queue — and
   focus the next waiting card there, never the updated bottom card. */
function captureScrollState() {
  const els = [document.scrollingElement, ...document.querySelectorAll(
    '.roles-right,.roles-left,.rpg-panel,main')].filter(Boolean);
  return { x: window.scrollX || 0, y: window.scrollY || 0,
    els: els.map((el) => [el, el.scrollTop || 0, el.scrollLeft || 0]) };
}
function restoreScrollState(state) {
  if (!state) return;
  for (const [el, top, left] of state.els) {
    try { el.scrollTop = top; el.scrollLeft = left; } catch {}
  }
  try { window.scrollTo(state.x, state.y); } catch {}
}
function focusNoScroll(el, scrollState) {
  if (el?.focus) { try { el.focus({ preventScroll: true }); } catch { el.focus(); } }
  restoreScrollState(scrollState);
}
function firstWaitingGame() {
  const memo = new Map();
  return liveCards().filter(isGameCard)
    .map((card) => attentionInfo(card, new Date(), memo))
    .filter((info) => !info.cooling).sort(compareAttention)[0]?.card || null;
}
function focusNextWaiting(scrollState, kind = 'game') {
  let el = null;
  if (kind === 'purpose') {
    el = (!$('view-purpose').hidden &&
        document.querySelector('#purpose-list [data-type-act="detail"]')) ||
      document.querySelector('#role-detail [data-hier-act="add-purpose"]') ||
      $('btn-add-purpose');
  } else {
    const next = firstWaitingGame();
    el = (!$('view-game').hidden && next && document.querySelector(
        `#game-detail [data-attention-self-rate="${CSS.escape(next.id)}"]`)) ||
      (!$('view-game').hidden &&
        document.querySelector('#game-list [data-type-act="detail"]')) ||
      document.querySelector('#role-detail [data-hier-act="add-game"]') ||
      document.querySelector('#game-list [data-type-act="detail"]') ||
      $('btn-add-game');
  }
  focusNoScroll(el, scrollState);
}
function setRpgMode(mode, persist = true) {
  if (!RPG_MODES.includes(mode)) mode = 'role';
  rpgMode = mode;
  if (state) state.settings.rpgMode = mode;
  if (persist && state) save();
}

function todayJournalEntry(card) {
  const record = selfRatingRecord(card.id);
  return (card.journal || []).find((entry) => entry.id === record?.journalEntryId) ||
    (card.journal || []).find((entry) =>
      entry.kind === 'daily-self-rating' && entry.dateKey === todayKey()) || null;
}
function renderToday() { renderNautilusFrame(); renderDaily(); }
function updateWhyEditorVisibility() {
  const dialogPurpose = categoryKind({ category: $('f-category')?.value, texts: {} }) === 'purpose';
  if ($('f-why-wrap')) $('f-why-wrap').hidden = !dialogPurpose;
}

/* ---------- card dialog editor ---------- */
const EDITOR_INPUTS = {
  f: { title: 'f-title', category: 'f-category', whyMatters: 'f-why',
    front: 'f-front', back: 'f-back', obstacle: 'f-obstacle', ifThen: 'f-ifthen' },
};
let dialogDefaultBaseline = {};
let dialogDefaultFields = [];
/* defaults = null: a card being added now. Blank is expected there. */
function refreshEditorDefaultUi(prefix, baseline, defaults) {
  const inputs = EDITOR_INPUTS[prefix];
  const isPurpose = categoryKind({ category: $(inputs.category)?.value, texts: {} }) === 'purpose';
  const untouched = !!defaults && DEFAULT_VALUE_FIELDS.every((field) => {
    if (field === 'whyMatters' && !isPurpose) return true;
    const value = $(inputs[field])?.value;
    return (field === 'title' ? isUntitledValue(value) : !String(value || '').trim()) ||
      (cleanDefaultFields(defaults).includes(field) && value === baseline?.[field]);
  });
  for (const field of DEFAULT_VALUE_FIELDS) {
    $(inputs[field])?.classList.toggle('is-default-value', untouched);
    const badge = document.querySelector(
      `[data-default-badge-editor="${prefix}:${field}"]`);
    if (badge) badge.hidden = !untouched;
  }
  const legend = $(prefix + '-default-legend');
  if (legend) {
    legend.hidden = !untouched;
    legend.innerHTML = untouched
      ? `<span class="default-legend-swatch" aria-hidden="true"></span>${esc(t('card.defaultLegend'))}` : '';
  }
}
function deckHierarchyCards(cards = state.cards) {
  const byStored = (a, b) => a.order - b.order;
  const traverse = (pool) => {
    const out = [], seen = new Set();
    const push = (card) => {
      if (card && !seen.has(card.id)) { seen.add(card.id); out.push(card); }
    };
    const purposesOf = (roleId) => pool
      .filter((c) => isPurposeCard(c) && c.links.roleIds.includes(roleId))
      .sort(byStored);
    const gamesOf = (purposeId) => pool
      .filter((c) => isGameCard(c) && c.links.purposeIds.includes(purposeId))
      .sort(byStored);
    for (const role of pool.filter(isRoleCard).sort(byStored)) {
      push(role);
      for (const purpose of purposesOf(role.id)) {
        push(purpose);
        gamesOf(purpose.id).forEach(push);
      }
    }
    for (const purpose of pool.filter(isPurposeCard).sort(byStored)) {
      push(purpose);
      gamesOf(purpose.id).forEach(push);
    }
    pool.filter(isGameCard).sort(byStored).forEach(push);
    [...pool].sort(byStored).forEach(push); // any other category
    return out;
  };
  return traverse(cards.filter((c) => !c.archived));
}
function relativeUpdateLabel(info) {
  if (!info?.lastUpdateAt || info.lastUpdateDays == null) return t('attention.updatedNever');
  if (info.lastUpdateDays === 0) return t('attention.updatedToday');
  if (info.lastUpdateDays === 1) return t('attention.updatedYesterday');
  return t('attention.updatedDaysAgo', { days: info.lastUpdateDays });
}
function cardUpdateTitle(card) {
  const info = attentionInfo(card);
  return info.lastUpdateAt ? fmtDateTime(info.lastUpdateAt) : '';
}
function cardUpdateMeta(card) {
  const info = attentionInfo(card);
  const rotation = categoryKind(card) === 'game' && !card.archived
    ? ' · ' + t(info.cooling ? 'attention.cooling' : 'attention.waiting')
    : '';
  return relativeUpdateLabel(info) + rotation;
}
function isUnattached(card) {
  return (isPurposeCard(card) && !card.links.roleIds.length) ||
    (isGameCard(card) && !card.links.purposeIds.length);
}
function unlinkButtonHtml(owner, other, relation) {
  if (!owner || !other || !relation) return '';
  const label = t('hierarchy.unlinkTitle', {
    title: displayText(other).fields.title,
    owner: displayText(owner).fields.title });
  return `<button type="button" class="unlink-btn" data-unlink-card="${esc(owner.id)}"
    data-unlink-other="${esc(other.id)}" data-unlink-relation="${esc(relation)}"
    data-tip="tip.fieldUnlink" aria-label="${esc(label)}" title="${esc(label)}">×</button>`;
}
async function unlinkCards(owner, other, relation) {
  if (!owner || !other) return false;
  let ok = false;
  if (relation === 'role-purpose') ok = await setLink(other, 'roleIds', owner.id, false);
  else if (relation === 'purpose-role') ok = await setLink(owner, 'roleIds', other.id, false);
  else if (relation === 'purpose-game') ok = await setLink(other, 'purposeIds', owner.id, false);
  else if (relation === 'game-purpose') ok = await setLink(owner, 'purposeIds', other.id, false);
  if (!ok) return false;
  if (relation === 'role-purpose' && hierPurposeId === other.id) hierPurposeId = null;
  if (relation === 'purpose-game' && hierGameId === other.id) hierGameId = null;
  const scrollState = captureScrollState();
  renderRpg(); renderCardsView(); renderToday();
  restoreScrollState(scrollState);
  toast(t('hierarchy.unlinked', { title: displayText(other).fields.title }));
  return true;
}
function linkedChips(owner, cards, kind, relation) {
  const visible = cards.filter((c) => !c.archived);
  if (!visible.length) return `<span class="muted">${esc(t('hierarchy.none'))}</span>`;
  return visible.map((c) => `<span class="linked-chip">${unlinkButtonHtml(owner, c, relation)}<button class="role-chip small" data-type-act="goto"
    data-kind="${kind}" data-id="${esc(c.id)}" data-tip="tip.fieldLinks"><span>${esc(displayText(c).fields.title)}</span></button></span>`).join(' ');
}
function typeCardLinks(card) {
  const kind = categoryKind(card);
  if (kind === 'purpose') {
    const roles = (card.links.roleIds || []).map(cardById).filter(Boolean);
    const games = state.cards.filter((c) => !c.archived && isGameCard(c) && c.links.purposeIds.includes(card.id));
    return `<p class="type-links"><strong>${esc(t('rpg.linkedRoles'))}:</strong> ${linkedChips(card, roles, 'role', 'purpose-role')}<br>
      <strong>${esc(t('rpg.linkedGames'))}:</strong> ${linkedChips(card, games, 'game', 'purpose-game')}</p>`;
  }
  if (kind === 'game') {
    const purposes = (card.links.purposeIds || []).map(cardById).filter(Boolean);
    return `<p class="type-links"><strong>${esc(t('rpg.linkedPurposes'))}:</strong> ${linkedChips(card, purposes, 'purpose', 'game-purpose')}</p>`;
  }
  return '';
}

function detailLinkOptions(card) {
  const kind = categoryKind(card);
  const group = (label, cards, linkKind, checkedIds, disabledIds = new Set(), fullNote = '') => `
    <fieldset class="link-editor detail-links" data-tip="tip.fieldLinks"><legend>${esc(label)}</legend>
      <button type="button" class="primary picker-open" data-open-picker="${linkKind}"
        data-parent-id="${esc(card.id)}" data-tip="tip.fieldPickerAdd">${esc(t('picker.addExistingOrNew'))}</button>
      <div class="link-list">${cards.map((c) => `<label class="link-option" data-tip="tip.fieldLinks">
        <input type="checkbox" data-detail-link="${linkKind}" data-card-id="${esc(card.id)}"
          value="${esc(c.id)}" ${checkedIds.includes(c.id) ? 'checked' : ''}
          ${disabledIds.has(c.id) ? 'disabled' : ''}>
        <span>${esc(displayText(c).fields.title)}</span>
      </label>`).join('') || `<span class="muted">${esc(t('hierarchy.none'))}</span>`}</div>
      ${fullNote ? `<p class="muted small">${esc(fullNote)}</p>` : ''}
    </fieldset>`;
  if (kind === 'role') {
    const purposes = state.cards.filter((c) => !c.archived && isPurposeCard(c));
    const checked = purposes.filter((c) => c.links.roleIds.includes(card.id)).map((c) => c.id);
    const disabled = new Set(checked.length >= MAX_PURPOSES_PER_ROLE
      ? purposes.filter((c) => !checked.includes(c.id)).map((c) => c.id) : []);
    return group(t('hierarchy.linkPurposesToRole'), purposes, 'role-purpose', checked, disabled,
      checked.length >= MAX_PURPOSES_PER_ROLE ? limitMessage('purposeFull') : '');
  }
  if (kind === 'purpose') {
    const roles = state.cards.filter((c) => !c.archived && isRoleCard(c));
    const games = state.cards.filter((c) => !c.archived && isGameCard(c));
    const checkedGames = games.filter((c) => c.links.purposeIds.includes(card.id)).map((c) => c.id);
    const disabledGames = new Set(checkedGames.length >= MAX_GAMES_PER_PURPOSE
      ? games.filter((c) => !checkedGames.includes(c.id)).map((c) => c.id) : []);
    return group(t('hierarchy.linkRoles'), roles, 'purpose-role', card.links.roleIds || []) +
      group(t('hierarchy.linkGamesToPurpose'), games, 'purpose-game', checkedGames, disabledGames,
        checkedGames.length >= MAX_GAMES_PER_PURPOSE ? limitMessage('gameFull') : '');
  }
  if (kind === 'game') {
    const purposes = state.cards.filter((c) => !c.archived && isPurposeCard(c));
    const disabled = new Set(purposes.filter((c) =>
      !card.links.purposeIds.includes(c.id) &&
      gameCountForPurpose(c.id) >= MAX_GAMES_PER_PURPOSE).map((c) => c.id));
    return group(t('hierarchy.linkPurposes'), purposes, 'game-purpose',
      card.links.purposeIds || [], disabled,
      disabled.size ? limitMessage('gameFull') : '');
  }
  return '';
}
function detailDraft(card) {
  let draft = detailDrafts.get(card.id);
  const current = cleanFields(displayText(card).fields);
  if (!draft) {
    draft = { snapshot: { ...current }, draft: { ...current },
      defaultFields: cleanDefaultFields(card.defaultFields), historyBaseline: null,
      dirty: false, saving: false, savedAt: '', error: false, timer: null };
    detailDrafts.set(card.id, draft);
  } else if (!draft.dirty && !draft.saving) {
    draft.snapshot = { ...current }; draft.draft = { ...current };
    draft.defaultFields = cleanDefaultFields(card.defaultFields);
  }
  return draft;
}
function isDraftDefaultField(card, draft, field, value) {
  if (!DEFAULT_VALUE_FIELDS.includes(field)) return false;
  if (field === 'title' ? isUntitledValue(value) : !String(value || '').trim()) return true;
  return cleanDefaultFields(draft?.defaultFields).includes(field) &&
    value === draft.snapshot[field];
}
const isUntouchedDraft = (card, draft) => relevantDefaultFields(card).every((f) =>
  isDraftDefaultField(card, draft, f, draft.draft[f]));
function refreshDefaultFieldUi(cardId) {
  const card = cardById(cardId); const draft = detailDrafts.get(cardId);
  if (!card || !draft) return;
  const untouched = isUntouchedDraft(card, draft);
  document.querySelectorAll(`[data-detail-field][data-detail-card="${CSS.escape(cardId)}"]`)
    .forEach((el) => {
      el.classList.toggle('is-default-value', untouched);
      const badge = el.closest('label')?.querySelector('[data-default-badge]');
      if (badge) badge.hidden = !untouched;
    });
  document.querySelectorAll(`[data-default-legend="${CSS.escape(cardId)}"]`)
    .forEach((el) => { el.hidden = !untouched; });
}
function updateDetailDraftField(cardId, field, value) {
  const card = cardById(cardId); if (!card) return null;
  const draft = detailDraft(card);
  if (!draft.historyBaseline) draft.historyBaseline = { ...draft.snapshot };
  draft.draft = { ...draft.draft, [field]: String(value ?? '') };
  draft.dirty = JSON.stringify(cleanFields(draft.draft)) !==
    JSON.stringify(cleanFields(draft.snapshot));
  draft.error = false;
  // Commit + synchronous mirror on every keystroke: closing the tab or
  // browser inside the 600ms debounce must not lose the edit. The
  // debounced save still writes IndexedDB and the history entry.
  commitCardText(card, draft.draft);
  writeMirrorSync();
  updateDetailSaveBars(cardId);
  refreshDefaultFieldUi(cardId);
  scheduleDetailAutosave(cardId);
  return draft;
}
function updateDetailSaveBars(cardId) {
  const draft = detailDrafts.get(cardId); if (!draft) return;
  document.querySelectorAll(`[data-detail-save-bar="${CSS.escape(cardId)}"]`)
    .forEach((bar) => {
      const stateEl = bar.querySelector('[data-detail-save-state]');
      if (stateEl) stateEl.textContent = saveStateText(draft);
      const retryBtn = bar.querySelector('[data-detail-retry]');
      if (retryBtn) retryBtn.hidden = !draft.error;
      bar.classList.toggle('is-dirty', draft.dirty);
      bar.classList.toggle('is-idle', isIdleDraft(draft));
    });
  document.querySelectorAll(`[data-detail-title="${CSS.escape(cardId)}"]`)
    .forEach((el) => { el.textContent = draft.draft.title || ''; });
}
function scheduleDetailAutosave(cardId) {
  const draft = detailDrafts.get(cardId); if (!draft) return;
  clearTimeout(draft.timer);
  if (!draft.dirty) return;
  draft.timer = setTimeout(() => { saveDetailCard(cardId); }, 600);
}
async function flushDetailDraft(cardId) {
  const card = cardById(cardId);
  const draft = detailDrafts.get(cardId);
  if (!card || !draft) return true;
  clearTimeout(draft.timer);
  // Start the save first: commitCardText runs synchronously, so the
  // coalesced history entry can be appended before navigation renders.
  const pending = draft.saving ? (draft.pendingSave || Promise.resolve(true))
    : draft.dirty ? saveDetailCard(cardId) : Promise.resolve(!draft.error);
  let historyEntry = null;
  if (draft.historyBaseline) {
    const baseline = draft.historyBaseline;
    const current = cleanFields(displayText(card).fields);
    historyEntry = appendCardHistory(card, fieldHistoryChanges(baseline, current));
    // Typed while saving starts a fresh baseline at the committed text.
    draft.historyBaseline = JSON.stringify(cleanFields(draft.draft)) ===
      JSON.stringify(current) ? null : { ...current };
  }
  const ok = await pending;
  if (historyEntry) await save(); // persist the history entry itself
  if (ok && draft.dirty && !draft.saving) scheduleDetailAutosave(cardId);
  return ok;
}
function flushAllDetailDrafts() {
  for (const cardId of detailDrafts.keys()) flushDetailDraft(cardId);
}
async function saveDetailCard(cardId) {
  const card = cardById(cardId); if (!card) return false;
  const draft = detailDraft(card);
  clearTimeout(draft.timer);
  if (!draft.dirty) return !draft.error;
  if (draft.saving) return draft.pendingSave || false;
  draft.saving = true; draft.error = false; updateDetailSaveBars(cardId);
  const fieldsAtStart = { ...draft.draft };
  commitCardText(card, fieldsAtStart);
  draft.pendingSave = save();
  const ok = await draft.pendingSave;
  draft.pendingSave = null;
  draft.saving = false;
  if (ok) {
    draft.snapshot = cleanFields(displayText(card).fields);
    draft.defaultFields = cleanDefaultFields(card.defaultFields);
    draft.savedAt = new Date().toISOString();
    draft.dirty = JSON.stringify(cleanFields(draft.draft)) !==
      JSON.stringify(cleanFields(draft.snapshot));
  } else {
    draft.error = true; // draft kept; Retry button appears in the status bar
  }
  updateDetailSaveBars(cardId);
  refreshDefaultFieldUi(cardId);
  if (ok && draft.dirty) scheduleDetailAutosave(cardId); // typed while saving
  // No rerender here: blur/click-out flush must not replace the element
  // the user is clicking next. Lists refresh on navigation/close;
  // the detail title updates in place via updateDetailSaveBars.
  return ok;
}
function revertDetailCard(cardId) {
  const card = cardById(cardId); if (!card) return false;
  const draft = detailDraft(card);
  clearTimeout(draft.timer);
  if (draft.historyBaseline) {
    appendCardHistory(card, fieldHistoryChanges(draft.historyBaseline,
      cleanFields(displayText(card).fields)));
    draft.historyBaseline = null; save();
  }
  draft.draft = { ...draft.snapshot }; draft.dirty = false; draft.error = false;
  const scrollState = captureScrollState();
  renderRpg(); renderToday(); restoreScrollState(scrollState);
  updateDetailSaveBars(cardId);
  return true;
}
const isIdleDraft = (d) => !d.dirty && !d.saving && !d.savedAt && !d.error;
function detailSaveBarHtml(card) {
  const draft = detailDraft(card);
  return `<div class="detail-save-bar${draft.dirty ? ' is-dirty' : ''}${isIdleDraft(draft) ? ' is-idle' : ''}" data-detail-save-bar="${esc(card.id)}" data-tip="tip.fieldAutosave">
    <span class="save-state" data-detail-save-state aria-live="polite">${esc(saveStateText(draft))}</span>
    <button type="button" data-detail-retry="${esc(card.id)}" ${draft.error ? '' : 'hidden'}>${esc(t('edit.retry'))}</button>
  </div>`;
}
/* Title, why and front stay in view. Back, obstacle and plan share one
   group that stays open or closed as the user moves between cards. */
let cardMoreOpen = false;
function cardMoreCount(values) {
  const n = values.filter((v) => String(v || '').trim()).length;
  return n ? t('card.moreFilled', { n }) : '';
}
function onCardMoreToggle(e) {
  const box = e.target;
  if (!box?.matches?.('[data-card-more]')) return;
  cardMoreOpen = box.open;
  const count = box.querySelector('[data-card-more-count]');
  if (count) count.textContent = cardMoreCount(
    [...box.querySelectorAll('[data-detail-field]')].map((el) => el.value));
}
function cardDetailFieldsHtml(card) {
  const draft = detailDraft(card);
  const f = draft.draft;
  const kind = categoryKind(card);
  const fieldTips = { whyMatters: 'tip.fieldWhy', front: 'tip.fieldFront', back: 'tip.fieldBack',
    obstacle: 'tip.fieldObstacle', ifThen: 'tip.fieldIfThen' };
  const untouched = isUntouchedDraft(card, draft);
  const legend = `<p class="default-legend" data-default-legend="${esc(card.id)}" data-tip="tip.defaultValue"${untouched ? '' : ' hidden'}>` +
    `<span class="default-legend-swatch" aria-hidden="true"></span>${esc(t('card.defaultLegend'))}</p>`;
  const badge = (name) => `<span class="default-badge" data-default-badge="${esc(card.id)}:${name}"` +
    `${untouched ? '' : ' hidden'}>${esc(t('card.defaultValue'))}</span>`;
  const field = (name, label, value, rows = 2) => `<label data-tip="${fieldTips[name] || 'tip.editField'}"><span>${esc(label)} ${badge(name)}</span>
    <textarea class="${untouched ? 'is-default-value' : ''}" rows="${rows}" data-detail-card="${esc(card.id)}" data-detail-field="${name}">${esc(value || '')}</textarea></label>`;
  return `${legend}<div class="card-detail-fields">
    <label data-tip="tip.fieldTitle"><span>${esc(t('card.title'))} ${badge('title')}</span>
      <input class="${untouched ? 'is-default-value' : ''}" data-detail-card="${esc(card.id)}" data-detail-field="title" value="${esc(f.title)}"></label>
    ${kind === 'purpose' ? field('whyMatters', t('card.whyMatters'), f.whyMatters) : ''}
    ${field('front', t('card.front'), f.front)}
  </div>
  <details class="card-more" data-card-more${cardMoreOpen ? ' open' : ''}>
    <summary data-tip="tip.fieldBack"><span>${esc(t('card.more'))}</span>
      <span class="muted small" data-card-more-count>${esc(cardMoreCount([f.back, f.obstacle, f.ifThen]))}</span></summary>
    <div class="card-detail-fields">
      ${field('back', t('card.backText'), f.back)}
      ${field('obstacle', t('card.obstacle'), f.obstacle, 1)}
      ${field('ifThen', t('card.ifThen'), f.ifThen, 1)}
    </div>
  </details>
  <details class="card-detail-links"><summary data-tip="tip.fieldLinks">${esc(t('hierarchy.changeLinks'))}</summary>
    <p class="muted small">${esc(t('hierarchy.linkHint'))}</p>
    ${detailLinkOptions(card)}</details>
  ${detailSaveBarHtml(card)}`;
}
function gameSelfRateHtml(card) {
  if (!card || card.archived || !isGameCard(card)) return '';
  const todayRating = selfRatingRecord(card.id)?.rating;
  return `<div class="attention-self-rate" role="group"
    aria-label="${esc(t('attention.selfRateLabel'))}" data-tip="tip.attentionSelfRate">
    <span class="muted small">${esc(t('attention.selfRateLabel'))}</span>
    ${Array.from({ length: 10 }, (_, value) =>
      `<button type="button" class="attention-rate-btn${todayRating === value ? ' selected' : ''}"
        data-attention-self-rate="${esc(card.id)}" data-rating="${value}"
        aria-pressed="${todayRating === value}"
        aria-label="${esc(t('attention.selfRateLabel'))} ${value}">${value}</button>`).join('')}
  </div>`;
}

/* Add today's Nautilus todo straight from a card detail (Role, Purpose
   or Game): the block is auto-linked to this card, a mapping rule is
   remembered, and an "added" journal entry lands on the card. */
function cardTodoFormHtml(card) {
  if (!card || card.archived ||
      !['role', 'purpose', 'game'].includes(categoryKind(card))) return '';
  const title = displayText(card).fields.title;
  return `<form class="card-todo-form" data-card-todo-form="${esc(card.id)}"
      data-tip="tip.cardTodo">
    <label><span>${esc(t('cardTodo.label'))}</span>
      <input data-card-todo-input autocomplete="off" maxlength="500"
        placeholder="${esc(t('cardTodo.placeholder'))}"
        aria-label="${esc(t('cardTodo.label'))}: ${esc(title)}"></label>
    <button type="submit" class="primary">${esc(t('cardTodo.button'))}</button>
    <span class="card-todo-status muted small" data-card-todo-status
      aria-live="polite"></span>
  </form>`;
}
function addTodoFromCard(card, rawText) {
  if (!card || card.archived) return null;
  let text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!text) return null;
  text = text.replace(/^(DONE|CANCELED|CANCELLED)\b\s*/i, '');
  if (!text) return null;
  /* Plain text is already a Nautilus task — no TODO prefix is added.
     Optional syntax (duration, time range, DOING, urgent tag) is kept
     exactly as typed. */
  if (!nauFrameSeeded) seedNautilusStorage();
  const dateKey = todayKey();
  const journal = ensureNauJournal(dateKey);
  nau().selectedDate = dateKey;
  const probe = normalizeNauBlock({ id: uid(), text, indent: 0 });
  const sig = nauSignature(parseNauBlock(probe));
  const existing = journal.blocks.find((b) =>
    b.rpg?.cardId === card.id && !parseNauBlock(b).done &&
    nauSignature(parseNauBlock(b)) === sig);
  if (existing) return { block: existing, dateKey, existed: true };
  const block = normalizeNauBlock({ id: uid(), text, indent: 0,
    lineageId: uid() });
  journal.blocks.push(block);
  nauMapBlock(block, card); // link + mapping rule + journal "added"
  return { block, dateKey, existed: false };
}
async function submitCardTodo(form) {
  const card = cardById(form?.dataset?.cardTodoForm);
  const input = form?.querySelector('[data-card-todo-input]');
  if (!card || !input) return;
  const result = addTodoFromCard(card, input.value);
  if (!result) { input.focus(); return; }
  await save();
  syncNautilusStorageFromState();
  postToNautilus({ type: 'rpg-nautilus-add-block',
    dateKey: result.dateKey, block: result.block });
  const title = displayText(card).fields.title;
  const message = t(result.existed ? 'cardTodo.exists' : 'cardTodo.added',
    { title });
  const scrollState = captureScrollState();
  renderRpg(); renderNautilusEvening();
  restoreScrollState(scrollState);
  document.querySelectorAll(
    `[data-card-todo-form="${CSS.escape(card.id)}"]`).forEach((f) => {
      const status = f.querySelector('[data-card-todo-status]');
      if (status) status.textContent = message;
      const field = f.querySelector('[data-card-todo-input]');
      if (field) field.value = '';
    });
  const visible = [...document.querySelectorAll(
    `[data-card-todo-form="${CSS.escape(card.id)}"] [data-card-todo-input]`)]
    .find((el) => el.offsetParent !== null);
  if (visible) { try { visible.focus({ preventScroll: true }); }
    catch { visible.focus(); } }
  toast(message, { label: t('cardTodo.goToday'),
    run: () => showView('today') });
}
function cardDetailHtml(card, options = {}) {
  if (!card) return '';
  const f = displayText(card).fields;
  return `<section class="panel card-detail" data-card-detail="${esc(card.id)}">
    <div class="row between wrap"><h3><span data-detail-title="${esc(card.id)}">${esc(f.title)}</span>${selfRatingBadge(card)}${journalBadge(card)}</h3>
      <span class="muted small" title="${esc(cardUpdateTitle(card))}">${esc(cardUpdateMeta(card))}</span></div>
    ${categoryKind(card) === 'purpose'
      ? `${typeCardLinks(card)}`
      : categoryKind(card) === 'game'
        ? `${typeCardLinks(card)}${gameSelfRateHtml(card)}` : ''}
    ${cardTodoFormHtml(card)}
    ${cardDetailFieldsHtml(card)}
    <div class="row wrap card-detail-actions">
      ${card.archived
        ? `<button data-tip="tip.fieldRestore" data-type-act="restore" data-id="${esc(card.id)}">${esc(t('deck.restore'))}</button>`
        : `<button data-tip="tip.fieldArchive" data-type-act="archive" data-id="${esc(card.id)}">${esc(t('deck.archive'))}</button>`}
      ${copyCardButtonHtml(card)}
      ${options.hideClose ? '' : `<button data-tip="tip.fieldCloseDetail" data-type-act="close-detail" data-id="${esc(card.id)}">${esc(t('edit.close'))}</button>`}
    </div>
    ${journalHtml(card)}
  </section>`;
}
function purposeCardsSorted() {
  const memo = new Map();
  return state.cards.filter((c) => !c.archived && isPurposeCard(c))
    .map((card) => attentionInfo(card, new Date(), memo)).sort(compareAttention);
}
function renderPurposeCards() {
  const list = $('purpose-list');
  if (!state || !list) return;
  const items = purposeCardsSorted(); // oldest update first, like Role queue
  if (!items.some((info) => info.card.id === selectedPurposeId)) {
    selectedPurposeId = items[0]?.card.id || null;
  }
  const detailCard = cardById(selectedPurposeId);
  const detailEl = $('purpose-detail');
  if (detailEl) detailEl.innerHTML = detailCard && !detailCard.archived &&
    isPurposeCard(detailCard) ? cardDetailHtml(detailCard, { hideClose: true }) : '';
  $('purpose-empty').hidden = items.length > 0;
  list.innerHTML = items.map((info) => {
    const card = info.card;
    const f = displayText(card).fields;
    const meta = [selfRatingBadge(card).replace(/<[^>]+>/g, '').trim(),
      (card.journal || []).length ? `✎ ${(card.journal || []).length}` : '',
      isUnattached(card) ? t('deck.unattached') : '',
      relativeUpdateLabel(info)].filter(Boolean).join(' · ');
    return `<button class="role-chip purpose-chip${card.id === selectedPurposeId ? ' selected' : ''}"
      data-type-act="detail" data-id="${esc(card.id)}" aria-pressed="${card.id === selectedPurposeId}"
      data-tip="tip.attentionOpen"><span class="role-chip-title">${esc(f.title)}${overLimitBadge(card)}</span>
      <span class="role-chip-meta muted small" title="${esc(cardUpdateTitle(card))}">${esc(meta)}</span></button>`;
  }).join('');
}
function stepPurpose(delta) {
  const items = purposeCardsSorted();
  if (!items.length) return;
  flushAllDetailDrafts();
  const i = items.findIndex((info) => info.card.id === selectedPurposeId);
  selectedPurposeId = items[(i + delta + items.length) % items.length].card.id;
  renderPurposeCards();
}
function gameCardsSorted() {
  const memo = new Map();
  return state.cards.filter((c) => !c.archived && isGameCard(c))
    .map((card) => attentionInfo(card, new Date(), memo)).sort(compareAttention);
}
function renderGameCards() {
  const list = $('game-list');
  if (!state || !list) return;
  const items = gameCardsSorted(); // oldest update first, like Role/Purpose
  if (!items.some((info) => info.card.id === selectedGameId)) {
    selectedGameId = items[0]?.card.id || null;
  }
  const detailCard = cardById(selectedGameId);
  const detailEl = $('game-detail');
  if (detailEl) detailEl.innerHTML = detailCard && !detailCard.archived &&
    isGameCard(detailCard) ? cardDetailHtml(detailCard, { hideClose: true }) : '';
  $('game-empty').hidden = items.length > 0;
  list.innerHTML = items.map((info) => {
    const card = info.card;
    const f = displayText(card).fields;
    const meta = [selfRatingBadge(card).replace(/<[^>]+>/g, '').trim(),
      (card.journal || []).length ? `✎ ${(card.journal || []).length}` : '',
      isUnattached(card) ? t('deck.unattached') : '',
      t(info.cooling ? 'attention.cooling' : 'attention.waiting'),
      relativeUpdateLabel(info)].filter(Boolean).join(' · ');
    return `<button class="role-chip game-chip${card.id === selectedGameId ? ' selected' : ''}"
      data-type-act="detail" data-id="${esc(card.id)}" aria-pressed="${card.id === selectedGameId}"
      data-tip="tip.attentionOpen"><span class="role-chip-title">${esc(f.title)}${overLimitBadge(card)}</span>
      <span class="role-chip-meta muted small" title="${esc(cardUpdateTitle(card))}">${esc(meta)}</span></button>`;
  }).join('');
}
function stepGame(delta) {
  const items = gameCardsSorted();
  if (!items.length) return;
  flushAllDetailDrafts();
  const i = items.findIndex((info) => info.card.id === selectedGameId);
  selectedGameId = items[(i + delta + items.length) % items.length].card.id;
  renderGameCards();
}
function renderDeck() { renderPurposeCards(); renderGameCards(); }
function renderArchivedSettings() {
  const el = $('archived-cards');
  const detailEl = $('archived-detail');
  if (!el || !state) return;
  const archived = state.cards.filter((c) => c.archived);
  const other = state.cards.filter((c) => !c.archived && categoryKind(c) === 'other');
  const groups = [
    ['role', archived.filter(isRoleCard)], ['purpose', archived.filter(isPurposeCard)],
    ['game', archived.filter(isGameCard)],
    ['other', [...archived.filter((c) => categoryKind(c) === 'other'), ...other]],
  ];
  const row = (c) => `<li class="hierarchy-row" data-card-row="${esc(c.id)}">
    <button class="hierarchy-main" data-tip="tip.attentionOpen" data-type-act="detail" data-id="${esc(c.id)}">
      <span class="hierarchy-title">${esc(displayText(c).fields.title)}${journalBadge(c)}</span>
      <span class="hierarchy-meta muted small" title="${esc(cardUpdateTitle(c))}">${esc(cardUpdateMeta(c))}</span></button>
    ${copyCardButtonHtml(c)}
    ${c.archived ? `<button data-tip="tip.fieldRestore" data-type-act="restore" data-id="${esc(c.id)}">${esc(t('deck.restore'))}</button>` : ''}</li>`;
  el.innerHTML = groups.some(([, cards]) => cards.length)
    ? groups.filter(([, cards]) => cards.length).map(([kind, cards]) =>
      `<h4>${esc(kind === 'other' ? t('rpg.otherCards') : t('nav.' + kind))}</h4>
       <ol class="hierarchy-list archived-card-list">${cards.map(row).join('')}</ol>`).join('')
    : `<p class="muted">${esc(t('settings.archivedEmpty'))}</p>`;
  const detailCard = cardById(selectedArchivedId);
  if (detailEl) detailEl.innerHTML = detailCard &&
    (detailCard.archived || categoryKind(detailCard) === 'other')
    ? cardDetailHtml(detailCard) : '';
}
/* ---------- hierarchy: Role -> Purpose -> Game ----------
   Explicit links live on the child card: a Purpose card carries
   links.roleIds, a Game card carries links.purposeIds. Many-to-many is
   allowed. Older decks (no links) are migrated by inferLinks(): bundled
   template indices, plus safe exact-title mentions like "Role: X" /
   "Purpose: X" in card text. Nothing is guessed from vague text. */
const ROLE_ALIASES = new Set(['role', 'roles', '角色', '役割', '역할', 'บทบาท']);
const PURPOSE_ALIASES = new Set(['purpose', 'purposes', '目的', '目標', '목적', 'วัตถุประสงค์', 'เป้าหมาย']);
const GAME_ALIASES = new Set(['game', 'games', '遊戲', 'ゲーム', '게임', 'เกม']);
function categoryKind(card) {
  const cats = [card?.category, ...Object.values(card?.texts || {}).map((e) => e.category)]
    .map((c) => String(c || '').trim().toLowerCase());
  if (cats.some((c) => ROLE_ALIASES.has(c))) return 'role';
  if (cats.some((c) => PURPOSE_ALIASES.has(c))) return 'purpose';
  if (cats.some((c) => GAME_ALIASES.has(c))) return 'game';
  return 'other';
}
const isRoleCard = (card) => categoryKind(card) === 'role';
const isPurposeCard = (card) => categoryKind(card) === 'purpose';
const isGameCard = (card) => categoryKind(card) === 'game';
const cardById = (id) => state?.cards.find((c) => c.id === id) || null;
/* Bundled example hierarchy by template index (indices never change),
   within the 9/3/3 limits: Purpose 1 -> Role 0 with Games 3+4;
   Purpose 10 -> Roles 8+9 with Games 5+11; Purpose 12 -> Role 0
   with Games 6+7. */
const TEMPLATE_LINKS = { 1: { roleIdx: [0] }, 3: { purposeIdx: [1] },
  4: { purposeIdx: [1] }, 5: { purposeIdx: [10] }, 6: { purposeIdx: [12] },
  7: { purposeIdx: [12] }, 10: { roleIdx: [8, 9] }, 11: { purposeIdx: [10] },
  12: { roleIdx: [0] } };
function titlesOf(card) {
  return [...new Set([card.title,
    ...Object.values(card.texts || {}).map((e) => e.title)]
    .map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))];
}
function inferLinks(cards) {
  const byTemplate = new Map();
  for (const c of cards) {
    const i = templateIndexOf(c.templateId);
    if (i >= 0 && !byTemplate.has(i)) byTemplate.set(i, c);
  }
  const findByTitle = (name, kind) => {
    const wanted = name.trim().toLowerCase().replace(/[。.]$/, '');
    if (!wanted || wanted === '—' || wanted === '-') return null;
    const hits = cards.filter((c) => categoryKind(c) === kind &&
      titlesOf(c).includes(wanted));
    return hits.length === 1 ? hits[0] : null; // ambiguous titles: no guess
  };
  for (const card of cards) {
    card.links = cleanLinks(card.links);
    const kind = categoryKind(card);
    const tpl = TEMPLATE_LINKS[templateIndexOf(card.templateId)];
    if (tpl && kind === 'purpose' && !card.links.roleIds.length) {
      card.links.roleIds = (tpl.roleIdx || [])
        .map((i) => byTemplate.get(i)?.id).filter(Boolean);
    }
    if (tpl && kind === 'game' && !card.links.purposeIds.length) {
      card.links.purposeIds = (tpl.purposeIdx || [])
        .map((i) => byTemplate.get(i)?.id).filter(Boolean);
    }
    const texts = [card.front, card.back,
      ...Object.values(card.texts || {}).flatMap((e) => [e.front, e.back])];
    for (const text of texts) {
      for (const line of String(text || '').split(/\n|;/)) {
        const m = /^\s*(role|roles|purpose|purposes|角色|目的|目標|役割|목적)\s*[:：]\s*(.+)$/i
          .exec(line);
        if (!m) continue;
        const label = m[1].toLowerCase();
        const isRoleLabel = ['role', 'roles', '角色', '役割'].includes(label);
        const names = m[2].split(/[,、/]/);
        for (const name of names) {
          if (kind === 'purpose' && isRoleLabel && !card.links.roleIds.length) {
            const hit = findByTitle(name, 'role');
            if (hit) card.links.roleIds.push(hit.id);
          } else if (kind === 'game' && !isRoleLabel && !card.links.purposeIds.length) {
            const hit = findByTitle(name, 'purpose');
            if (hit) card.links.purposeIds.push(hit.id);
          } else if (kind === 'role' && !isRoleLabel) {
            const hit = findByTitle(name, 'purpose');
            if (hit && !hit.links.roleIds.length) hit.links.roleIds.push(card.id);
          }
        }
      }
    }
    card.links = cleanLinks(card.links);
  }
}
function pruneLinks(cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  for (const card of cards) {
    card.links = cleanLinks(card.links);
    card.links.roleIds = card.links.roleIds.filter((id) =>
      id !== card.id && byId.has(id) && isRoleCard(byId.get(id)));
    card.links.purposeIds = card.links.purposeIds.filter((id) =>
      id !== card.id && byId.has(id) && isPurposeCard(byId.get(id)));
    // Only the child side stores a link; clear stray fields elsewhere.
    if (!isPurposeCard(card)) card.links.roleIds = [];
    if (!isGameCard(card)) card.links.purposeIds = [];
  }
}

/* ---------- structure limits: 9 Roles / 3 Purposes / 3 Games ----------
   Archived cards do not count toward limits and are hidden from
   hierarchy (they stay visible in their card-type view, restorable).
   Existing over-limit data is never deleted: it is flagged, additions
   that would grow it further are blocked, detach/archive stay
   available until it is back within the limit. */
function childrenOf(card, cards = state?.cards || []) {
  const kind = categoryKind(card);
  if (kind === 'purpose') return cards.filter((c) => !c.archived && isGameCard(c) &&
    c.links?.purposeIds?.includes(card.id));
  if (kind === 'role') return cards.filter((c) => !c.archived && isPurposeCard(c) &&
    c.links?.roleIds?.includes(card.id));
  return [];
}
const roleCount = () => (state?.cards || []).filter((c) => !c.archived && isRoleCard(c)).length;
const purposeCountForRole = (roleId) => (state?.cards || [])
  .filter((c) => !c.archived && isPurposeCard(c) && c.links.roleIds.includes(roleId)).length;
const gameCountForPurpose = (purposeId) => (state?.cards || [])
  .filter((c) => !c.archived && isGameCard(c) && c.links.purposeIds.includes(purposeId)).length;
function isOverLimit(card) {
  if (!card || card.archived) return false;
  const kind = categoryKind(card);
  if (kind === 'role') return purposeCountForRole(card.id) > MAX_PURPOSES_PER_ROLE;
  if (kind === 'purpose') return gameCountForPurpose(card.id) > MAX_GAMES_PER_PURPOSE;
  return false;
}
function overLimitSummary() {
  const cards = state?.cards || [];
  return {
    roles: roleCount(),
    rolesOver: Math.max(0, roleCount() - MAX_ROLES),
    purposesOver: cards.filter((c) => isOverLimit(c) && isRoleCard(c)).length,
    gamesOver: cards.filter((c) => isOverLimit(c) && isPurposeCard(c)).length,
  };
}
const hasOverLimit = () => {
  const o = overLimitSummary();
  return o.rolesOver > 0 || o.purposesOver > 0 || o.gamesOver > 0;
};
function limitMessage(kind) {
  if (kind === 'roleFull') return t('limits.roleFull', { count: roleCount(), max: MAX_ROLES });
  if (kind === 'purposeFull') return t('limits.purposeFull', { max: MAX_PURPOSES_PER_ROLE });
  return t('limits.gameFull', { max: MAX_GAMES_PER_PURPOSE });
}
function formatRatingValue(value) {
  if (!Number.isFinite(value)) return '';
  return value.toLocaleString(localeCode, { maximumFractionDigits: 2 });
}
const purposesForRole = (roleId) => liveCards()
  .filter((c) => isPurposeCard(c) && c.links.roleIds.includes(roleId))
  .sort((a, b) => compareRoles(a, b, 'attention'));
const gamesForPurpose = (purposeId) => liveCards()
  .filter((c) => isGameCard(c) && c.links.purposeIds.includes(purposeId))
  .sort((a, b) => compareRoles(a, b, 'attention'));
const rolesForPurpose = (purpose) => (purpose?.links.roleIds || [])
  .map(cardById).filter(Boolean);
const purposesForGame = (game) => (game?.links.purposeIds || [])
  .map(cardById).filter(Boolean);
const unattachedPurposes = () => liveCards()
  .filter((c) => isPurposeCard(c) && !c.links.roleIds.length)
  .sort((a, b) => compareRoles(a, b, 'attention'));
const unattachedGames = () => liveCards()
  .filter((c) => isGameCard(c) && !c.links.purposeIds.length)
  .sort((a, b) => compareRoles(a, b, 'attention'));
async function setLink(child, field, parentId, on) {
  if (on && !child.links[field].includes(parentId)) {
    const full = field === 'roleIds'
      ? purposeCountForRole(parentId) >= MAX_PURPOSES_PER_ROLE
      : gameCountForPurpose(parentId) >= MAX_GAMES_PER_PURPOSE;
    if (full) {
      toast(limitMessage(field === 'roleIds' ? 'purposeFull' : 'gameFull'));
      return false;
    }
  }
  const wasLinked = child.links[field].includes(parentId);
  if (wasLinked === on) return true;
  const beforeLinks = linkSnapshotById();
  const beforeTitles = titleSnapshotById();
  const set = new Set(child.links[field]);
  if (on) set.add(parentId); else set.delete(parentId);
  child.links[field] = [...set];
  touchCard(child);
  pruneLinks(state.cards);
  recordLinkHistory(beforeLinks, beforeTitles);
  await save();
  return true;
}

/* ---------- add-card picker: existing options + Add new ----------
   Adding a Purpose/Game (or linking Roles/Games from a Purpose, or
   Purposes from a Game) first shows the existing cards, searchable,
   with linked/full/archived state. "Add new" sits on top, above the
   search bar; it creates a card already linked to the parent. */
let pickerContext = null;
const PICKER_CONFIG = {
  'role-purpose': { target: 'purpose', title: 'picker.choosePurpose' },
  'purpose-game': { target: 'game', title: 'picker.chooseGame' },
  'purpose-role': { target: 'role', title: 'picker.chooseRole' },
  'game-purpose': { target: 'purpose', title: 'picker.choosePurpose' },
  'standalone-purpose': { target: 'purpose', title: 'picker.chooseExistingPurpose' },
  'standalone-game': { target: 'game', title: 'picker.chooseExistingGame' },
  'todo-map': { target: 'game', title: 'nau.chooseMapping' },
};
function pickerParent() {
  return pickerContext?.parentId ? cardById(pickerContext.parentId) : null;
}
function pickerLinked(option) {
  if (pickerContext?.relation === 'todo-map') {
    return option.id === pickerContext.currentCardId ||
      nauBlockById(pickerContext.parentId)?.rpg?.cardId === option.id;
  }
  const parent = pickerParent();
  if (!parent) return false;
  switch (pickerContext.relation) {
    case 'role-purpose': return option.links.roleIds.includes(parent.id);
    case 'purpose-game': return option.links.purposeIds.includes(parent.id);
    case 'purpose-role': return parent.links.roleIds.includes(option.id);
    case 'game-purpose': return parent.links.purposeIds.includes(option.id);
    default: return false;
  }
}
function pickerParentFull() {
  const parent = pickerParent();
  if (!parent) return false;
  if (pickerContext.relation === 'role-purpose') {
    return purposeCountForRole(parent.id) >= MAX_PURPOSES_PER_ROLE;
  }
  if (pickerContext.relation === 'purpose-game') {
    return gameCountForPurpose(parent.id) >= MAX_GAMES_PER_PURPOSE;
  }
  return false;
}
function pickerOptionDisabled(option) {
  if (pickerContext?.relation === 'todo-map') return option.archived;
  if (option.archived || pickerLinked(option)) return true;
  const parent = pickerParent();
  if (!parent) return false;
  if (pickerParentFull()) return true;
  if (pickerContext.relation === 'purpose-role') {
    return purposeCountForRole(option.id) >= MAX_PURPOSES_PER_ROLE;
  }
  if (pickerContext.relation === 'game-purpose') {
    return gameCountForPurpose(option.id) >= MAX_GAMES_PER_PURPOSE;
  }
  return false;
}
function pickerAddNewDisabled() {
  if (pickerParentFull()) return true;
  return pickerContext?.relation === 'purpose-role' && roleCount() >= MAX_ROLES;
}
function pickerOptions(query = '') {
  const cfg = PICKER_CONFIG[pickerContext.relation];
  const q = query.trim().toLowerCase();
  const rank = (c) => pickerLinked(c) ? 1 : 0;
  const targets = pickerContext.relation === 'todo-map'
    ? ['game', 'purpose', 'role'] : [cfg.target];
  const kindOrder = { game: 0, purpose: 1, role: 2 };
  return state.cards.filter((c) => !c.archived && targets.includes(categoryKind(c)))
    .filter((c) => {
      if (!q) return true;
      const f = displayText(c).fields;
      return [f.title, f.front, f.whyMatters]
        .some((x) => String(x || '').toLowerCase().includes(q));
    })
    .sort((a, b) => rank(a) - rank(b) ||
      ((kindOrder[categoryKind(a)] ?? 3) - (kindOrder[categoryKind(b)] ?? 3)) ||
      compareRoles(a, b, 'attention'));
}
function renderPickerList() {
  const query = $('picker-search').value || '';
  const options = pickerOptions(query);
  $('btn-picker-add-new').disabled = pickerAddNewDisabled();
  $('btn-picker-add-new').title = pickerAddNewDisabled()
    ? limitMessage(pickerContext.relation === 'purpose-game' ? 'gameFull'
      : pickerContext.relation === 'purpose-role' ? 'roleFull' : 'purposeFull') : '';
  $('picker-note').textContent = pickerContext.relation === 'todo-map'
    ? t('nau.mappingHint')
    : pickerParentFull()
    ? limitMessage(pickerContext.relation === 'purpose-game' ? 'gameFull' : 'purposeFull')
    : t('picker.existingHint');
  $('btn-picker-unmap').hidden = !(pickerContext.relation === 'todo-map' &&
    pickerContext.currentCardId);
  let lastKind = '';
  $('picker-list').innerHTML = options.length ? options.map((c) => {
    const kind = categoryKind(c);
    const group = pickerContext.relation === 'todo-map' && kind !== lastKind
      ? `<h4 class="picker-group">${esc(t(kind === 'role' ? 'nau.kindRole'
          : kind === 'purpose' ? 'nau.kindPurpose' : 'nau.kindGame'))}</h4>` : '';
    lastKind = kind;
    const f = displayText(c).fields;
    const linked = pickerLinked(c);
    const disabled = pickerOptionDisabled(c);
    const stateLabel = linked ? t('picker.linked')
      : disabled ? t('picker.full') : t('hierarchy.attach');
    const unlink = linked && !pickerContext.relation.startsWith('standalone-')
      ? `<button type="button" class="unlink-btn picker-unlink" data-picker-unlink="${esc(c.id)}"
          data-tip="tip.fieldUnlink" aria-label="${esc(t('hierarchy.unlinkTitle', { title: f.title, owner: pickerParent() ? displayText(pickerParent()).fields.title : t('nau.kindGame') }))}">×</button>` : '';
    return group + `<div class="picker-option-row">${unlink}<button type="button" class="picker-option" data-tip="tip.fieldLinks" data-picker-option="${esc(c.id)}"
      ${disabled ? 'disabled' : ''}>
      <span class="picker-option-main"><strong>${esc(f.title)}</strong>
      ${f.whyMatters ? `<span class="muted small">${esc(f.whyMatters)}</span>` : ''}
      ${f.front ? `<span class="muted small">${esc(f.front)}</span>` : ''}</span>
      <span class="badge${linked ? ' picker-linked' : ''}">${esc(stateLabel)}</span>
    </button></div>`;
  }).join('') : `<p class="muted">${esc(t('picker.noResults'))}</p>`;
}
function openPicker(relation, parentId = '', extra = {}) {
  if (!PICKER_CONFIG[relation]) return;
  pickerContext = { relation, parentId, ...extra };
  $('picker-title').textContent = t(PICKER_CONFIG[relation].title);
  $('picker-search').value = '';
  renderPickerList();
  const dlg = $('picker-dialog');
  if (!dlg.open) dlg.showModal();
  $('picker-search').focus();
}
function closePicker() {
  pickerContext = null;
  if ($('picker-dialog').open) $('picker-dialog').close();
}
async function pickerChoose(optionId) {
  const option = cardById(optionId);
  const ctx = pickerContext;
  if (!option || !ctx || pickerOptionDisabled(option)) return;
  const parent = pickerParent();
  const scrollState = captureScrollState();
  closePicker();
  if (ctx.relation === 'todo-map') {
    // The embedded Nautilus applies the link, remembers the rule,
    // journals the evidence and mirrors its state back.
    postToNautilus({ type: 'rpg-nautilus-map', blockId: ctx.parentId,
      card: nauCardPayload(option) });
    toast(t('nau.mapped', { title: displayText(option).fields.title }));
    return;
  }
  if (!parent) { gotoCard(option); return; }
  let ok = true;
  if (ctx.relation === 'role-purpose') ok = await setLink(option, 'roleIds', parent.id, true);
  else if (ctx.relation === 'purpose-game') ok = await setLink(option, 'purposeIds', parent.id, true);
  else if (ctx.relation === 'purpose-role') ok = await setLink(parent, 'roleIds', option.id, true);
  else if (ctx.relation === 'game-purpose') ok = await setLink(parent, 'purposeIds', option.id, true);
  if (!ok) return;
  if (ctx.relation === 'role-purpose') { selectedPurposeId = option.id; hierPurposeId = option.id; }
  if (ctx.relation === 'purpose-game') { selectedGameId = option.id; hierGameId = option.id; }
  renderRpg(); renderToday();
  focusNextWaiting(scrollState, ctx.relation === 'purpose-game' ? 'game' : 'purpose');
  toast(t('picker.attached', { title: displayText(option).fields.title }));
}
function pickerAddNew() {
  const ctx = pickerContext;
  if (!ctx || pickerAddNewDisabled()) return;
  const parent = pickerParent();
  closePicker();
  if (ctx.relation === 'todo-map') {
    pendingTodoMap = { dateKey: ctx.selectedDate || nau().selectedDate,
      blockId: ctx.parentId };
    openEditor(null, { fields: { category: 'Game' } });
  } else if (ctx.relation === 'role-purpose' || ctx.relation === 'standalone-purpose') {
    openEditor(null, { fields: { category: 'Purpose' },
      ...(parent ? { linkRoleId: parent.id } : {}) });
  } else if (ctx.relation === 'purpose-game' || ctx.relation === 'standalone-game') {
    openEditor(null, { fields: { category: 'Game' },
      ...(parent ? { linkPurposeId: parent.id } : {}) });
  } else if (ctx.relation === 'purpose-role') {
    openEditor(null, { fields: { category: 'Role' }, linkPurposeIds: [parent.id] });
  } else if (ctx.relation === 'game-purpose') {
    openEditor(null, { fields: { category: 'Purpose' }, linkGameIds: [parent.id] });
  }
}
async function pickerUnlink(optionId) {
  const ctx = pickerContext; const option = cardById(optionId);
  if (!ctx || !option || !pickerLinked(option)) return;
  if (ctx.relation === 'todo-map') { pickerUnmap(); return; }
  const parent = pickerParent(); if (!parent) return;
  const scrollState = captureScrollState();
  if (!await unlinkCards(parent, option, ctx.relation)) return;
  restoreScrollState(scrollState);
  if ($('picker-dialog').open) { renderPickerList(); $('picker-search').focus(); }
}
function pickerUnmap() {
  const ctx = pickerContext;
  if (!ctx || ctx.relation !== 'todo-map') return;
  closePicker();
  postToNautilus({ type: 'rpg-nautilus-unmap', blockId: ctx.parentId });
  toast(t('nau.unlinked'));
}
/* ---------- Roles view: toggle Roles, drill Purpose -> Games ---------- */
function compareRoles(a, b, mode) {
  const byOrder = a.order - b.order;
  const byName = displayText(a).fields.title
    .localeCompare(displayText(b).fields.title, localeCode);
  if (mode === 'name') return byName || byOrder;
  const memo = new Map();
  const ai = attentionInfo(a, new Date(), memo);
  const bi = attentionInfo(b, new Date(), memo);
  if (mode === 'self-asc') {
    // Lowest recent self-rating first; no recent data waits at the bottom.
    if (ai.selfAverage == null && bi.selfAverage == null) return byOrder || byName;
    if (ai.selfAverage == null) return 1;
    if (bi.selfAverage == null) return -1;
    return (ai.selfAverage - bi.selfAverage) || byOrder || byName;
  }
  if (mode === 'journal-stale') {
    return (bi.staleRaw - ai.staleRaw) || byOrder || byName;
  }
  return compareAttention(ai, bi); // attention (default)
}
const roleCards = () => liveCards().filter(isRoleCard)
  .sort((a, b) => compareRoles(a, b, roleSortMode()));
/* ---------- journal UI (shared: Today, hierarchy, editor) ---------- */
function journalDate(iso) {
  try {
    return new Intl.DateTimeFormat(localeCode,
      { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      .format(new Date(iso));
  } catch { return iso; }
}
function journalBadge(card) {
  const n = (card.journal || []).length;
  return n ? ` <span class="badge journal-badge" title="${esc(t('journal.count', { count: n }))}">✎ ${n}</span>` : '';
}
function latestJournalHtml(card) {
  const latest = latestJournal(card);
  if (!latest) return '';
  const text = journalText(latest).text;
  return `<div class="journal-latest"><p>${esc(text.length > 140 ? text.slice(0, 140) + '…' : text)}</p><span class="muted">${esc(t('journal.latest'))} · ${esc(relativeUpdateLabel({ lastUpdateAt: latest.createdAt, lastUpdateDays: Math.max(0, Math.floor((Date.now() - new Date(latest.createdAt)) / 86400000)) }))}</span></div>`;
}
function journalEntryHtml(card, entry) {
  const disp = journalText(entry);
  const isHistory = entry.kind === 'card-update' || entry.kind === 'card-created';
  const meta = isHistory
    ? t(entry.kind === 'card-created' ? 'journal.historyCreatedEntry' : 'journal.historyEntry')
    : entry.kind === 'daily-self-rating' || Number.isFinite(entry.selfRating)
      ? `${entry.kind === 'daily-self-rating' ? t('journal.dailyEntry') : ''}${
        Number.isFinite(entry.selfRating)
          ? (entry.kind === 'daily-self-rating' ? ' · ' : '') +
            t('journal.selfRatingValue', { rating: formatRatingValue(entry.selfRating, false) }) : ''}`
      : '';
  return `<li class="journal-entry${isHistory ? ' journal-history' : ''}">
    <p class="journal-text">${esc(disp.text)}</p>
    <div class="journal-when">
      <time datetime="${esc(entry.createdAt)}">${esc(journalDate(entry.createdAt))}</time>
      ${meta ? `<span class="journal-meta">${esc(meta)}</span>` : ''}
    </div>
  </li>`;
}
function journalHtml(card, { search = true, form = true } = {}) {
  if (!card) return '';
  const all = journalEntries(card);
  const q = journalQuery.trim().toLowerCase();
  const entries = q ? all.filter((e) =>
    journalEntryText(e).toLowerCase().includes(q) ||
    Object.values(e.texts || {}).some((x) => x.text.toLowerCase().includes(q))) : all;
  return `<section class="journal" aria-label="${esc(t('journal.title'))}">
    <div class="row between wrap">
      <h4>${esc(t('journal.title'))} <span class="badge journal-badge">${all.length}</span></h4>
      ${search && all.length > 3 ? `<label class="journal-search-wrap" data-tip="tip.fieldJournalSearch"><span class="sr-only">${esc(t('journal.search'))}</span>
        <input type="search" class="journal-search" data-card-id="${esc(card.id)}"
          placeholder="${esc(t('journal.search'))}" value="${esc(journalQuery)}"></label>` : ''}
    </div>
    ${form ? `<form class="journal-form" data-card-id="${esc(card.id)}">
      <label data-tip="tip.fieldJournal"><span class="sr-only">${esc(t('journal.addLabel'))}</span>
        <textarea name="text" rows="2" maxlength="2000" required
          placeholder="${esc(t('journal.placeholder'))}"></textarea></label>
      <button type="submit" class="primary" data-tip="tip.journalAdd">${esc(t('journal.add'))}</button>
    </form>` : ''}
    ${all.length ? (entries.length
      ? `<ol class="journal-list">${entries.map((e) => journalEntryHtml(card, e)).join('')}</ol>`
      : `<p class="muted">${esc(t('journal.noResults'))}</p>`)
      : `<p class="muted">${esc(t('journal.empty'))}</p>`}
  </section>`;
}
async function addJournalEntry(card, text) {
  const now = new Date().toISOString();
  card.journal = card.journal || [];
  card.journal.unshift({
    id: uid(), createdAt: now, updatedAt: now, sourceLocale: localeCode,
    texts: { [localeCode]: { text: text.slice(0, 2000), origin: 'original',
      stale: false, updatedAt: now } },
    kind: '', dateKey: '', selfRating: null,
  });
  touchCard(card, now);
  await save();
}
function rerenderJournalHosts() {
  renderToday(); renderRoles(); renderAttention(); renderDeck();
  const dlg = $('card-dialog');
  if (dlg.open && $('f-id').value) {
    const card = cardById($('f-id').value);
    if (card) $('dialog-journal').innerHTML = journalHtml(card);
  }
}

/* ---------- hierarchy rendering ---------- */
let selectedGameId = null;
function overLimitBadge(card) {
  return isOverLimit(card)
    ? ` <span class="badge over-limit">${esc(t('limits.overLimit'))}</span>` : '';
}
function hierarchyRow(card, act, extra = '') {
  const f = displayText(card).fields;
  return `<li class="hierarchy-row" data-card-row="${esc(card.id)}">
    ${extra}<button class="hierarchy-main" data-hier-act="${act}" data-id="${esc(card.id)}"
      data-tip="tip.hierarchyOpen">
      <span class="hierarchy-title">${esc(f.title)}${selfRatingBadge(card)}${journalBadge(card)}${overLimitBadge(card)}</span>
      <span class="hierarchy-meta muted small" title="${esc(cardUpdateTitle(card))}">${esc(cardUpdateMeta(card))}</span>
    </button>
    ${copyCardButtonHtml(card)}
  </li>`;
}
function renderHierarchy(roles) {
  const chips = $('role-chips');
  const detail = $('role-detail');
  if (!roles.length) { chips.innerHTML = ''; detail.innerHTML = ''; return; }
  if (!roles.some((r) => r.id === selectedRoleId)) {
    selectedRoleId = roles[0].id; hierPurposeId = null; hierGameId = null;
  }
  const role = cardById(selectedRoleId);
  const visibleRoles = roles;
  chips.innerHTML = visibleRoles.map((r) => {
    const f = displayText(r).fields;
    const count = purposesForRole(r.id).length;
    const meta = [selfRatingBadge(r).replace(/<[^>]+>/g, '').trim(),
      (r.journal || []).length ? `✎ ${(r.journal || []).length}` : '',
      cardUpdateMeta(r)].filter(Boolean).join(' · ');
    return `<button class="role-chip${r.id === selectedRoleId ? ' selected' : ''}"
      data-hier-act="select-role" data-id="${esc(r.id)}" aria-pressed="${r.id === selectedRoleId}"
      data-tip="tip.roleSelect"><span class="role-chip-title">${esc(f.title)}${overLimitBadge(r)}</span>
      <span class="role-chip-meta muted small${count > MAX_PURPOSES_PER_ROLE ? ' over-limit' : ''}" title="${esc(cardUpdateTitle(r))}">${esc(meta)}</span></button>`;
  }).join('');
  const purposes = purposesForRole(role.id);
  const allPurposes = purposesForRole(role.id);
  const purpose = hierPurposeId && purposes.some((p) => p.id === hierPurposeId)
    ? cardById(hierPurposeId) : null;
  const rf = displayText(role).fields;
  let html = `<div class="panel hierarchy-detail">
    <div class="row between wrap">
      <h3><span>${esc(rf.title)}</span>${selfRatingBadge(role)}${journalBadge(role)}</h3>
    </div>
    ${isOverLimit(role) ? `<p class="over-limit-note">${esc(t('limits.overLimit'))} — ${esc(t('limits.guidance'))}</p>` : ''}
    <div class="row wrap">
      <button data-tip="tip.fieldAddPurpose" data-hier-act="add-purpose" data-id="${esc(role.id)}" class="primary">${esc(t('hierarchy.addPurpose'))}</button>
      ${copyCardButtonHtml(role)}
    </div>${cardTodoFormHtml(role)}${cardDetailFieldsHtml(role)}`;
  if (!purpose) {
    html += `<h4>${esc(t('hierarchy.purposesOf', { title: rf.title }))}</h4>`;
    html += purposes.length
      ? `<ol class="hierarchy-list">${purposes.map((p) => hierarchyRow(p, 'select-purpose', unlinkButtonHtml(role, p, 'role-purpose'))).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noPurposes'))}</p>`;
    html += journalHtml(role);
  } else {
    const pf = displayText(purpose).fields;
    const games = gamesForPurpose(purpose.id);
    const allGames = gamesForPurpose(purpose.id);
    html += `<div class="purpose-detail">
      <button data-hier-act="back-purposes">${esc(t('hierarchy.backToPurposes'))}</button>
      <div class="row between wrap"><h4><span>${esc(pf.title)}</span>${selfRatingBadge(purpose)}${journalBadge(purpose)}</h4>
</div>
      ${isOverLimit(purpose) ? `<p class="over-limit-note">${esc(t('limits.overLimit'))} — ${esc(t('limits.guidance'))}</p>` : ''}
      <p class="muted">${esc(t('hierarchy.purposeRoles'))}:
        ${linkedChips(purpose, rolesForPurpose(purpose), 'role', 'purpose-role')}</p>
      <div class="row wrap">
        <button data-tip="tip.fieldPickerAdd" data-hier-act="add-role" data-id="${esc(purpose.id)}">${esc(t('picker.addRole'))}</button>
        <button data-tip="tip.fieldAddGame" data-hier-act="add-game" data-id="${esc(purpose.id)}" class="primary">${esc(t('hierarchy.addGame'))}</button>
      </div>${cardTodoFormHtml(purpose)}${cardDetailFieldsHtml(purpose)}
      <h4>${esc(t('hierarchy.gamesOf', { title: pf.title }))}</h4>`;
    html += games.length
      ? `<ol class="hierarchy-list">${games.map((g) => hierarchyRow(g, 'select-game', unlinkButtonHtml(purpose, g, 'purpose-game'))).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noGames'))}</p>`;
    html += journalHtml(purpose);
    const game = hierGameId ? cardById(hierGameId) : null;
    if (game && allGames.some((g) => g.id === game.id)) {
      html += `<div class="panel game-journal">
        <div class="row between wrap"><h4><span>${esc(displayText(game).fields.title)}</span>${selfRatingBadge(game)}</h4>
</div>
${cardTodoFormHtml(game)}${cardDetailFieldsHtml(game)}${journalHtml(game)}</div>`;
    }
    html += '</div>';
  }
  html += '</div>';
  detail.innerHTML = html;
}
function selectRole(id, keepPurpose = false) {
  flushAllDetailDrafts();
  selectedRoleId = id;
  if (!keepPurpose) { hierPurposeId = null; hierGameId = null; }
  renderRoles();
}
function stepRole(delta) {
  const roles = roleCards();
  if (!roles.length) return;
  const i = roles.findIndex((r) => r.id === selectedRoleId);
  const next = roles[(i + delta + roles.length) % roles.length];
  selectRole(next.id);
}
function renderRpg() {
  if (!state) return;
  if (!RPG_MODES.includes(rpgMode)) rpgMode = migrateRpgMode(state.settings.rpgMode, state.settings.attentionFilter);
  const roles = roleCards();
  $('roles-empty').hidden = roles.length > 0;
  // At the limit (9/9) is "full", not over limit; only > MAX_ROLES is
  // over. Purpose/Game over-limit is flagged on those cards, not here.
  const rolesOver = roles.length > MAX_ROLES;
  const summaryEl = $('roles-summary');
  summaryEl.textContent = rolesOver ? t('limits.overLimit')
    : roles.length === MAX_ROLES ? limitMessage('roleFull') : '';
  summaryEl.classList.toggle('over-limit', rolesOver);
  const addRoleBtn = $('btn-add-role');
  addRoleBtn.disabled = roles.length >= MAX_ROLES;
  addRoleBtn.title = roles.length >= MAX_ROLES ? limitMessage('roleFull') : t('tip.addRole');
  renderHierarchy(roles);
  renderArchivedSettings();
  renderPurposeCards();
  renderGameCards();
}
const renderRoles = renderRpg; // legacy internal calls render Role/Purpose/Game
/* ---------- card ordering score: automatic, no labels or pins ----------
   No importance rating. attention = (9 - recent self-rating average)
   + journal-staleness bonus, so cards lived low and journaled rarely
   rise first. Recent self-ratings: last 30 days, at most the 7 most
   recent. Purpose/Role self-rating is DERIVED: a Purpose averages its
   child Games' recent self-rating averages; a Role averages its child
   Purposes' derived values (mean of means, only children with recent
   data count; legacy direct Purpose/Role ratings are preserved but
   never used). Journal recency for a Purpose/Role is the latest
   journal among the card itself and its descendants.
   Sort order is last-update ascending (never/oldest first); the score
   below is only the tie-breaker. Staleness bonus = min(days since latest journal / 30, 2); never
   journaled counts as the full 2. No recent self-rating yet:
   provisional score assumes the midpoint self-rating 4.5, i.e.
   4.5 + staleness bonus, flagged "needs first self-rating" — so a
   genuinely neglected no-data card outranks a scored card near 0
   (lived well, journaled today), while a known low self-rating
   still outranks the unknown. Within provisional cards, staleness
   alone decides. Ties: quieter journal, then stored order, title. */
const ATTENTION_WINDOW_DAYS = 30;
const ATTENTION_MAX_RATINGS = 7;
function dateKeyAgeDays(date, now = new Date()) {
  const then = Date.parse(date + 'T00:00:00Z');
  const today = Date.parse(todayKey() + 'T00:00:00Z');
  if (!Number.isFinite(then)) return null;
  // Age in whole calendar days; `now` only matters via todayKey in tests
  // that pass explicit journal dates. Future-dated ratings count as today.
  return Math.max(0, Math.round((today - then) / 86400000));
}
function recentSelfRatings(cardId) {
  const byDate = new Map();
  // Journal daily-self-rating entries are a rating source too (legacy /
  // imported decks may carry the rating only there, while the card badge
  // already reads it). Checkin records win on the same date.
  const card = state?.cards?.find((c) => c.id === cardId);
  for (const entry of card?.journal || []) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.dateKey || '')
      ? entry.dateKey : String(entry.createdAt || '').slice(0, 10);
    if (entry.kind === 'daily-self-rating' && Number.isFinite(entry.selfRating) &&
        /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      byDate.set(date, { date,
        rating: Math.min(9, Math.max(0, entry.selfRating)),
        ageDays: dateKeyAgeDays(date) });
    }
  }
  for (const [date, day] of Object.entries(state?.checkins || {})) {
    const record = day?.selfRatings?.[cardId];
    if (record && Number.isFinite(record.rating)) {
      byDate.set(date, { date, rating: record.rating, ageDays: dateKeyAgeDays(date) });
    } else if (record && record.rating === null) {
      byDate.delete(date); // cleared rating; journal history stays append-only
    }
  }
  const all = [...byDate.values()];
  all.sort((a, b) => b.date.localeCompare(a.date));
  const recent = all.filter((r) => r.ageDays != null &&
    r.ageDays < ATTENTION_WINDOW_DAYS).slice(0, ATTENTION_MAX_RATINGS);
  return { recent, latest: all[0] || null };
}
/* Recent self-rating for attention: direct for Games/other cards,
   derived mean-of-means for Purposes/Roles. Returns
   {average, count, derived, childCount, latest} where count is the
   number of ratings (direct) or contributing child cards (derived). */
function attentionSelfInfo(card, memo = new Map()) {
  if (memo.has(card.id)) return memo.get(card.id);
  const kind = categoryKind(card);
  let info;
  if (kind === 'purpose' || kind === 'role') {
    const children = childrenOf(card, state?.cards || []);
    const childInfos = children.map((child) => attentionSelfInfo(child, memo));
    const contributing = childInfos.filter((ci) => ci.average != null);
    const latestDates = childInfos.map((ci) => ci.latest?.date)
      .filter(Boolean).sort();
    const latest = latestDates.length
      ? { date: latestDates[latestDates.length - 1] } : null;
    // Derived from Games only (mean of means). Legacy direct ratings on
    // the Purpose/Role are preserved in storage/export, never used here.
    const sources = contributing.map((ci) => ci.average);
    info = {
      average: sources.length
        ? sources.reduce((sum, v) => sum + v, 0) / sources.length : null,
      count: sources.length, derived: contributing.length > 0,
      childCount: contributing.length, latest,
    };
  } else {
    const { recent, latest } = recentSelfRatings(card.id);
    info = {
      average: recent.length
        ? recent.reduce((sum, r) => sum + r.rating, 0) / recent.length : null,
      count: recent.length, derived: false, childCount: 0, latest,
    };
  }
  memo.set(card.id, info);
  return info;
}
/* Cards whose journals count toward this card's journal recency. */
function journalScopeCards(card) {
  const kind = categoryKind(card);
  if (kind !== 'purpose' && kind !== 'role') return [card];
  const seen = new Set([card.id]);
  const out = [card];
  const add = (c) => { if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); } };
  for (const child of childrenOf(card, state?.cards || [])) {
    add(child);
    if (kind === 'role') {
      for (const game of childrenOf(child, state?.cards || [])) add(game);
    }
  }
  return out;
}

/* Direct last update for the 2-day Game rotation: this Game's own
   latest self-rating or journal entry. Purpose/Role reflection never
   cools a parent. Eligible again 2 calendar days after the
   update date (updated Mon -> waiting again Wed). */
function localDateKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}
function addDaysKey(key, days) {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}
function directLastUpdate(card, now = new Date()) {
  let latest = null;
  const consider = (value) => {
    if (!value) return;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return;
    if (!latest || date > latest) latest = date;
  };
  for (const [date, day] of Object.entries(state?.checkins || {})) {
    const record = day?.selfRatings?.[card.id];
    if (record && Number.isFinite(record.rating)) {
      consider(record.updatedAt || (date + 'T12:00:00'));
    }
  }
  for (const entry of card.journal || []) {
    consider(entry.updatedAt || entry.createdAt ||
      (entry.dateKey ? entry.dateKey + 'T12:00:00' : ''));
  }
  // Card edits (text, links, archive) stamp card.updatedAt.
  consider(card.updatedAt);
  if (!latest) return { lastUpdateAt: '', lastUpdateMs: null, lastUpdateKey: '',
    lastUpdateDays: null, cooling: false, nextEligibleKey: '' };
  const lastUpdateKey = localDateKey(latest);
  const age = Math.round((Date.parse(localDateKey(now) + 'T00:00:00Z') -
    Date.parse(lastUpdateKey + 'T00:00:00Z')) / 86400000);
  const lastUpdateDays = Math.max(0, age);
  // 2-day rotation applies to Games. Purpose/Role journal reflection is
  // occasional and never cools them out of an explicit review queue.
  const cooling = categoryKind(card) === 'game' && lastUpdateDays < COOLDOWN_DAYS;
  return { lastUpdateAt: latest.toISOString(), lastUpdateMs: latest.getTime(), lastUpdateKey, lastUpdateDays,
    cooling, nextEligibleKey: cooling ? addDaysKey(lastUpdateKey, COOLDOWN_DAYS) : '' };
}
function attentionInfo(card, now = new Date(), memo = new Map()) {
  const self = attentionSelfInfo(card, memo);
  const selfAverage = self.average;
  let journal = null;
  for (const scopeCard of journalScopeCards(card)) {
    const latest = latestJournal(scopeCard);
    if (latest && (!journal || latest.createdAt > journal.createdAt)) journal = latest;
  }
  const journalDays = journal
    ? Math.max(0, Math.floor((now - new Date(journal.createdAt)) / 86400000))
    : null; // null = never journaled (in scope)
  const bonus = journalDays == null ? 2 : Math.min(journalDays / 30, 2);
  const provisionalSelf = selfAverage == null;
  // "First" only when never rated (directly or via children); a rating
  // older than the 30-day window is stale, not a first rating.
  const needsFirstSelf = provisionalSelf && !self.latest;
  const needsAgainSelf = provisionalSelf && !!self.latest;
  const lowSelf = provisionalSelf ? 4.5 : 9 - selfAverage; // provisional: midpoint
  return {
    card, kind: categoryKind(card), selfAverage,
    selfCount: self.count, selfDerived: self.derived, selfChildCount: self.childCount,
    latestSelf: self.latest, journalDays,
    journalInclChildren: journalScopeCards(card).length > 1,
    staleRaw: bonus, bonus, lowSelf, provisionalSelf, needsFirstSelf, needsAgainSelf,
    ...directLastUpdate(card, now),
    score: lowSelf + bonus,
  };
}
/* Ranking: last update ascending (never first), so updating a card
   moves it to the bottom immediately. Score breaks ties only. */
function compareAttention(a, b) {
  // Primary: last update date/time ascending — never-updated first,
  // then oldest update; a card updated just now sinks to the bottom.
  // Attention score only breaks ties (same timestamp / both never).
  const aMs = a.lastUpdateMs == null ? -Infinity : a.lastUpdateMs;
  const bMs = b.lastUpdateMs == null ? -Infinity : b.lastUpdateMs;
  return (aMs < bMs ? -1 : aMs > bMs ? 1 : 0) ||
    (b.score - a.score) ||
    (b.staleRaw - a.staleRaw) ||
    (a.card.order - b.card.order) ||
    displayText(a.card).fields.title
      .localeCompare(displayText(b.card).fields.title, localeCode);
}
function attentionItems(filter = attentionFilterMode(), now = new Date()) {
  const memo = new Map();
  return liveCards()
    .filter((card) => filter === 'all' || categoryKind(card) === filter)
    .map((card) => attentionInfo(card, now, memo))
    .sort(compareAttention);
}
/* Self-rate a Game from its Game-card row: saves today's self-rating
   only — no journal entry required. */
async function selfRateFromAttention(card, rating, { quiet = false } = {}) {
  if (categoryKind(card) !== 'game') return;
  const day = checkin();
  const existing = day.selfRatings[card.id];
  const ratingBefore = latestSelfRating(card.id)?.rating ?? null;
  const ratedAt = new Date().toISOString();
  day.selfRatings[card.id] = {
    rating,
    journalEntryId: existing?.journalEntryId || todayJournalEntry(card)?.id || '',
    updatedAt: ratedAt,
  };
  recordSelfRatingHistory(card, ratingBefore, rating, ratedAt);
  touchCard(card, ratedAt);
  day.skipped = day.skipped.filter((id) => id !== card.id);
  // In the Game tab the rated card sinks to the bottom; select the
  // next waiting Game at the top instead of following it down.
  if (!$('view-game').hidden && selectedGameId === card.id) {
    const next = firstWaitingGame();
    if (next) selectedGameId = next.id;
  }
  const scrollState = captureScrollState();
  await save();
  renderAttention(); renderDeck(); renderRoles();
  if (quiet) return;
  toast(t('attention.selfRatedToast',
    { title: displayText(card).fields.title, rating }));
  // Updated card sank to the bottom; stay at the top and focus the
  // next waiting Game for rating instead of following it down.
  focusNextWaiting(scrollState, 'game');
}
const fmtDateTime = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(localeCode, { year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return String(iso).slice(0, 16).replace('T', ' '); }
};
const fmtAttention = (value) => Number.isFinite(value)
  ? value.toLocaleString(localeCode,
      { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
function attentionKindLabel(kind) {
  return t({ role: 'attention.kindRole', purpose: 'attention.kindPurpose',
    game: 'attention.kindGame' }[kind] || 'attention.kindOther');
}
const renderAttention = renderGameCards;

/* ---------- attach/detach editor (dialog + inline) ---------- */
function linkModeFor(category, card) {
  const kind = card && category == null ? categoryKind(card)
    : categoryKind({ category, texts: {} });
  if (kind === 'purpose') return 'roles';
  if (kind === 'game') return 'purposes';
  if (kind === 'role') return 'role-purposes';
  return null;
}
function linkOptions(mode, card, preset) {
  if (mode === 'roles') {
    const checked = new Set(card?.links.roleIds || (preset?.linkRoleId ? [preset.linkRoleId] : []));
    return roleCards().map((r) => ({ id: r.id, card: r, checked: checked.has(r.id) }));
  }
  if (mode === 'purposes') {
    const checked = new Set(card?.links.purposeIds ||
      (preset?.linkPurposeId ? [preset.linkPurposeId] : []));
    return liveCards().filter(isPurposeCard)
      .sort((a, b) => compareRoles(a, b, 'attention'))
      .map((x) => ({ id: x.id, card: x, checked: checked.has(x.id) }));
  }
  if (mode === 'purpose-games') {
    return liveCards().filter(isGameCard)
      .sort((a, b) => compareRoles(a, b, 'attention'))
      .map((x) => ({ id: x.id, card: x,
        checked: card ? x.links.purposeIds.includes(card.id)
          : (preset?.linkGameIds || []).includes(x.id) }));
  }
  if (mode === 'role-purposes') {
    return liveCards().filter(isPurposeCard)
      .sort((a, b) => compareRoles(a, b, 'attention'))
      .map((x) => ({ id: x.id, card: x,
        checked: card ? x.links.roleIds.includes(card.id)
          : (preset?.linkPurposeIds || []).includes(x.id) }));
  }
  return [];
}
function renderLinkEditor(prefix, card, category, preset) {
  const wrap = $(prefix + '-links-wrap');
  const mode = linkModeFor(category, card);
  wrap.hidden = !mode;
  wrap.dataset.mode = mode || '';
  // Purpose cards edit links from both sides: Roles above, Games below.
  const gameWrap = $(prefix + '-game-links-wrap');
  if (gameWrap) {
    gameWrap.hidden = mode !== 'roles';
    gameWrap.dataset.mode = mode === 'roles' ? 'purpose-games' : '';
    if (mode === 'roles') renderLinkList(prefix + '-game', 'purpose-games', card, preset);
    else $(prefix + '-game-links').innerHTML = '';
  }
  if (!mode) { $(prefix + '-links').innerHTML = ''; return; }
  renderLinkList(prefix, mode, card, preset);
}
function renderLinkList(prefix, mode, card, preset) {
  $(prefix + '-links-legend').textContent = mode === 'roles'
    ? t('hierarchy.attachRoles')
    : mode === 'purposes' ? t('hierarchy.attachPurposes')
    : mode === 'purpose-games' ? t('hierarchy.attachGamesToPurpose')
    : t('hierarchy.attachPurposesToRole');
  const options = linkOptions(mode, card, preset)
    .filter((o) => o.id !== card?.id);
  const checkedCount = options.filter((o) => o.checked).length;
  const note = $(prefix + '-links-note');
  if (note) {
    note.textContent = mode === 'role-purposes'
      ? t('limits.purposes', { count: checkedCount, max: MAX_PURPOSES_PER_ROLE }) +
        (checkedCount >= MAX_PURPOSES_PER_ROLE ? ' — ' + limitMessage('purposeFull') : '')
      : mode === 'purpose-games'
        ? t('limits.games', { count: checkedCount, max: MAX_GAMES_PER_PURPOSE }) +
          (checkedCount >= MAX_GAMES_PER_PURPOSE ? ' — ' + limitMessage('gameFull') : '')
      : mode === 'roles' ? t('limits.roles', { count: roleCount(), max: MAX_ROLES })
      : '';
  }
  $(prefix + '-links').innerHTML = options.length ? options.map((o) => {
    // Disable unchecked options whose parent is already full; checked
    // options always stay enabled so detach is possible when over limit.
    let disabled = false, meta = '';
    if (mode === 'roles') {
      const n = purposeCountForRole(o.id);
      meta = t('limits.purposes', { count: n, max: MAX_PURPOSES_PER_ROLE });
      disabled = !o.checked && n >= MAX_PURPOSES_PER_ROLE;
    } else if (mode === 'purposes') {
      const n = gameCountForPurpose(o.id);
      meta = t('limits.games', { count: n, max: MAX_GAMES_PER_PURPOSE });
      disabled = !o.checked && n >= MAX_GAMES_PER_PURPOSE;
    } else if (mode === 'role-purposes') {
      meta = t('limits.games', {
        count: gameCountForPurpose(o.id), max: MAX_GAMES_PER_PURPOSE });
      disabled = !o.checked && checkedCount >= MAX_PURPOSES_PER_ROLE;
    } else if (mode === 'purpose-games') {
      meta = t('limits.purposes', {
        count: (o.card.links.purposeIds || []).length, max: MAX_PURPOSES_PER_ROLE });
      disabled = !o.checked && checkedCount >= MAX_GAMES_PER_PURPOSE;
    }
    return `<label class="check link-option" data-tip="tip.fieldLinks"><input type="checkbox" value="${esc(o.id)}"${
      o.checked ? ' checked' : ''}${disabled ? ' disabled' : ''}> <span>${esc(displayText(o.card).fields.title)}${
      meta ? ` (${esc(meta)})` : ''}</span></label>`;
  }).join('')
    : `<p class="muted small">${esc(t('hierarchy.noLinkOptions'))}</p>`;
}
/* Returns a localized error if applying this selection would grow a
   parent past its limit. Shrinking an already over-limit parent, or
   keeping it the same, is always allowed. */
function validateLinkSelection(card, selection) {
  if (!selection) return null;
  const ids = selection.ids;
  if (selection.mode === 'role-purposes') {
    const current = card ? purposeCountForRole(card.id) : 0;
    if (ids.length > MAX_PURPOSES_PER_ROLE && ids.length > current) {
      return limitMessage('purposeFull');
    }
    return null;
  }
  if (Array.isArray(selection.gameIds)) {
    const current = card ? gameCountForPurpose(card.id) : 0;
    if (selection.gameIds.length > MAX_GAMES_PER_PURPOSE &&
        selection.gameIds.length > current) {
      return limitMessage('gameFull');
    }
  }
  if (selection.mode === 'roles') {
    for (const roleId of ids) {
      const already = card?.links.roleIds.includes(roleId);
      if (!already && purposeCountForRole(roleId) >= MAX_PURPOSES_PER_ROLE) {
        return limitMessage('purposeFull');
      }
    }
    return null;
  }
  if (selection.mode === 'purposes') {
    for (const purposeId of ids) {
      const already = card?.links.purposeIds.includes(purposeId);
      if (!already && gameCountForPurpose(purposeId) >= MAX_GAMES_PER_PURPOSE) {
        return limitMessage('gameFull');
      }
    }
  }
  return null;
}
function readLinkEditor(prefix) {
  const wrap = $(prefix + '-links-wrap');
  if (wrap.hidden) return null;
  const gameWrap = $(prefix + '-game-links-wrap');
  return { mode: wrap.dataset.mode,
    ids: [...$(prefix + '-links').querySelectorAll('input:checked')].map((i) => i.value),
    gameIds: gameWrap && !gameWrap.hidden
      ? [...$(prefix + '-game-links').querySelectorAll('input:checked')].map((i) => i.value)
      : null };
}
function applyLinkSelection(card, selection) {
  if (!card || !selection) return;
  if (selection.mode === 'roles') card.links.roleIds = selection.ids;
  else if (selection.mode === 'purposes') card.links.purposeIds = selection.ids;
  else if (selection.mode === 'role-purposes') {
    for (const purpose of state.cards.filter(isPurposeCard)) {
      const set = new Set(purpose.links.roleIds);
      const had = set.has(card.id);
      if (selection.ids.includes(purpose.id)) set.add(card.id);
      else set.delete(card.id);
      purpose.links.roleIds = [...set];
      if (had !== set.has(card.id)) touchCard(purpose);
    }
  }
  if (Array.isArray(selection.gameIds)) {
    for (const game of state.cards.filter(isGameCard)) {
      const set = new Set(game.links.purposeIds);
      const had = set.has(card.id);
      if (selection.gameIds.includes(game.id)) set.add(card.id);
      else set.delete(card.id);
      game.links.purposeIds = [...set];
      if (had !== set.has(card.id)) touchCard(game);
    }
  }
  pruneLinks(state.cards);
}

/* ---------- card editor dialog (Deck) ---------- */
function openEditor(card, preset) {
  $('dialog-title').textContent = card ? t('deck.edit') : t('deck.new');
  $('dialog-lang-note').textContent = card ? t('edit.langNote') : '';
  const f = card ? displayText(card).fields : { ...cleanFields({}), ...(preset?.fields || {}) };
  $('f-id').value = card?.id || '';
  $('f-title').value = f.title;
  $('f-category').value = f.category;
  $('f-why').value = f.whyMatters || '';
  updateWhyEditorVisibility();
  $('f-front').value = f.front;
  $('f-back').value = f.back;
  $('f-obstacle').value = f.obstacle;
  $('f-ifthen').value = f.ifThen;
  $('f-archived').checked = card ? card.archived : false;
  dialogDefaultBaseline = { ...cleanFields(f) };
  dialogDefaultFields = card ? cleanDefaultFields(card.defaultFields) : null;
  refreshEditorDefaultUi('f', dialogDefaultBaseline, dialogDefaultFields);
  renderLinkEditor('f', card, f.category, preset);
  $('dialog-journal').innerHTML = card ? journalHtml(card)
    : `<p class="muted small">${esc(t('journal.afterSave'))}</p>`;
  $('card-dialog').showModal();
  $('f-title').focus();
}
async function submitCard(ev) {
  ev.preventDefault();
  const id = $('f-id').value;
  const fields = {
    title: $('f-title').value.trim() || t('card.untitled'),
    category: $('f-category').value.trim(),
    whyMatters: $('f-why').value.trim(),
    front: $('f-front').value.trim(), back: $('f-back').value.trim(),
    obstacle: $('f-obstacle').value.trim(), ifThen: $('f-ifthen').value.trim(),
  };
  const kind = categoryKind({ category: fields.category, texts: {} });
  const existing = id ? state.cards.find((c) => c.id === id) : null;
  const archived = $('f-archived').checked;
  // Structure limit: a new Role (or turning/unarchiving a card into one)
  // needs a free slot among the 8.
  const becomesRole = kind === 'role' && !archived &&
    (!existing || categoryKind(existing) !== 'role' || existing.archived);
  if (becomesRole && roleCount() >= MAX_ROLES) {
    toast(limitMessage('roleFull'));
    return; // keep dialog open so nothing typed is lost
  }
  const linkSelection = readLinkEditor('f');
  const linkError = validateLinkSelection(existing, linkSelection);
  if (linkError) { toast(linkError); return; }
  if (existing) {
    const beforeFields = { ...cleanFields(displayText(existing).fields) };
    const beforeArchived = existing.archived;
    const beforeLinks = linkSnapshotById();
    const beforeTitles = titleSnapshotById();
    const beforeMeta = JSON.stringify([existing.archived, existing.links]);
    commitCardText(existing, fields);
    // Legacy rating/active fields are preserved untouched, never shown/used.
    existing.archived = archived;
    applyLinkSelection(existing, linkSelection);
    if (beforeMeta !== JSON.stringify([existing.archived, existing.links])) {
      touchCard(existing);
    }
    recordLinkHistory(beforeLinks, beforeTitles, new Date().toISOString(),
      new Map([[existing.id, [
        ...fieldHistoryChanges(beforeFields, cleanFields(displayText(existing).fields)),
        ...(beforeArchived !== existing.archived
          ? [{ field: 'archived', from: beforeArchived, to: existing.archived }] : []),
      ]]]));
  } else {
    const beforeLinks = linkSnapshotById();
    const beforeTitles = titleSnapshotById();
    const card = normalizeCard({ ...fields, rating: null,
      archived,
      order: state.cards.length, sourceLocale: localeCode }, state.cards.length);
    state.cards.push(card);
    applyLinkSelection(card, linkSelection);
    const grouped = collectLinkHistory(beforeLinks, beforeTitles);
    const ownChanges = grouped.get(card.id) || [];
    grouped.delete(card.id);
    recordGroupedHistory(grouped);
    appendCardHistory(card, [
      { field: 'created', from: null, to: displayText(card).fields.title,
        category: displayText(card).fields.category },
      ...ownChanges,
      ...(archived ? [{ field: 'archived', from: false, to: true }] : []),
    ], new Date().toISOString(), 'card-created');
    if (pendingTodoMap) {
      sendCardsToNautilus(true);
      postToNautilus({ type: 'rpg-nautilus-map',
        blockId: pendingTodoMap.blockId, card: nauCardPayload(card) });
      pendingTodoMap = null;
    }
  }
  state.onboarded = true;
  const scrollState = captureScrollState();
  await save();
  $('card-dialog').close();
  toast(t('toast.saved'));
  renderDeck(); renderRoles(); renderToday();
  focusNextWaiting(scrollState, kind === 'game' ? 'game' : 'purpose');
}

/* ---------- Nautilus Today: original Nautilus + todo -> card link ----------
   Today embeds Mick's original Nautilus (nautilus/, copied from
   github.com/kuanding/Nautilus html/ with permission) in a same-origin
   iframe. The only addition inside Nautilus is a per-todo link chip to
   one Role/Purpose/Game card; everything else is bridged here:
   - chip click -> {rpg-nautilus-open-picker} -> this picker (Add new on
     top, search below, Games/Purposes/Roles grouped) -> {rpg-nautilus-map
     / -unmap} back to Nautilus, which applies it, remembers a
     description-signature rule (same todo auto-links next time, chip
     shows "auto"; unlink deletes the rule) and ranks linked flexible
     todos above unlinked ones in its schedule/overflow (fixed events
     keep their time; the block list keeps the user's drag order).
   - {rpg-nautilus-cards} keeps chip titles/archived correct after
     renames (memory only in Nautilus).
   - {rpg-nautilus-todo-event} add/start/complete appends journal
     evidence to the linked card, deduped by lineage + event.
   - {rpg-nautilus-state} mirrors Nautilus into state.nautilus so the
     RPG backup carries it. Nautilus localStorage (nautilus-static-v1)
     is the live store: existing standalone data wins on first load and
     mirrors in; an empty store is seeded from state.nautilus. */
const NAU_DEFAULTS = { workdayStart: 480, workdayEnd: 1320, defaultDuration: 30,
  urgentTag: '!!!', autoPostpone: true, showDone: true,
  theme: 'system', language: 'system' };
const NAU_LS_KEY = 'nautilus-static-v1';
let nauFrameSeeded = false;
let nauCardsSig = '';
let nauPrefsSig = '';
let nauMirrorTimer = null;
let pendingTodoMap = null; // {dateKey, blockId} while creating a card to map

function nauClamp(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
function normalizeNauBlock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rpg = raw.rpg && typeof raw.rpg === 'object' &&
    typeof raw.rpg.cardId === 'string' && raw.rpg.cardId
    ? { cardId: raw.rpg.cardId.slice(0, 120),
        kind: ['role', 'purpose', 'game'].includes(raw.rpg.kind)
          ? raw.rpg.kind : 'game',
        auto: raw.rpg.auto === true } : null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 120) : uid(),
    text: String(raw.text || '').slice(0, 500),
    indent: nauClamp(raw.indent, 0, 6, 0),
    lineageId: typeof raw.lineageId === 'string' && raw.lineageId
      ? raw.lineageId.slice(0, 120) : '',
    ...(rpg ? { rpg } : {}),
    ...(raw.todoJournal && typeof raw.todoJournal === 'object'
      ? { todoJournal: { added: raw.todoJournal.added === true,
          started: raw.todoJournal.started === true,
          completed: raw.todoJournal.completed === true } } : {}),
  };
}
function normalizeNautilus(raw) {
  const out = { version: 1, selectedDate: todayKey(),
    settings: { ...NAU_DEFAULTS }, journals: {}, mappingRules: {},
    filter: 'all', hintDismissed: false };
  if (!raw || typeof raw !== 'object') return out;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.selectedDate || '')) out.selectedDate = raw.selectedDate;
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  out.settings.workdayStart = nauClamp(s.workdayStart, 0, 1430, NAU_DEFAULTS.workdayStart);
  out.settings.workdayEnd = nauClamp(s.workdayEnd, 10, 1440, NAU_DEFAULTS.workdayEnd);
  if (out.settings.workdayEnd <= out.settings.workdayStart)
    out.settings.workdayEnd = Math.min(1440, out.settings.workdayStart + 60);
  out.settings.defaultDuration = nauClamp(s.defaultDuration, 5, 240, NAU_DEFAULTS.defaultDuration);
  out.settings.urgentTag = String(s.urgentTag || '!!!').slice(0, 20) || '!!!';
  out.settings.autoPostpone = s.autoPostpone !== false;
  out.settings.showDone = s.showDone !== false;
  out.settings.theme = ['system', 'light', 'dark'].includes(s.theme)
    ? s.theme : 'system';
  out.settings.language = ['system', ...SUPPORTED].includes(s.language)
    ? s.language : 'system';
  out.hintDismissed = raw.hintDismissed === true;
  if (['all', 'mapped', 'unmapped'].includes(raw.filter)) out.filter = raw.filter;
  if (raw.journals && typeof raw.journals === 'object') {
    for (const [key, j] of Object.entries(raw.journals)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !j || typeof j !== 'object') continue;
      out.journals[key] = {
        title: String(j.title || '').slice(0, 200),
        blocks: (Array.isArray(j.blocks) ? j.blocks : []).map(normalizeNauBlock).filter(Boolean),
        notes: String(j.notes || '').slice(0, 10000),
        rolledOverFrom: /^\d{4}-\d{2}-\d{2}$/.test(j.rolledOverFrom || '')
          ? j.rolledOverFrom : null,
        titleCustomized: j.titleCustomized === true,
        createdAt: String(j.createdAt || '').slice(0, 40) ||
          new Date().toISOString(),
      };
      for (const b of out.journals[key].blocks) if (!b.lineageId) b.lineageId = b.id;
    }
  }
  if (raw.mappingRules && typeof raw.mappingRules === 'object') {
    for (const [sig, rule] of Object.entries(raw.mappingRules)) {
      if (rule && typeof rule.cardId === 'string' && rule.cardId) {
        out.mappingRules[String(sig).slice(0, 300)] = {
          cardId: rule.cardId.slice(0, 120),
          kind: ['role', 'purpose', 'game'].includes(rule.kind)
            ? rule.kind : 'game' };
      }
    }
  }
  return out;
}
function nau() {
  if (!state.nautilus) state.nautilus = normalizeNautilus(null);
  return state.nautilus;
}
function nauEscapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function nauParseTimeRange(text) {
  const re = /(^|\s)(\d{1,2}):(\d{2})\s*[-–~]\s*(\d{1,2}):(\d{2})(?=$|\s|[),.;])/;
  const m = text.match(re);
  if (!m) return { range: null, cleaned: text };
  const start = Number(m[2]) * 60 + Number(m[3]);
  const end = Number(m[4]) * 60 + Number(m[5]);
  if (start >= 1440 || end <= start || end > 1440) return { range: null, cleaned: text };
  return { range: [start, end], cleaned: text.replace(m[0], m[1]).replace(/\s{2,}/g, ' ') };
}
function parseNauBlock(block, settings = nau().settings) {
  let cleaned = String(block.text || '').replace(/\[([^\]]*?)\]\(.*?\)/g, '$1');
  const tag = String(settings.urgentTag || '');
  const urgent = tag
    ? new RegExp('(^|\\s)' + nauEscapeRe(tag) + '(?=$|\\s)').test(cleaned) : false;
  if (urgent) cleaned = cleaned.replace(
    new RegExp('(^|\\s)' + nauEscapeRe(tag) + '(?=$|\\s)'), '$1');
  const time = nauParseTimeRange(cleaned);
  cleaned = time.cleaned;
  const durM = cleaned.match(/(^|\s)([1-9]\d{0,2})\s*(min|m)(?=$|\s|[),.;])/i);
  const plannedDuration = durM ? Number(durM[2]) : Number(settings.defaultDuration);
  if (durM) cleaned = cleaned.replace(durM[0], durM[1]);
  const progM = cleaned.match(/(^|\s)d(\d{1,3})%(?=$|\s|[),.;])/);
  const progress = progM ? nauClamp(progM[2], 0, 100, 0) : 0;
  if (progM) cleaned = cleaned.replace(progM[0], progM[1]);
  const doneM = cleaned.match(/(^|\s)d(\d{1,2})(?::(\d{1,2}))?(?=$|\s|[),.;])/);
  let doneAt = null;
  if (doneM && Number(doneM[2]) < 24 && Number(doneM[3] || 0) < 60) {
    doneAt = Number(doneM[2]) * 60 + Number(doneM[3] || 0);
    cleaned = cleaned.replace(doneM[0], doneM[1]);
  }
  const done = /^\s*(DONE|CANCELED|CANCELLED)\b/i.test(cleaned);
  const description = cleaned
    .replace(/\b(TODO|DOING|NOW|LATER|DONE|CANCELED|CANCELLED|WAITING)\b/gi, '')
    .replace(/\[#[A-C]\]/g, '').replace(/#?\[\[(.*?)\]\]/g, '$1')
    .replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1')
    .replace(/\s{2,}/g, ' ').trim();
  const mappedCard = block.rpg?.cardId ? cardById(block.rpg.cardId) : null;
  return {
    id: block.id, block, description,
    type: time.range ? 'event' : 'task', done, doneAt, progress,
    plannedDuration,
    duration: done ? plannedDuration
      : Math.max(1, Math.round(((100 - progress) / 100) * plannedDuration)),
    urgent,
    start: doneAt != null ? Math.max(0, doneAt - plannedDuration)
      : (time.range ? time.range[0] : null),
    end: doneAt != null ? doneAt : (time.range ? time.range[1] : null),
    mapped: !!mappedCard, mappedCard,
    lineageId: block.lineageId || block.id,
  };
}
function nauSignature(parsed) {
  return parsed.description.toLocaleLowerCase() + '|' +
    parsed.plannedDuration + '|' + parsed.urgent;
}
function nauApplyRule(block) {
  if (block.rpg?.cardId) return false;
  const parsed = parseNauBlock(block);
  if (!parsed.description || parsed.type !== 'task') return false;
  const rule = nau().mappingRules[nauSignature(parsed)];
  const card = rule ? cardById(rule.cardId) : null;
  if (!card) return false;
  block.rpg = { cardId: card.id, kind: categoryKind(card), auto: true };
  return true;
}
function nauPreviousKey(key) {
  return Object.keys(nau().journals).filter((k) => k < key).sort().at(-1) || null;
}
function nauCarryBlocks(blocks) {
  return blocks
    .filter((b) => { const p = parseNauBlock(b);
      return p.type === 'task' && !p.done && p.description; })
    .map((b) => normalizeNauBlock({
      id: uid(), indent: b.indent, lineageId: b.lineageId || b.id,
      rpg: b.rpg ? { ...b.rpg } : undefined,
      todoJournal: b.todoJournal ? { ...b.todoJournal } : undefined,
      text: b.text.replace(/^\s*(DONE|CANCELED|CANCELLED)\b\s*/i, 'TODO ')
        .replace(/(^|\s)d\d{1,3}%?(?::\d{1,2})?(?=$|\s|[),.;])/g, '$1').trim(),
    }));
}
/* Mirrors the planner: tasks are carried when a day arrives, never into
   the future, and pass through days made ahead but never opened. */
function nauWaitsForCarry(key) {
  const j = nau().journals[key];
  return !j.rolledOverFrom && !!j.createdAt && todayKey(new Date(j.createdAt)) < key;
}
function ensureNauJournal(key) {
  const n = nau();
  const arrived = key <= todayKey();
  const sourceKey = arrived ? nauPreviousKey(key) : null;
  const existing = n.journals[key];
  if (sourceKey && existing?.rolledOverFrom !== sourceKey && nauWaitsForCarry(sourceKey))
    ensureNauJournal(sourceKey);
  if (existing) {
    if (sourceKey && existing.rolledOverFrom !== sourceKey) {
      const haveLineage = new Set(existing.blocks.map((b) => b.lineageId || b.id));
      const haveSig = new Set(existing.blocks
        .filter((b) => parseNauBlock(b).type === 'task')
        .map((b) => nauSignature(parseNauBlock(b))));
      const carried = nauCarryBlocks(n.journals[sourceKey].blocks)
        .filter((b) => !haveLineage.has(b.lineageId) &&
          !haveSig.has(nauSignature(parseNauBlock(b))));
      existing.blocks.unshift(...carried);
      existing.rolledOverFrom = sourceKey;
    }
    return existing;
  }
  const carried = sourceKey ? nauCarryBlocks(n.journals[sourceKey].blocks) : [];
  n.journals[key] = { title: '', blocks: carried, notes: '',
    rolledOverFrom: sourceKey, createdAt: new Date().toISOString() };
  return n.journals[key];
}
/* Journal evidence on the mapped card. Deduped per lineage + event via
   block.todoJournal flags carried across days, plus a text scan fallback. */
function nauTodoJournal(block, event, { cardId = '', dateKey = '', allowRepeat = false } = {}) {
  const card = cardById(cardId || block.rpg?.cardId);
  if (!card) return false;
  block.todoJournal = block.todoJournal || {};
  if (block.todoJournal[event]) return false;
  const parsed = parseNauBlock(block);
  if (!parsed.description) return false;
  const now = new Date();
  const stamp = now.toISOString();
  const when = journalDate(stamp);
  const text = event === 'completed'
    ? t('nau.journalCompleted', { when, task: parsed.description,
        minutes: parsed.plannedDuration })
    : t(event === 'started' ? 'nau.journalStarted' : 'nau.journalAdded',
        { when, task: parsed.description });
  const dup = !allowRepeat && (card.journal || []).some((e) => e.kind === 'todo' &&
    e.todoLineage === (block.lineageId || block.id) && e.todoEvent === event);
  block.todoJournal[event] = true;
  if (dup) return false;
  card.journal = card.journal || [];
  card.journal.unshift({
    id: uid(), createdAt: stamp, updatedAt: stamp, sourceLocale: localeCode,
    texts: { [localeCode]: { text, origin: 'original', stale: false, updatedAt: stamp } },
    kind: 'todo',
    dateKey: /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : nau().selectedDate,
    selfRating: null,
    todoLineage: block.lineageId || block.id, todoEvent: event,
  });
  touchCard(card, stamp);
  return true;
}
function nauMapBlock(block, card, { auto = false } = {}) {
  if (!block || !card) return false;
  block.rpg = { cardId: card.id, kind: categoryKind(card), auto };
  const parsed = parseNauBlock(block);
  if (parsed.description) {
    nau().mappingRules[nauSignature(parsed)] =
      { cardId: card.id, kind: categoryKind(card) };
  }
  nauTodoJournal(block, 'added');
  return true;
}
function nauUnmapBlock(block) {
  if (!block?.rpg) return;
  const parsed = parseNauBlock(block);
  delete nau().mappingRules[nauSignature(parsed)];
  delete block.rpg;
}
function nauBlockById(id) {
  const j = nau().journals[nau().selectedDate];
  return j?.blocks.find((b) => b.id === id) || null;
}

/* Cards tab: one flip card at a
   time through the Role -> Purpose -> Game hierarchy, so front/back
   are usable without restoring the old session dropdowns/summary.
   Rating (Games) and append-only journal stay on the card. */
let cardsViewId = null;
let cardsViewSide = 'front';
function cardsViewQueue() {
  return deckHierarchyCards()
    .filter((c) => ['role', 'purpose', 'game'].includes(categoryKind(c)));
}
function cardsViewCard() {
  const queue = cardsViewQueue();
  if (!queue.some((c) => c.id === cardsViewId))
    cardsViewId = queue[0]?.id || null;
  return queue.find((c) => c.id === cardsViewId) || null;
}
function cardsViewField(card, name, label, value) {
  if (!String(value || '').trim()) return '';
  return `<div class="today-card-field"><span class="muted small">${esc(label)}</span>
    <p>${esc(value)}</p></div>`;
}
function cardsViewHtml() {
  const queue = cardsViewQueue();
  const card = cardsViewCard();
  if (!card) return `<section class="panel today-cards" data-tip="tip.cardsView">
    <div class="row between wrap"><h3>${esc(t('cards.title'))}</h3></div>
    <p class="muted">${esc(t('cards.empty'))}</p></section>`;
  const f = displayText(card).fields;
  const kind = categoryKind(card);
  const index = queue.findIndex((c) => c.id === card.id);
  const side = cardsViewSide === 'back' ? 'back' : 'front';
  const face = side === 'front'
    ? `${kind === 'purpose' ? cardsViewField(card, 'whyMatters', t('card.whyMatters'), f.whyMatters) : ''}
       ${cardsViewField(card, 'front', t('card.front'), f.front)}`
    : `${cardsViewField(card, 'back', t('card.backText'), f.back)}
       ${cardsViewField(card, 'obstacle', t('card.obstacle'), f.obstacle)}
       ${cardsViewField(card, 'ifThen', t('card.ifThen'), f.ifThen)}
       ${latestJournalHtml(card)}`;
  return `<section class="panel today-cards" data-tip="tip.cardsView"
      aria-label="${esc(t('cards.title'))}">
    <div class="row between wrap today-cards-head">
      <h3>${esc(t('cards.title'))}</h3>
      <span class="muted small">${esc(t('cards.position',
        { index: index + 1, total: queue.length }))}</span>
    </div>
    <article class="today-card-face" data-cards-face="${esc(card.id)}"
        data-side="${side}" tabindex="0" role="button"
        aria-label="${esc(t('cards.flip'))}: ${esc(f.title)}">
      <div class="row between wrap">
        <span><span class="badge">${esc(historyKindLabel(kind))}</span></span>
        <span class="muted small">${esc(t(side === 'front'
          ? 'card.frontSide' : 'card.back'))}</span>
      </div>
      <h4>${esc(f.title)}${selfRatingBadge(card)}${journalBadge(card)}</h4>
      ${face || `<p class="muted">${esc(t('cards.emptySide'))}</p>`}
      ${typeCardLinks(card)}
    </article>
    <div class="row between wrap today-cards-actions">
      <button type="button" data-cards-act="prev" data-tip="tip.cardsView">← ${esc(t('cards.previous'))}</button>
      <button type="button" class="primary" data-cards-act="flip" data-tip="tip.cardsView">${esc(t('cards.flip'))}</button>
      <button type="button" data-cards-act="next" data-tip="tip.cardsView">${esc(t('cards.next'))} →</button>
    </div>
    ${kind === 'game' ? gameSelfRateHtml(card) : ''}
    <form class="journal-form today-card-journal" data-card-id="${esc(card.id)}">
      <label data-tip="tip.fieldJournal"><span class="sr-only">${esc(t('journal.addLabel'))}</span>
        <textarea name="text" rows="2" maxlength="2000" required
          placeholder="${esc(t('journal.placeholder'))}"></textarea></label>
      <button type="submit" data-tip="tip.journalAdd">${esc(t('journal.add'))}</button>
    </form>
    <button type="button" class="today-cards-open" data-cards-act="open" data-tip="tip.attentionOpen">${esc(t('cards.open'))}</button>
  </section>`;
}
function renderCardsView() {
  const host = $('cards-view');
  if (!host || !state) return;
  host.innerHTML = lifeTabsHtml() + (lifePane === 'back' ? lookBackHtml() : cardsViewHtml());
}
function stepCardsView(delta) {
  const queue = cardsViewQueue();
  if (!queue.length) return;
  const i = queue.findIndex((c) => c.id === cardsViewId);
  cardsViewId = queue[(i + delta + queue.length) % queue.length].id;
  cardsViewSide = 'front';
  renderCardsView();
}
/* Folded during the day, open from 17:00. A choice made by hand holds
   until the day turns to evening (or back). */
const EVENING_HOUR = 17;
let eveningChoice = null;
const isEvening = (now = new Date()) => now.getHours() >= EVENING_HOUR;
function eveningIsOpen(now = new Date()) {
  return eveningChoice?.evening === isEvening(now) ? eveningChoice.open : isEvening(now);
}
/* A short list with an end: Games with todos today, then ready Games up
   to six. A row rated here keeps its place, so the score can be seen and
   corrected; resting Games that were never listed stay out. */
const EVENING_GAMES = 6;
let eveningOrder = { key: '', ids: [] };
function eveningGames(mappedIds) {
  const memo = new Map();
  const infos = liveCards().filter(isGameCard)
    .map((c) => attentionInfo(c, new Date(), memo)).sort(compareAttention);
  const key = todayKey();
  if (eveningOrder.key !== key) eveningOrder = { key, ids: [] };
  const id = (info) => info.card.id;
  const must = infos.filter((i) => mappedIds.has(id(i)) ||
    (eveningOrder.ids.includes(id(i)) && selfRatingRecord(id(i))));
  const rest = infos.filter((i) => !must.includes(i) && !i.cooling);
  const place = (i) => {
    const at = eveningOrder.ids.indexOf(id(i));
    return at < 0 ? Infinity : at;
  };
  const byPlace = (a, b) => (place(a) === place(b) ? 0 : place(a) - place(b));
  const fill = [...rest].sort(byPlace).slice(0, Math.max(0, EVENING_GAMES - must.length));
  const list = [...must.filter((i) => mappedIds.has(id(i))), ...fill,
    ...must.filter((i) => !mappedIds.has(id(i)))].sort(byPlace);
  eveningOrder.ids = list.map(id);
  return list.map((i) => i.card);
}
function nauEveningStripHtml(journal) {
  const mappedGameIds = new Set();
  for (const b of journal.blocks) {
    if (!b.rpg?.cardId) continue;
    if (b.rpg.kind === 'game') mappedGameIds.add(b.rpg.cardId);
    else if (b.rpg.kind === 'purpose')
      gamesForPurpose(b.rpg.cardId).forEach((g) => mappedGameIds.add(g.id));
    else if (b.rpg.kind === 'role')
      purposesForRole(b.rpg.cardId).forEach((p) =>
        gamesForPurpose(p.id).forEach((g) => mappedGameIds.add(g.id)));
  }
  const games = eveningGames(mappedGameIds);
  const move = moveHtml(todayKey());
  if (!games.length && !move) return '';
  const rated = games.filter((g) => selfRatingRecord(g.id)).length;
  return `<details class="panel nau-evening"${eveningIsOpen() ? ' open' : ''}>
    <summary data-tip="tip.nauEvening"><h3>${esc(t('nau.evening'))}</h3>
      ${games.length ? `<span class="muted small">${rated}/${games.length}</span>` : ''}</summary>
    ${move}
    ${games.length ? `<p class="muted small">${esc(t('nau.eveningHelp'))}</p>` : ''}
    ${games.map((g) => {
      const record = selfRatingRecord(g.id);
      const doneToday = journal.blocks.filter((b) => b.rpg?.cardId &&
        (b.rpg.cardId === g.id ||
          (b.rpg.kind === 'purpose' &&
            (g.links.purposeIds || []).includes(b.rpg.cardId)) ||
          (b.rpg.kind === 'role' && purposesForGame(g)
            .some((p) => (p.links.roleIds || []).includes(b.rpg.cardId)))) &&
        parseNauBlock(b).done).length;
      return `<div class="nau-evening-row">
        <span class="nau-evening-title">${esc(displayText(g).fields.title)}
          ${doneToday ? `<span class="badge">✓ ${doneToday}</span>` : ''}</span>
        <span class="nau-rate-row" data-tip="tip.selfRating" role="group"
          aria-label="${esc(t('self.ratingLabel'))} ${esc(displayText(g).fields.title)}">
          ${Array.from({ length: 10 }, (_, v) =>
            `<button type="button" class="nau-rate${record?.rating === v ? ' selected' : ''}"
              data-nau-rate="${esc(g.id)}" data-rating="${v}">${v}</button>`).join('')}
        </span></div>`;
    }).join('')}
  </details>`;
}
function nauShiftDate(key, delta) {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}
/* ---------- Nautilus iframe bridge ---------- */
function nauCardPayload(card) {
  return { id: card.id, kind: categoryKind(card),
    title: displayText(card).fields.title, archived: !!card.archived };
}
function nauCardsIndex() {
  return (state?.cards || [])
    .filter((c) => ['role', 'purpose', 'game'].includes(categoryKind(c)))
    .map(nauCardPayload);
}
function postToNautilus(message) {
  const target = $('nautilus-frame')?.contentWindow;
  if (target) target.postMessage(message, window.location?.origin || '*');
}
/* Theme + language are one preference across the shell and the
   embedded Nautilus: parent Settings and the Nautilus drawer both
   write through this bridge, so the two never drift apart. */
function nauPreferences() {
  const theme = localStorage.getItem(LS_THEME) || 'system';
  const language = localStorage.getItem(LS_LANG) || 'system';
  return {
    theme: ['system', 'light', 'dark'].includes(theme) ? theme : 'system',
    language: ['system', ...SUPPORTED].includes(language) ? language : 'system',
  };
}
function sendPreferencesToNautilus(force = false) {
  const prefs = nauPreferences();
  const sig = JSON.stringify(prefs);
  if (!force && sig === nauPrefsSig) return;
  if (!$('nautilus-frame')?.contentWindow) return; // sent on frame ready
  nauPrefsSig = sig;
  postToNautilus({ type: 'rpg-nautilus-preferences', ...prefs });
}
async function applyNautilusPreferences(data) {
  const theme = ['system', 'light', 'dark'].includes(data.theme)
    ? data.theme : null;
  const language = ['system', ...SUPPORTED].includes(data.language)
    ? data.language : null;
  if (!theme || !language) return;
  const before = nauPreferences();
  if (before.theme === theme && before.language === language) return;
  nauPrefsSig = JSON.stringify({ theme, language }); // no echo back
  localStorage.setItem(LS_THEME, theme);
  localStorage.setItem(LS_LANG, language);
  applyTheme();
  if (before.language !== language) {
    await applyLanguage();
    renderToday(); renderDeck(); renderRoles(); renderAttention();
    renderPrintSummary(); renderStorageInfo();
  }
}
function sendCardsToNautilus(force = false) {
  if (!state) return;
  const cards = nauCardsIndex();
  const sig = JSON.stringify(cards);
  if (!force && sig === nauCardsSig) return;
  if (!$('nautilus-frame')?.contentWindow) return; // sent on frame load
  nauCardsSig = sig;
  postToNautilus({ type: 'rpg-nautilus-cards', cards });
}
function readNautilusStorage() {
  try {
    const raw = localStorage.getItem(NAU_LS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}
function refreshNautilusMirrorFromStorage() {
  const stored = readNautilusStorage();
  if (stored?.journals && Object.keys(stored.journals).length)
    state.nautilus = normalizeNautilus(stored);
}
function syncNautilusStorageFromState() {
  try {
    localStorage.setItem(NAU_LS_KEY, JSON.stringify(state.nautilus));
    nauFrameSeeded = true;
  } catch { /* storage unavailable: mirror still in RPG backup */ }
}
/* First load: existing standalone Nautilus data (same origin) wins and
   mirrors into RPG; only an empty store is seeded from state.nautilus
   (e.g. a restored RPG backup on a fresh browser). Runs before the
   iframe src is set so Nautilus reads the seeded store. */
function seedNautilusStorage() {
  if (nauFrameSeeded || !state) return;
  nauFrameSeeded = true;
  const stored = readNautilusStorage();
  if (stored) { // parent theme/language win inside the embed
    stored.settings = { ...(stored.settings || {}), ...nauPreferences() };
    try { localStorage.setItem(NAU_LS_KEY, JSON.stringify(stored)); } catch {}
  }
  const storedDays = stored?.journals ? Object.keys(stored.journals).length : 0;
  const mirrorDays = Object.keys(state.nautilus?.journals || {}).length;
  if (storedDays) {
    state.nautilus = normalizeNautilus(stored);
    save();
  } else if (mirrorDays) {
    syncNautilusStorageFromState();
  } else if (stored) {
    state.nautilus = normalizeNautilus(stored);
  }
}
function renderNautilusFrame() {
  const frame = $('nautilus-frame');
  if (!frame || !state) return;
  seedNautilusStorage();
  frame.title = t('nau.frameTitle');
  if (!frame.src) frame.src = 'nautilus/index.html';
  renderNautilusEvening();
}
function reloadNautilusFrame() {
  const frame = $('nautilus-frame');
  if (!frame) return;
  nauCardsSig = '';
  if (frame.src) frame.src = 'nautilus/index.html?r=' + Date.now();
  else renderNautilusFrame();
}
function renderNautilusEvening() {
  const host = $('nautilus-evening');
  if (!host || !state) return;
  const journal = nau().journals[nau().selectedDate] ||
    nau().journals[todayKey()] || { blocks: [] };
  redrawKeepingFocus(host, nauEveningStripHtml(journal));
  host.querySelectorAll('details').forEach((d) =>
    d.addEventListener('toggle', () => {
      eveningChoice = { open: d.open, evening: isEvening() };
    }));
  host.querySelectorAll('[data-nau-rate]').forEach((b) =>
    b.addEventListener('click', async () => {
      const card = cardById(b.dataset.nauRate);
      if (!card) return;
      await selfRateFromAttention(card, Number(b.dataset.rating), { quiet: true });
      renderToday();
    }));
}
function nauBlockIn(dateKey, blockId) {
  return nau().journals[dateKey]?.blocks.find((b) => b.id === blockId) || null;
}
async function handleNauTodoEvent(data) {
  const block = normalizeNauBlock(data.block);
  if (!block?.rpg?.cardId) return;
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(data.selectedDate || '')
    ? data.selectedDate : todayKey();
  const mirror = nauBlockIn(dateKey, block.id);
  const mirrorWasCompleted = mirror?.todoJournal?.completed === true;
  if (mirror) { mirror.rpg = block.rpg; mirror.todoJournal = block.todoJournal; }
  if (data.event === 'uncompleted') {
    if (mirror?.todoJournal) mirror.todoJournal.completed = false;
    await save();
    return;
  }
  if (!['added', 'started', 'completed'].includes(data.event)) return;
  // Nautilus sets the dedupe flag before posting the snapshot, so the
  // event itself is the proof; clear it here and let the journal scan
  // dedupe. A completion after an un-complete (mirror flag was cleared)
  // is new evidence and journals again.
  block.todoJournal = block.todoJournal || {};
  block.todoJournal[data.event] = false;
  const card = cardById(block.rpg.cardId);
  const allowRepeat = data.event === 'completed' && !!mirror &&
    !mirrorWasCompleted && (card?.journal || []).some((e) =>
      e.kind === 'todo' && e.todoEvent === 'completed' &&
      e.todoLineage === (block.lineageId || block.id));
  const wrote = nauTodoJournal(block, data.event,
    { cardId: block.rpg.cardId, dateKey, allowRepeat });
  if (mirror) mirror.todoJournal = block.todoJournal;
  await save();
  if (wrote) {
    renderDeck(); renderRoles(); renderNautilusEvening();
  }
}
function onNautilusMessage(event) {
  if (event.origin !== window.location?.origin) return;
  const frame = $('nautilus-frame');
  if (frame && event.source !== frame.contentWindow) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || !state) return;
  if (data.type === 'rpg-nautilus-ready') {
    sendCardsToNautilus(true);
    sendPreferencesToNautilus(true);
  } else if (data.type === 'rpg-nautilus-preferences') {
    applyNautilusPreferences(data);
  } else if (data.type === 'rpg-nautilus-open-card') {
    gotoCard(cardById(data.cardId));
  } else if (data.type === 'rpg-nautilus-open-picker') {
    const block = nauBlockIn(data.selectedDate, data.blockId);
    openPicker('todo-map', data.blockId, {
      selectedDate: data.selectedDate,
      currentCardId: block?.rpg?.cardId || '',
      text: data.text || '',
    });
  } else if (data.type === 'rpg-nautilus-state') {
    state.nautilus = normalizeNautilus(data.state);
    clearTimeout(nauMirrorTimer);
    nauMirrorTimer = setTimeout(() => { save(); renderNautilusEvening(); }, 250);
  } else if (data.type === 'rpg-nautilus-hotkey') {
    if (data.action === 'palette') openCommandPalette();
    else if (data.action === 'help') openHotkeyHelp();
    else if (data.action === 'save') hotkeySave();
    else if (data.action?.startsWith('view:')) showView(data.action.slice(5));
  } else if (data.type === 'rpg-nautilus-todo-event') {
    handleNauTodoEvent(data);
  }
}
async function importNautilusBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { toast(t('error.import')); return false; }
  const shared = parseSharedBackup(data);
  const incoming = normalizeNautilus(shared?.nautilus || data?.nautilus || data);
  if (!Object.keys(incoming.journals).length) { toast(t('error.import')); return false; }
  const n = nau();
  let added = 0;
  for (const [key, j] of Object.entries(incoming.journals)) {
    if (!n.journals[key]) { n.journals[key] = j; added += j.blocks.length; continue; }
    const have = new Set(n.journals[key].blocks.map((b) => b.lineageId || b.id));
    const haveSig = new Set(n.journals[key].blocks
      .map((b) => nauSignature(parseNauBlock(b))));
    for (const b of j.blocks) {
      if (have.has(b.lineageId || b.id) ||
          haveSig.has(nauSignature(parseNauBlock(b)))) continue;
      n.journals[key].blocks.push(b); added++;
    }
    if (!n.journals[key].notes && j.notes) n.journals[key].notes = j.notes;
  }
  Object.assign(n.mappingRules, incoming.mappingRules);
  if (shared?.nautilus?.settings || (data?.settings && !data?.cards))
    n.settings = incoming.settings;
  ensureNauJournal(n.selectedDate);
  await save();
  syncNautilusStorageFromState();
  reloadNautilusFrame();
  renderNautilusEvening();
  toast(t('nau.imported', { count: added }));
  return true;
}
/* ---------- daily check-in + Looking Back ----------
   Morning: how am I, what am I grateful for, one thing to move and
   today's tiny step (a normal todo marked with a star). Evening: did it
   move? My Life -> Looking Back lists it all by day. Everything is
   optional; a day without answers is simply blank, never a failure.
   state.daily[dateKey] holds the answers, state.things[] what is being
   moved from day to day, state.focus the thing being moved now. */
const MOODS = ['awesome', 'ok', 'tired', 'stressed', 'bothered', 'worried'];
const MAX_MIND = 4000; // room to write freely
const MOVES = ['none', 'little', 'lot', 'done'];
const MAX_GRATEFUL = 3;
const STEP_STAR = '★';
const BACK_RANGES = [3, 14, 30, 0]; // 0 = everything
const BACK_LISTS = ['grateful', 'progress', 'feelings'];
const isDateKey = (key) => /^\d{4}-\d{2}-\d{2}$/.test(key || '');
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const blankDay = () => ({ mood: [], mind: '', grateful: [], thingId: '', step: '',
  todoId: '', moved: '', movedNote: '', done: false });
function normalizeDaily(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, d] of Object.entries(raw)) {
    if (!isDateKey(key) || !d || typeof d !== 'object') continue;
    out[key] = {
      mood: MOODS.filter((m) => Array.isArray(d.mood) && d.mood.includes(m)),
      mind: String(d.mind || '').slice(0, MAX_MIND),
      grateful: (Array.isArray(d.grateful) ? d.grateful : [])
        .map((g) => oneLine(g, 200)).filter(Boolean).slice(0, MAX_GRATEFUL),
      thingId: String(d.thingId || '').slice(0, 120),
      step: String(d.step || '').slice(0, 200),
      todoId: String(d.todoId || '').slice(0, 120),
      moved: MOVES.includes(d.moved) ? d.moved : '',
      movedNote: String(d.movedNote || '').slice(0, 300),
      done: d.done === true,
    };
  }
  return out;
}
function normalizeThings(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).map((x) => (x && typeof x === 'object' ? {
    id: String(x.id || '').slice(0, 120), title: oneLine(x.title, 120),
    cardId: String(x.cardId || '').slice(0, 120),
    createdAt: isDateKey(x.createdAt) ? x.createdAt : '',
    doneAt: isDateKey(x.doneAt) ? x.doneAt : '',
  } : null)).filter((x) => x && x.id && x.title && !seen.has(x.id) && seen.add(x.id));
}
const normalizeFocus = (id, things) => (things.some((x) => x.id === id && !x.doneAt) ? id : '');
/* Merge a backup: what is here stays, only gaps are filled. */
function mergeDaily(data, mapCard = (id) => id) {
  for (const thing of normalizeThings(data.things)) {
    if (state.things.some((x) => x.id === thing.id)) continue;
    state.things.push({ ...thing, cardId: thing.cardId ? mapCard(thing.cardId) : '' });
  }
  for (const [key, inc] of Object.entries(normalizeDaily(data.daily))) {
    const cur = state.daily[key];
    if (!cur) { state.daily[key] = inc; continue; }
    if (!cur.mood.length) cur.mood = inc.mood;
    if (!cur.mind) cur.mind = inc.mind;
    if (!cur.grateful.length) cur.grateful = inc.grateful;
    if (!cur.thingId && !cur.step)
      for (const f of ['thingId', 'step', 'todoId', 'moved', 'movedNote']) cur[f] = inc[f];
  }
  if (!state.focus) state.focus = normalizeFocus(data.focus, state.things);
}
const readDay = (key) => state.daily[key] || blankDay();
const writeDay = (key) => (state.daily[key] = state.daily[key] || blankDay());
const thingById = (id) => (id ? state.things.find((x) => x.id === id) || null : null);
const focusThing = () => thingById(state.focus);
/* The thing of a day; today falls back to what is being moved now. */
const dayThing = (key) => thingById(readDay(key).thingId) ||
  (key === todayKey() ? focusThing() : null);
const dayHasContent = (d) => !!(d.mood.length || d.mind || d.grateful.length ||
  d.thingId || d.step.trim() || d.moved);
function stepBlock(key) {
  const { todoId } = readDay(key);
  return todoId ? nau().journals[key]?.blocks
    .find((b) => (b.lineageId || b.id) === todoId) || null : null;
}
const blockIsDone = (b) => !!b && parseNauBlock(b).done && !/^\s*CANCELL?ED\b/i.test(b.text);
/* The answer given, or "a little" when the starred todo was ticked. */
function dayMoved(key) {
  const d = readDay(key);
  return d.moved || (blockIsDone(stepBlock(key)) ? 'little' : '');
}
const didMove = (key) => ['little', 'lot', 'done'].includes(dayMoved(key));
function dayLabel(key) {
  const today = todayKey();
  if (key === today) return t('attention.updatedToday');
  if (key === addDaysKey(today, -1)) return t('attention.updatedYesterday');
  try {
    return new Intl.DateTimeFormat(localeCode, { weekday: 'short', month: 'short',
      day: 'numeric' }).format(new Date(key + 'T12:00:00'));
  } catch { return key; }
}
const moodText = (d) => d.mood.map((m) => t('daily.mood.' + m)).join(' · ');

/* Today's tiny step is one starred todo at the top of the planner. An
   unfinished one carried over from the last step is reworded, so stars
   never pile up. */
function lastDayBefore(key, test) {
  return Object.keys(state.daily).filter((k) => k < key && test(k)).sort().pop() || '';
}
function carriedStep() {
  const from = lastDayBefore(todayKey(), (k) => !!state.daily[k].todoId);
  if (!from) return null;
  const { todoId } = state.daily[from];
  const block = (nau().journals[todayKey()]?.blocks || [])
    .find((b) => (b.lineageId || b.id) === todoId);
  return block && !parseNauBlock(block).done ? { block, todoId, day: state.daily[from] } : null;
}
function syncStepTodo({ unlink = false, typing = false } = {}) {
  const key = todayKey(), day = readDay(key), text = oneLine(day.step, 200);
  if (!text) return false;
  if (!nauFrameSeeded) seedNautilusStorage();
  const journal = ensureNauJournal(key);
  nau().selectedDate = key;
  const wanted = normalizeNauBlock({ id: uid(), text: STEP_STAR + ' ' + text, indent: 0 });
  wanted.lineageId = wanted.id;
  const same = (b) => nauSignature(parseNauBlock(b)) === nauSignature(parseNauBlock(wanted));
  let block = stepBlock(key);
  if (block && parseNauBlock(block).done && !same(block)) {
    if (!day.moved && blockIsDone(block)) day.moved = 'little'; // keep what was done
    block = null;
  }
  block = block || carriedStep()?.block || null;
  const fresh = !block;
  if (fresh) { block = wanted; journal.blocks.unshift(block); }
  else if (!same(block)) block.text = wanted.text;
  day.todoId = block.lineageId || block.id;
  const card = cardById(dayThing(key)?.cardId);
  if (card && !card.archived) {
    // Linking writes to the card's journal: only once the text is finished.
    if (!typing && block.rpg?.cardId !== card.id) nauMapBlock(block, card);
  } else if (unlink && block.rpg) nauUnmapBlock(block);
  syncNautilusStorageFromState();
  postToNautilus({ type: 'rpg-nautilus-add-block', dateKey: key, block,
    first: true, update: true });
  return true;
}
/* Same title = same thing. A title nobody used before today is a typo
   being fixed, so it is renamed; otherwise a new thing begins. */
function setDailyThing(title) {
  const key = todayKey(), day = writeDay(key), clean = oneLine(title, 120);
  const current = dayThing(key);
  if (!clean) { day.thingId = ''; state.focus = ''; return; }
  const usedBefore = (id) => Object.entries(state.daily)
    .some(([k, d]) => k !== key && d.thingId === id);
  let thing = state.things.find((x) => !x.doneAt && startKey(x.title) === startKey(clean));
  if (!thing && current && !current.doneAt && !usedBefore(current.id)) thing = current;
  if (!thing) {
    thing = { id: uid(), title: clean, cardId: '', createdAt: key, doneAt: '' };
    state.things.push(thing);
  }
  thing.title = clean;
  day.thingId = thing.id; state.focus = thing.id;
}
function setMoved(key, value) {
  const day = writeDay(key), thing = dayThing(key);
  if (thing) day.thingId = thing.id;
  day.moved = day.moved === value ? '' : value;
  if (!thing) return;
  if (day.moved === 'done') {
    thing.doneAt = key;
    if (state.focus === thing.id) state.focus = '';
  } else if (thing.doneAt === key) {
    thing.doneAt = '';
    if (!state.focus) state.focus = thing.id;
  }
}

/* ----- Today: the card above the planner ----- */
let dailyFold = null;          // {key, folded} for the day on screen
let dailyChanging = false;     // choosing another thing
let dailyAsked = '';           // an earlier day being answered now
/* Open on a new day. Folded once put away by hand, or when the page is
   opened again and all three parts have something in them. */
function dailyIsOpen(key = todayKey()) {
  if (dailyFold?.key !== key) {
    const d = readDay(key);
    dailyFold = { key, folded: d.done || !!((d.mood.length || d.mind.trim()) &&
      d.grateful.length && (d.thingId || d.step.trim())) };
  }
  return !dailyFold.folded;
}
const savedHtml = '<span class="daily-saved muted small" data-daily-saved aria-live="polite"></span>';
function moveHtml(key) {
  const d = readDay(key), thing = dayThing(key), moved = dayMoved(key);
  const title = thing?.title || oneLine(d.step, 200);
  if (!title) return '';
  return `<div class="daily-move" data-move-key="${key}">
    <p class="daily-thing"><strong>${STEP_STAR} ${esc(title)}</strong>
      ${thing && d.step.trim() ? `<span class="muted">${esc(d.step)}</span>` : ''}</p>
    <p class="daily-ask" data-tip="tip.dailyMove">${esc(t('daily.didMove'))}</p>
    <div class="daily-chips" role="group" aria-label="${esc(t('daily.didMove'))} ${esc(title)}">
      ${MOVES.map((m) => `<button type="button" class="daily-chip" data-daily-move="${m}"
        aria-pressed="${moved === m}">${esc(t('daily.moved.' + m))}</button>`).join('')}</div>
    ${['', 'none'].includes(moved) ? '' : `<input data-daily-field="movedNote" maxlength="300"
      autocomplete="off" value="${esc(d.movedNote)}" placeholder="${esc(t('daily.whatMoved'))}"
      aria-label="${esc(t('daily.whatMoved'))}">`}
    ${savedHtml}
  </div>`;
}
/* The last day with answers, up to a week back (weekends, holidays). */
function dailyBeforeHtml(today) {
  const key = lastDayBefore(today, (k) => k >= addDaysKey(today, -7) && dayHasContent(state.daily[k]));
  if (!key) return '';
  const d = readDay(key);
  const hasThing = !!(thingById(d.thingId) || d.step.trim());
  const ask = hasThing && (!dayMoved(key) || dailyAsked === key);
  const moved = hasThing && !ask && didMove(key)
    ? `<p>${STEP_STAR} ${esc(moveLine(key))}</p>` : '';
  const thanks = d.grateful.length
    ? `<p>${esc(t('daily.grateful'))}: ${esc(d.grateful.join(' · '))}</p>` : '';
  if (!ask && !moved && !thanks) return '';
  return `<div class="daily-before"><p class="muted small">${esc(dayLabel(key))}</p>
    ${ask ? moveHtml(key) : moved}${thanks}</div>`;
}
/* What moved, in the user's words. */
function moveLine(key) {
  const d = readDay(key), thing = thingById(d.thingId);
  const what = oneLine(d.movedNote, 300) || oneLine(d.step, 200);
  return [thing?.title, what].filter(Boolean).join(': ');
}
function dailyLine(key) {
  const d = readDay(key), thing = dayThing(key), step = oneLine(d.step, 200);
  return [moodText(d) || oneLine(d.mind, 60), d.grateful.join(', '),
    thing || step ? STEP_STAR + ' ' + [thing?.title, step].filter(Boolean).join(': ') : '',
  ].filter(Boolean).join(' · ');
}
function dailyHtml() {
  const key = todayKey(), d = readDay(key), thing = dayThing(key), open = dailyIsOpen(key);
  const step = d.step || (d.todoId ? '' : carriedStep()?.day.step || '');
  const games = liveCards().filter(isGameCard);
  const others = state.things.filter((x) => !x.doneAt && x !== thing).slice(-5).reverse();
  const choosing = dailyChanging || !thing;
  return `<details class="panel daily" data-daily="${key}"${open ? ' open' : ''}>
    <summary data-tip="tip.daily"><h3>${esc(t('daily.title'))}</h3>
      <span class="muted daily-line">${esc(dailyLine(key))}</span></summary>
    ${dailyBeforeHtml(key)}
    <div class="daily-grid">
      <section class="daily-part"><h4 data-tip="tip.dailyMood">${esc(t('daily.howNow'))}</h4>
        <textarea data-daily-field="mind" rows="4" maxlength="${MAX_MIND}"
          placeholder="${esc(t('daily.mind'))}" aria-label="${esc(t('daily.howNow'))}">${esc(d.mind)}</textarea>
        <div class="daily-chips" role="group" aria-label="${esc(t('daily.howNow'))}">
          ${MOODS.map((m) => `<button type="button" class="daily-chip" data-daily-mood="${m}"
            aria-pressed="${d.mood.includes(m)}">${esc(t('daily.mood.' + m))}</button>`).join('')}</div>
        ${savedHtml}
      </section>
      <section class="daily-part daily-grateful"><h4 data-tip="tip.dailyGrateful">${esc(t('daily.grateful'))}</h4>
        ${Array.from({ length: MAX_GRATEFUL }, (_, i) => `<input data-daily-field="grateful" maxlength="200"
          autocomplete="off" value="${esc(d.grateful[i] || '')}"
          placeholder="${esc(t(i ? 'daily.gratefulMore' : 'daily.gratefulHint'))}"
          aria-label="${esc(t('daily.grateful'))} ${i + 1}">`).join('')}
        ${savedHtml}
      </section>
      <section class="daily-part"><h4 data-tip="tip.dailyStep">${esc(t('daily.oneThing'))}</h4>
        ${choosing ? `<input data-daily-field="thing" maxlength="120" autocomplete="off"
            value="${esc(thing?.title || '')}" placeholder="${esc(t('daily.thingHint'))}"
            aria-label="${esc(t('daily.oneThing'))}">
          ${others.length ? `<div class="daily-chips">${others.map((x) => `<button type="button"
            class="daily-chip" data-daily-thing="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div>` : ''}`
          : `<p class="daily-thing"><strong>${STEP_STAR} ${esc(thing.title)}</strong>
            <button type="button" class="daily-link" data-daily-act="change">${esc(t('daily.change'))}</button></p>`}
        <label><span>${esc(t('daily.step'))}</span>
          <input data-daily-field="step" maxlength="200" autocomplete="off" value="${esc(step)}"
            placeholder="${esc(t('daily.stepHint'))}"></label>
        <p class="muted small">${esc(t('daily.stepNote'))}</p>
        ${games.length ? `<label><span>${esc(t('daily.game'))}</span>
          <select data-daily-field="game"><option value="">${esc(t('daily.noGame'))}</option>
            ${games.map((g) => `<option value="${esc(g.id)}"${thing?.cardId === g.id ? ' selected' : ''}>${esc(displayText(g).fields.title)}</option>`).join('')}
          </select></label>` : ''}
        ${savedHtml}
      </section>
    </div>
    <div class="daily-end"><span class="muted small">${esc(t('daily.skipNote'))}</span>
      <button type="button" class="daily-link" data-daily-act="fold">${esc(t('daily.fold'))}</button></div>
  </details>`;
}
/* Redraw without taking the caret away from someone who is typing. */
function redrawKeepingFocus(host, html) {
  const el = document.activeElement;
  const all = () => [...host.querySelectorAll('[data-daily-field]')];
  const at = host.contains?.(el) ? all().indexOf(el) : -1;
  const caret = at >= 0 ? [el.selectionStart, el.selectionEnd] : null;
  host.innerHTML = html;
  const next = at >= 0 ? all()[at] : null;
  if (!next) return;
  next.focus({ preventScroll: true });
  try { next.setSelectionRange(caret[0], caret[1]); } catch { /* select */ }
}
function renderDaily() {
  const host = $('daily-checkin');
  if (!host || !state) return;
  redrawKeepingFocus(host, dailyHtml());
}
/* Store what is on the page. A new thing or step also reaches the
   planner; moods and moves are stored when tapped. */
function readDailyFields({ typing = false } = {}) {
  const card = $('daily-checkin')?.querySelector?.('[data-daily]');
  if (!card || card.dataset.daily !== todayKey()) return;
  const field = (n) => card.querySelector(`[data-daily-field="${n}"]`);
  const key = todayKey(), thingInput = field('thing');
  const text = oneLine(field('step')?.value, 200);
  if (thingInput && !(typing && !thingInput.value.trim()) &&
      startKey(thingInput.value) !== startKey(dayThing(key)?.title))
    setDailyThing(thingInput.value);
  const thing = dayThing(key), gameId = field('game')?.value || '';
  const linkChanged = !!thing && thing.cardId !== gameId;
  if (linkChanged) thing.cardId = gameId;
  if (!text && !state.daily[key]) return;
  const day = writeDay(key);
  day.step = text;
  if (text && thing) day.thingId = thing.id;
  const block = stepBlock(key);
  const sameStep = (b) => nauSignature(parseNauBlock(b)) ===
    nauSignature(parseNauBlock({ text: STEP_STAR + ' ' + text }));
  const inPlanner = block && sameStep(block);
  // Its todo was moved to a later day: other words are a new step.
  const movedOn = !block && !!day.todoId && Object.keys(nau().journals)
    .filter((k) => k > key).flatMap((k) => nau().journals[k].blocks)
    .find((b) => (b.lineageId || b.id) === day.todoId);
  const unlinked = !typing && !!block && !!gameId && block.rpg?.cardId !== gameId;
  if (text && (!day.todoId || linkChanged || unlinked || (block && !inPlanner) ||
      (movedOn && !sameStep(movedOn))))
    syncStepTodo({ unlink: linkChanged && !gameId, typing });
}
/* Every part saves by itself, a moment after the last key, and says so. */
let dailyComposing = false;    // Chinese/Japanese/Korean input in progress
const dailyTimers = new Map();
function autosaveDaily(el, delay = 700) {
  const part = el.closest('.daily-part,[data-move-key]');
  if (!part) return;
  const status = part.querySelector('[data-daily-saved]');
  if (status && delay) status.textContent = '';
  clearTimeout(dailyTimers.get(part));
  dailyTimers.set(part, setTimeout(async () => {
    if (dailyComposing) { autosaveDaily(el); return; }
    dailyTimers.delete(part);
    if (part.isConnected && ['thing', 'step'].includes(el.dataset.dailyField) &&
        document.activeElement === el) readDailyFields({ typing: true });
    const ok = await save();
    if (status) status.textContent = ok ? '✓ ' + t('daily.saved') : t('edit.saveFailed');
  }, delay));
}
function onDailyInput(e) {
  const el = e.target, name = el?.dataset?.dailyField;
  if (!name) return;
  autosaveDaily(el);
  if (name === 'thing' || name === 'game') return;
  const key = el.closest('[data-move-key]')?.dataset.moveKey ||
    el.closest('[data-daily]')?.dataset.daily;
  if (!isDateKey(key)) return;
  const day = writeDay(key);
  if (name === 'grateful') day.grateful = [...el.closest('.daily-grateful')
    .querySelectorAll('[data-daily-field]')].map((x) => oneLine(x.value, 200)).filter(Boolean);
  else day[name] = el.value;
  writeMirrorSync(); // survives closing the tab right after typing
}
function onDailyChange(e) {
  const el = e.target;
  if (!el?.dataset?.dailyField) return;
  if (['thing', 'step', 'game'].includes(el.dataset.dailyField)) readDailyFields();
  if (el.dataset.dailyField === 'thing' && el.value.trim()) dailyChanging = false;
  autosaveDaily(el, 0);
}
async function onDailyClick(e) {
  const btn = e.target.closest?.('[data-daily-mood],[data-daily-move],[data-daily-thing],[data-daily-act]');
  if (!btn) return;
  const { dailyMood, dailyMove, dailyThing, dailyAct } = btn.dataset;
  if (dailyMood) {
    const card = btn.closest('[data-daily]'), day = writeDay(card.dataset.daily);
    day.mood = MOODS.filter((m) => (m === dailyMood) !== day.mood.includes(m));
    btn.setAttribute('aria-pressed', String(day.mood.includes(dailyMood)));
    autosaveDaily(btn, 0);
    return;
  } else if (dailyMove) {
    const key = btn.closest('[data-move-key]').dataset.moveKey;
    if (key !== todayKey()) dailyAsked = key;
    setMoved(key, dailyMove);
    renderDaily(); renderNautilusEvening();
    document.querySelector(`[data-move-key="${key}"] [data-daily-move="${dailyMove}"]`)
      ?.focus({ preventScroll: true });
  } else if (dailyThing) {
    dailyChanging = false;
    setDailyThing(thingById(dailyThing)?.title || '');
    renderDaily(); renderNautilusEvening();
  } else if (dailyAct === 'change') {
    dailyChanging = true;
    renderDaily();
    const input = $('daily-checkin').querySelector('[data-daily-field="thing"]');
    input?.focus(); input?.select?.();
    return;
  } else if (dailyAct === 'fold') {
    const card = btn.closest('[data-daily]');
    card.open = false; // the toggle handler remembers it
    card.querySelector('summary')?.focus({ preventScroll: true });
    $('view-today').scrollTop = 0; window.scrollTo?.(0, 0);
    return;
  }
  await save();
}
function onDailyKey(e) {
  const el = e.target;
  if (e.key !== 'Enter' || e.isComposing || el?.tagName !== 'INPUT' ||
      !el.dataset.dailyField) return;
  e.preventDefault();
  const fields = [...el.closest('[data-move-key],[data-daily]')
    .querySelectorAll('input[data-daily-field]')].filter((x) => x.offsetParent !== null);
  const next = fields[fields.indexOf(el) + 1];
  if (next) next.focus(); else el.blur();
}
function wireDaily() {
  document.addEventListener('click', onDailyClick);
  document.addEventListener('input', onDailyInput);
  document.addEventListener('change', onDailyChange);
  document.addEventListener('keydown', onDailyKey);
  document.addEventListener('compositionstart', () => { dailyComposing = true; });
  document.addEventListener('compositionend', () => { dailyComposing = false; });
  document.addEventListener('toggle', (e) => {
    const card = e.target;
    if (!card?.matches?.('[data-daily]') || card.open === dailyIsOpen(card.dataset.daily)) return;
    const key = card.dataset.daily;
    if (!card.open) card.querySelector('.daily-line').textContent = dailyLine(key);
    dailyFold = { key, folded: !card.open };
    writeDay(key).done = !card.open;
    save();
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (!state?.onboarded) return;
    if (document.hidden) {
      // Only what was typed; a suggestion nobody touched is not an answer.
      const typed = [...($('daily-checkin')?.querySelectorAll(
        '[data-daily-field="thing"],[data-daily-field="step"]') || [])]
        .some((el) => el.value !== el.defaultValue);
      if (typed) { readDailyFields(); writeMirrorSync(); }
      return;
    }
    // Left open overnight: a new day gets a new card.
    const shown = $('daily-checkin')?.querySelector('[data-daily]')?.dataset.daily;
    if (shown && shown !== todayKey()) renderToday();
  });
}

/* ----- My Life: Looking Back ----- */
let lifePane = 'cards';
let backList = 'grateful';
let backRange = 14;
const segHtml = (attr, items, current, label) => `<div class="seg" role="group" aria-label="${esc(label)}">
  ${items.map(([value, text]) => `<button type="button" ${attr}="${value}"
    aria-pressed="${value === current}">${esc(text)}</button>`).join('')}</div>`;
const lifeTabsHtml = () => segHtml('data-life-pane',
  [['cards', t('life.cards')], ['back', t('life.back')]], lifePane, t('cards.title'));
/* Days of the chosen period, newest first. */
function backDays(range = backRange, end = todayKey()) {
  const first = Object.keys(state.daily).concat(Object.keys(nau().journals)).sort()[0] || end;
  const start = range ? addDaysKey(end, 1 - range) : first;
  const days = [];
  for (let k = end; k >= start && days.length < 3660; k = addDaysKey(k, -1)) days.push(k);
  return days;
}
function backDayHtml(key, body, mood = true) {
  const feeling = mood ? moodText(readDay(key)) : '';
  return `<li class="back-day"><p class="back-when">${esc(dayLabel(key))}${feeling
    ? `<span class="muted small">${esc(feeling)}</span>` : ''}</p><div>${body}</div></li>`;
}
const backEmpty = (key) => `<p class="muted">${esc(t(key))}</p>`;
function backGratefulHtml(days) {
  const rows = days.filter((k) => readDay(k).grateful.length);
  if (!rows.length) return backEmpty('back.emptyGrateful');
  const n = rows.reduce((sum, k) => sum + readDay(k).grateful.length, 0);
  return `<p class="back-sum">${esc(t('back.gratefulCount', { n }))}</p>
    <ul class="back-days">${rows.map((k) => backDayHtml(k,
      readDay(k).grateful.map((g) => `<p>${esc(g)}</p>`).join(''))).join('')}</ul>`;
}
function backFeelingsHtml(days) {
  const rows = days.filter((k) => readDay(k).mood.length || readDay(k).mind.trim());
  if (!rows.length) return backEmpty('back.emptyFeelings');
  return `<ul class="back-days">${rows.map((k) => backDayHtml(k,
    `${readDay(k).mood.length ? `<p>${esc(moodText(readDay(k)))}</p>` : ''}
     ${readDay(k).mind.trim() ? `<p class="back-text">${esc(readDay(k).mind.trim())}</p>` : ''}`, false)).join('')}</ul>`;
}
/* Counted from the first check-in, so new users are not shown a gap. */
function backMomentum(range = backRange, today = todayKey()) {
  const first = Object.keys(state.daily).filter((k) => dayHasContent(state.daily[k])).sort()[0];
  if (!first) return null;
  const inUse = (days) => days.filter((k) => k >= first);
  const days = inUse(backDays(range, today));
  const before = range ? inUse(backDays(range, addDaysKey(today, -range))) : [];
  return { days, moved: days.filter(didMove).length,
    before: range && before.length === range ? before.filter(didMove).length : null };
}
function backProgressHtml(days) {
  const m = backMomentum();
  const moved = days.filter(didMove);
  const groups = new Map();
  for (const k of moved) {
    const id = thingById(readDay(k).thingId)?.id || '';
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(k);
  }
  const done = days.map((k) => [k, (nau().journals[k]?.blocks || []).filter((b) =>
    blockIsDone(b) && (b.lineageId || b.id) !== readDay(k).todoId &&
    parseNauBlock(b).description)]).filter(([, list]) => list.length);
  const doneCount = done.reduce((sum, [, list]) => sum + list.length, 0);
  const dots = m ? m.days.slice(0, 30).reverse() : [];
  const dotState = (k) => dayMoved(k) || 'blank';
  return `${m ? `<div class="back-sum"><p>${esc(t('back.movedDays', { n: m.moved, d: m.days.length }))}
      ${m.before == null ? '' : `<span class="muted small">${esc(t('back.before', { n: m.before, d: backRange }))}</span>`}</p>
      <div class="back-dots">${dots.map((k) => {
        const label = `${dayLabel(k)}${dayMoved(k) ? ': ' + t('daily.moved.' + dayMoved(k)) : ''}`;
        return `<span class="back-dot is-${dotState(k)}" role="img" title="${esc(label)}" aria-label="${esc(label)}"></span>`;
      }).join('')}</div>
      <p class="back-key muted small">${['little', 'lot', 'done'].map((x) =>
        `<span><span class="back-dot is-${x}" aria-hidden="true"></span>${esc(t('daily.moved.' + x))}</span>`).join('')}</p></div>` : ''}
    ${moved.length ? [...groups].map(([id, keys]) => {
      const thing = thingById(id), game = cardById(thing?.cardId);
      return `<section class="back-thing"><h4>${STEP_STAR} ${esc(thing?.title || t('back.otherSteps'))}
          <span class="muted small">${esc([t('back.steps', { n: keys.length }),
            thing?.doneAt ? t('daily.moved.done') : '',
            game ? displayText(game).fields.title : ''].filter(Boolean).join(' · '))}</span></h4>
        <ul class="back-days">${keys.map((k) => backDayHtml(k,
          `<p>${esc(oneLine(readDay(k).movedNote, 300) || oneLine(readDay(k).step, 200) ||
            t('daily.moved.' + dayMoved(k)))}</p>`)).join('')}</ul></section>`;
    }).join('') : backEmpty('back.emptyProgress')}
    ${doneCount ? `<details class="back-done"><summary><span>${esc(t('back.alsoDone', { n: doneCount }))}</span></summary>
      <ul class="back-days">${done.map(([k, list]) => backDayHtml(k, list.map((b) =>
        `<p>${esc(parseNauBlock(b).description)}</p>`).join(''), false)).join('')}</ul></details>` : ''}`;
}
function lookBackHtml() {
  const days = backDays();
  const body = { grateful: backGratefulHtml, progress: backProgressHtml,
    feelings: backFeelingsHtml }[backList](days);
  return `<section class="panel look-back" aria-label="${esc(t('life.back'))}">
    <h3 data-tip="tip.lookBack">${esc(t('life.back'))}</h3>
    ${segHtml('data-back-list', BACK_LISTS.map((x) => [x, t('back.' + x)]), backList, t('life.back'))}
    ${segHtml('data-back-range', BACK_RANGES.map((x) => [x, t('back.range.' + (x || 'all'))]), backRange, t('back.period'))}
    <div class="back-body">${body}</div>
  </section>`;
}
function onLifeClick(e) {
  const btn = e.target.closest?.('[data-life-pane],[data-back-list],[data-back-range]');
  if (!btn) return false;
  const { lifePane: pane, backList: list, backRange: range } = btn.dataset;
  if (pane) lifePane = pane;
  if (list) backList = list;
  if (range !== undefined) backRange = Number(range);
  renderCardsView();
  const attr = pane ? 'data-life-pane' : list ? 'data-back-list' : 'data-back-range';
  $('cards-view').querySelector(`[${attr}][aria-pressed="true"]`)?.focus({ preventScroll: true });
  return true;
}
/* ---------- print ---------- */
const LAYOUTS = { wallet: { perPage: 8, cols: 2 }, notebook: { perPage: 4, cols: 2 }, a6: { perPage: 4, cols: 2 } };
function printCards() {
  return $('print-scope').value === 'game'
    ? liveCards().filter(isGameCard) : liveCards();
}
function renderPrintSummary() {
  if (!state) return;
  const layout = LAYOUTS[$('print-layout').value] || LAYOUTS.wallet;
  const n = printCards().length;
  const sheets = n === 0 ? 0 : Math.ceil(n / layout.perPage);
  $('print-summary').textContent = t('print.summary', { cards: n, sheets });
}
function printCardHtml(card, side) {
  const f = displayText(card).fields;
  const foot = '<p class="foot">RPG Deck</p>';
  if (side === 'front') {
    return `<div class="print-card"><p class="pk"><span>${esc(f.category)}</span>` +
      `</p>` +
      `<h4>${esc(f.title)}</h4>` +
      (isPurposeCard(card) && f.whyMatters
        ? `<p><strong>${esc(t('card.whyMatters'))}</strong><br>${esc(f.whyMatters)}</p>` : '') +
      `<p>${esc(f.front)}</p>${foot}</div>`;
  }
  return `<div class="print-card"><p class="pk"><span>${esc(t('card.back'))}</span>` +
    `<span>${esc(f.title)}</span></p><p>${esc(f.back)}</p>` +
    (f.obstacle ? `<p><strong>${esc(t('card.obstacle'))}</strong><br>${esc(f.obstacle)}</p>` : '') +
    (f.ifThen ? `<p><strong>${esc(t('card.ifThen'))}</strong><br>${esc(f.ifThen)}</p>` : '') +
    `${foot}</div>`;
}
function buildPrintArea() {
  const layoutName = $('print-layout').value;
  const layout = LAYOUTS[layoutName];
  const cards = printCards();
  const both = $('print-sides').value === 'both';
  let html = '';
  for (let i = 0; i < cards.length; i += layout.perPage) {
    const page = cards.slice(i, i + layout.perPage);
    html += `<div class="print-page ${layoutName}">` +
      page.map((c) => printCardHtml(c, 'front')).join('') + '</div>';
    if (both) {
      const mirrored = [];
      for (let r = 0; r < page.length; r += layout.cols) {
        const row = page.slice(r, r + layout.cols);
        while (row.length < layout.cols) row.push(null);
        mirrored.push(...row.reverse());
      }
      html += `<div class="print-page ${layoutName}">` +
        mirrored.map((c) => c ? printCardHtml(c, 'back')
          : '<div class="print-card" style="border:none"></div>').join('') + '</div>';
    }
  }
  $('print-area').innerHTML = html;
}


/* ---------- shared RPG + Nautilus backup format ----------
   One file for both apps: {format:'rpg-nautilus', formatVersion:1,
   rpg:{cards,checkins,settings,onboarded},
   nautilus:{version,selectedDate,settings,journals,mappingRules,...}}.
   Legacy RPG backups (cards at top level, optional nautilus) and legacy
   Nautilus backups (journals at top level) still import. */
const SHARED_FORMAT = 'rpg-nautilus';
const SHARED_FORMAT_VERSION = 1;
function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function parseSharedBackup(data) {
  if (!isPlainObject(data)) return null;
  if (data.format !== undefined && data.format !== SHARED_FORMAT) return null;
  if (data.format === SHARED_FORMAT) {
    if (!Number.isInteger(data.formatVersion) ||
        data.formatVersion < 1 || data.formatVersion > SHARED_FORMAT_VERSION)
      return null;
    const rpg = isPlainObject(data.rpg) ? data.rpg : null;
    const nautilus = isPlainObject(data.nautilus) ? data.nautilus : null;
    if (rpg && rpg.cards !== undefined && !Array.isArray(rpg.cards)) return null;
    if (nautilus && nautilus.journals !== undefined &&
        !isPlainObject(nautilus.journals)) return null;
    if (!rpg && !nautilus) return null;
    return { rpg, nautilus, source: 'shared' };
  }
  // Legacy RPG Deck backup / seed.
  if (Array.isArray(data.cards)) {
    return { rpg: { cards: data.cards, checkins: data.checkins,
        daily: data.daily, things: data.things, focus: data.focus,
        settings: data.settings,
        onboarded: data.onboarded },
      nautilus: isPlainObject(data.nautilus) ? data.nautilus : null,
      source: 'legacy-rpg' };
  }
  // Legacy Nautilus backup (journals at top level), or RPG file whose
  // only payload is a nested nautilus section.
  if (isPlainObject(data.journals))
    return { rpg: null, nautilus: data, source: 'legacy-nautilus' };
  if (isPlainObject(data.nautilus))
    return { rpg: null, nautilus: data.nautilus, source: 'legacy-rpg' };
  return null;
}
function stashSharedRpg() {
  // Keep standalone Nautilus (same origin) exporting current cards too.
  try { localStorage.setItem('rpg-nautilus-shared-rpg', JSON.stringify({
    cards: sortedCards(), checkins: state.checkins,
    daily: state.daily, things: state.things, focus: state.focus,
    settings: state.settings,
    onboarded: state.onboarded })); } catch {}
}
function buildSharedBackup() {
  refreshNautilusMirrorFromStorage();
  stashSharedRpg();
  return {
    format: SHARED_FORMAT, formatVersion: SHARED_FORMAT_VERSION,
    app: 'rpg-deck', schemaVersion: 17, appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    rpg: { cards: sortedCards(), checkins: state.checkins,
      daily: state.daily, things: state.things, focus: state.focus,
      settings: state.settings,
      onboarded: state.onboarded },
    nautilus: state.nautilus,
  };
}
/* ---------- export / import ---------- */
function exportBackup() {
  const payload = buildSharedBackup();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rpg-nautilus-backup-' + todayKey() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(t('toast.exported'));
}
async function importBackup(file, mode) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { toast(t('error.import')); return false; }
  const shared = parseSharedBackup(data);
  if (!shared) { toast(t('error.import')); return false; }
  if (!shared.rpg || !Array.isArray(shared.rpg.cards))
    return importNautilusBackup(file);
  data = { ...shared.rpg, nautilus: shared.nautilus };
  const incoming = data.cards.map(normalizeCard).filter(Boolean);
  if (mode === 'merge' && state) {
    const seen = new Set(state.cards.map((c) => c.id));
    const base = state.cards.length;
    const remap = new Map();
    incoming.forEach((c) => {
      if (seen.has(c.id)) { const fresh = uid(); remap.set(c.id, fresh); c.id = fresh; }
      seen.add(c.id);
    });
    incoming.forEach((c, i) => {
      c.links.roleIds = c.links.roleIds.map((x) => remap.get(x) || x);
      c.links.purposeIds = c.links.purposeIds.map((x) => remap.get(x) || x);
      for (const entry of c.journal || []) {
        for (const change of entry.changes || []) {
          if (change.targetId) change.targetId = remap.get(change.targetId) || change.targetId;
        }
      }
      c.order = base + i;
      state.cards.push(c);
    });
    pruneLinks(state.cards);
    if (data.nautilus) {
      const inc = normalizeNautilus(data.nautilus);
      const fix = (id) => remap.get(id) || id;
      for (const j of Object.values(inc.journals)) for (const b of j.blocks)
        if (b.rpg) b.rpg.cardId = fix(b.rpg.cardId);
      for (const r of Object.values(inc.mappingRules)) r.cardId = fix(r.cardId);
      const cur = nau();
      for (const [key, j] of Object.entries(inc.journals)) {
        if (!cur.journals[key]) { cur.journals[key] = j; continue; }
        const have = new Set(cur.journals[key].blocks.map((b) => b.lineageId || b.id));
        for (const b of j.blocks)
          if (!have.has(b.lineageId || b.id)) cur.journals[key].blocks.push(b);
        if (!cur.journals[key].notes && j.notes) cur.journals[key].notes = j.notes;
      }
      Object.assign(cur.mappingRules, inc.mappingRules);
    }
    const incomingCheckins = normalizeCheckins(data.checkins);
    for (const [date, day] of Object.entries(incomingCheckins)) {
      const target = checkin(date);
      target.reviewed = cleanIdList([...target.reviewed,
        ...day.reviewed.map((id) => remap.get(id) || id)]);
      target.done = cleanIdList([...target.done,
        ...day.done.map((id) => remap.get(id) || id)]);
      target.skipped = cleanIdList([...target.skipped,
        ...day.skipped.map((id) => remap.get(id) || id)]);
      for (const [cardId, record] of Object.entries(day.selfRatings)) {
        const mappedId = remap.get(cardId) || cardId;
        if (!target.selfRatings[mappedId]) target.selfRatings[mappedId] = record;
      }
    }
    mergeDaily(data, (id) => remap.get(id) || id);
  } else {
    const settings = state?.settings;
    // A backup from before the daily check-in has none to offer: keep
    // the check-ins that are here instead of losing them.
    const { daily, things, focus } = isPlainObject(data.daily) || !state ? data : state;
    state = emptyState();
    state.daily = normalizeDaily(daily);
    state.things = normalizeThings(things);
    state.focus = normalizeFocus(focus, state.things);
    if (settings) state.settings = settings;
    state.cards = incoming;
    pruneLinks(state.cards);
    selectedRoleId = null; selectedPurposeId = null; selectedGameId = null;
    hierPurposeId = null; hierGameId = null;
    state.checkins = normalizeCheckins(data.checkins);
    if (ROLE_SORTS.includes(data.settings?.roleSort)) {
      state.settings.roleSort = data.settings.roleSort;
    } else if (String(data.settings?.roleSort || '').startsWith('rating')) {
      state.settings.roleSort = 'attention';
    }
    // A backup that carries a filter choice keeps it; one without (older
    // backups/seeds) gets the current Games default, not the old All.
    state.settings.attentionFilter = ATTENTION_FILTERS.includes(data.settings?.attentionFilter)
      ? data.settings.attentionFilter : 'game';
    state.settings.rpgMode = migrateRpgMode(data.settings?.rpgMode,
      state.settings.attentionFilter);
    rpgMode = state.settings.rpgMode;
    if (data.nautilus) state.nautilus = normalizeNautilus(data.nautilus);
  }
  state.onboarded = true;
  await save();
  // A backup carrying Nautilus replaces the embedded planner's store;
  // one without it leaves the standalone Nautilus days untouched (they
  // mirror back into state.nautilus on the next Nautilus save).
  if (data.nautilus) {
    syncNautilusStorageFromState();
    reloadNautilusFrame();
  }
  stashSharedRpg();
  sendCardsToNautilus(true);
  // Over-limit imports are kept whole and flagged, never trimmed.
  toast(hasOverLimit() ? t('limits.overLimitImported') : t('toast.imported'));
 
  return true;
}

/* ---------- settings ---------- */
function renderStorageInfo() {
  if (state) $('storage-info').textContent = t('settings.storage', { cards: state.cards.length });
}
async function startWith(cards) {
  // A new deck replaces the cards; the daily check-ins are not cards.
  const { settings, daily, things, focus } = state || emptyState();
  state = emptyState();
  Object.assign(state, { daily, things, focus });
  if (settings) state.settings = settings;
  state.cards = cards;
  state.onboarded = true;
  clearStart();
  await save();
  showView(cards.length ? 'today' : 'role');
 
}


/* ---------- first steps: find a Role, a Purpose and a few Games ----------
   Four short questions turn into real, linked cards plus one small todo
   for today. Ideas come from locales (start.areas); any answer can be
   the user's own words. Cards are always ADDED to the deck, a card with
   the same title is reused, and the 9/3/3 limits apply. The unfinished
   answers live in localStorage so a refresh loses nothing. */
const LS_START = 'rpg-deck:start-draft';
const START_STEPS = ['role', 'purpose', 'game', 'step'];
const START_MINUTES = [5, 10, 15, 20, 30, 45, 60];
let start = null;            // answers so far, or null = welcome screen
let startDone = null;        // ids of the cards just made = summary screen
let startIdeas = [];         // ideas shown on the current step
let startBusy = false;
let startReturnView = 'role';
const startText = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const startKey = (v) => startText(v).toLowerCase();
const startAreas = (code = localeCode) => {
  const areas = allLocales[code]?.['start.areas'];
  return Array.isArray(areas) ? areas : [];
};
const blankStart = () => ({ step: 0, role: '', purpose: '', games: [],
  todo: '', todoGame: '', minutes: 10 });
function readStartDraft() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_START) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const d = { ...blankStart(),
      role: startText(raw.role).slice(0, 120),
      purpose: startText(raw.purpose).slice(0, 120),
      games: (Array.isArray(raw.games) ? raw.games : [])
        .map((g) => startText(g).slice(0, 120)).filter(Boolean)
        .slice(0, MAX_GAMES_PER_PURPOSE),
      todo: startText(raw.todo).slice(0, 200),
      todoGame: startText(raw.todoGame).slice(0, 120),
      minutes: START_MINUTES.includes(raw.minutes) ? raw.minutes : 10 };
    if (!d.role) return null;
    // Never open on a question whose earlier answers are missing.
    const reachable = !d.purpose ? 1 : !d.games.length ? 2 : 3;
    d.step = Math.min(reachable, Math.max(0, Number(raw.step) || 0));
    return d;
  } catch { return null; }
}
function saveStartDraft() {
  try { localStorage.setItem(LS_START, JSON.stringify(start)); } catch { /* ignore */ }
}
function clearStart() {
  start = null; startDone = null;
  try { localStorage.removeItem(LS_START); } catch { /* ignore */ }
}
/* Which life area an answer came from, in any language; -1 = own words. */
function startAreaIndex(kind, text) {
  const key = startKey(text);
  if (!key) return -1;
  for (const code of SUPPORTED) {
    const i = startAreas(code).findIndex((a) => (kind === 'role' ? [a.role]
      : kind === 'purpose' ? a.purposes : a.games.map((g) => g[0]))
      .some((x) => startKey(x) === key));
    if (i >= 0) return i;
  }
  return -1;
}
function startStepIdea(game) {
  const key = startKey(game);
  for (const code of SUPPORTED) for (const area of startAreas(code)) {
    const hit = area.games.find((g) => startKey(g[0]) === key);
    if (hit) return { text: hit[1], minutes: hit[2], game };
  }
  return { text: game, minutes: 10, game };
}
function startFind(kind, title) {
  const key = startKey(title);
  return liveCards().find((c) => categoryKind(c) === kind && titlesOf(c).includes(key)) || null;
}
/* Purposes/Games follow the chosen area; own words get one idea per area. */
function startIdeasFor(step) {
  const areas = startAreas();
  if (step === 'role') return areas.map((a) => ({ text: a.role, want: a.want }));
  if (step === 'purpose') {
    const i = startAreaIndex('role', start.role);
    return (areas[i] ? areas[i].purposes : areas.map((a) => a.purposes[0]))
      .map((text) => ({ text }));
  }
  if (step === 'game') {
    const byPurpose = startAreaIndex('purpose', start.purpose);
    const i = byPurpose >= 0 ? byPurpose : startAreaIndex('role', start.role);
    const ideas = areas[i] ? areas[i].games.map((g) => g[0])
      : areas.map((a) => a.games[0][0]);
    const own = start.games.filter((g) => !ideas.some((x) => startKey(x) === startKey(g)));
    return [...ideas, ...own].map((text) => ({ text }));
  }
  return start.games.map(startStepIdea);
}
function startExisting(step) {
  if (!state.onboarded) return [];
  const role = step === 'purpose' ? startFind('role', start.role) : null;
  const cards = step === 'role' ? roleCards()
    : role ? purposesForRole(role.id) : [];
  return cards.map((c) => ({ text: displayText(c).fields.title }));
}
/* Free game slots under the chosen Purpose (a new Purpose has all 3). */
function startGameRoom() {
  const purpose = startFind('purpose', start.purpose);
  if (!purpose) return MAX_GAMES_PER_PURPOSE;
  const linked = gamesForPurpose(purpose.id);
  const reused = start.games.filter((g) => linked.some((c) => titlesOf(c).includes(startKey(g)))).length;
  return Math.min(MAX_GAMES_PER_PURPOSE,
    Math.max(0, MAX_GAMES_PER_PURPOSE - linked.length + reused));
}
function startProblem(step) {
  if (step === 'role') {
    if (!start.role) return t('start.needAnswer');
    if (!startFind('role', start.role) && roleCount() >= MAX_ROLES) return limitMessage('roleFull');
  } else if (step === 'purpose') {
    if (!start.purpose) return t('start.needAnswer');
    const role = startFind('role', start.role);
    const purpose = startFind('purpose', start.purpose);
    if (role && !purpose?.links.roleIds.includes(role.id) &&
        purposeCountForRole(role.id) >= MAX_PURPOSES_PER_ROLE) return limitMessage('purposeFull');
  } else if (step === 'game') {
    if (!start.games.length) return t('start.needAnswer');
    if (start.games.length > startGameRoom()) return limitMessage('gameFull');
  }
  return '';
}
function startError(message) {
  const el = $('start-error');
  if (!el) return;
  el.textContent = message; el.hidden = !message;
  if (message) el.scrollIntoView({ block: 'nearest' });
}
const startAnswer = (step) => step === 'role' ? start.role
  : step === 'purpose' ? start.purpose : step === 'step' ? start.todo : '';
const startPressed = (step, idea) => step === 'game'
  ? start.games.some((g) => startKey(g) === startKey(idea.text))
  : !!idea.text && startKey(startAnswer(step)) === startKey(idea.text);
function startChipsHtml(step, ideas, offset) {
  return `<div class="start-ideas${step === 'role' && !offset ? ' has-want' : ''}">` +
    ideas.map((idea, i) => `<button type="button" class="start-idea" data-start-idea="${i + offset}"
      aria-pressed="${startPressed(step, idea)}">${idea.want ? `<span class="start-want">${esc(idea.want)}</span>` : ''}<span>${esc(idea.text)}</span></button>`).join('') + '</div>';
}
function startFlowHtml() {
  const step = START_STEPS[start.step];
  const ideas = startIdeasFor(step), existing = startExisting(step);
  startIdeas = [...ideas, ...existing];
  const vars = { role: start.role, purpose: start.purpose, max: startGameRoom() || MAX_GAMES_PER_PURPOSE };
  const last = step === 'step';
  return `<form id="start-form" novalidate>
    <div class="row between start-top">
      <p class="muted small start-count">${esc(t('guide.stepOf', { current: start.step + 1, total: START_STEPS.length }))}</p>
      <div class="start-progress" aria-hidden="true">${START_STEPS.map((_, i) =>
        `<span class="${i <= start.step ? 'on' : ''}"></span>`).join('')}</div>
      ${state.onboarded ? `<button type="button" class="start-close" data-start-act="close">${esc(t('edit.close'))}</button>` : ''}
    </div>
    <h2 id="start-heading" tabindex="-1">${esc(t(`start.${step}.title`))}</h2>
    <p class="start-hint">${esc(t(`start.${step}.hint`, vars))}</p>
    ${startChipsHtml(step, ideas, 0)}
    ${existing.length ? `<p class="start-label">${esc(t('start.existing'))}</p>
      ${startChipsHtml(step, existing, ideas.length)}` : ''}
    <label class="start-own"><span class="start-label">${esc(t('start.own'))}</span>
      <span class="start-own-row"><input id="start-input" type="text" autocomplete="off"
        maxlength="${last ? 200 : 120}" placeholder="${esc(t(`start.${step}.placeholder`))}"
        value="${esc(startAnswer(step))}">
      ${step === 'game' ? `<button type="button" data-start-act="add">${esc(t('start.add'))}</button>` : ''}</span></label>
    ${step === 'role' ? `<details class="start-unsure"><summary>${esc(t('start.unsure'))}</summary>
      <ul>${[1, 2, 3].map((n) => `<li>${esc(t('start.unsure' + n))}</li>`).join('')}</ul>
      <p class="muted small">${esc(t('start.unsureNote'))}</p></details>` : ''}
    ${last ? `<div class="start-todo-options">
      <label><span class="start-label">${esc(t('start.minutes'))}</span>
        <select id="start-minutes">${START_MINUTES.map((m) =>
          `<option value="${m}"${m === start.minutes ? ' selected' : ''}>${esc(t('start.minutesValue', { count: m }))}</option>`).join('')}</select></label>
      ${start.games.length > 1 ? `<label><span class="start-label">${esc(t('start.countsFor'))}</span>
        <select id="start-game">${start.games.map((g) =>
          `<option value="${esc(g)}"${g === start.todoGame ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>` : ''}
    </div>` : ''}
    <p id="start-error" class="start-error" role="alert" hidden></p>
    <div class="start-actions">
      <button type="button" data-start-act="back">${esc(t('guide.back'))}</button>
      ${last ? `<button type="button" data-start-act="skip">${esc(t('start.skipStep'))}</button>` : ''}
      <button type="submit" class="primary">${esc(t(last ? 'start.make' : 'guide.next'))}</button>
    </div>
  </form>`;
}
function startDoneHtml() {
  const title = (id) => { const c = cardById(id); return c ? displayText(c).fields.title : ''; };
  const examples = untouchedExamples().length;
  const row = (label, body) => `<li><span class="start-label">${esc(label)}</span>${body}</li>`;
  const strong = (text) => `<strong>${esc(text)}</strong>`;
  return `<h2 id="start-heading" tabindex="-1">${esc(t('start.done.title'))}</h2>
    <ol class="start-chain">
      ${row(t('nav.role'), strong(title(startDone.role)))}
      ${row(t('nav.purpose'), strong(title(startDone.purpose)))}
      ${row(t('nav.game'), startDone.games.map((id) => strong(title(id))).join(''))}
      ${startDone.todo ? row(t('nav.today'), strong(startDone.todo)) : ''}
    </ol>
    <h3>${esc(t('start.done.how'))}</h3>
    <ol class="start-how">
      <li>${esc(t(startDone.todo ? 'start.done.how1' : 'start.done.how1blank'))}</li>
      <li>${esc(t('start.done.how2'))}</li><li>${esc(t('start.done.how3'))}</li></ol>
    <p class="muted small">${esc(t('start.done.change'))}</p>
    ${examples ? `<div class="start-examples"><p>${esc(t('start.examples', { count: examples }))}</p>
      <button type="button" data-start-act="archive-examples">${esc(t('start.examplesArchive'))}</button></div>` : ''}
    <div class="start-actions">
      <button type="button" data-start-act="again">${esc(t('start.done.again'))}</button>
      <button type="button" class="primary" data-start-act="today">${esc(t('start.done.go'))}</button>
    </div>`;
}
function renderStart(focus = true) {
  const flow = $('start-flow');
  if (!flow) return;
  const open = !!(start || startDone);
  $('start-welcome').hidden = open;
  flow.hidden = !open;
  flow.innerHTML = startDone ? startDoneHtml() : start ? startFlowHtml() : '';
  if (focus) { $('view-onboarding').scrollTop = 0; window.scrollTo(0, 0); }
  if (!open || !focus) return;
  try { $('start-heading')?.focus({ preventScroll: true }); } catch { /* ignore */ }
}
function openStart() {
  if (currentView !== 'onboarding') startReturnView = currentView;
  startDone = null;
  start = readStartDraft() || blankStart();
  showView('onboarding');
}
function closeStart() {
  const back = startReturnView;
  start = null; startDone = null; // unfinished answers stay in the draft
  showView(state.onboarded ? back : 'onboarding');
}
function setStartStep(next) {
  if (next < 0) {
    if (state.onboarded) { closeStart(); return; }
    start = null;
  } else {
    start.step = next;
    if (START_STEPS[next] === 'step') {
      // Offer a ready answer: the first Game's smallest step.
      const ideas = start.games.map(startStepIdea);
      if (!start.games.includes(start.todoGame)) {
        if (startAreas().some((a) => a.games.some((g) => g[1] === start.todo))) start.todo = '';
        start.todoGame = start.games[0];
      }
      if (!start.todo) { start.todo = ideas[0].text; start.minutes = ideas[0].minutes; }
    }
    saveStartDraft();
  }
  renderStart();
}
/* A changed Role/Purpose drops later picks that were only suggestions
   for the old answer; anything typed by hand stays. */
function setStartAnswer(step, value) {
  const text = startText(value);
  if (step === 'role' && startKey(text) !== startKey(start.role)) {
    if (startAreaIndex('purpose', start.purpose) >= 0) start.purpose = '';
    start.games = start.games.filter((g) => startAreaIndex('game', g) < 0);
  }
  if (step === 'purpose' && startKey(text) !== startKey(start.purpose)) {
    start.games = start.games.filter((g) => startAreaIndex('game', g) < 0);
  }
  if (step === 'role') start.role = text;
  else if (step === 'purpose') start.purpose = text;
  else if (step === 'step') start.todo = text;
  saveStartDraft();
}
function refreshStartIdeas() {
  const step = START_STEPS[start.step];
  document.querySelectorAll('#start-flow [data-start-idea]').forEach((b) =>
    b.setAttribute('aria-pressed', String(startPressed(step, startIdeas[Number(b.dataset.startIdea)]))));
}
function toggleStartGame(text) {
  const i = start.games.findIndex((g) => startKey(g) === startKey(text));
  if (i >= 0) start.games.splice(i, 1);
  else {
    const purpose = startFind('purpose', start.purpose);
    const linked = purpose && gamesForPurpose(purpose.id).some((c) => titlesOf(c).includes(startKey(text)));
    const room = startGameRoom() + (linked ? 1 : 0);
    if (start.games.length >= room) {
      startError(room ? t('start.tooMany', { max: room }) : limitMessage('gameFull'));
      return false;
    }
    start.games.push(startText(text));
  }
  startError(''); saveStartDraft();
  return true;
}
function addStartGame() {
  const input = $('start-input');
  const text = startText(input?.value);
  if (!text) return true;
  if (!start.games.some((g) => startKey(g) === startKey(text)) && !toggleStartGame(text)) return false;
  renderStart(false);
  $('start-input')?.focus();
  return true;
}
function pickStartIdea(index) {
  const idea = startIdeas[index], step = START_STEPS[start.step];
  if (!idea) return;
  if (step === 'game') toggleStartGame(idea.text);
  else {
    setStartAnswer(step, idea.text);
    $('start-input').value = idea.text;
    if (step === 'step') {
      start.minutes = idea.minutes; start.todoGame = idea.game; saveStartDraft();
      $('start-minutes').value = String(idea.minutes);
      if ($('start-game')) $('start-game').value = idea.game;
    }
    startError('');
  }
  refreshStartIdeas();
}
async function submitStart(withTodo = true) {
  if (!start || startBusy) return;
  const step = START_STEPS[start.step];
  if (step === 'game') { if (!addStartGame()) return; }
  else if (withTodo) setStartAnswer(step, $('start-input').value);
  if (step === 'step' && withTodo && !start.todo) { startError(t('start.needAnswer')); return; }
  const problem = startProblem(step);
  if (problem) { startError(problem); return; }
  if (step !== 'step') { setStartStep(start.step + 1); return; }
  startBusy = true;
  try { await finishStart(withTodo); } finally { startBusy = false; }
}
/* Nautilus fills an EMPTY store with its own demo todos. Someone who
   answered the questions (or chose an empty deck) gets a real, empty
   today instead; an existing Nautilus plan always wins. */
function prepareOwnToday() {
  if (!nauFrameSeeded) seedNautilusStorage();
  if (Object.keys(nau().journals).length) return;
  ensureNauJournal(todayKey());
  nau().selectedDate = todayKey();
}
async function finishStart(withTodo) {
  // The deck may have changed since the earlier questions.
  for (let i = 0; i < 3; i += 1) {
    const problem = startProblem(START_STEPS[i]);
    if (problem) { setStartStep(i); startError(problem); return; }
  }
  const at = new Date().toISOString();
  const beforeLinks = linkSnapshotById(), beforeTitles = titleSnapshotById();
  const created = new Map();
  const cardFor = (kind, title, category) => {
    const found = startFind(kind, title);
    if (found) return found;
    const card = normalizeCard({ title, category, order: state.cards.length,
      sourceLocale: localeCode }, state.cards.length);
    state.cards.push(card);
    created.set(card.id, [{ field: 'created', from: null, to: title, category }]);
    return card;
  };
  const link = (card, field, parentId) => {
    if (card.links[field].includes(parentId)) return;
    card.links[field] = [...card.links[field], parentId];
    touchCard(card, at);
  };
  const role = cardFor('role', start.role, 'Role');
  const purpose = cardFor('purpose', start.purpose, 'Purpose');
  link(purpose, 'roleIds', role.id);
  const games = start.games.map((title) => {
    const game = cardFor('game', title, 'Game');
    link(game, 'purposeIds', purpose.id);
    return game;
  });
  recordLinkHistory(beforeLinks, beforeTitles, at, created);
  prepareOwnToday();
  let todo = null;
  if (withTodo && start.todo) {
    const game = games[Math.max(0, start.games.indexOf(start.todoGame))];
    const timed = /(^|\s)\d+(\.\d+)?\s*(m|min|h)(\s|$)|\d{1,2}:\d{2}/i.test(start.todo);
    todo = addTodoFromCard(game, timed ? start.todo : `${start.todo} ${start.minutes}m`);
  }
  state.onboarded = true;
  localStorage.setItem(LS_GUIDE, '1'); // the summary explains the day
  selectedRoleId = role.id;
  await save();
  syncNautilusStorageFromState();
  sendCardsToNautilus(true);
  if (todo) postToNautilus({ type: 'rpg-nautilus-add-block',
    dateKey: todo.dateKey, block: todo.block });
  clearStart();
  startDone = { role: role.id, purpose: purpose.id, games: games.map((g) => g.id),
    todo: todo?.block.text || '' };
  renderStart();
}
/* Example cards nobody edited, rated, journaled, planned or built on. */
function untouchedExamples() {
  const used = new Set([
    ...Object.values(state.checkins).flatMap((c) => Object.keys(c.selfRatings || {})),
    ...Object.values(nau().journals).flatMap((j) => (j.blocks || []).map((b) => b.rpg?.cardId))]);
  const cards = liveCards();
  const out = new Set(cards.filter((c) => c.templateId && !(c.journal || []).length &&
    !used.has(c.id) && isUntouchedCard(c))
    .map((c) => c.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const c of cards) if (!out.has(c.id)) {
      for (const id of [...c.links.roleIds, ...c.links.purposeIds]) if (out.delete(id)) changed = true;
    }
  }
  return cards.filter((c) => out.has(c.id));
}
async function archiveExamples() {
  const cards = untouchedExamples();
  if (!cards.length) return;
  const before = cards.map((c) => ({ id: c.id, updatedAt: c.updatedAt, journal: clone(c.journal || []) }));
  cards.forEach((c) => { c.archived = true; touchCard(c); recordArchiveHistory(c, false, true); });
  await save(); sendCardsToNautilus(true); renderStart();
  toast(t('start.examplesDone'), { label: t('start.undo'), run: async () => {
    before.forEach((b) => { const c = cardById(b.id);
      if (c) Object.assign(c, { archived: false, updatedAt: b.updatedAt, journal: b.journal }); });
    await save(); sendCardsToNautilus(true);
    if (currentView === 'onboarding') renderStart(false); else showView(currentView);
  } });
}
async function startEmpty() {
  await startWith([]);
  prepareOwnToday();
  await save(); syncNautilusStorageFromState();
}
function wireStart() {
  $('btn-start-guided').addEventListener('click', openStart);
  $('btn-find-role').addEventListener('click', openStart);
  $('btn-find-role-help').addEventListener('click', openStart);
  $('start-language').addEventListener('change', async (e) => {
    localStorage.setItem(LS_LANG, e.target.value);
    await applyLanguage();
  });
  const flow = $('start-flow');
  flow.addEventListener('submit', (e) => { e.preventDefault(); submitStart(); });
  flow.addEventListener('click', (e) => {
    const idea = e.target.closest?.('[data-start-idea]');
    if (idea) { pickStartIdea(Number(idea.dataset.startIdea)); return; }
    const act = e.target.closest?.('[data-start-act]')?.dataset.startAct;
    if (act === 'close') closeStart();
    else if (act === 'back') setStartStep(start.step - 1);
    else if (act === 'add') { if ($('start-input').value.trim()) addStartGame(); else $('start-input').focus(); }
    else if (act === 'skip') submitStart(false);
    else if (act === 'archive-examples') archiveExamples();
    else if (act === 'again') { startDone = null; start = blankStart(); renderStart(); }
    else if (act === 'today') { startDone = null; showView('today'); }
  });
  flow.addEventListener('input', (e) => {
    if (!start) return;
    const step = START_STEPS[start.step];
    if (e.target.id === 'start-input') {
      if (step !== 'game') { setStartAnswer(step, e.target.value); refreshStartIdeas(); }
      startError('');
    } else if (e.target.id === 'start-minutes') { start.minutes = Number(e.target.value); saveStartDraft(); }
    else if (e.target.id === 'start-game') { start.todoGame = e.target.value; saveStartDraft(); }
  });
  flow.addEventListener('keydown', (e) => {
    // Enter adds the typed Game first; Enter again on the empty box goes on.
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 ||
        e.target.id !== 'start-input' || START_STEPS[start?.step] !== 'game' ||
        !startText(e.target.value)) return;
    e.preventDefault(); addStartGame();
  });
}

/* ---------- tooltips ---------- */
/* After a view change the pointer rests on whatever appeared under it.
   That is not a question, so hover tips wait for a real movement. */
let tipsHeld = false, tipPointer = '';
function holdTooltips() {
  tipsHeld = true; clearTimeout(tipTimer);
  if (tipActiveEl) hideTooltip();
}
let tipTimer = null, tipHideTimer = null, tipDescribedEl = null, tipActiveEl = null;
function positionTooltip(target) {
  const tip = $('tooltip');
  const r = target.getBoundingClientRect();
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.min(Math.max(left, 8), Math.max(8, window.innerWidth - w - 8));
  let top = r.top - h - 8;
  if (top < 8) top = r.bottom + 8;
  top = Math.min(top, Math.max(8, window.innerHeight - h - 8));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}

function hotkeyForTooltip(target) {
  if (!target) return '';
  if (target.dataset?.hotkey) return target.dataset.hotkey;
  const view = target.dataset?.view;
  const views = ['today','cards','role','purpose','game','settings'];
  if (view && views.includes(view)) return `${views.indexOf(view)+1} · g then ${'tcrpgs'[views.indexOf(view)]}`;
  const act = target.dataset?.cardsAct || target.dataset?.typeAct || target.dataset?.hierAct || '';
  const id = target.id || '';
  const tip = target.dataset?.tip || '';
  if (act === 'prev') return 'k / ←';
  if (act === 'next') return 'j / →';
  if (act === 'flip') return 'f';
  if (act === 'open' || act === 'detail') return 'j/k · Enter';
  if (target.dataset?.unlinkCard || target.dataset?.pickerUnlink || tip === 'tip.fieldUnlink') return 'Shift+U';
  if (act === 'archive' || act === 'restore') return 'Shift+A';
  if (act.startsWith('add-') || id.startsWith('btn-add-') || id === 'btn-picker-add-new') return 'n';
  if (id === 'btn-hotkeys') return '?';
  if (id === 'command-search') return 'Ctrl/Cmd+K';
  if (tip === 'tip.fieldCopyCard') return 'c';
  if (tip === 'tip.cardTodo') return 't · Ctrl/Cmd+Enter';
  if (tip === 'tip.journalAdd') return 'Ctrl/Cmd+Enter';
  if (tip === 'tip.fieldJournalSearch' || tip === 'tip.fieldPickerSearch') return '/ · ↑/↓';
  if (tip === 'tip.attentionSelfRate' || tip === 'tip.selfRating') return 'Alt+0–9';
  if (tip === 'tip.dialogSave' || tip === 'tip.fieldAutosave') return 'Ctrl/Cmd+S';
  if (tip === 'tip.dialogCancel' || tip === 'tip.pickerCancel' || tip === 'tip.fieldCloseDetail') return 'Esc';
  if (tip === 'tip.attentionOpen' || tip === 'tip.hierarchyOpen' || tip === 'tip.roleSelect') return 'j/k · ↑/↓';
  if (target.matches?.('input,textarea,select')) return 'Ctrl/Cmd+S';
  return '';
}
function showTooltip(target) {
  if (guide || !target?.dataset?.tip) return;
  const tip = $('tooltip');
  const hotkey = hotkeyForTooltip(target);
  tip.textContent = t(target.dataset.tip) +
    (hotkey ? '\n' + t('hotkeys.tooltip', {keys: hotkey}) : '') +
    ((target.classList?.contains('is-default-value') ||
      target.querySelector?.('.is-default-value')?.classList?.contains('is-default-value')) &&
      target.dataset.tip !== 'tip.defaultValue'
      ? '\n' + t('tip.defaultValue') : '');
  // Associate the tooltip with the focusable control for screen readers.
  // Field tooltips live on the <label>, so describe its control instead.
  const control = target.matches('label')
    ? target.querySelector('input,textarea,select,button') : target;
  if (tipDescribedEl && tipDescribedEl !== control)
    tipDescribedEl.removeAttribute('aria-describedby');
  tipDescribedEl = control || null;
  if (tipDescribedEl) tipDescribedEl.setAttribute('aria-describedby', 'tooltip');
  if (tipActiveEl && tipActiveEl !== target) tipActiveEl.classList?.remove('tip-active');
  tipActiveEl = target;
  target.classList?.add('tip-active');
  document.body.classList.add('has-tip-active');
  positionTooltip(target);
}
function hideTooltip() {
  clearTimeout(tipTimer); clearTimeout(tipHideTimer);
  if (tipDescribedEl) tipDescribedEl.removeAttribute('aria-describedby');
  tipDescribedEl = null;
  if (tipActiveEl) { tipActiveEl.classList?.remove('tip-active'); tipActiveEl = null; }
  document.body.classList.remove('has-tip-active');
  $('tooltip').hidden = true;
}
function wireTooltips() {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el || tipsHeld) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTooltip(el), 350);
  });
  document.addEventListener('mousemove', (e) => {
    const at = `${e.screenX},${e.screenY}`;
    const moved = !!tipPointer && at !== tipPointer;
    tipPointer = at;
    if (!tipsHeld || !moved) return;
    tipsHeld = false;
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTooltip(el), 350);
  }, { passive: true });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && !el.contains(e.relatedTarget)) hideTooltip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) showTooltip(el);
  });
  document.addEventListener('focusout', hideTooltip);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTooltip();
  });
  document.addEventListener('pointerdown', (e) => {
    // Touch: show the field explanation alongside the tap. Editable card
    // text still opens its editor; the tooltip just explains the field.
    if (e.pointerType !== 'touch') return;
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    showTooltip(el);
    clearTimeout(tipHideTimer);
    tipHideTimer = setTimeout(hideTooltip,
      Math.min(12000, Math.max(5000, ($('tooltip').textContent || '').length * 45)));
  }, { passive: true });
  window.addEventListener('scroll', hideTooltip, { passive: true, capture: true });
  window.addEventListener('resize', () => { hideTooltip(); if (guide) positionGuide(); });
}

/* ---------- guided tour (coach marks) ---------- */
function guideSteps() {
  return [
    { target: '#nautilus-frame', title: 'guide.today.title', body: 'guide.today.body' },
    { target: '[data-view="role"]', title: 'guide.rpg.title', body: 'guide.rpg.body' },
    { target: '[data-view="game"]', title: 'guide.journal.title', body: 'guide.journal.body' },
    { target: '[data-view="settings"]', title: 'guide.settings.title', body: 'guide.settings.body' },
  ].filter((step) => {
    const el = document.querySelector(step.target);
    return el && el.getClientRects().length > 0;
  });
}
function maybeAutoGuide() {
  if (guide || !state?.onboarded) return;
  if (localStorage.getItem(LS_GUIDE)) return;
  if (!state.cards.length) return; // wait until there is a card to point at
  setTimeout(() => {
    if (!guide && !$('view-today').hidden &&
        !$('card-dialog').open) startGuide(false);
  }, 400);
}
function startGuide(force) {
  if (guide) return;
  if (!state.cards.length) {
    if (force) { toast(t('guide.needCard')); showView('role'); }
    return;
  }
  if ($('view-today').hidden) showView('today');
  hideTooltip();
  guide = { steps: guideSteps(), index: 0, returnFocus: document.activeElement };
  if (!guide.steps.length) { guide = null; return; }
  document.body.classList.add('guide-open');
  $('guide').hidden = false;
  renderGuideStep();
  $('btn-guide-next').focus();
}
function positionGuide() {
  if (!guide) return;
  const step = guide.steps[guide.index];
  const target = document.querySelector(step.target);
  const card = $('guide-card');
  if (!target) return;
  const r = target.getBoundingClientRect();
  const w = card.offsetWidth, h = card.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.min(Math.max(left, 12), window.innerWidth - w - 12);
  let top = r.bottom + 14;
  if (top + h > window.innerHeight - 12) top = r.top - h - 14;
  // Huge target (the Nautilus frame): neither side fits, so anchor
  // the card to the bottom instead of covering the header/tabs.
  if (r.height > window.innerHeight * 0.6) top = window.innerHeight - h - 12;
  top = Math.min(Math.max(top, 12), Math.max(12, window.innerHeight - h - 12));
  card.style.left = left + 'px';
  card.style.top = top + 'px';
}
function renderGuideStep() {
  if (!guide) return;
  document.querySelectorAll('.guide-highlight')
    .forEach((el) => el.classList.remove('guide-highlight'));
  const step = guide.steps[guide.index];
  const target = document.querySelector(step.target);
  $('guide-step').textContent = t('guide.stepOf',
    { current: guide.index + 1, total: guide.steps.length });
  $('guide-title').textContent = t(step.title);
  $('guide-body').textContent = t(step.body);
  $('guide-dots').innerHTML = guide.steps.map((_, i) =>
    `<span class="${i === guide.index ? 'on' : ''}"></span>`).join('');
  $('btn-guide-back').disabled = guide.index === 0;
  $('btn-guide-next').textContent =
    guide.index === guide.steps.length - 1 ? t('guide.finish') : t('guide.next');
  if (target) {
    target.classList.add('guide-highlight');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }
  requestAnimationFrame(positionGuide);
  setTimeout(positionGuide, 320); // after smooth scroll settles
}
function endGuide() {
  if (!guide) return;
  const returnFocus = guide.returnFocus;
  guide = null;
  localStorage.setItem(LS_GUIDE, '1');
  document.querySelectorAll('.guide-highlight')
    .forEach((el) => el.classList.remove('guide-highlight'));
  document.body.classList.remove('guide-open');
  $('guide').hidden = true;
  if (returnFocus?.focus && returnFocus !== document.body) returnFocus.focus();
  // The tour scrolls to the planner; the day starts at the top.
  if (currentView === 'today') { $('view-today').scrollTop = 0; window.scrollTo?.(0, 0); }
}
function guideMove(delta) {
  if (!guide) return;
  const next = guide.index + delta;
  if (next >= guide.steps.length) { endGuide(); return; }
  if (next < 0) return;
  guide.index = next;
  renderGuideStep();
}


/* ---------- keyboard shortcuts + command palette ---------- */
const HOTKEY_VIEWS = ['today','cards','role','purpose','game','settings'];
let hotkeyGoAt = 0, commandIndex = 0, commandItems = [];
const isTypingTarget = (el) => !!el?.closest?.('input,textarea,select,[contenteditable="true"]');
function currentHotkeyCard() {
  if (currentView === 'cards') return lifePane === 'cards' ? cardsViewCard() : null;
  if (currentView === 'role') return cardById(hierGameId || hierPurposeId || selectedRoleId);
  if (currentView === 'purpose') return cardById(selectedPurposeId);
  if (currentView === 'game') return cardById(selectedGameId);
  if (currentView === 'settings') return cardById(selectedArchivedId);
  return null;
}
function hotkeyNew() {
  if (currentView === 'today') postToNautilus({type:'rpg-nautilus-hotkey',action:'new'});
  else if (currentView === 'role' || currentView === 'cards') $('btn-add-role')?.click();
  else if (currentView === 'purpose') openPicker('standalone-purpose');
  else if (currentView === 'game') openPicker('standalone-game');
}
function hotkeyEdit() {
  const card = currentHotkeyCard(); if (!card) return;
  const field = document.querySelector(`[data-detail-field="title"][data-detail-card="${CSS.escape(card.id)}"]`);
  if (field && field.offsetParent !== null) { field.focus(); field.select?.(); }
  else openEditor(card);
}
function hotkeyFlip() {
  lifePane = 'cards';
  if (currentView !== 'cards') showView('cards');
  cardsViewSide = cardsViewSide === 'front' ? 'back' : 'front';
  renderCardsView(); document.querySelector('[data-cards-face]')?.focus();
}
function hotkeyStep(delta) {
  if (currentView === 'cards') { stepCardsView(delta); document.querySelector('[data-cards-face]')?.focus(); }
  else if (currentView === 'role') stepRole(delta);
  else if (currentView === 'purpose') stepPurpose(delta);
  else if (currentView === 'game') stepGame(delta);
  else if (currentView === 'today') postToNautilus({type:'rpg-nautilus-hotkey',action:delta>0?'next':'prev'});
}
function hotkeyEdge(last) {
  const lists = {role:roleCards(), purpose:purposeCardsSorted().map(x=>x.card),
    game:gameCardsSorted().map(x=>x.card), cards:cardsViewQueue()};
  const list = lists[currentView]; if (!list?.length) return;
  const card = last ? list[list.length-1] : list[0];
  if (currentView === 'cards') { cardsViewId=card.id; cardsViewSide='front'; renderCardsView(); }
  else if (currentView === 'role') selectRole(card.id);
  else if (currentView === 'purpose') { selectedPurposeId=card.id; renderPurposeCards(); }
  else if (currentView === 'game') { selectedGameId=card.id; renderGameCards(); }
}
async function hotkeyArchive() {
  const card=currentHotkeyCard(); if(!card) return;
  const before=card.archived; card.archived=!before; touchCard(card);
  recordArchiveHistory(card,before,card.archived); await save();
  renderRpg(); renderCardsView(); renderArchivedSettings(); renderToday();
}
function hotkeyTodo() {
  const card=currentHotkeyCard(); if(!card) return;
  const input=document.querySelector(`[data-card-todo-form][data-card-id="${CSS.escape(card.id)}"] input`);
  if(input){input.focus();input.scrollIntoView({block:'center'});} else gotoCard(card);
}
async function hotkeySave() { flushAllDetailDrafts(); await save(); toast(t('hotkeys.save')); }
function commandActions() {
  const acts=[];
  HOTKEY_VIEWS.forEach((v,i)=>acts.push({label:t('nav.'+v),hint:String(i+1),run:()=>showView(v)}));
  acts.push(
    {label:t('hotkeys.new'),hint:'n',run:hotkeyNew},
    {label:t('hotkeys.edit'),hint:'e',run:hotkeyEdit},
    {label:t('hotkeys.flip'),hint:'f',run:hotkeyFlip},
    {label:t('hotkeys.copy'),hint:'c',run:()=>copyCardMarkdown(currentHotkeyCard())},
    {label:t('hotkeys.todo'),hint:'t',run:hotkeyTodo},
    {label:t('hotkeys.archive'),hint:'Shift+A',run:hotkeyArchive},
    {label:t('settings.export'),hint:'',run:exportBackup},
    {label:t('print.button'),hint:'',run:()=>showView('print')},
    {label:t('guide.replay'),hint:'',run:()=>startGuide(true)},
    {label:t('hotkeys.title'),hint:'?',run:openHotkeyHelp});
  for(const card of state?.cards||[]) {
    const f=displayText(card).fields;
    acts.push({label:`${historyKindLabel(categoryKind(card))} · ${f.title}`,hint:card.archived?'⌂':'',run:()=>gotoCard(card)});
  }
  return acts;
}
function renderCommandList() {
  const q=($('command-search').value||'').trim().toLowerCase();
  commandItems=commandActions().filter(a=>!q||a.label.toLowerCase().includes(q));
  commandIndex=Math.min(commandIndex,Math.max(0,commandItems.length-1));
  $('command-list').innerHTML=commandItems.length?commandItems.map((a,i)=>
    `<button type="button" role="option" aria-selected="${i===commandIndex}" class="command-item${i===commandIndex?' active':''}" data-command-index="${i}"><span>${esc(a.label)}</span>${a.hint?`<kbd>${esc(a.hint)}</kbd>`:''}</button>`).join('')
    :`<p class="muted">${esc(t('hotkeys.noResults'))}</p>`;
}
function openCommandPalette(){commandIndex=0;$('command-search').value='';renderCommandList();const d=$('command-dialog');if(!d.open)d.showModal();$('command-search').focus();}
function runCommand(i){const a=commandItems[i];if(!a)return;$('command-dialog').close();a.run();}
const HOTKEY_ROWS=[['1–6 / Alt+1–6','hotkeys.tabs'],['g then t/c/r/p/g/s','hotkeys.go'],['?','hotkeys.help'],['Ctrl/Cmd+K','hotkeys.palette'],['/','hotkeys.searchFocus'],['n','hotkeys.new'],['e','hotkeys.edit'],['f','hotkeys.flip'],['j/k · ↑/↓ · ←/→','hotkeys.move'],['Home / End','hotkeys.homeEnd'],['c','hotkeys.copy'],['t','hotkeys.todo'],['Shift+A','hotkeys.archive'],['Shift+U','hotkeys.unlink'],['Alt+0–9','hotkeys.rate'],['Ctrl/Cmd+S','hotkeys.save'],['Ctrl/Cmd+Enter','hotkeys.submit'],['Esc','hotkeys.close']];
function openHotkeyHelp(){
  $('hotkeys-list').innerHTML=HOTKEY_ROWS.map(([k,label])=>`<div class="hotkey-row"><span><kbd>${esc(k)}</kbd></span><span>${esc(t(label))}</span></div>`).join('');
  const d=$('hotkeys-dialog'); if(!d.open)d.showModal(); $('btn-hotkeys-close').focus();
}
function handleHotkey(e) {
  if(currentView==='onboarding'&&!document.querySelector('dialog[open]')) return; // nothing to jump to yet
  const mod=e.ctrlKey||e.metaKey, key=e.key;
  if(mod && key.toLowerCase()==='k'){e.preventDefault();openCommandPalette();return;}
  if(mod && key.toLowerCase()==='s'){e.preventDefault();hotkeySave();return;}
  if(mod && key==='Enter'){const f=e.target.closest?.('form');if(f){e.preventDefault();f.requestSubmit?.();}return;}
  if($('command-dialog')?.open){
    if(key==='ArrowDown'||key==='ArrowUp'){e.preventDefault();commandIndex=(commandIndex+(key==='ArrowDown'?1:-1)+commandItems.length)%Math.max(1,commandItems.length);renderCommandList();}
    else if(key==='Enter'){e.preventDefault();runCommand(commandIndex);}
    return;
  }
  if($('picker-dialog')?.open){
    if(key.startsWith('Arrow')){e.preventDefault();e.stopPropagation();const opts=[...document.querySelectorAll('.picker-option:not(:disabled)')];const i=opts.indexOf(document.activeElement);const d=(key==='ArrowDown'||key==='ArrowRight')?1:-1;opts[(i+d+opts.length)%opts.length]?.focus();}
    else if(key==='U'){const b=document.activeElement?.closest?.('[data-picker-unlink]')||document.querySelector('[data-picker-unlink]');if(b){e.preventDefault();b.click();}}
    return;
  }
  if(document.querySelector('dialog[open]')||guide) return;
  if(isTypingTarget(e.target)) return;
  if(e.altKey && /^[0-9]$/.test(key)){
    const card=currentHotkeyCard();
    if(card&&isGameCard(card)){e.preventDefault();selfRateFromAttention(card,Number(key)).then(()=>{renderCardsView();renderRpg();renderNautilusEvening();});}
    return;
  }
  if(e.altKey && /^[1-6]$/.test(key)){e.preventDefault();showView(HOTKEY_VIEWS[Number(key)-1]);return;}
  if(isTypingTarget(e.target)||e.ctrlKey||e.metaKey||e.altKey) return;
  const lower=key.toLowerCase();
  if(Date.now()-hotkeyGoAt<900 && 'tcrpgs'.includes(lower)){
    e.preventDefault();hotkeyGoAt=0;
    showView({t:'today',c:'cards',r:'role',p:'purpose',g:'game',s:'settings'}[lower]);return;
  }
  if(lower==='g'&&key===lower){hotkeyGoAt=Date.now();return;}
  if(key==='?'){e.preventDefault();openHotkeyHelp();}
  else if(key==='/'){e.preventDefault();const search=document.querySelector('.journal-search');if(search&&search.offsetParent!==null)search.focus();else openCommandPalette();}
  else if(/^[1-6]$/.test(key)){e.preventDefault();showView(HOTKEY_VIEWS[Number(key)-1]);}
  else if(lower==='n'){e.preventDefault();hotkeyNew();}
  else if(lower==='e'){e.preventDefault();hotkeyEdit();}
  else if(lower==='f'){e.preventDefault();hotkeyFlip();}
  else if(lower==='j'||key==='ArrowDown'||key==='ArrowRight'){if(currentView==='settings'&&key.startsWith('Arrow'))return;e.preventDefault();e.stopPropagation();hotkeyStep(1);}
  else if(lower==='k'||key==='ArrowUp'||key==='ArrowLeft'){if(currentView==='settings'&&key.startsWith('Arrow'))return;e.preventDefault();e.stopPropagation();hotkeyStep(-1);}
  else if(key==='Home'){if(currentView==='settings')return;e.preventDefault();e.stopPropagation();hotkeyEdge(false);}
  else if(key==='End'){if(currentView==='settings')return;e.preventDefault();e.stopPropagation();hotkeyEdge(true);}
  else if(lower==='c'){e.preventDefault();copyCardMarkdown(currentHotkeyCard());}
  else if(lower==='t'){e.preventDefault();hotkeyTodo();}
  else if(key==='A'){e.preventDefault();hotkeyArchive();}
  else if(key==='U'){const b=document.activeElement?.closest?.('[data-unlink-card],[data-picker-unlink]')||document.querySelector('[data-unlink-card]:not([hidden]),[data-picker-unlink]');if(b){e.preventDefault();b.click();}}
  else if(key==='Escape'){hideTooltip();}
}
function wireHotkeys(){
  document.addEventListener('keydown',handleHotkey,true); // capture: content context beats tablist arrows
  $('btn-hotkeys')?.addEventListener('click',openHotkeyHelp);
  $('btn-hotkeys-close')?.addEventListener('click',()=>$('hotkeys-dialog').close());
  $('command-search')?.addEventListener('input',()=>{commandIndex=0;renderCommandList();});
  $('command-list')?.addEventListener('click',e=>{const b=e.target.closest('[data-command-index]');if(b)runCommand(Number(b.dataset.commandIndex));});
}

/* ---------- wiring ---------- */
function wire() {
  document.addEventListener('toggle', onCardMoreToggle, true); // toggle does not bubble
  wireHotkeys();
  wireDaily();
  const tabButtons = [...document.querySelectorAll('.tabs [data-view]')];
  tabButtons.forEach((b, i) => {
    b.addEventListener('click', () => showView(b.dataset.view));
    b.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight') next = tabButtons[(i + 1) % tabButtons.length];
      else if (e.key === 'ArrowLeft')
        next = tabButtons[(i - 1 + tabButtons.length) % tabButtons.length];
      else if (e.key === 'Home') next = tabButtons[0];
      else if (e.key === 'End') next = tabButtons[tabButtons.length - 1];
      if (!next) return;
      e.preventDefault();
      showView(next.dataset.view);
      next.focus();
    });
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest?.('[data-card-todo-form]');
    if (!form) return;
    e.preventDefault();
    submitCardTodo(form);
  });
  $('btn-start-template').addEventListener('click', () => startWith(templateCards()));
  $('btn-start-blank').addEventListener('click', startEmpty);
  wireStart();
  $('import-file-onboarding').addEventListener('change', async (e) => {
    if (e.target.files[0] && await importBackup(e.target.files[0], 'replace')) { clearStart(); showView('today'); }
    e.target.value = '';
  });

  document.addEventListener('keydown', (e) => {
    if (!guide) return;
    if (e.key === 'Escape') endGuide();
    else if (e.key === 'ArrowRight') guideMove(1);
    else if (e.key === 'ArrowLeft') guideMove(-1);
  });

  const typeCardClick = async (e) => {
    const copyBtn = e.target.closest('button[data-copy-card]');
    if (copyBtn) { copyCardMarkdown(cardById(copyBtn.dataset.copyCard)); return; }
    const rateBtn = e.target.closest('button[data-attention-self-rate]');
    if (rateBtn) {
      const rateCard = cardById(rateBtn.dataset.attentionSelfRate);
      if (rateCard) selfRateFromAttention(rateCard, Number(rateBtn.dataset.rating));
      return;
    }
    const btn = e.target.closest('button[data-type-act]');
    if (!btn) {
      const row = e.target.closest('[data-card-row]');
      if (row && !e.target.closest('button,input,textarea,select,a,label,summary')) {
        const rowCard = cardById(row.dataset.cardRow);
        if (rowCard) {
          if (rowCard.archived || categoryKind(rowCard) === 'other') {
            selectedArchivedId = rowCard.id; renderArchivedSettings(); return;
          }
          if (isPurposeCard(rowCard)) selectedPurposeId = rowCard.id;
          if (isGameCard(rowCard)) selectedGameId = rowCard.id;
          if (isRoleCard(rowCard)) { gotoCard(rowCard); return; }
          renderRpg();
          if (!((isPurposeCard(rowCard) || isGameCard(rowCard)) && window.innerWidth >= 700)) {
            document.querySelector(`[data-card-detail="${CSS.escape(rowCard.id)}"]`)
              ?.scrollIntoView({ block: 'start' });
          }
        }
      }
      return;
    }
    const card = cardById(btn.dataset.id);
    if (!card) return;
    const act = btn.dataset.typeAct;
    if (act === 'goto') gotoCard(card);
    else if (act === 'detail') {
      if (card.archived || categoryKind(card) === 'other') {
        selectedArchivedId = card.id; renderArchivedSettings();
        document.querySelector(`[data-card-detail="${CSS.escape(card.id)}"]`)
          ?.scrollIntoView({ block: 'start' }); return;
      }
      if (isPurposeCard(card)) selectedPurposeId = card.id;
      else if (isGameCard(card)) selectedGameId = card.id;
      else { openEditor(card); return; }
      renderRpg();
      if (!((isPurposeCard(card) || isGameCard(card)) && window.innerWidth >= 700)) {
        document.querySelector(`[data-card-detail="${CSS.escape(card.id)}"]`)
          ?.scrollIntoView({ block: 'start' });
      }
    } else if (act === 'close-detail') {
      await flushDetailDraft(card.id);
      if (selectedArchivedId === card.id) selectedArchivedId = null;
      if (isPurposeCard(card)) selectedPurposeId = null;
      if (isGameCard(card)) selectedGameId = null;
      renderRpg();
    } else if (act === 'open') gotoCard(card);
    else if (act === 'archive' || act === 'restore') {
      if (act === 'restore' && isRoleCard(card) && roleCount() >= MAX_ROLES) {
        toast(limitMessage('roleFull')); return;
      }
      const archivedBefore = card.archived;
      card.archived = act === 'archive'; touchCard(card);
      recordArchiveHistory(card, archivedBefore, card.archived);
      await save(); renderRpg(); renderToday(); renderArchivedSettings();
    }
  };
  $('rpg-purpose-panel').addEventListener('click', typeCardClick);
  $('rpg-game-panel').addEventListener('click', typeCardClick);
  $('settings-archived').addEventListener('click', typeCardClick);
  $('btn-add-purpose').addEventListener('click', () => openPicker('standalone-purpose'));
  $('btn-add-game').addEventListener('click', () => openPicker('standalone-game'));
  $('btn-picker-add-new').addEventListener('click', pickerAddNew);
  $('btn-picker-unmap').addEventListener('click', pickerUnmap);
  window.addEventListener('message', onNautilusMessage);
  $('nautilus-frame')?.addEventListener('load', () => sendCardsToNautilus(true));
  $('btn-picker-cancel').addEventListener('click', closePicker);
  $('picker-search').addEventListener('input', renderPickerList);
  $('picker-list').addEventListener('click', (e) => {
    const unlinkBtn = e.target.closest?.('[data-picker-unlink]');
    if (unlinkBtn) { pickerUnlink(unlinkBtn.dataset.pickerUnlink); return; }
    const btn = e.target.closest?.('[data-picker-option]');
    if (btn && !btn.disabled) pickerChoose(btn.dataset.pickerOption);
  });
  $('cards-view')?.addEventListener('click', async (e) => {
    if (onLifeClick(e)) return;
    const rateBtn = e.target.closest?.('button[data-attention-self-rate]');
    if (rateBtn) {
      const rateCard = cardById(rateBtn.dataset.attentionSelfRate);
      if (rateCard) {
        await selfRateFromAttention(rateCard, Number(rateBtn.dataset.rating),
          { quiet: true });
        renderCardsView(); renderNautilusEvening();
      }
      return;
    }
    const linked = e.target.closest?.('button[data-type-act="goto"]');
    if (linked) { gotoCard(cardById(linked.dataset.id)); return; }
    const btn = e.target.closest?.('button[data-cards-act]');
    if (btn) {
      if (btn.dataset.cardsAct === 'prev') stepCardsView(-1);
      else if (btn.dataset.cardsAct === 'next') stepCardsView(1);
      else if (btn.dataset.cardsAct === 'flip') {
        cardsViewSide = cardsViewSide === 'front' ? 'back' : 'front';
        renderCardsView();
      } else if (btn.dataset.cardsAct === 'open') gotoCard(cardsViewCard());
      return;
    }
    if (e.target.closest?.('[data-cards-face]') &&
        !e.target.closest('button,input,textarea,select,a,label,summary')) {
      cardsViewSide = cardsViewSide === 'front' ? 'back' : 'front';
      renderCardsView();
    }
  });
  $('cards-view')?.addEventListener('keydown', (e) => {
    if (!e.target.closest?.('[data-cards-face]')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      cardsViewSide = cardsViewSide === 'front' ? 'back' : 'front';
      renderCardsView();
      document.querySelector('[data-cards-face]')?.focus();
    } // ArrowLeft/Right handled once by global hotkeys (capture)
  });
  document.addEventListener('click', (e) => {
    const copyBtn = e.target.closest?.('button[data-copy-card]');
    if (copyBtn && !e.target.closest('#rpg-purpose-panel,#rpg-game-panel,#settings-archived')) {
      copyCardMarkdown(cardById(copyBtn.dataset.copyCard)); return;
    }
    const unlinkBtn = e.target.closest?.('[data-unlink-card]');
    if (unlinkBtn) { unlinkCards(cardById(unlinkBtn.dataset.unlinkCard),
      cardById(unlinkBtn.dataset.unlinkOther), unlinkBtn.dataset.unlinkRelation); return; }
    const gotoBtn = e.target.closest?.('button[data-type-act="goto"]');
    if (gotoBtn && e.target.closest('#role-detail')) { gotoCard(cardById(gotoBtn.dataset.id)); return; }
    const btn = e.target.closest?.('[data-open-picker]');
    if (btn) openPicker(btn.dataset.openPicker, btn.dataset.parentId);
  });
  $('btn-add-role').addEventListener('click', () => {
    if (roleCount() >= MAX_ROLES) { toast(limitMessage('roleFull')); return; }
    openEditor(null, { fields: { category: 'Role' } });
  });
  $('role-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hier-act]');
    if (btn) selectRole(btn.dataset.id);
  });
  $('role-detail').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-hier-act]');
    if (!btn) {
      const row = e.target.closest('[data-card-row]');
      if (row && !e.target.closest('button,input,textarea,select,a,label,summary')) {
        const rowCard = cardById(row.dataset.cardRow);
        if (isPurposeCard(rowCard)) { hierPurposeId = rowCard.id; hierGameId = null; renderRoles(); }
        else if (isGameCard(rowCard)) { hierGameId = rowCard.id; renderRoles(); }
      }
      return;
    }
    const card = cardById(btn.dataset.id);
    const act = btn.dataset.hierAct;
    if (act === 'select-role') selectRole(btn.dataset.id);
    else if (act === 'crumb-roles') { hierPurposeId = null; hierGameId = null; renderRoles(); }
    else if (act === 'crumb-role') selectRole(btn.dataset.id);
    else if (act === 'select-purpose') {
      hierPurposeId = btn.dataset.id; hierGameId = null; renderRoles();
    } else if (act === 'back-purposes') {
      hierPurposeId = null; hierGameId = null; renderRoles();
    } else if ((act === 'view-purpose' || act === 'view-game') && card) gotoCard(card);
    else if (act === 'select-game' && card) { hierGameId = card.id; renderRoles(); }
    else if (act === 'goto-role' && card) gotoCard(card);
    else if (act === 'open' || act === 'open-game') gotoCard(card);
 else if (act === 'add-purpose') openPicker('role-purpose', btn.dataset.id);
    else if (act === 'add-game') openPicker('purpose-game', btn.dataset.id);
    else if (act === 'add-role') openPicker('purpose-role', btn.dataset.id); else if (act === 'attach-purpose' && card) {
      await setLink(card, 'roleIds', selectedRoleId, true); renderRoles();
    } else if (act === 'attach-game' && card) {
      await setLink(card, 'purposeIds', hierPurposeId, true); renderRoles();
    }
  });
  $('f-category').addEventListener('input', (e) => {
    const card = cardById($('f-id').value);
    renderLinkEditor('f', card, e.target.value);
  });
  // Caps while ticking: Role -> Purposes at 4, Purpose -> Games at 2.
  for (const prefix of ['f']) { // v3.30: 'ie' inline editor removed in v3.29; wiring it crashed init
    for (const suffix of ['', '-game']) {
      $(prefix + suffix + '-links').addEventListener('change', () => {
        const wrap = $(prefix + suffix + '-links-wrap');
        const cap = wrap.dataset.mode === 'role-purposes'
          ? { max: MAX_PURPOSES_PER_ROLE, label: 'limits.purposes', full: 'purposeFull' }
          : wrap.dataset.mode === 'purpose-games'
            ? { max: MAX_GAMES_PER_PURPOSE, label: 'limits.games', full: 'gameFull' }
            : null;
        if (!cap) return;
        const boxes = [...$(prefix + suffix + '-links').querySelectorAll('input[type="checkbox"]')];
        const checked = boxes.filter((b) => b.checked).length;
        boxes.forEach((b) => { b.disabled = !b.checked && checked >= cap.max; });
        const note = $(prefix + suffix + '-links-note');
        if (note) note.textContent = t(cap.label, { count: checked, max: cap.max }) +
          (checked >= cap.max ? ' — ' + limitMessage(cap.full) : '');
      });
    }
  }

  document.addEventListener('input', (e) => {
    const fieldEl = e.target.closest?.('[data-detail-field]');
    if (fieldEl) updateDetailDraftField(fieldEl.dataset.detailCard,
      fieldEl.dataset.detailField, fieldEl.value);
  });
  document.addEventListener('click', async (e) => {
    const retryBtn = e.target.closest?.('[data-detail-retry]');
    if (retryBtn) { await saveDetailCard(retryBtn.dataset.detailRetry); return; }
    // Click/tap outside a detail field flushes its pending autosave.
    if (!e.target.closest?.('[data-detail-field]')) flushAllDetailDrafts();
  });
  document.addEventListener('focusout', (e) => {
    const fieldEl = e.target.closest?.('[data-detail-field]');
    if (fieldEl) flushDetailDraft(fieldEl.dataset.detailCard);
  });
  window.addEventListener('beforeunload', flushAllDetailDrafts);
  window.addEventListener('pagehide', flushAllDetailDrafts);
  window.addEventListener('storage', (e) => {
    if (e.key !== MIRROR_KEY || !state) return;
    const mirror = readMirror();
    if (!mirror || mirror.t <= (state.savedAt || 0)) return;
    if ([...detailDrafts.values()].some((d) => d.dirty)) return;
    state = normalizeState(mirror.state);
    renderToday(); renderDeck(); renderRoles(); renderAttention();
    renderCardsView(); renderPrintSummary(); renderStorageInfo();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllDetailDrafts();
  });
  document.addEventListener('change', async (e) => {
    const fieldEl = e.target.closest?.('[data-detail-field]');
    if (fieldEl) {
      // Blur/change flushes the autosave immediately.
      updateDetailDraftField(fieldEl.dataset.detailCard,
        fieldEl.dataset.detailField, fieldEl.value);
      await flushDetailDraft(fieldEl.dataset.detailCard);
      return;
    }
    const linkEl = e.target.closest?.('[data-detail-link]');
    if (!linkEl) return;
    const card = cardById(linkEl.dataset.cardId);
    const other = cardById(linkEl.value);
    if (!card || !other) return;
    const mode = linkEl.dataset.detailLink;
    if (linkEl.checked) {
      if ((mode === 'role-purpose' || mode === 'purpose-role') &&
          purposeCountForRole(mode === 'role-purpose' ? card.id : other.id) >= MAX_PURPOSES_PER_ROLE) {
        toast(limitMessage('purposeFull')); renderRpg(); return;
      }
      if ((mode === 'purpose-game' || mode === 'game-purpose') &&
          gameCountForPurpose(mode === 'purpose-game' ? card.id : other.id) >= MAX_GAMES_PER_PURPOSE) {
        toast(limitMessage('gameFull')); renderRpg(); return;
      }
    }
    if (mode === 'role-purpose') await setLink(other, 'roleIds', card.id, linkEl.checked);
    else if (mode === 'purpose-role') await setLink(card, 'roleIds', other.id, linkEl.checked);
    else if (mode === 'purpose-game') await setLink(other, 'purposeIds', card.id, linkEl.checked);
    else if (mode === 'game-purpose') await setLink(card, 'purposeIds', other.id, linkEl.checked);
    const scrollState = captureScrollState();
    await save(); renderRpg(); renderToday();
    focusNextWaiting(scrollState, isGameCard(card) ? 'game' : 'purpose');
  });
  /* Journal is append-only: add new entries and search; existing
     entries are read-only and are never edited or deleted. */
  document.addEventListener('submit', async (e) => {
    const addForm = e.target.closest?.('.journal-form');
    if (!addForm) return;
    e.preventDefault();
    const card = cardById(addForm.dataset.cardId);
    if (!card) return;
    const text = String(new FormData(addForm).get('text') || '').trim();
    if (!text) return;
    const scrollState = captureScrollState();
    await addJournalEntry(card, text);
    toast(t('journal.added'));
    if (!$('view-game').hidden && isGameCard(card) && selectedGameId === card.id) {
      const next = firstWaitingGame();
      if (next) selectedGameId = next.id;
      rerenderJournalHosts();
      focusNextWaiting(scrollState, 'game');
    } else {
      rerenderJournalHosts();
      restoreScrollState(scrollState);
    }
  });
  document.addEventListener('input', (e) => {
    const input = e.target.closest?.('.journal-search');
    if (!input) return;
    journalQuery = input.value;
    const cardId = input.dataset.cardId;
    rerenderJournalHosts();
    const next = document.querySelector(
      `.journal-search[data-card-id="${CSS.escape(cardId)}"]`);
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });
  $('card-form').addEventListener('submit', submitCard);
  $('card-form').addEventListener('input', () =>
    refreshEditorDefaultUi('f', dialogDefaultBaseline, dialogDefaultFields));
  $('f-category').addEventListener('input', updateWhyEditorVisibility);
  $('btn-cancel-card').addEventListener('click', () => $('card-dialog').close());

  for (const id of ['print-layout', 'print-scope', 'print-sides']) {
    $(id).addEventListener('change', renderPrintSummary);
  }
  $('btn-print').addEventListener('click', async () => {
    buildPrintArea(); window.print();
  });

  $('setting-theme').addEventListener('change', (e) => {
    localStorage.setItem(LS_THEME, e.target.value); applyTheme();
  });
  $('setting-language').addEventListener('change', async (e) => {
    localStorage.setItem(LS_LANG, e.target.value);
    await applyLanguage();
    renderToday(); renderDeck(); renderRoles(); renderAttention(); renderPrintSummary(); renderStorageInfo();
   
    // Only the UI language changes; card/journal text stays as written.
  });
  $('btn-guide-next').addEventListener('click', () => guideMove(1));
  $('btn-guide-back').addEventListener('click', () => guideMove(-1));
  $('btn-guide-skip').addEventListener('click', endGuide);
  $('guide-backdrop').addEventListener('click', endGuide);
  $('btn-replay-guide').addEventListener('click', () => startGuide(true));
  wireTooltips();
  $('btn-export').addEventListener('click', exportBackup);
  $('import-file').addEventListener('change', async (e) => {
    if (e.target.files[0]) {
      await importBackup(e.target.files[0], $('import-mode').value);
      renderToday(); renderDeck(); renderRoles(); renderAttention(); renderStorageInfo();
    }
    e.target.value = '';
  });
  $('btn-reset-template').addEventListener('click', async () => {
    if (confirm(t('settings.confirmReset'))) { await startWith(templateCards()); showView('settings'); }
  });
  $('btn-clear').addEventListener('click', async () => {
    if (!confirm(t('settings.confirmClear'))) return;
    await storageClear();
    localStorage.removeItem(LS_GUIDE);
    try { localStorage.removeItem(NAU_LS_KEY); } catch { /* ignore */ }
    // Unload the planner: reloading it here would write its demo todos
    // into the store before the new start is chosen.
    $('nautilus-frame').removeAttribute('src');
    nauFrameSeeded = false; nauCardsSig = '';
    clearStart();
    state = emptyState();
    toast(t('toast.cleared'));
    showView('onboarding');
  });
}

/* ---------- new versions ----------
   The page runs from a saved copy, so a new release used to appear only
   after an extra reload. Now an untouched page refreshes by itself, and a
   page in use gets a message with a button, never a surprise reload. */
function watchForUpdate() {
  const sw = navigator.serviceWorker;
  let touched = false, updating = !!sw.controller; // first install is not an update
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart'])
    document.addEventListener(type, () => { touched = true; }, { passive: true, capture: true, once: true });
  const reload = async () => { flushAllDetailDrafts(); await save(); location.reload(); };
  sw.addEventListener('controllerchange', () => {
    if (!updating) { updating = true; return; }
    const inUse = touched || document.activeElement === $('nautilus-frame') ||
      document.querySelector('dialog[open]');
    if (!inUse) { reload(); return; }
    toast(t('update.ready'), { label: t('update.reload'), run: reload });
    clearTimeout(toastTimer); // stays until used or replaced
  });
  sw.register('sw.js').then((reg) => {
    // An app left open for days also looks for a new version.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {});
    });
  }).catch(() => {});
}

async function init() {
  applyTheme();
  await loadAllLocales();
  state = normalizeState(await storageGet());
  await applyLanguage();
  wire();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if (!state.onboarded) start = readStartDraft(); // continue after a refresh
  showView(state.onboarded ? 'today' : 'onboarding');
  await save(); // persist v1 -> v2 migration (per-language texts, settings)
 
  if ('serviceWorker' in navigator) {
    watchForUpdate();
  }
}
document.addEventListener('DOMContentLoaded', init);
