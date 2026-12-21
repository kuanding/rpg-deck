'use strict';
/* RPG Deck v3.24.0 — local-first open-ended index-card sessions.
   No importance rating: only daily self-rating + journal drive ordering.
   Structure limits: max 8 Roles, 4 Purposes per Role, 2 Games per Purpose.
   Legacy card.rating is preserved in storage/export but never shown or used.
   Card text is stored per language (card.texts[locale]); the original is
   Legacy per-language texts are preserved in storage/export, but only
   the UI is translated: user card/journal text is shown exactly as
   written (source/original), never auto-translated. Bundled example
   template cards may show their bundled text in the UI language. */

const APP_VERSION = '3.24.0';
const SUPPORTED = ['en', 'zh-TW', 'ja', 'ko', 'th'];
const TEXT_FIELDS = ['title', 'category', 'whyMatters', 'front', 'back', 'obstacle', 'ifThen'];
const FIELD_LIMITS = { title: 120, category: 40, whyMatters: 400, front: 600, back: 600, obstacle: 200, ifThen: 200 };
const LS_THEME = 'rpg-deck:theme';
const LS_LANG = 'rpg-deck:lang';
const LS_GUIDE = 'rpg-deck:guide-seen';
const ROLE_SORTS = ['attention', 'self-asc', 'journal-stale', 'name'];
const ATTENTION_FILTERS = ['all', 'role', 'purpose', 'game'];
const SESSION_ORDERS = ['attention', 'hierarchy', 'random'];
const MAX_ROLES = 8;
const MAX_PURPOSES_PER_ROLE = 4;
const MAX_GAMES_PER_PURPOSE = 2;
const SESSION_SCOPES = ['all', 'game', 'role', 'purpose'];
const COOLDOWN_DAYS = 2; // updated cards rest 2 calendar days

let allLocales = {};      // code -> UI strings + template
let locale = {};          // active UI strings
let localeCode = 'en';
let state = null;         // {schemaVersion, cards:[], checkins:{}, onboarded, settings}
let currentIndex = 0;
let flipped = false;
let editing = null;       // inline editor session {cardId, snapshot, draft, timer}
let guide = null;         // guided tour session {steps, index, returnFocus}
let pendingAdvance = null; // {timer, cardId, targetId, queueDone} during feedback
let sessionResumePending = true; // first active ensure after load/import
let reviewingSummary = false; // user chose Review on the session summary
let explicitOpenCardId = ''; // one card opened directly from the RPG tab
let reviewCooling = false; // explicit opt-in only: cycle cooling Games
let selfDrafts = new Map(); // cardId -> unsaved Today self-rating/journal draft
let detailDrafts = new Map(); // cardId -> explicit-save detail draft {snapshot,draft,dirty,savedAt,saving}
let rpgMode = 'role'; // last Role/Purpose/Game top tab (legacy RPG destination)
const RPG_MODES = ['role', 'purpose', 'game'];
let selectedRoleId = null;     // hierarchy navigation: chosen Role
let selectedPurposeId = null;  // hierarchy navigation: drilled-in Purpose
let journalQuery = '';         // search filter inside a card's journal
let selectedArchivedId = null; // archived/other card open in Settings
let attentionJournalId = null; // card whose journal quick-add is open in a type-card view

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const clone = (v) => JSON.parse(JSON.stringify(v));
const todayKey = () => {
  const d = new Date();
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
async function storageGet() {
  try {
    const db = await idb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try { const raw = localStorage.getItem('rpg-deck:state'); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  }
}
async function storageSet(value) {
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
  try { localStorage.removeItem('rpg-deck:state'); } catch { /* ignore */ }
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
      continue; // Simplified falls through; never silently serve Traditional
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
  $('setting-language').value = localStorage.getItem(LS_LANG) || 'system';
  if (state) {
    $('setting-auto-advance').checked = autoAdvance();
  }
  if (guide) renderGuideStep();
}

/* ---------- theme ---------- */
function applyTheme() {
  const saved = localStorage.getItem(LS_THEME) || 'system';
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;
  $('setting-theme').value = saved;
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
function defaultFieldsFor(card, values) {
  return relevantDefaultFields(card).filter((f) =>
    isDefaultField(card, f, values ? values[f] : undefined));
}
function defaultValueClass(card, field, value) {
  return isDefaultField(card, field, value) ? ' is-default-value' : '';
}
function defaultLegendHtml(card, values) {
  const fields = defaultFieldsFor(card, values);
  return `<p class="default-legend" data-default-legend="${esc(card.id)}" data-tip="tip.defaultValue"${fields.length ? '' : ' hidden'}>` +
    `<span class="default-legend-swatch" aria-hidden="true"></span>${esc(t('card.defaultLegend'))}</p>`;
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
  return { schemaVersion: 16, cards: [], checkins: {}, onboarded: false, session: null,
    nautilus: normalizeNautilus(null),
    settings: { autoAdvance: true, roleSort: 'attention',
      attentionFilter: 'game', rpgMode: 'role', sessionOrder: 'attention', sessionScope: 'game',
      gamesDefaultV34: true } };
}
function normalizeSession(raw, cards = []) {
  if (!raw || typeof raw !== 'object') return null;
  const ids = new Set(cards.map((c) => c.id));
  const clean = (v) => cleanIdList(v).filter((id) => !ids.size || ids.has(id));
  const queueIds = clean(raw.queueIds);
  if (!queueIds.length) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 120) : uid(),
    startedAt: String(raw.startedAt || '').slice(0, 40) || new Date().toISOString(),
    updatedAt: String(raw.updatedAt || '').slice(0, 40) || new Date().toISOString(),
    endedAt: String(raw.endedAt || '').slice(0, 40) || '',
    exhaustedAt: String(raw.exhaustedAt || '').slice(0, 40) || '',
    order: SESSION_ORDERS.includes(raw.order) ? raw.order
      : raw.order === 'deck' ? 'hierarchy' : 'attention',
    // Legacy Daily-only sessions migrate to the Games queue.
    scope: SESSION_SCOPES.includes(raw.scope) ? raw.scope : 'game',
    queueIds,
    index: Number.isFinite(raw.index)
      ? Math.min(queueIds.length - 1, Math.max(0, Math.round(raw.index))) : 0,
    reviewCooling: raw.reviewCooling === true,
    seenIds: clean(raw.seenIds), ratedIds: clean(raw.ratedIds),
    skippedIds: clean(raw.skippedIds), journalEntryIds: cleanIdList(raw.journalEntryIds),
  };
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
  s.onboarded = raw.onboarded === true;
  if (typeof raw.settings?.autoAdvance === 'boolean') {
    s.settings.autoAdvance = raw.settings.autoAdvance;
  }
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
  if (SESSION_ORDERS.includes(raw.settings?.sessionOrder)) {
    s.settings.sessionOrder = raw.settings.sessionOrder;
  } else if (raw.settings?.sessionOrder === 'deck') {
    s.settings.sessionOrder = 'hierarchy'; // Deck itself is hierarchy-ordered now
  } else if (raw.settings?.sessionOrder === 'importance') {
    s.settings.sessionOrder = 'attention';
  }
  if (SESSION_SCOPES.includes(raw.settings?.sessionScope)) {
    s.settings.sessionScope = raw.settings.sessionScope;
  }
  // v3.4 one-time migration: Games are the default rating queue.
  // Older data had no explicit-default marker, so move it to Games once;
  // after that, any scope the user picks (including All) is preserved.
  const gamesDefaultMigrated = raw.settings?.gamesDefaultV34 !== true;
  if (gamesDefaultMigrated) s.settings.sessionScope = 'game';
  s.settings.gamesDefaultV34 = true;
  s.nautilus = normalizeNautilus(raw.nautilus);
  s.session = normalizeSession(raw.session, s.cards);
  if (gamesDefaultMigrated && s.session) {
    const gameIds = new Set(s.cards.filter((c) => !c.archived && isGameCard(c))
      .map((c) => c.id));
    s.session.scope = 'game';
    s.session.queueIds = s.session.queueIds.filter((id) => gameIds.has(id));
    s.session.index = Math.min(s.session.index || 0,
      Math.max(0, s.session.queueIds.length - 1));
    if (!s.session.queueIds.length) s.session = null; // rebuilt as Games
  }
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

/* ---------- open-ended Today session ----------
   There is no fixed daily set and no finish line: a session is a queue
   built from the chosen scope/order (Games by default). The user goes
   through as many cards as they feel like, ends any time, and can resume
   later — the queue and session counts persist in state.session. All
   live Games rotate regardless of any legacy daily/parking flag;
   archived cards are excluded. Purpose/Role
   cards are reflection cards, not part of the default rating queue. */
function sessionScopeCards(scope = sessionScopeMode()) {
  const cards = liveCards();
  if (['role', 'purpose', 'game'].includes(scope)) {
    return cards.filter((c) => categoryKind(c) === scope);
  }
  return cards;
}
function hierarchyQueue(cards) {
  const allowed = new Set(cards.map((c) => c.id));
  const out = [], seen = new Set();
  const push = (card) => {
    if (card && allowed.has(card.id) && !seen.has(card.id)) {
      seen.add(card.id); out.push(card);
    }
  };
  const byAttention = (a, b) => compareRoles(a, b, 'attention');
  for (const role of cards.filter(isRoleCard).sort(byAttention)) {
    push(role);
    for (const purpose of purposesForRole(role.id)) {
      push(purpose);
      gamesForPurpose(purpose.id).forEach(push);
    }
  }
  cards.filter(isPurposeCard).sort(byAttention).forEach((purpose) => {
    push(purpose); gamesForPurpose(purpose.id).forEach(push);
  });
  cards.filter(isGameCard).sort(byAttention).forEach(push);
  cards.forEach(push); // anything else, in stored order
  return out;
}
function buildSessionQueue(order = sessionOrderMode(), scope = sessionScopeMode()) {
  const cards = sessionScopeCards(scope);
  let ordered;
  if (order === 'attention') {
    ordered = cards.map((card) => attentionInfo(card)).sort(compareAttention)
      .map((info) => info.card);
  } else if (order === 'hierarchy') {
    ordered = hierarchyQueue(cards);
  } else if (order === 'random') {
    ordered = [...cards];
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  } else {
    ordered = hierarchyQueue(cards);
  }
  // 2-day rotation: Games updated within the last 2 calendar days rest.
  // Normal queues contain waiting cards only, in every order/scope. When
  // no Games wait, Today shows its done/cooling state instead of cycling
  // cards already rated today; cooling Games return only after the user
  // explicitly chooses Review cooling cards (or opens one directly).
  const infos = new Map(ordered.map((c) => [c.id, attentionInfo(c)]));
  return ordered.filter((c) => !infos.get(c.id).cooling).map((c) => c.id);
}
function coolingGameCards(scope = sessionScopeMode()) {
  const memo = new Map();
  return sessionScopeCards(scope)
    .filter((card) => isGameCard(card))
    .map((card) => attentionInfo(card, new Date(), memo))
    .filter((info) => info.cooling)
    .sort((a, b) => a.nextEligibleKey.localeCompare(b.nextEligibleKey) ||
      a.card.order - b.card.order)
    .map((info) => info.card);
}
function startSession(order = sessionOrderMode(), scope = sessionScopeMode()) {
  const now = new Date().toISOString();
  state.session = {
    id: uid(), startedAt: now, updatedAt: now, endedAt: '', exhaustedAt: '',
    order, scope, reviewCooling: false,
    queueIds: buildSessionQueue(order, scope), index: 0,
    seenIds: [], ratedIds: [], skippedIds: [], journalEntryIds: [],
  };
  currentIndex = 0; flipped = false; reviewingSummary = false;
  explicitOpenCardId = ''; reviewCooling = false;
  sessionResumePending = false;
  return state.session;
}
function ensureSession() {
  if (!state) return null;
  if (!state.session) {
    if (!state.cards.length) return null;
    return startSession();
  }
  const session = state.session;
  const ids = new Set(liveCards().map((c) => c.id));
  session.queueIds = session.queueIds.filter((id) => ids.has(id));
  session.seenIds = session.seenIds.filter((id) => ids.has(id));
  session.ratedIds = session.ratedIds.filter((id) => ids.has(id));
  session.skippedIds = session.skippedIds.filter((id) => ids.has(id));
  reviewCooling = session.reviewCooling === true;
  if (!session.endedAt && !session.exhaustedAt && state.cards.length) {
    // Normal rotation never auto-presents a cooling Game. Replenish all
    // waiting cards in scope; preserve one explicitly opened card, and
    // preserve the cooling queue only in explicit review mode. If no
    // Games wait (Games scope), the queue is legitimately empty and
    // Today renders the done/cooling summary.
    const currentId = session.queueIds[session.index || 0];
    const memo = new Map();
    const isCooling = (id) => {
      const card = cardById(id);
      return !!card && attentionInfo(card, new Date(), memo).cooling;
    };
    if (reviewCooling) {
      const desired = coolingGameCards(session.scope).map((c) => c.id);
      session.queueIds = desired;
      session.index = Math.max(0, desired.indexOf(currentId));
    } else {
      const desired = buildSessionQueue(session.order, session.scope);
      const desiredSet = new Set(desired);
      const explicitId = explicitOpenCardId && ids.has(explicitOpenCardId)
        ? explicitOpenCardId : '';
      // Rebuild in the current sort order (oldest update first for the
      // Attention order), so a just-updated card sinks to the bottom of
      // the queue instead of keeping its stale position. An explicitly
      // opened card stays reachable at the front.
      const kept = explicitId && !desiredSet.has(explicitId)
        ? [explicitId, ...desired] : [...desired];
      session.queueIds = kept;
      const anchor = explicitId || (desiredSet.has(currentId) ? currentId : desired[0]);
      session.index = Math.max(0, kept.indexOf(anchor));
    }
    sessionResumePending = false;
  }
  session.index = Math.min(Math.max(session.index || 0, 0),
    Math.max(0, session.queueIds.length - 1));
  currentIndex = session.index;
  return session;
}
const sessionCards = () => {
  const session = ensureSession();
  return session ? session.queueIds.map(cardById).filter(Boolean) : [];
};
const currentSessionCard = () => sessionCards()[currentIndex] || null;
function touchSession() {
  // Do NOT call ensureSession() here: it restores currentIndex from
  // session.index, which would undo the move/advance the caller just
  // made and strand the user on the same card.
  const session = state?.session;
  if (!session) return null;
  session.index = currentIndex;
  session.updatedAt = new Date().toISOString();
  return session;
}
function markSessionSeen(card) {
  const session = ensureSession();
  if (session && card && !session.seenIds.includes(card.id)) {
    session.seenIds.push(card.id);
  }
}
function sessionStats() {
  const session = ensureSession();
  if (!session) return { seen: 0, rated: 0, skipped: 0, journals: 0,
    average: null, ratings: [] };
  const ratings = session.ratedIds
    .map((id) => selfRatingRecord(id)?.rating)
    .filter((value) => Number.isFinite(value));
  return {
    seen: session.seenIds.length,
    rated: ratings.length,
    skipped: session.skippedIds.filter((id) => !session.ratedIds.includes(id)).length,
    journals: session.journalEntryIds.length,
    average: ratings.length
      ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null,
    ratings,
  };
}
function jumpToCardInSession(card, flip = false) {
  if (!card) return false;
  let session = ensureSession();
  if (!session) session = startSession();
  session.endedAt = ''; session.exhaustedAt = '';
  session.reviewCooling = false; reviewCooling = false;
  explicitOpenCardId = card.id;
  let idx = session.queueIds.indexOf(card.id);
  if (idx < 0) {
    // Opening a card from Roles/Attention always works, whatever the
    // session scope: insert it right after the current card.
    idx = Math.min(session.queueIds.length, currentIndex + 1);
    session.queueIds.splice(idx, 0, card.id);
  }
  currentIndex = idx; flipped = flip; reviewingSummary = false;
  sessionResumePending = false; // explicit open wins over resume rotation
  touchSession(); // before ensureSession in markSessionSeen, or an
  // out-of-scope Role/Purpose insert would be pruned as not desired
  markSessionSeen(card); touchSession();
  return true;
}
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
const autoAdvance = () => state?.settings?.autoAdvance !== false; // default on
const roleSortMode = () => ROLE_SORTS.includes(state?.settings?.roleSort)
  ? state.settings.roleSort : 'attention'; // default: needs attention first
const attentionFilterMode = () => ATTENTION_FILTERS.includes(state?.settings?.attentionFilter)
  ? state.settings.attentionFilter : 'game'; // default Games: one chain, not Role+Purpose+Game x3
const sessionOrderMode = () => SESSION_ORDERS.includes(state?.settings?.sessionOrder)
  ? state.settings.sessionOrder : 'attention';
const sessionScopeMode = () => SESSION_SCOPES.includes(state?.settings?.sessionScope)
  ? state.settings.sessionScope : 'game';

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
  } else if (['roles', 'deck', 'cards', 'structure', 'hierarchy', 'all'].includes(name)) {
    name = 'role';
  }
  if (RPG_MODES.includes(name)) setRpgMode(name);
  for (const v of ['onboarding', 'today', 'role', 'purpose', 'game', 'settings']) {
    $('view-' + v).hidden = v !== name;
  }
  document.querySelectorAll('.tabs [data-view]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === name));
  });
  if (name === 'today') renderToday();
  if (RPG_MODES.includes(name)) renderRpg();
  if (name === 'settings') { renderStorageInfo(); renderPrintSummary(); renderArchivedSettings(); }
  if (focusPrint) $('settings-print')?.scrollIntoView({ block: 'start' });
  if (name === 'today') maybeAutoGuide();
}
function gotoCard(card) {
  if (!card) return;
  if (card.archived || categoryKind(card) === 'other') {
    selectedArchivedId = card.id; showView('settings'); return;
  }
  const kind = categoryKind(card);
  if (!RPG_MODES.includes(kind)) return;
  if (kind === 'role') { selectedRoleId = card.id; selectedPurposeId = null; selectedGameId = null; }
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
  if (kind === 'today') {
    el = document.querySelector('#today-self [data-self-rating]') || $('flip-card');
  } else if (kind === 'purpose') {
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

function renderCardFace(card) {
  const isEditingThis = editing && editing.cardId === card.id;
  const fields = isEditingThis ? editing.draft : displayText(card).fields;
  $('card-category').textContent = fields.category || '';
  const structureEl = $('card-structure');
  structureEl.textContent = '';
  structureEl.hidden = true;
  $('card-title').textContent = fields.title;
  const isPurpose = categoryKind({ category: fields.category, texts: {} }) === 'purpose';
  $('card-why-wrap').hidden = !isPurpose;
  $('card-why-text').textContent = fields.whyMatters || '';
  $('card-why-text').dataset.placeholder = t('card.emptyWhyMatters');
  $('card-front-text').textContent = fields.front;
  $('card-back-text').textContent = fields.back;
  $('card-obstacle').textContent = fields.obstacle;
  $('card-ifthen').textContent = fields.ifThen;
  $('card-obstacle-wrap').hidden = !fields.obstacle;
  $('card-ifthen-wrap').hidden = !fields.ifThen;
  const faceFields = { title: 'card-title', whyMatters: 'card-why-text',
    front: 'card-front-text', back: 'card-back-text',
    obstacle: 'card-obstacle', ifThen: 'card-ifthen' };
  for (const [field, id] of Object.entries(faceFields)) {
    $(id).classList.toggle('is-default-value',
      isDefaultField(card, field, fields[field]));
  }
  const legend = $('card-default-legend');
  if (legend) {
    const hasDefault = defaultFieldsFor(card, fields).length > 0;
    legend.hidden = !hasDefault;
    legend.innerHTML = hasDefault
      ? `<span class="default-legend-swatch" aria-hidden="true"></span>${esc(t('card.defaultLegend'))}` : '';
  }
  $('flip-card').setAttribute('aria-label', fields.title + ' — ' + t('today.flipHint'));
  $('card-front-text').dataset.placeholder = t('card.emptyFront');
  $('card-back-text').dataset.placeholder = t('card.emptyBack');
  const fieldLabels = { title: 'card.title', category: 'card.category',
    whyMatters: 'card.whyMatters', front: 'card.front', back: 'card.back',
    obstacle: 'card.obstacle', ifThen: 'card.ifThen' };
  document.querySelectorAll('[data-edit-field]').forEach((el) => {
    const field = el.dataset.editField;
    el.setAttribute('aria-label', t('card.editFieldLabel', { field: t(fieldLabels[field]) }) +
      (isDefaultField(card, field, fields[field]) ? ' — ' + t('card.defaultValue') : ''));
  });
}
function ratedTodayCards(cards = sessionCards()) {
  const ratings = checkin().selfRatings;
  return cards.filter((card) => Number.isFinite(ratings[card.id]?.rating));
}
function todayJournalEntry(card) {
  const record = selfRatingRecord(card.id);
  return (card.journal || []).find((entry) => entry.id === record?.journalEntryId) ||
    (card.journal || []).find((entry) =>
      entry.kind === 'daily-self-rating' && entry.dateKey === todayKey()) || null;
}
function selfDraft(card) {
  if (!selfDrafts.has(card.id)) {
    const record = selfRatingRecord(card.id);
    const entry = todayJournalEntry(card);
    const reflection = ['role', 'purpose'].includes(categoryKind(card))
      ? todayReflectionEntry(card) : null;
    selfDrafts.set(card.id, {
      rating: ['role', 'purpose'].includes(categoryKind(card)) ? null : (record?.rating ?? null),
      text: '', dirty: false, appendedKey: '', appendedEntryId: '',
    });
  }
  return selfDrafts.get(card.id);
}
function todayReflectionEntry(card) {
  return (card.journal || []).find((entry) =>
    entry.kind === 'reflection' && entry.dateKey === todayKey()) || null;
}
function renderDerivedPanel(card, panel) {
  const info = attentionSelfInfo(card);
  const entry = todayReflectionEntry(card);
  const draft = selfDraft(card);
  const score = info.average == null ? '—' : formatRatingValue(info.average, true);
  const sig = ['derived', card.id, localeCode, entry?.updatedAt || '',
    info.average ?? '', info.childCount, draft.dirty ? 'dirty' : 'clean'].join(':');
  if (panel.dataset.sig === sig && panel.innerHTML) return;
  panel.dataset.sig = sig;
  panel.innerHTML = `
    <div class="self-head"><div>
      <h3 id="today-self-title">${esc(t('today.derivedTitle'))}</h3>
      <p class="muted small">${esc(t('today.derivedHelp'))}</p>
    </div></div>
    <p class="derived-score" data-tip="tip.fieldDerivedScore"><strong>${esc(score)} / 9</strong>
      <span class="muted small">${esc(info.average == null
        ? t('today.derivedNone') : t('today.derivedFrom', { count: info.childCount }))}</span></p>
    <details class="self-journal-details" open>
      <summary data-tip="tip.fieldReflection">${esc(t('today.reflectionLabel'))}</summary>
      <label class="self-journal-label" data-tip="tip.fieldReflection"><span class="sr-only">${esc(t('today.reflectionLabel'))}</span>
        <textarea id="self-journal-text" rows="3" maxlength="2000"
          placeholder="${esc(t('today.reflectionPlaceholder'))}">${esc(draft.text)}</textarea></label>
    </details>
    <div class="row wrap self-actions">
      <button type="button" id="btn-save-self" class="primary" data-tip="tip.saveReflection">${esc(t('today.saveReflectionNext'))}</button>
    </div>`;
}
function renderSelfPanel(card) {
  const panel = $('today-self');
  if (['role', 'purpose'].includes(categoryKind(card))) {
    renderDerivedPanel(card, panel); return;
  }
  const record = selfRatingRecord(card.id);
  const entry = todayJournalEntry(card);
  const draft = selfDraft(card);
  if (!draft.dirty) draft.rating = record?.rating ?? null;
  const sig = [card.id, localeCode, record?.updatedAt || '', entry?.updatedAt || '',
    record?.rating ?? '', draft.dirty ? 'dirty' : 'clean'].join(':');
  if (panel.dataset.sig === sig && panel.innerHTML) return;
  panel.dataset.sig = sig;
  const ratingButtons = Array.from({ length: 10 }, (_, value) =>
    `<button type="button" class="self-rating-btn${draft.rating === value ? ' selected' : ''}"
      data-self-rating="${value}" aria-pressed="${draft.rating === value}"
      aria-label="${esc(t('today.selfRatingLabel'))} ${value}">${value}</button>`).join('');
  panel.innerHTML = `
    <div class="self-head">
      <div>
        <h3 id="today-self-title">${esc(t('today.selfTitle'))}</h3>
        <p class="muted small">${esc(t('today.selfHelp'))}</p>
      </div>
    </div>
    ${record ? `<p class="muted small self-state">${esc(t('today.selfRatedState',
      { rating: formatRatingValue(record.rating, false) }))}</p>` : ''}
    <div class="self-rating-row" role="group" aria-label="${esc(t('today.selfRatingLabel'))}"
      data-tip="tip.selfRating">${ratingButtons}</div>
    <div class="self-scale muted small"><span>${esc(t('today.selfLow'))}</span><span>${esc(t('today.selfHigh'))}</span></div>
    <details class="self-journal-details"${draft.text || window.matchMedia('(min-width:700px)').matches ? ' open' : ''}>
      <summary data-tip="tip.fieldJournal">${esc(t('today.selfJournalLabel'))}</summary>
      <label class="self-journal-label" data-tip="tip.fieldJournal"><span class="sr-only">${esc(t('today.selfJournalLabel'))}</span>
        <textarea id="self-journal-text" rows="2" maxlength="2000"
          placeholder="${esc(t('today.selfJournalPlaceholder'))}">${esc(draft.text)}</textarea></label>
    </details>
    <div class="row wrap self-actions">
      <button type="button" id="btn-save-self" class="primary" data-tip="tip.saveSelf">${esc(t(record ? 'today.updateSelf' : 'today.saveSelf'))}</button>
      ${record ? `<button type="button" id="btn-clear-self">${esc(t('today.clearSelf'))}</button>` : ''}
    </div>`;
}
function rotationInfo() {
  // Rotation counts are Games only, whatever the session scope: cooling
  // applies to Games, so counting Roles/Purposes as "waiting" would make
  // e.g. "0 waiting · 20 cooling" impossible to interpret.
  const memo = new Map();
  const games = liveCards().filter((card) => isGameCard(card));
  let waiting = 0;
  const coolingInfos = [];
  for (const card of games) {
    const info = attentionInfo(card, new Date(), memo);
    if (info.cooling) coolingInfos.push(info); else waiting++;
  }
  coolingInfos.sort((a, b) => a.nextEligibleKey.localeCompare(b.nextEligibleKey));
  const nextReturnKey = coolingInfos[0]?.nextEligibleKey || '';
  return { total: games.length, waiting, cooling: coolingInfos.length,
    nextReturnKey,
    nextReturnCount: nextReturnKey
      ? coolingInfos.filter((i) => i.nextEligibleKey === nextReturnKey).length : 0 };
}
function rotationCounts() {
  const { waiting, cooling } = rotationInfo();
  return { waiting, cooling };
}
function isDoneCoolingState() {
  const session = state?.session;
  if (!session || reviewCooling || explicitOpenCardId) return false;
  if (session.scope !== 'game') return false;
  const info = rotationInfo();
  return info.total > 0 && info.waiting === 0 && info.cooling > 0;
}
function formatDateKey(key) {
  if (!key) return '';
  return new Intl.DateTimeFormat(localeCode,
    { weekday: 'short', month: 'long', day: 'numeric' })
    .format(new Date(key + 'T12:00:00'));
}
function renderTodaySummary(cards) {
  const session = ensureSession();
  const stats = sessionStats();
  const doneCooling = isDoneCoolingState();
  const show = !!session && !reviewingSummary && !pendingAdvance &&
    (doneCooling || !!session.endedAt || !!session.exhaustedAt);
  $('today-summary').hidden = !show;
  if (!show) return;
  const info = rotationInfo();
  $('today-summary-title').textContent = doneCooling && !session.endedAt
    ? t('session.doneTitle')
    : t(session.endedAt ? 'session.endedTitle' : 'session.exhaustedTitle');
  $('today-summary-body').textContent = doneCooling
    ? t('session.doneBody', { cooling: info.cooling })
    : t('session.summaryBody', { seen: stats.seen, rated: stats.rated,
        skipped: stats.skipped, journals: stats.journals });
  $('today-summary-next').hidden = !(doneCooling && info.nextReturnKey);
  $('today-summary-next').textContent = doneCooling && info.nextReturnKey
    ? t('session.doneNextReturn', { count: info.nextReturnCount,
        date: formatDateKey(info.nextReturnKey), cooling: info.cooling }) : '';
  $('today-summary-stats').textContent = t('session.summaryBody', {
    seen: stats.seen, rated: stats.rated, skipped: stats.skipped,
    journals: stats.journals });
  $('today-summary-average').textContent = stats.average == null
    ? t('session.summaryNoRatings')
    : t('today.summaryAverage', { average: stats.average.toLocaleString(localeCode,
        { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  const counts = Array(10).fill(0);
  stats.ratings.forEach((rating) => {
    counts[Math.min(9, Math.max(0, Math.round(rating)))]++;
  });
  const max = Math.max(1, ...counts);
  $('today-summary-distribution').setAttribute('aria-label', t('today.summaryDistribution'));
  $('today-summary-distribution').innerHTML =
    `<span class="muted small">${esc(t('today.summaryDistribution'))}</span>` +
    counts.map((count, value) =>
      `<span class="dist-item" title="${value}: ${count}"><span class="dist-bar" style="height:${Math.max(4, count / max * 34)}px"></span><small>${value}</small><strong>${count}</strong></span>`).join('');
  // Done/cooling: no Resume/Go-again/New-session loop back into cards
  // rated today. Reviewing cooling Games is an explicit opt-in, and
  // End session remains available until the user actually ends.
  $('btn-review-cooling').hidden = !(doneCooling && info.cooling > 0);
  $('btn-end-session-summary').hidden = !!session.endedAt;
  $('btn-continue-session').hidden = doneCooling;
  $('btn-new-session').hidden = doneCooling;
  $('btn-review-summary').hidden = doneCooling;
  $('btn-continue-session').textContent = t(session.endedAt
    ? 'session.resume' : 'session.goAgain');
}
function sessionProgressText(stats) {
  const counts = rotationCounts();
  return t('session.progress', { rated: stats.rated, skipped: stats.skipped,
    journals: stats.journals }) + ' · ' +
    t('session.rotationCounts', counts) +
    (reviewCooling ? ' · ' + t('session.reviewCoolingMode') : '');
}
function renderToday() {
  renderNautilus();
  $('today-date').textContent = new Intl.DateTimeFormat(localeCode,
    { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const session = ensureSession();
  const cards = sessionCards();
  $('session-order').value = sessionOrderMode();
  $('session-scope').value = sessionScopeMode();
  const ended = (!!(session?.endedAt || session?.exhaustedAt) || isDoneCoolingState()) && !reviewingSummary;
  $('today-empty').hidden = cards.length > 0 || ended;
  $('today-empty').textContent = state.cards.length
    ? t('session.emptyScope') : t('today.empty');
  $('today-stage').hidden = cards.length === 0 || ended;
  $('btn-end-session').disabled = !session || !!session.endedAt;
  if (!cards.length || ended) {
    const stats = sessionStats();
    $('today-progress').textContent = session ? sessionProgressText(stats) : '';
    $('progress-track').hidden = true;
    renderTodaySummary(cards);
    return;
  }
  currentIndex = Math.min(Math.max(currentIndex, 0), cards.length - 1);
  const card = cards[currentIndex];
  markSessionSeen(card); touchSession();
  const stats = sessionStats();
  // No denominator and no finish line: just what this session has done.
  $('today-progress').textContent = sessionProgressText(stats);
  $('progress-track').hidden = true;
  renderCardFace(card);
  setFlipped(flipped);
  $('btn-prev').disabled = cards.length <= 1;
  $('btn-next').disabled = cards.length <= 1;
  $('btn-skip').disabled = cards.length <= 1;
  $('btn-flip').disabled = false;
  $('btn-edit-card').disabled = !!editing;
  renderSelfPanel(card);
  renderTodaySummary(cards);
  const journalSig = card.id + ':' + (card.journal || []).length + ':' +
    (latestJournal(card)?.updatedAt || '') + ':' + localeCode + ':' + journalQuery;
  if ($('today-journal').dataset.sig !== journalSig) {
    $('today-journal').dataset.sig = journalSig;
    $('today-journal').innerHTML = journalHtml(card, { form: false });
  }
  const summary = $('today-journal-details')?.querySelector('summary');
  if (summary) summary.textContent = `${t('journal.title')} (${(card.journal || []).length})`;
  $('today-main').classList.toggle('editing', !!editing);
  $('inline-editor').hidden = !editing;
  if (editing) updateInlineNote(card);
}
function setFlipped(v) {
  flipped = v;
  $('flip-card').classList.toggle('flipped', v);
  if (v) {
    const card = currentSessionCard();
    if (card && !checkin().reviewed.includes(card.id)) {
      checkin().reviewed.push(card.id); save();
    }
  }
}
function move(delta) {
  if (pendingAdvance) cancelPendingAdvance();
  const cards = sessionCards();
  if (cards.length <= 1 || isDoneCoolingState()) return;
  const memo = new Map();
  let next = -1;
  for (let step = 1; step <= cards.length; step++) {
    const idx = (currentIndex + delta * step % cards.length + cards.length) % cards.length;
    if (reviewCooling || !attentionInfo(cards[idx], new Date(), memo).cooling) {
      next = idx; break;
    }
  }
  if (next < 0 || next === currentIndex) {
    // No waiting card to move to: stop at done, never cycle cooling.
    explicitOpenCardId = '';
    if (state.session) { state.session.queueIds = []; state.session.index = 0; }
    currentIndex = 0; flipped = false; save(); renderToday(); return;
  }
  if (editing) closeInlineEditor(true);
  explicitOpenCardId = '';
  const scrollState = captureScrollState();
  currentIndex = next; flipped = false; touchSession(); save(); renderToday();
  focusNextWaiting(scrollState, 'today');
}
/* Next card in this session not yet self-rated in the session, wrapping
   around. Skipped-for-now cards are avoided first; -1 when the whole
   queue has been rated or skipped (the user can always go again). */
function nextUnratedIndex(cards, fromIndex, avoidSkipped = true) {
  const day = checkin();
  const session = ensureSession();
  const sessionRated = new Set(session?.ratedIds || []);
  const skipped = new Set([...(day.skipped || []), ...(session?.skippedIds || [])]);
  const memo = new Map();
  const info = (card) => attentionInfo(card, new Date(), memo);
  const ordered = [];
  for (let step = 1; step <= cards.length; step++) {
    ordered.push((fromIndex + step) % cards.length);
  }
  if (reviewCooling) {
    const candidates = ordered.filter((idx) => idx !== fromIndex &&
      info(cards[idx]).cooling);
    candidates.sort((a, b) => info(cards[a]).nextEligibleKey
      .localeCompare(info(cards[b]).nextEligibleKey));
    return candidates[0] ?? -1;
  }
  const phases = [
    // 1) waiting, not rated this session/today, not skipped
    (idx) => !info(cards[idx]).cooling && !sessionRated.has(cards[idx].id) &&
      !day.selfRatings[cards[idx].id] && (!avoidSkipped || !skipped.has(cards[idx].id)),
    // 2) waiting skipped cards come back after the others
    (idx) => !info(cards[idx]).cooling && !sessionRated.has(cards[idx].id) &&
      !day.selfRatings[cards[idx].id],
    // 3) any other waiting card. Cooling cards are never an automatic
    // fallback: waiting exhausted means the done/cooling state.
    (idx) => !info(cards[idx]).cooling && idx !== fromIndex,
  ];
  for (const phase of phases) {
    const candidates = ordered.filter(phase);
    if (!candidates.length) continue;
    return candidates[0];
  }
  return -1;
}
function cancelPendingAdvance() {
  if (!pendingAdvance) return;
  clearTimeout(pendingAdvance.timer);
  pendingAdvance = null;
  $('rating-feedback').hidden = true;
  $('flip-card').classList.remove('just-rated');
}
function finishPendingAdvance() {
  if (!pendingAdvance) return false;
  const pending = pendingAdvance;
  clearTimeout(pending.timer);
  pendingAdvance = null;
  $('rating-feedback').hidden = true;
  $('flip-card').classList.remove('just-rated');
  const session = state?.session;
  try {
    if (session && pending.targetId) {
      session.queueIds = session.queueIds.filter((id) => id !== pending.cardId);
      if (!session.queueIds.includes(pending.targetId)) {
        session.queueIds.push(pending.targetId);
      }
      explicitOpenCardId = '';
      currentIndex = Math.max(0, session.queueIds.indexOf(pending.targetId));
      flipped = false; touchSession(); save();
    } else if (session && pending.queueDone) {
      session.queueIds = session.queueIds.filter((id) => id !== pending.cardId);
      explicitOpenCardId = '';
      session.exhaustedAt = new Date().toISOString(); touchSession(); save();
    }
  } finally {
    const scrollState = captureScrollState();
    renderToday();
    if (pending.queueDone && !$('today-summary').hidden) {
      focusNoScroll($('today-summary-title'), scrollState);
    } else {
      focusNextWaiting(scrollState, 'today');
    }
  }
  return true;
}
function selfSnapshot(card) {
  const entry = todayJournalEntry(card);
  return {
    cardId: card.id,
    record: selfRatingRecord(card.id) ? clone(selfRatingRecord(card.id)) : null,
    skipped: checkin().skipped.includes(card.id),
    entry: entry ? clone(entry) : null,
  };
}
async function undoSelfRating(snapshot) {
  cancelPendingAdvance();
  const card = cardById(snapshot.cardId);
  if (!card) return;
  const day = checkin();
  const ratingBeforeUndo = latestSelfRating(card.id)?.rating ?? null;
  if (snapshot.record) day.selfRatings[card.id] = clone(snapshot.record);
  else delete day.selfRatings[card.id];
  recordSelfRatingHistory(card, ratingBeforeUndo, snapshot.record?.rating ?? null);
  day.skipped = day.skipped.filter((id) => id !== card.id);
  if (snapshot.skipped) day.skipped.push(card.id);
  // Journal is append-only: undo restores the rating record only and
  // leaves every journal entry exactly as written.
  selfDrafts.delete(card.id);
  reviewingSummary = false;
  const session = ensureSession();
  if (session) {
    session.endedAt = ''; session.exhaustedAt = '';
    session.ratedIds = session.ratedIds.filter((id) => id !== card.id);
    if (snapshot.record && !session.ratedIds.includes(card.id)) {
      session.ratedIds.push(card.id);
    }
    session.skippedIds = session.skippedIds.filter((id) => id !== card.id);
    if (snapshot.skipped) session.skippedIds.push(card.id);
  }
  jumpToCardInSession(card, false);
  await save(); renderToday(); renderDeck(); renderRoles(); renderAttention();
  toast(t('today.undone'));
}
function flushInlineEditorForToday() {
  if (!editing) return currentSessionCard();
  const editingId = editing.cardId;
  closeInlineEditor(true);
  const card = cardById(editingId);
  if (!card) { renderToday(); return null; }
  jumpToCardInSession(card, flipped);
  return card;
}
/* Tapping a number in Today IS rating the card: persist it immediately
   (no journal required, no auto-advance) so Needs Attention, badges and
   derived Role/Purpose values clear/update at once. The Save button then
   saves the optional journal text and advances. A pre-tap snapshot is
   kept on the draft so Undo after Save still restores the prior state. */
async function persistDraftRating(card, rating) {
  if (!card || rating == null || ['role', 'purpose'].includes(categoryKind(card))) return false;
  if (pendingAdvance?.cardId === card.id) cancelPendingAdvance();
  const wasSameRating = selfRatingRecord(card.id)?.rating === rating;
  const draft = selfDraft(card);
  if (!draft.snapshot) draft.snapshot = selfSnapshot(card);
  draft.rating = rating;
  const day = checkin();
  const existing = day.selfRatings[card.id];
  const ratingBefore = latestSelfRating(card.id)?.rating ?? null;
  const ratedAt = new Date().toISOString();
  day.selfRatings[card.id] = { rating,
    journalEntryId: existing?.journalEntryId || todayJournalEntry(card)?.id || '',
    updatedAt: ratedAt };
  recordSelfRatingHistory(card, ratingBefore, rating, ratedAt);
  touchCard(card, ratedAt);
  day.skipped = day.skipped.filter((id) => id !== card.id);
  const session = ensureSession();
  if (session) {
    markSessionSeen(card);
    if (!session.ratedIds.includes(card.id)) session.ratedIds.push(card.id);
    session.skippedIds = session.skippedIds.filter((id) => id !== card.id);
    touchSession();
  }
  save(); // storage latency must never block rotation
  renderDeck(); renderRoles(); renderAttention();
  return wasSameRating;
}
function scheduleRatingAdvance(card, force = false) {
  if (['role', 'purpose'].includes(categoryKind(card))) return;
  if ((!autoAdvance() && !force) || editing) return;
  const draft = selfDraft(card);
  clearTimeout(draft.advanceTimer);
  // Brief pause so the selected rating is visible and the user can tap
  // into the journal instead; journal focus/input cancels the advance.
  draft.advanceTimer = setTimeout(() => {
    if (currentSessionCard()?.id === card.id && !editing && !pendingAdvance) {
      saveSelfRating();
    }
  }, 900);
}
async function saveSelfRating() {
  if (pendingAdvance) { finishPendingAdvance(); return; }
  const card = flushInlineEditorForToday();
  if (!card) return;
  const draft = selfDraft(card);
  clearTimeout(draft.advanceTimer);
  const snapshot = draft.snapshot || selfSnapshot(card);
  const isDerivedCard = ['role', 'purpose'].includes(categoryKind(card));
  if (isDerivedCard) draft.rating = null; // reflection only, never direct rating
  const day = checkin();
  const now = new Date().toISOString();
  const ratingBeforeSave = latestSelfRating(card.id)?.rating ?? null;
  let entry = null;
  const text = String(draft.text || '').trim().slice(0, 2000);
  const appendKey = text ? [todayKey(), isDerivedCard ? 'reflection' : 'daily-self-rating',
    draft.rating ?? '', text].join('\u0000') : '';
  if (text && draft.appendedKey === appendKey && draft.appendedEntryId) {
    entry = (card.journal || []).find((x) => x.id === draft.appendedEntryId) || null;
  } else if (text) {
    // Append-only: every new journal/reflection text is a new entry;
    // existing entries are never edited or removed.
    entry = { id: uid(), createdAt: now, updatedAt: now, sourceLocale: localeCode,
      texts: { [localeCode]: { text, origin: 'original', stale: false, updatedAt: now } },
      kind: isDerivedCard ? 'reflection' : 'daily-self-rating',
      dateKey: todayKey(), selfRating: isDerivedCard ? null : (draft.rating ?? null) };
    card.journal = card.journal || [];
    card.journal.unshift(entry);
    draft.appendedKey = appendKey; draft.appendedEntryId = entry.id;
  }
  if (draft.rating != null) {
    recordSelfRatingHistory(card, ratingBeforeSave, draft.rating, now);
    day.selfRatings[card.id] = { rating: draft.rating,
      journalEntryId: entry?.id || '', updatedAt: now };
  }
  day.skipped = day.skipped.filter((id) => id !== card.id);
  const session = ensureSession();
  if (session) {
    markSessionSeen(card);
    if (draft.rating != null && !session.ratedIds.includes(card.id)) session.ratedIds.push(card.id);
    session.skippedIds = session.skippedIds.filter((id) => id !== card.id);
    if (entry && !session.journalEntryIds.includes(entry.id)) {
      session.journalEntryIds.push(entry.id);
    }
    // Append-only journal ids already in the session stay recorded.
    touchSession();
  }
  draft.dirty = false; draft.snapshot = null; draft.text = '';
  reviewingSummary = false;
  if (draft.rating != null || text || entry) touchCard(card, now);
  save(); // do not let IndexedDB latency strand the user on this card
  const cards = sessionCards();
  // Save & next is explicit: it always advances, even with no change
  // and even when tap-to-auto-advance is turned off.
  const fallbackTarget = nextUnratedIndex(cards, currentIndex, true);
  const targetCard = fallbackTarget >= 0 && cards[fallbackTarget]?.id !== card.id
    ? cards[fallbackTarget] : null;
  // No waiting target = done. Do not fall back to a cooling card rated
  // today; explicit Review cooling is the only way back into them.
  const queueDone = !targetCard;
  pendingAdvance = { cardId: card.id, targetId: targetCard?.id || '',
    queueDone, timer: null };
  $('today-self').dataset.sig = '';
  renderToday(); renderDeck(); renderRoles(); renderAttention();
  $('flip-card').classList.add('just-rated');
  $('rating-feedback').hidden = false;
  toast(queueDone ? t(isDerivedCard ? 'today.reflectionSavedQueueDone' : 'session.savedQueueDone') : t(isDerivedCard ? 'today.reflectionSavedNext' : 'today.savedNext'),
    { label: t('today.undo'), run: () => undoSelfRating(snapshot) });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  pendingAdvance.timer = setTimeout(finishPendingAdvance, reduced ? 300 : 650);
}
async function clearSelfRating() {
  if (pendingAdvance) cancelPendingAdvance();
  const card = currentSessionCard();
  if (!card || ['role', 'purpose'].includes(categoryKind(card)) || !selfRatingRecord(card.id)) return;
  const snapshot = selfSnapshot(card);
  const ratingBeforeClear = selfRatingRecord(card.id)?.rating ?? null;
  checkin().selfRatings[card.id] = { rating: null,
    journalEntryId: selfRatingRecord(card.id)?.journalEntryId || '',
    updatedAt: new Date().toISOString() };
  recordSelfRatingHistory(card, ratingBeforeClear, null);
  const session = ensureSession();
  if (session) {
    session.ratedIds = session.ratedIds.filter((id) => id !== card.id);
    session.exhaustedAt = ''; explicitOpenCardId = card.id; touchSession();
  }
  selfDrafts.delete(card.id);
  reviewingSummary = false;
  await save();
  $('today-self').dataset.sig = '';
  renderToday(); renderDeck(); renderRoles(); renderAttention();
  toast(t('today.undone'), { label: t('today.undo'), run: () => undoSelfRating(snapshot) });
}
async function skipToday() {
  if (pendingAdvance) { finishPendingAdvance(); return; }
  const card = flushInlineEditorForToday();
  if (!card) return;
  const day = checkin();
  if (!day.skipped.includes(card.id)) day.skipped.push(card.id);
  const session = ensureSession();
  if (session) {
    markSessionSeen(card);
    if (!session.skippedIds.includes(card.id)) session.skippedIds.push(card.id);
    touchSession();
  }
  save();
  const cards = sessionCards();
  let target = nextUnratedIndex(cards, currentIndex, true);
  let onlySkipped = false;
  if (target === -1) {
    target = nextUnratedIndex(cards, currentIndex, false);
    onlySkipped = target >= 0;
  }
  if (target >= 0 && target !== currentIndex) {
    explicitOpenCardId = '';
    currentIndex = target; flipped = false; touchSession(); save();
  } else if (session) {
    explicitOpenCardId = '';
    session.exhaustedAt = new Date().toISOString(); touchSession(); save();
  }
  const scrollState = captureScrollState();
  renderToday();
  focusNextWaiting(scrollState, 'today');
  toast(t(onlySkipped ? 'today.skippedLast' : 'today.skipped'));
}
async function restartToday() {
  if (!confirm(t('today.restartConfirm'))) return;
  cancelPendingAdvance();
  const day = checkin();
  // Legacy done/reviewed history is preserved; only the new self-rating
  // flow resets. Journal entries stay and are reused on re-rating.
  for (const [cardId, record] of Object.entries(day.selfRatings)) {
    if (record && Number.isFinite(record.rating)) {
      recordSelfRatingHistory(cardById(cardId), record.rating, null);
      day.selfRatings[cardId] = { rating: null,
        journalEntryId: record.journalEntryId || '',
        updatedAt: new Date().toISOString() };
    }
  }
  day.skipped = [];
  selfDrafts.clear();
  startSession(sessionOrderMode(), sessionScopeMode());
  $('today-self').dataset.sig = '';
  await save(); renderToday(); renderDeck(); renderRoles();
  toast(t('today.restarted'));
}
async function endSession() {
  if (pendingAdvance) cancelPendingAdvance();
  if (editing) closeInlineEditor(true);
  const session = ensureSession();
  if (!session) return;
  session.reviewCooling = false; reviewCooling = false; explicitOpenCardId = '';
  session.endedAt = new Date().toISOString(); touchSession();
  reviewingSummary = false;
  await save(); renderToday();
  focusNoScroll($('today-summary-title'), captureScrollState());
}
async function reviewCoolingCards() {
  if (pendingAdvance) cancelPendingAdvance();
  if (editing) closeInlineEditor(true);
  let session = ensureSession();
  if (!session) session = startSession();
  const cooling = coolingGameCards(session.scope);
  if (!cooling.length) { renderToday(); return; }
  session.endedAt = ''; session.exhaustedAt = '';
  session.reviewCooling = true; reviewCooling = true;
  explicitOpenCardId = ''; reviewingSummary = false;
  session.queueIds = cooling.map((c) => c.id);
  currentIndex = 0; session.index = 0; flipped = false;
  touchSession(); save(); renderToday();
  focusNoScroll($('flip-card'), captureScrollState());
}
async function resumeSession() {
  const session = ensureSession();
  if (!session) return;
  if (isDoneCoolingState()) { renderToday(); return; }
  if (session.exhaustedAt && !session.endedAt) {
    // Queue finished but Games wait again (e.g. a new day): fresh queue.
    // If none wait, isDoneCoolingState above keeps the done summary.
    startSession(session.order, session.scope);
    await save(); renderToday(); toast(t('session.started'));
    return;
  }
  session.endedAt = ''; session.exhaustedAt = '';
  reviewingSummary = false;
  sessionResumePending = true;
  const cards = sessionCards();
  const next = nextUnratedIndex(cards, currentIndex, true);
  if (next >= 0) currentIndex = next;
  flipped = false; touchSession();
  await save(); renderToday(); toast(t('session.resumed'));
}
async function newSession() {
  if (editing) closeInlineEditor(true);
  startSession(sessionOrderMode(), sessionScopeMode());
  await save(); renderToday(); toast(t('session.started'));
}
async function changeSessionSetting() {
  if (editing) closeInlineEditor(true);
  state.settings.sessionOrder = $('session-order').value;
  state.settings.sessionScope = $('session-scope').value;
  state.settings.gamesDefaultV34 = true; // explicit choice from now on
  startSession(sessionOrderMode(), sessionScopeMode());
  await save(); renderToday(); toast(t('session.changed'));
}

/* The why-matters field belongs to Purpose cards. It stays in the data
   model for every card (so changing category never loses text), but its
   editor rows only show while the category is Purpose. */
function updateWhyEditorVisibility() {
  const inlinePurpose = categoryKind({ category: $('ie-category')?.value, texts: {} }) === 'purpose';
  const dialogPurpose = categoryKind({ category: $('f-category')?.value, texts: {} }) === 'purpose';
  if ($('ie-why-wrap')) $('ie-why-wrap').hidden = !inlinePurpose;
  if ($('f-why-wrap')) $('f-why-wrap').hidden = !dialogPurpose;
}

/* ---------- inline editor (Today) ---------- */
function updateInlineNote() {
  $('inline-lang-note').textContent = t('today.editLang');
}
const EDIT_INPUTS = { title: 'ie-title', category: 'ie-category', whyMatters: 'ie-why',
  front: 'ie-front', back: 'ie-back', obstacle: 'ie-obstacle', ifThen: 'ie-ifthen' };
const EDITOR_INPUTS = {
  ie: EDIT_INPUTS,
  f: { title: 'f-title', category: 'f-category', whyMatters: 'f-why',
    front: 'f-front', back: 'f-back', obstacle: 'f-obstacle', ifThen: 'f-ifthen' },
};
let dialogDefaultBaseline = {};
let dialogDefaultFields = [];
function refreshEditorDefaultUi(prefix, baseline, defaults) {
  let hasDefault = false;
  for (const field of DEFAULT_VALUE_FIELDS) {
    const input = $(EDITOR_INPUTS[prefix][field]);
    if (!input) continue;
    const value = input.value;
    const isDefault = (field === 'title' ? isUntitledValue(value)
      : !String(value || '').trim()) ||
      (cleanDefaultFields(defaults).includes(field) && value === baseline?.[field]);
    const relevant = field !== 'whyMatters' ||
      categoryKind({ category: $(EDITOR_INPUTS[prefix].category)?.value, texts: {} }) === 'purpose';
    input.classList.toggle('is-default-value', isDefault);
    const badge = document.querySelector(
      `[data-default-badge-editor="${prefix}:${field}"]`);
    if (badge) badge.hidden = !isDefault;
    if (isDefault && relevant) hasDefault = true;
  }
  const legend = $(prefix + '-default-legend');
  if (legend) {
    legend.hidden = !hasDefault;
    legend.innerHTML = hasDefault
      ? `<span class="default-legend-swatch" aria-hidden="true"></span>${esc(t('card.defaultLegend'))}` : '';
  }
}
function focusEditField(field) {
  const input = $(EDIT_INPUTS[field] || 'ie-title');
  if (!input) return;
  input.focus();
  if (input.select) input.select();
  input.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function openInlineEditor(focusField = 'title') {
  if (pendingAdvance) cancelPendingAdvance();
  const card = currentSessionCard();
  if (!card) return;
  if (editing) { focusEditField(focusField); return; }
  if (['back', 'obstacle', 'ifThen'].includes(focusField)) setFlipped(true);
  else if (['title', 'category', 'whyMatters', 'front'].includes(focusField)) setFlipped(false);
  const disp = displayText(card);
  editing = {
    cardId: card.id,
    snapshot: clone({ texts: card.texts, archived: card.archived,
      sourceLocale: card.sourceLocale, templateId: card.templateId,
      linksById: Object.fromEntries(state.cards.map((c) => [c.id, c.links])) }),
    draft: { ...cleanFields(disp.fields) },
    defaultBaseline: { ...cleanFields(disp.fields) },
    defaultFields: cleanDefaultFields(card.defaultFields),
    historyBaseline: { fields: { ...cleanFields(disp.fields) }, archived: card.archived,
      linksById: linkSnapshotById(), titlesById: titleSnapshotById(), recorded: false },
    draftArchived: card.archived,
    timer: null, dirty: false, saving: false, savedAt: '', savedSignature: '',
  };
  $('ie-title').value = editing.draft.title;
  $('ie-category').value = editing.draft.category;
  $('ie-why').value = editing.draft.whyMatters || '';
  updateWhyEditorVisibility();
  $('ie-front').value = editing.draft.front;
  $('ie-back').value = editing.draft.back;
  $('ie-obstacle').value = editing.draft.obstacle;
  $('ie-ifthen').value = editing.draft.ifThen;
  $('ie-archived').checked = card.archived;
  renderLinkEditor('ie', card, editing.draft.category);
  editing.savedSignature = inlineSignature();
  refreshEditorDefaultUi('ie', editing.defaultBaseline, editing.defaultFields);
  updateInlineSaveUi();
  renderToday();
  focusEditField(focusField);
}
function readInlineDraft() {
  editing.draft = {
    title: $('ie-title').value, category: $('ie-category').value,
    whyMatters: $('ie-why').value,
    front: $('ie-front').value, back: $('ie-back').value,
    obstacle: $('ie-obstacle').value, ifThen: $('ie-ifthen').value,
  };
  editing.draftArchived = $('ie-archived').checked;
}
function inlineSignature() {
  if (!editing) return '';
  return JSON.stringify([editing.draft, editing.draftArchived, readLinkEditor('ie')]);
}
function updateInlineSaveUi() {
  if (!editing) return;
  const text = saveStateText(editing);
  for (const id of ['inline-save-state', 'inline-save-state-bar']) {
    const el = $(id); if (el) el.textContent = text;
  }
  const cancel = $('btn-inline-cancel');
  if (cancel) cancel.disabled = editing.saving;
}
async function saveInlineEditor() {
  if (!editing || editing.saving) return false;
  clearTimeout(editing.timer);
  readInlineDraft();
  const ok = await autosaveInline(true);
  if (ok && editing) toast(saveStateText(editing));
  return ok;
}
async function autosaveInline(final = false) {
  if (!editing) return false;
  const card = state.cards.find((c) => c.id === editing.cardId);
  if (!card) return false;
  editing.saving = true; updateInlineSaveUi();
  const signatureAtStart = inlineSignature();
  const draftKind = categoryKind({ category: editing.draft.category, texts: {} });
  const wasKind = categoryKind(card);
  // Structure limit: turning a card into a Role needs a free Role slot
  // (unarchiving a Role counts too). Keep the old category if full.
  const becomesRole = draftKind === 'role' &&
    (wasKind !== 'role' || (card.archived && !editing.draftArchived));
  if (becomesRole && roleCount() >= MAX_ROLES) {
    editing.draft.category = displayText(card).fields.category;
    $('ie-category').value = editing.draft.category;
    toast(limitMessage('roleFull'));
  }
  const beforeMeta = JSON.stringify([card.archived, card.links]);
  commitCardText(card, editing.draft);
  const selection = readLinkEditor('ie');
  const linkError = validateLinkSelection(card, selection);
  if (linkError) {
    // Text still saves; the link change that would break a limit does not.
    toast(linkError);
    renderLinkEditor('ie', card, editing.draft.category);
  } else {
    applyLinkSelection(card, selection);
  }
  if (final) { card.archived = editing.draftArchived; }
  if (beforeMeta !== JSON.stringify([card.archived, card.links])) touchCard(card);
  if (final && editing.historyBaseline) {
    const baseline = editing.historyBaseline;
    const extra = new Map([[card.id, [
      ...fieldHistoryChanges(baseline.fields, cleanFields(displayText(card).fields)),
      ...(baseline.archived !== card.archived
        ? [{ field: 'archived', from: baseline.archived, to: card.archived }] : []),
    ]]]);
    const entries = recordLinkHistory(baseline.linksById, baseline.titlesById,
      new Date().toISOString(), extra);
    if (entries.length) baseline.recorded = true;
    // Checkpoint: later edits in this editor form the next entry.
    editing.historyBaseline = { fields: { ...cleanFields(displayText(card).fields) },
      archived: card.archived, linksById: linkSnapshotById(),
      titlesById: titleSnapshotById(), recorded: baseline.recorded };
  }
  const ok = await save();
  if (editing) {
    editing.saving = false;
    if (ok && !linkError) {
      editing.savedAt = new Date().toISOString();
      editing.savedSignature = signatureAtStart;
      editing.defaultBaseline = { ...cleanFields(displayText(card).fields) };
      editing.defaultFields = cleanDefaultFields(card.defaultFields);
      refreshEditorDefaultUi('ie', editing.defaultBaseline, editing.defaultFields);
    }
    editing.dirty = inlineSignature() !== editing.savedSignature;
    updateInlineSaveUi();
  }
  return ok && !linkError;
}
function onInlineInput() {
  if (!editing) return;
  const prevMode = $('ie-links-wrap').dataset.mode;
  const prevChecked = readLinkEditor('ie');
  readInlineDraft();
  const cardNow = state.cards.find((c) => c.id === editing.cardId);
  if (cardNow && linkModeFor(editing.draft.category, null) !== prevMode) {
    renderLinkEditor('ie', cardNow, editing.draft.category);
  } else if (prevChecked) {
    // keep checkbox state as-is; autosave applies it below
  }
  editing.dirty = inlineSignature() !== editing.savedSignature;
  refreshEditorDefaultUi('ie', editing.defaultBaseline, editing.defaultFields);
  updateInlineSaveUi();
  const card = currentSessionCard();
  if (card && card.id === editing.cardId) renderCardFace(card); // live preview
  clearTimeout(editing.timer);
  editing.timer = setTimeout(autosaveInline, 500);
}
function closeInlineEditor(keep) {
  if (!editing) return;
  clearTimeout(editing.timer);
  const card = state.cards.find((c) => c.id === editing.cardId);
  const wasEditing = editing;
  editing = null;
  if (card && !keep) {
    if (wasEditing.historyBaseline?.recorded) {
      const beforeLinks = linkSnapshotById();
      const beforeTitles = titleSnapshotById();
      const beforeFields = { ...cleanFields(displayText(card).fields) };
      const beforeArchived = card.archived;
      card.texts = wasEditing.snapshot.texts;
      card.archived = wasEditing.snapshot.archived;
      card.sourceLocale = wasEditing.snapshot.sourceLocale;
      card.templateId = wasEditing.snapshot.templateId;
      for (const c of state.cards) {
        if (wasEditing.snapshot.linksById?.[c.id]) c.links = wasEditing.snapshot.linksById[c.id];
      }
      syncLegacy(card);
      recordLinkHistory(beforeLinks, beforeTitles, new Date().toISOString(),
        new Map([[card.id, [
          ...fieldHistoryChanges(beforeFields, cleanFields(displayText(card).fields)),
          ...(beforeArchived !== card.archived
            ? [{ field: 'archived', from: beforeArchived, to: card.archived }] : []),
        ]]]));
      save(); renderToday(); renderDeck(); return;
    }
    card.texts = wasEditing.snapshot.texts;
    card.archived = wasEditing.snapshot.archived;
    card.sourceLocale = wasEditing.snapshot.sourceLocale;
    card.templateId = wasEditing.snapshot.templateId;
    for (const c of state.cards) {
      if (wasEditing.snapshot.linksById?.[c.id]) c.links = wasEditing.snapshot.linksById[c.id];
    }
    syncLegacy(card);
    save();
  } else if (card) {
    // Flush any pending autosave synchronously into state, then persist.
    editing = wasEditing;
    readInlineDraft();
    const pending = autosaveInline(true);
    editing = null;
    pending.then(() => { renderToday(); renderDeck(); });
  }
  renderToday(); renderDeck();
}

/* Deck reads as the structure itself: live Role -> its Purposes ->
   their Games, then unattached Purposes/Games and anything else;
   archived cards live in Settings, not here. There is no manual
   moving: the stored card.order is preserved in data/export and only
   breaks ties between siblings. */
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
function linkedChips(cards, kind) {
  if (!cards.length) return `<span class="muted">${esc(t('hierarchy.none'))}</span>`;
  return cards.filter((c) => !c.archived).map((c) => `<button class="role-chip small" data-type-act="goto"
    data-kind="${kind}" data-id="${esc(c.id)}" data-tip="tip.fieldLinks"><span class="${isDefaultField(c, 'title') ? 'is-default-value' : ''}">${esc(displayText(c).fields.title)}</span></button>`).join(' ');
}
function typeCardLinks(card) {
  const kind = categoryKind(card);
  if (kind === 'purpose') {
    const roles = (card.links.roleIds || []).map(cardById).filter(Boolean);
    const games = state.cards.filter((c) => !c.archived && isGameCard(c) && c.links.purposeIds.includes(card.id));
    return `<p class="type-links"><strong>${esc(t('rpg.linkedRoles'))}:</strong> ${linkedChips(roles, 'role')}<br>
      <strong>${esc(t('rpg.linkedGames'))}:</strong> ${linkedChips(games, 'game')}</p>`;
  }
  if (kind === 'game') {
    const purposes = (card.links.purposeIds || []).map(cardById).filter(Boolean);
    return `<p class="type-links"><strong>${esc(t('rpg.linkedPurposes'))}:</strong> ${linkedChips(purposes, 'purpose')}</p>`;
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
        <span class="${isDefaultField(c, 'title') ? 'is-default-value' : ''}">${esc(displayText(c).fields.title)}</span>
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
function refreshDefaultFieldUi(cardId) {
  const card = cardById(cardId); const draft = detailDrafts.get(cardId);
  if (!card || !draft) return;
  document.querySelectorAll(`[data-detail-field][data-detail-card="${CSS.escape(cardId)}"]`)
    .forEach((el) => {
      const field = el.dataset.detailField;
      const isDefault = isDraftDefaultField(card, draft, field, el.value);
      el.classList.toggle('is-default-value', isDefault);
      const badge = el.closest('label')?.querySelector('[data-default-badge]');
      if (badge) badge.hidden = !isDefault;
    });
  document.querySelectorAll(`[data-detail-title="${CSS.escape(cardId)}"]`)
    .forEach((el) => el.classList.toggle('is-default-value',
      isDraftDefaultField(card, draft, 'title', draft.draft.title)));
  const hasDefault = relevantDefaultFields(card).some((f) =>
    isDraftDefaultField(card, draft, f, draft.draft[f]));
  document.querySelectorAll(`[data-default-legend="${CSS.escape(cardId)}"]`)
    .forEach((el) => { el.hidden = !hasDefault; });
}
function updateDetailDraftField(cardId, field, value) {
  const card = cardById(cardId); if (!card) return null;
  const draft = detailDraft(card);
  if (!draft.historyBaseline) draft.historyBaseline = { ...draft.snapshot };
  draft.draft = { ...draft.draft, [field]: String(value ?? '') };
  draft.dirty = JSON.stringify(cleanFields(draft.draft)) !==
    JSON.stringify(cleanFields(draft.snapshot));
  draft.error = false;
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
function detailSaveBarHtml(card) {
  const draft = detailDraft(card);
  return `<div class="detail-save-bar${draft.dirty ? ' is-dirty' : ''}" data-detail-save-bar="${esc(card.id)}" data-tip="tip.fieldAutosave">
    <span class="save-state" data-detail-save-state aria-live="polite">${esc(saveStateText(draft))}</span>
    <button type="button" data-detail-retry="${esc(card.id)}" ${draft.error ? '' : 'hidden'}>${esc(t('edit.retry'))}</button>
  </div>`;
}
function cardDetailFieldsHtml(card) {
  const draft = detailDraft(card);
  const f = draft.draft;
  const kind = categoryKind(card);
  const fieldTips = { whyMatters: 'tip.fieldWhy', front: 'tip.fieldFront', back: 'tip.fieldBack',
    obstacle: 'tip.fieldObstacle', ifThen: 'tip.fieldIfThen' };
  const badge = (name, value) => `<span class="default-badge" data-default-badge="${esc(card.id)}:${name}"` +
    `${isDraftDefaultField(card, draft, name, value) ? '' : ' hidden'}>${esc(t('card.defaultValue'))}</span>`;
  const field = (name, label, value, rows = 2) => `<label data-tip="${fieldTips[name] || 'tip.editField'}"><span>${esc(label)} ${badge(name, value)}</span>
    <textarea class="${isDraftDefaultField(card, draft, name, value) ? 'is-default-value' : ''}" rows="${rows}" data-detail-card="${esc(card.id)}" data-detail-field="${name}">${esc(value || '')}</textarea></label>`;
  return `${defaultLegendHtml(card, f)}<div class="card-detail-fields">
    <label data-tip="tip.fieldTitle"><span>${esc(t('card.title'))} ${badge('title', f.title)}</span>
      <input class="${isDraftDefaultField(card, draft, 'title', f.title) ? 'is-default-value' : ''}" data-detail-card="${esc(card.id)}" data-detail-field="title" value="${esc(f.title)}"></label>
    ${kind === 'purpose' ? field('whyMatters', t('card.whyMatters'), f.whyMatters) : ''}
    ${field('front', t('card.front'), f.front)}
    ${field('back', t('card.backText'), f.back)}
    ${field('obstacle', t('card.obstacle'), f.obstacle, 1)}
    ${field('ifThen', t('card.ifThen'), f.ifThen, 1)}
  </div>
  <details class="card-detail-links"><summary data-tip="tip.fieldLinks">${esc(t('hierarchy.linkHint'))}</summary>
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
function cardDetailHtml(card, options = {}) {
  if (!card) return '';
  const f = displayText(card).fields;
  return `<section class="panel card-detail" data-card-detail="${esc(card.id)}">
    <div class="row between wrap"><h3><span class="${isDefaultField(card, 'title', f.title) ? 'is-default-value' : ''}" data-detail-title="${esc(card.id)}">${esc(f.title)}</span>${selfRatingBadge(card)}${journalBadge(card)}</h3>
      <span class="muted small" title="${esc(cardUpdateTitle(card))}">${esc(cardUpdateMeta(card))}</span></div>
    ${categoryKind(card) === 'purpose'
      ? `<p class="muted small">${esc(t('today.derivedHelp'))}</p>${typeCardLinks(card)}`
      : categoryKind(card) === 'game'
        ? `${typeCardLinks(card)}${gameSelfRateHtml(card)}` : ''}
    ${cardDetailFieldsHtml(card)}
    <div class="row wrap card-detail-actions">
      ${card.archived
        ? `<button data-tip="tip.fieldRestore" data-type-act="restore" data-id="${esc(card.id)}">${esc(t('deck.restore'))}</button>`
        : `<button data-tip="tip.fieldOpenToday" data-type-act="open" data-id="${esc(card.id)}">${esc(t('roles.openToday'))}</button>
           <button data-tip="tip.fieldArchive" data-type-act="archive" data-id="${esc(card.id)}">${esc(t('deck.archive'))}</button>`}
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
  const rotation = rotationInfo();
  $('purpose-summary').textContent = items.length
    ? t('rpg.typeSummary', { live: items.length,
        waiting: rotation.waiting, cooling: rotation.cooling }) : '';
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
      data-tip="tip.attentionOpen"><span class="role-chip-title${defaultValueClass(card, 'title', f.title)}">${esc(f.title)}${overLimitBadge(card)}</span>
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
  const rotation = rotationInfo();
  $('game-summary').textContent = items.length
    ? t('rpg.typeSummary', { live: items.length,
        waiting: rotation.waiting, cooling: rotation.cooling }) : '';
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
      data-tip="tip.attentionOpen"><span class="role-chip-title${defaultValueClass(card, 'title', f.title)}">${esc(f.title)}${overLimitBadge(card)}</span>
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
      <span class="hierarchy-title${defaultValueClass(c, 'title')}">${esc(displayText(c).fields.title)}${journalBadge(c)}</span>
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
   within the 8/4/2 limits: Purpose 1 -> Role 0 with Games 3+4;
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

/* ---------- structure limits: 8 Roles / 4 Purposes / 2 Games ----------
   Archived cards do not count toward limits and are hidden from
   sessions and hierarchy (they stay visible in their card-type view, restorable).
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
    return nauBlockById(pickerContext.parentId)?.rpg?.cardId === option.id;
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
    ? ['game', 'purpose'] : [cfg.target];
  return state.cards.filter((c) => !c.archived && targets.includes(categoryKind(c)))
    .filter((c) => {
      if (!q) return true;
      const f = displayText(c).fields;
      return [f.title, f.front, f.whyMatters]
        .some((x) => String(x || '').toLowerCase().includes(q));
    })
    .sort((a, b) => rank(a) - rank(b) ||
      (categoryKind(a) === categoryKind(b) ? 0 : categoryKind(a) === 'game' ? -1 : 1) ||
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
  $('picker-list').innerHTML = options.length ? options.map((c) => {
    const f = displayText(c).fields;
    const linked = pickerLinked(c);
    const disabled = pickerOptionDisabled(c);
    const stateLabel = linked ? t('picker.linked')
      : disabled ? t('picker.full') : t('hierarchy.attach');
    return `<button type="button" class="picker-option" data-tip="tip.fieldLinks" data-picker-option="${esc(c.id)}"
      ${disabled ? 'disabled' : ''}>
      <span class="picker-option-main"><strong class="${isDefaultField(c, 'title', f.title) ? 'is-default-value' : ''}">${esc(f.title)}</strong>
      ${f.whyMatters ? `<span class="muted small${defaultValueClass(c, 'whyMatters', f.whyMatters)}">${esc(f.whyMatters)}</span>` : ''}
      ${f.front ? `<span class="muted small${defaultValueClass(c, 'front', f.front)}">${esc(f.front)}</span>` : ''}</span>
      <span class="badge${linked ? ' picker-linked' : ''}">${esc(stateLabel)}</span>
    </button>`;
  }).join('') : `<p class="muted">${esc(t('picker.noResults'))}</p>`;
}
function openPicker(relation, parentId = '') {
  if (!PICKER_CONFIG[relation]) return;
  pickerContext = { relation, parentId };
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
    const block = nauBlockById(ctx.parentId);
    if (block && nauMapBlock(block, option)) {
      await save(); renderNautilus(); renderDeck(); renderRoles();
      toast(t('nau.mapped', { title: displayText(option).fields.title }));
    }
    return;
  }
  if (!parent) { gotoCard(option); return; }
  let ok = true;
  if (ctx.relation === 'role-purpose') ok = await setLink(option, 'roleIds', parent.id, true);
  else if (ctx.relation === 'purpose-game') ok = await setLink(option, 'purposeIds', parent.id, true);
  else if (ctx.relation === 'purpose-role') ok = await setLink(parent, 'roleIds', option.id, true);
  else if (ctx.relation === 'game-purpose') ok = await setLink(parent, 'purposeIds', option.id, true);
  if (!ok) return;
  if (ctx.relation === 'role-purpose') selectedPurposeId = option.id;
  if (ctx.relation === 'purpose-game') selectedGameId = option.id;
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
    pendingTodoMap = { dateKey: nau().selectedDate, blockId: ctx.parentId };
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
      <label data-tip="tip.fieldJournal"><span>${esc(t('journal.addLabel'))}</span>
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
    <button class="hierarchy-main" data-hier-act="${act}" data-id="${esc(card.id)}"
      data-tip="tip.hierarchyOpen">
      <span class="hierarchy-title${defaultValueClass(card, 'title', f.title)}">${esc(f.title)}${selfRatingBadge(card)}${journalBadge(card)}${overLimitBadge(card)}</span>
      ${extra}
      ${isPurposeCard(card) && f.whyMatters ? `<span class="hierarchy-why${defaultValueClass(card, 'whyMatters', f.whyMatters)}"><strong>${esc(t('card.whyMatters'))}</strong><br>${esc(f.whyMatters)}</span>` : ''}
      ${f.front ? `<span class="hierarchy-front${defaultValueClass(card, 'front', f.front)}">${esc(f.front)}</span>` : ''}
      <span class="hierarchy-meta muted small" title="${esc(cardUpdateTitle(card))}">${esc(cardUpdateMeta(card))}</span>
    </button>
    ${copyCardButtonHtml(card)}
    ${latestJournalHtml(card)}
  </li>`;
}
function renderHierarchy(roles) {
  const chips = $('role-chips');
  const detail = $('role-detail');
  if (!roles.length) { chips.innerHTML = ''; detail.innerHTML = ''; return; }
  if (!roles.some((r) => r.id === selectedRoleId)) {
    selectedRoleId = roles[0].id; selectedPurposeId = null; selectedGameId = null;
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
      data-tip="tip.roleSelect"><span class="role-chip-title${defaultValueClass(r, 'title', f.title)}">${esc(f.title)}${overLimitBadge(r)}</span>
      <span class="role-chip-meta muted small${count > MAX_PURPOSES_PER_ROLE ? ' over-limit' : ''}" title="${esc(cardUpdateTitle(r))}">${esc(meta)}</span></button>`;
  }).join('');
  const purposes = purposesForRole(role.id);
  const allPurposes = purposesForRole(role.id);
  const purpose = selectedPurposeId ? cardById(selectedPurposeId) : null;
  const rf = displayText(role).fields;
  let html = `<div class="panel hierarchy-detail">
    <nav class="breadcrumb" aria-label="breadcrumb">
      <button data-hier-act="crumb-roles">${esc(t('nav.role'))}</button> ›
      <button data-hier-act="crumb-role" data-id="${esc(role.id)}"><span class="${isDefaultField(role, 'title', rf.title) ? 'is-default-value' : ''}">${esc(rf.title)}</span></button>
      ${purpose ? ` › <span aria-current="page" class="${isDefaultField(purpose, 'title') ? 'is-default-value' : ''}">${esc(displayText(purpose).fields.title)}</span>` : ''}
    </nav>
    <div class="row between wrap">
      <h3><span class="${isDefaultField(role, 'title', rf.title) ? 'is-default-value' : ''}">${esc(rf.title)}</span>${selfRatingBadge(role)}${journalBadge(role)}</h3>
    </div>
    <p class="muted small">${esc(t('today.derivedHelp'))}</p>
    ${isOverLimit(role) ? `<p class="over-limit-note">${esc(t('limits.overLimit'))} — ${esc(t('limits.guidance'))}</p>` : ''}
    <div class="row wrap">
      <button data-tip="tip.fieldOpenToday" data-hier-act="open" data-id="${esc(role.id)}">${esc(t('roles.openToday'))}</button>
      <button data-tip="tip.fieldAddPurpose" data-hier-act="add-purpose" data-id="${esc(role.id)}" class="primary">${esc(t('hierarchy.addPurpose'))}</button>
      ${copyCardButtonHtml(role)}
    </div>${cardDetailFieldsHtml(role)}`;
  if (!purpose) {
    html += `<h4>${esc(t('hierarchy.purposesOf', { title: rf.title }))}</h4>`;
    html += purposes.length
      ? `<ol class="hierarchy-list">${purposes.map((p) => hierarchyRow(p, 'select-purpose')).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noPurposes'))}</p>`;
    html += journalHtml(role);
  } else {
    const pf = displayText(purpose).fields;
    const games = gamesForPurpose(purpose.id);
    const allGames = gamesForPurpose(purpose.id);
    html += `<div class="purpose-detail">
      <button data-hier-act="back-purposes">${esc(t('hierarchy.backToPurposes'))}</button>
      <div class="row between wrap"><h4><span class="${isDefaultField(purpose, 'title', pf.title) ? 'is-default-value' : ''}">${esc(pf.title)}</span>${selfRatingBadge(purpose)}${journalBadge(purpose)}</h4>
</div>
      <p class="muted small">${esc(t('today.derivedHelp'))}</p>
      ${isOverLimit(purpose) ? `<p class="over-limit-note">${esc(t('limits.overLimit'))} — ${esc(t('limits.guidance'))}</p>` : ''}
      <p class="muted">${esc(t('hierarchy.purposeRoles'))}:
        ${rolesForPurpose(purpose).map((r) =>
          `<button class="role-chip small" data-tip="tip.fieldLinks" data-hier-act="goto-role" data-id="${esc(r.id)}"><span class="${isDefaultField(r, 'title') ? 'is-default-value' : ''}">${esc(displayText(r).fields.title)}</span></button>`).join(' ') || esc(t('hierarchy.none'))}</p>
      <div class="row wrap">
        <button data-tip="tip.fieldLinks" data-hier-act="detach-purpose" data-id="${esc(purpose.id)}">${esc(t('hierarchy.detachFromRole'))}</button>
        <button data-tip="tip.fieldPickerAdd" data-hier-act="add-role" data-id="${esc(purpose.id)}">${esc(t('picker.addRole'))}</button>
        <button data-tip="tip.fieldAddGame" data-hier-act="add-game" data-id="${esc(purpose.id)}" class="primary">${esc(t('hierarchy.addGame'))}</button>
      </div>${cardDetailFieldsHtml(purpose)}
      <h4>${esc(t('hierarchy.gamesOf', { title: pf.title }))}</h4>`;
    html += games.length
      ? `<ol class="hierarchy-list">${games.map((g) => hierarchyRow(g, 'select-game')).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noGames'))}</p>`;
    html += journalHtml(purpose);
    const game = selectedGameId ? cardById(selectedGameId) : null;
    if (game && allGames.some((g) => g.id === game.id)) {
      html += `<div class="panel game-journal">
        <div class="row between wrap"><h4><span class="${isDefaultField(game, 'title') ? 'is-default-value' : ''}">${esc(displayText(game).fields.title)}</span>${selfRatingBadge(game)}</h4>
</div>
        <div class="row wrap">
          <button data-tip="tip.fieldOpenToday" data-hier-act="open-game" data-id="${esc(game.id)}">${esc(t('roles.openToday'))}</button>
          <button data-tip="tip.fieldLinks" data-hier-act="detach-game" data-id="${esc(game.id)}">${esc(t('hierarchy.detachFromPurpose'))}</button>
        </div>${cardDetailFieldsHtml(game)}${journalHtml(game)}</div>`;
    }
    html += '</div>';
  }
  html += '</div>';
  detail.innerHTML = html;
}
function selectRole(id, keepPurpose = false) {
  flushAllDetailDrafts();
  selectedRoleId = id;
  if (!keepPurpose) { selectedPurposeId = null; selectedGameId = null; }
  renderRoles();
}
function stepRole(delta) {
  const roles = roleCards();
  if (!roles.length) return;
  const i = roles.findIndex((r) => r.id === selectedRoleId);
  const next = roles[(i + delta + roles.length) % roles.length];
  selectRole(next.id);
}
function openCardInTodayOrEditor(card) {
  if (!card) return;
  if (editing) closeInlineEditor(true);
  jumpToCardInSession(card, true); // any live card
  save();
  showView('today');
  focusNoScroll($('flip-card'), captureScrollState());
}

function renderRpg() {
  if (!state) return;
  $('roles-sort').value = roleSortMode();
  if (!RPG_MODES.includes(rpgMode)) rpgMode = migrateRpgMode(state.settings.rpgMode, state.settings.attentionFilter);
  const roles = roleCards();
  $('roles-empty').hidden = roles.length > 0;
  // At the limit (8/8) is "full", not over limit; only > MAX_ROLES is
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
function openRole(card) {
  if (!card) return;
  if (editing) closeInlineEditor(true);
  jumpToCardInSession(card, false);
  save();
  showView('today');
  focusNoScroll($('flip-card'), captureScrollState());
}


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
async function selfRateFromAttention(card, rating) {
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
  const session = state.session;
  if (session && session.queueIds.includes(card.id)) {
    if (!session.ratedIds.includes(card.id)) session.ratedIds.push(card.id);
    session.skippedIds = session.skippedIds.filter((id) => id !== card.id);
  }
  selfDrafts.delete(card.id);
  // In the Game tab the rated card sinks to the bottom; select the
  // next waiting Game at the top instead of following it down.
  if (!$('view-game').hidden && selectedGameId === card.id) {
    const next = firstWaitingGame();
    if (next) selectedGameId = next.id;
  }
  const scrollState = captureScrollState();
  await save();
  renderAttention(); renderDeck(); renderRoles();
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
  $('dialog-lang-note').textContent = card ? t('today.editLang') : '';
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
  dialogDefaultFields = card ? cleanDefaultFields(card.defaultFields)
    : DEFAULT_VALUE_FIELDS.filter((field) => !String(f[field] || '').trim());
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
    if (state.session && !card.archived &&
        !state.session.queueIds.includes(card.id)) {
      state.session.queueIds.push(card.id);
    }
    if (pendingTodoMap) {
      const blk = nau().journals[pendingTodoMap.dateKey]?.blocks
        .find((b) => b.id === pendingTodoMap.blockId);
      if (blk) nauMapBlock(blk, card);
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

/* ---------- Nautilus Today: day plan + todo -> Purpose/Game mapping ----------
   Clean-room reimplementation of the Nautilus day-planner behaviour
   (blocks parsed from text, spiral day view, carry-over) merged into the
   RPG Deck Today tab. A todo may map to one Game (preferred) or Purpose;
   mapped flexible todos are scheduled/ranked above unmapped ones, fixed
   events keep their time. Unmapped is a first-class state. Mapping a todo
   remembers a rule by description signature so the same todo auto-maps
   next time. Mapped todo add/start and completion append journal entries
   to the mapped card (deduped by lineage + event), so copy-as-Markdown
   carries the evidence. */
const NAU_DEFAULTS = { workdayStart: 480, workdayEnd: 1320, defaultDuration: 30,
  urgentTag: '!!!', autoPostpone: true };
const NAU_ROLE_COLORS = ['#2e6da9', '#c2571b', '#2e7d4f', '#7b3fa0',
  '#b03a5b', '#0f7a7a', '#8a6d1b', '#4455aa'];
let pendingTodoMap = null; // {dateKey, blockId} while creating a card to map
let nauSaveTimer = null;

function nauClamp(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
function normalizeNauBlock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rpg = raw.rpg && typeof raw.rpg === 'object' &&
    typeof raw.rpg.cardId === 'string' && raw.rpg.cardId
    ? { cardId: raw.rpg.cardId.slice(0, 120),
        kind: raw.rpg.kind === 'purpose' ? 'purpose' : 'game',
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
  const out = { selectedDate: todayKey(), settings: { ...NAU_DEFAULTS },
    journals: {}, mappingRules: {}, filter: 'all' };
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
      };
      for (const b of out.journals[key].blocks) if (!b.lineageId) b.lineageId = b.id;
    }
  }
  if (raw.mappingRules && typeof raw.mappingRules === 'object') {
    for (const [sig, rule] of Object.entries(raw.mappingRules)) {
      if (rule && typeof rule.cardId === 'string' && rule.cardId) {
        out.mappingRules[String(sig).slice(0, 300)] = {
          cardId: rule.cardId.slice(0, 120),
          kind: rule.kind === 'purpose' ? 'purpose' : 'game' };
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
function nauClock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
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
function ensureNauJournal(key) {
  const n = nau();
  const sourceKey = nauPreviousKey(key);
  const existing = n.journals[key];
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
    rolledOverFrom: sourceKey };
  return n.journals[key];
}
/* Schedule: fixed events keep their time; flexible todos fill the gaps,
   mapped first (urgent first within each group), then unmapped. */
function nauSchedule(blocks, settings = nau().settings, planFrom = null) {
  const parsed = blocks.map((b, i) => ({ ...parseNauBlock(b, settings), index: i }))
    .filter((p) => p.description);
  const rank = (p) => (p.mapped ? 0 : 2) + (p.urgent ? 0 : 1);
  const todos = parsed.filter((p) => p.type === 'task' && !p.done)
    .sort((a, b) => rank(a) - rank(b) || a.index - b.index);
  const events = parsed.filter((p) => p.type === 'event')
    .sort((a, b) => a.start - b.start || a.index - b.index);
  const done = parsed.filter((p) => p.type === 'task' && p.done);
  const start0 = settings.workdayStart, end0 = settings.workdayEnd;
  let from = planFrom == null ? start0 : nauClamp(planFrom, start0, end0, start0);
  const scheduled = [];
  const queue = [...todos];
  let time = start0;
  const evQueue = [...events];
  for (let guard = 0; guard < 10000; guard++) {
    if (time >= end0) break;
    const ev = evQueue[0];
    if (ev && ev.start <= time) {
      scheduled.push(ev); time = Math.max(time, ev.end); evQueue.shift(); continue;
    }
    const gapEnd = Math.min(ev ? ev.start : end0, end0);
    if (time < from) {
      const e = Math.min(gapEnd, from);
      if (e > time) scheduled.push({ id: 'free-' + time, freetime: true,
        description: '', start: time, end: e, duration: e - time });
      time = e; continue;
    }
    const todo = queue[0];
    if (!todo) {
      if (gapEnd > time) scheduled.push({ id: 'free-' + time, freetime: true,
        description: '', start: time, end: gapEnd, duration: gapEnd - time });
      time = gapEnd; continue;
    }
    if (time + todo.duration <= gapEnd) {
      scheduled.push({ ...todo, start: time, end: time + todo.duration });
      time += todo.duration; queue.shift(); continue;
    }
    if (gapEnd > time) {
      scheduled.push({ id: 'free-' + time, freetime: true, description: '',
        start: time, end: gapEnd, duration: gapEnd - time });
      time = gapEnd; continue;
    }
    if (ev) continue;
    break;
  }
  while (evQueue.length) scheduled.push(evQueue.shift());
  scheduled.sort((a, b) => a.start - b.start);
  return { parsed, scheduled, overflow: queue, done };
}
function nauAncestorRole(card) {
  if (!card) return null;
  const kind = categoryKind(card);
  if (kind === 'role') return card;
  if (kind === 'purpose') return rolesForPurpose(card)[0] || null;
  if (kind === 'game') {
    for (const p of (card.links.purposeIds || []).map(cardById).filter(Boolean)) {
      const r = rolesForPurpose(p)[0];
      if (r) return r;
    }
  }
  return null;
}
function nauRoleColor(role) {
  if (!role) return '#5b8cc0';
  const roles = liveCards().filter(isRoleCard);
  const i = roles.findIndex((r) => r.id === role.id);
  return NAU_ROLE_COLORS[(i >= 0 ? i : 0) % NAU_ROLE_COLORS.length];
}
function nauSegmentColor(seg) {
  if (seg.freetime) return 'var(--surface-2)';
  if (seg.done) return '#b9beb9';
  if (seg.type === 'event') return '#e3b505';
  if (seg.mappedCard) return nauRoleColor(nauAncestorRole(seg.mappedCard));
  return '#5b8cc0';
}
function nauSpiralSvg(schedule, settings) {
  const span = Math.max(1, settings.workdayEnd - settings.workdayStart);
  const cx = 150, cy = 150;
  const point = (min, r) => {
    const a = -Math.PI / 2 + ((min - settings.workdayStart) / span) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const radius = (min) => 138 - 78 * ((min - settings.workdayStart) / span);
  const arc = (seg) => {
    const steps = Math.max(2, Math.ceil((seg.end - seg.start) / 10));
    const outer = [], inner = [];
    for (let i = 0; i <= steps; i++) {
      const m = seg.start + ((seg.end - seg.start) * i) / steps;
      outer.push(point(m, radius(m)).map((v) => v.toFixed(1)).join(','));
      inner.unshift(point(m, Math.max(18, radius(m) - 26))
        .map((v) => v.toFixed(1)).join(','));
    }
    const label = seg.freetime ? t('nau.free')
      : `${nauClock(seg.start)}–${nauClock(seg.end)} ${seg.description}`;
    return `<polygon points="${outer.join(' ')} ${inner.join(' ')}"
      fill="${nauSegmentColor(seg)}" fill-opacity="${seg.done ? 0.45 : 0.9}"
      stroke="${seg.urgent ? '#c0392b' : 'var(--bg)'}" stroke-width="${seg.urgent ? 2.5 : 1}">
      <title>${esc(label)}</title></polygon>`;
  };
  const ticks = [];
  for (let m = Math.ceil(settings.workdayStart / 60) * 60;
       m <= settings.workdayEnd; m += 60) {
    const [x, y] = point(m, radius(m) + 10);
    ticks.push(`<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" class="nau-tick"
      text-anchor="middle">${Math.floor(m / 60)}</text>`);
  }
  return `<svg class="nau-spiral" viewBox="0 0 300 300" role="img"
    aria-label="${esc(t('nau.spiralLabel'))}">${schedule.scheduled.map(arc).join('')}${ticks.join('')}</svg>`;
}
/* Journal evidence on the mapped card. Deduped per lineage + event via
   block.todoJournal flags carried across days, plus a text scan fallback. */
function nauTodoJournal(block, event) {
  const card = block.rpg?.cardId ? cardById(block.rpg.cardId) : null;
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
  const dup = (card.journal || []).some((e) => e.kind === 'todo' &&
    e.todoLineage === (block.lineageId || block.id) && e.todoEvent === event);
  block.todoJournal[event] = true;
  if (dup) return false;
  card.journal = card.journal || [];
  card.journal.unshift({
    id: uid(), createdAt: stamp, updatedAt: stamp, sourceLocale: localeCode,
    texts: { [localeCode]: { text, origin: 'original', stale: false, updatedAt: stamp } },
    kind: 'todo', dateKey: nau().selectedDate, selfRating: null,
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
function nauPlanFrom() {
  const n = nau();
  if (!n.settings.autoPostpone || n.selectedDate !== todayKey())
    return n.settings.workdayStart;
  const d = new Date();
  return Math.ceil((d.getHours() * 60 + d.getMinutes()) / 10) * 10;
}
function nauSortedBlocks(journal, schedule) {
  const schedById = new Map(schedule.scheduled.filter((s) => s.block)
    .map((s) => [s.id, s]));
  const rows = journal.blocks.map((b, i) => ({ block: b, index: i,
    parsed: parseNauBlock(b), sched: schedById.get(b.id) || null }));
  const rank = (r) => r.parsed.done ? 4
    : r.parsed.type === 'event' ? 3
    : r.parsed.mapped ? 0 : 1;
  // Mapped flexible todos rank on top, then unmapped; fixed events keep
  // time order after them in the list (the spiral shows true chronology).
  return rows.sort((a, b) => rank(a) - rank(b) ||
    (a.parsed.type === 'event' && b.parsed.type === 'event'
      ? a.parsed.start - b.parsed.start : 0) ||
    ((b.parsed.urgent ? 1 : 0) - (a.parsed.urgent ? 1 : 0)) ||
    a.index - b.index);
}
function nauChipHtml(row) {
  const { block, parsed } = row;
  if (parsed.type === 'event') return '';
  if (parsed.mappedCard) {
    const kindLabel = t(categoryKind(parsed.mappedCard) === 'purpose'
      ? 'nau.kindPurpose' : 'nau.kindGame');
    const archived = parsed.mappedCard.archived
      ? ' · ' + t('nau.archived') : '';
    const auto = block.rpg?.auto ? ' · ' + t('nau.auto') : '';
    return `<span class="nau-chip-wrap">
      <button type="button" class="nau-chip mapped" data-nau-map="${esc(block.id)}"
        data-tip="tip.nauMap" title="${esc(t('nau.changeMapping'))}">${esc(kindLabel)} · ${esc(displayText(parsed.mappedCard).fields.title)}${esc(archived)}${esc(auto)}</button>
      <button type="button" class="nau-chip-x" data-nau-unmap="${esc(block.id)}"
        aria-label="${esc(t('nau.unmap'))}" title="${esc(t('nau.unmap'))}">×</button></span>`;
  }
  return `<button type="button" class="nau-chip" data-nau-map="${esc(block.id)}"
    data-tip="tip.nauMap">${esc(t('nau.map'))}</button>`;
}
function nauEveningStripHtml(journal) {
  const mappedGameIds = new Set(journal.blocks
    .filter((b) => b.rpg?.kind === 'game').map((b) => b.rpg.cardId));
  const memo = new Map();
  const games = liveCards().filter(isGameCard)
    .map((c) => attentionInfo(c, new Date(), memo))
    .filter((info) => mappedGameIds.has(info.card.id) || !info.cooling)
    .sort((a, b) => (mappedGameIds.has(b.card.id) ? 1 : 0) -
      (mappedGameIds.has(a.card.id) ? 1 : 0) || compareAttention(a, b))
    .slice(0, 6).map((info) => info.card);
  if (!games.length) return '';
  return `<section class="panel nau-evening" aria-label="${esc(t('nau.evening'))}">
    <h3>${esc(t('nau.evening'))}</h3>
    <p class="muted small">${esc(t('nau.eveningHelp'))}</p>
    ${games.map((g) => {
      const record = selfRatingRecord(g.id);
      const doneToday = journal.blocks.filter((b) =>
        b.rpg?.cardId === g.id && parseNauBlock(b).done).length;
      return `<div class="nau-evening-row">
        <span class="nau-evening-title">${esc(displayText(g).fields.title)}
          ${doneToday ? `<span class="badge">✓ ${doneToday}</span>` : ''}</span>
        <span class="nau-rate-row" role="group"
          aria-label="${esc(t('today.selfRatingLabel'))} ${esc(displayText(g).fields.title)}">
          ${Array.from({ length: 10 }, (_, v) =>
            `<button type="button" class="nau-rate${record?.rating === v ? ' selected' : ''}"
              data-nau-rate="${esc(g.id)}" data-rating="${v}">${v}</button>`).join('')}
        </span></div>`;
    }).join('')}
  </section>`;
}
function renderNautilus() {
  const host = $('nautilus-today');
  if (!host || !state) return;
  const active = document.activeElement;
  if (active && host.contains(active) && active.dataset?.nauField &&
      active.dataset.nauField !== 'add') return; // don't clobber typing
  const n = nau();
  if (!n.journals[n.selectedDate]) ensureNauJournal(n.selectedDate);
  const journal = n.journals[n.selectedDate];
  let changed = false;
  for (const b of journal.blocks) if (nauApplyRule(b)) changed = true;
  if (changed) save();
  const schedule = nauSchedule(journal.blocks, n.settings, nauPlanFrom());
  const rows = nauSortedBlocks(journal, schedule);
  const tasks = rows.filter((r) => r.parsed.type === 'task' && r.parsed.description);
  const mapped = tasks.filter((r) => r.parsed.mapped);
  const unmapped = tasks.filter((r) => !r.parsed.mapped && !r.parsed.done);
  const visible = rows.filter((r) => n.filter === 'all' ? true
    : n.filter === 'mapped' ? r.parsed.mapped
    : r.parsed.type === 'task' && !r.parsed.mapped && !r.parsed.done);
  const mins = (list) => list.reduce((s, r) => s + r.parsed.plannedDuration, 0);
  const rolesToday = [...new Map(schedule.scheduled
    .filter((s) => s.mappedCard).map((s) => {
      const role = nauAncestorRole(s.mappedCard);
      return role ? [role.id, role] : null;
    }).filter(Boolean)).values()];
  const filterBtn = (value, label, count) =>
    `<button type="button" class="nau-filter${n.filter === value ? ' selected' : ''}"
      data-nau-filter="${value}" aria-pressed="${n.filter === value}">${esc(label)} (${count})</button>`;
  host.innerHTML = `
  <div class="nau-head">
    <div class="row wrap">
      <button type="button" data-nau-day="-1" aria-label="${esc(t('nau.prevDay'))}">←</button>
      <label class="nau-date-wrap"><span class="sr-only">${esc(t('nau.date'))}</span>
        <input type="date" id="nau-date" data-nau-field="date" value="${esc(n.selectedDate)}"></label>
      <button type="button" data-nau-day="1" aria-label="${esc(t('nau.nextDay'))}">→</button>
      <button type="button" data-nau-today>${esc(t('nav.today'))}</button>
    </div>
    <p class="muted small nau-summary">${esc(t('nau.summary', {
      mapped: mapped.length, mappedMin: mins(mapped),
      unmapped: unmapped.length, unmappedMin: mins(unmapped) }))}</p>
  </div>
  <div class="nau-layout">
    <div class="nau-left">
      <form id="nau-add-form" class="nau-add">
        <label data-tip="tip.nauAdd"><span class="sr-only">${esc(t('nau.add'))}</span>
          <input id="nau-add-input" data-nau-field="add" maxlength="500"
            placeholder="${esc(t('nau.addPlaceholder'))}"></label>
        <button type="submit" class="primary">${esc(t('nau.add'))}</button>
      </form>
      <p class="muted small">${esc(t('nau.syntaxHelp'))}</p>
      <div class="row wrap nau-filters" role="group" aria-label="${esc(t('nau.filter'))}">
        ${filterBtn('all', t('nau.filterAll'), tasks.length)}
        ${filterBtn('mapped', t('nau.filterMapped'), mapped.length)}
        ${filterBtn('unmapped', t('nau.filterUnmapped'), unmapped.length)}
      </div>
      <ol class="nau-blocks">
      ${visible.map((r) => {
        const p = r.parsed;
        const meta = p.type === 'event'
          ? `${nauClock(p.start)}–${nauClock(p.end)}`
          : p.done ? '✓' + (p.doneAt != null ? ' ' + nauClock(p.doneAt) : '')
          : r.sched ? `${nauClock(r.sched.start)} · ${p.plannedDuration}m`
          : `${p.plannedDuration}m · ${t('nau.overflow')}`;
        return `<li class="nau-block${p.done ? ' done' : ''}${p.urgent ? ' urgent' : ''}${p.mapped ? ' mapped' : ''}"
            style="margin-left:${(r.block.indent || 0) * 18}px">
          <input type="checkbox" data-nau-done="${esc(r.block.id)}"
            ${p.done ? 'checked' : ''} aria-label="${esc(t('nau.done'))}">
          <input class="nau-block-text" data-nau-field="block" data-nau-block="${esc(r.block.id)}"
            value="${esc(r.block.text)}" maxlength="500"
            aria-label="${esc(p.description || t('nau.task'))}">
          <span class="nau-meta muted small">${esc(meta)}</span>
          ${nauChipHtml(r)}
          <button type="button" class="nau-del" data-nau-del="${esc(r.block.id)}"
            aria-label="${esc(t('nau.remove'))}" title="${esc(t('nau.remove'))}">×</button>
        </li>`;
      }).join('') || `<li class="muted">${esc(t('nau.empty'))}</li>`}
      </ol>
      ${schedule.overflow.length ? `<p class="muted small">${esc(t('nau.overflowList', {
        count: schedule.overflow.length,
        minutes: schedule.overflow.reduce((s, x) => s + x.duration, 0) }))}</p>` : ''}
      <label data-tip="tip.nauNotes"><span>${esc(t('nau.notes'))}</span>
        <textarea id="nau-notes" data-nau-field="notes" rows="3"
          placeholder="${esc(t('nau.notesPlaceholder'))}">${esc(journal.notes)}</textarea></label>
      <div class="row wrap nau-tools">
        <label class="file-btn" data-tip="tip.nauImport"><span>${esc(t('nau.import'))}</span>
          <input type="file" id="nau-import-file" accept="application/json,.json" hidden></label>
        <button type="button" data-nau-copy-summary>${esc(t('nau.copySummary'))}</button>
      </div>
    </div>
    <div class="nau-right">
      ${nauSpiralSvg(schedule, n.settings)}
      <ul class="nau-legend">
        ${rolesToday.map((r) => `<li><span class="nau-swatch"
          style="background:${nauRoleColor(r)}"></span>${esc(displayText(r).fields.title)}</li>`).join('')}
        <li><span class="nau-swatch" style="background:#e3b505"></span>${esc(t('nau.event'))}</li>
        <li><span class="nau-swatch" style="background:#5b8cc0"></span>${esc(t('nau.unmapped'))}</li>
        <li><span class="nau-swatch" style="background:var(--surface-2)"></span>${esc(t('nau.free'))}</li>
      </ul>
    </div>
  </div>
  ${nauEveningStripHtml(journal)}`;
  wireNautilus(host);
}
function nauShiftDate(key, delta) {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}
async function nauRefresh() { await save(); renderNautilus(); }
function wireNautilus(host) {
  host.querySelectorAll('[data-nau-day]').forEach((b) =>
    b.addEventListener('click', async () => {
      nau().selectedDate = nauShiftDate(nau().selectedDate, Number(b.dataset.nauDay));
      ensureNauJournal(nau().selectedDate);
      await nauRefresh();
    }));
  host.querySelector('[data-nau-today]')?.addEventListener('click', async () => {
    nau().selectedDate = todayKey();
    ensureNauJournal(nau().selectedDate);
    await nauRefresh();
  });
  $('nau-date')?.addEventListener('change', async (e) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
      nau().selectedDate = e.target.value;
      ensureNauJournal(nau().selectedDate);
      await nauRefresh();
    }
  });
  $('nau-add-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('nau-add-input');
    const text = input.value.trim();
    if (!text) return;
    const block = normalizeNauBlock({ id: uid(), text });
    block.lineageId = block.id;
    nauApplyRule(block);
    if (block.rpg) nauTodoJournal(block, 'added');
    nau().journals[nau().selectedDate].blocks.push(block);
    input.value = '';
    await nauRefresh();
    $('nau-add-input')?.focus();
  });
  host.querySelectorAll('[data-nau-filter]').forEach((b) =>
    b.addEventListener('click', async () => {
      nau().filter = b.dataset.nauFilter;
      await nauRefresh();
    }));
  host.querySelectorAll('[data-nau-done]').forEach((box) =>
    box.addEventListener('change', async () => {
      const block = nauBlockById(box.dataset.nauDone);
      if (!block) return;
      const p = parseNauBlock(block);
      if (box.checked && !p.done) {
        const d = new Date();
        block.text = ('DONE ' + block.text.replace(/^\s*TODO\b\s*/i, '') +
          ' d' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0')).trim();
        nauTodoJournal(block, 'completed');
      } else if (!box.checked && p.done) {
        block.text = block.text.replace(/^\s*(DONE|CANCELED|CANCELLED)\b\s*/i, 'TODO ')
          .replace(/(^|\s)d\d{1,2}(?::\d{1,2})?(?=$|\s|[),.;])/g, '$1').trim();
        if (block.todoJournal) block.todoJournal.completed = false;
      }
      await nauRefresh();
    }));
  host.querySelectorAll('[data-nau-block]').forEach((input) => {
    input.addEventListener('change', async () => {
      const block = nauBlockById(input.dataset.nauBlock);
      if (!block) return;
      const wasDone = parseNauBlock(block).done;
      block.text = input.value.trim();
      if (!block.rpg) nauApplyRule(block);
      const now = parseNauBlock(block);
      if (now.done && !wasDone) nauTodoJournal(block, 'completed');
      else if (block.rpg && /^\s*DOING\b/i.test(block.text))
        nauTodoJournal(block, 'started');
      await nauRefresh();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    });
  });
  host.querySelectorAll('[data-nau-map]').forEach((b) =>
    b.addEventListener('click', () => openPicker('todo-map', b.dataset.nauMap)));
  host.querySelectorAll('[data-nau-unmap]').forEach((b) =>
    b.addEventListener('click', async () => {
      nauUnmapBlock(nauBlockById(b.dataset.nauUnmap));
      await nauRefresh();
    }));
  host.querySelectorAll('[data-nau-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const j = nau().journals[nau().selectedDate];
      j.blocks = j.blocks.filter((x) => x.id !== b.dataset.nauDel);
      await nauRefresh();
    }));
  $('nau-notes')?.addEventListener('input', (e) => {
    nau().journals[nau().selectedDate].notes = e.target.value;
    clearTimeout(nauSaveTimer);
    nauSaveTimer = setTimeout(save, 400);
  });
  $('nau-import-file')?.addEventListener('change', async (e) => {
    if (e.target.files[0]) await importNautilusBackup(e.target.files[0]);
  });
  host.querySelector('[data-nau-copy-summary]')?.addEventListener('click',
    copyNauSummary);
  host.querySelectorAll('[data-nau-rate]').forEach((b) =>
    b.addEventListener('click', async () => {
      const card = cardById(b.dataset.nauRate);
      if (!card) return;
      await persistDraftRating(card, Number(b.dataset.rating));
      renderNautilus();
    }));
}
async function importNautilusBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { toast(t('error.import')); return false; }
  const incoming = normalizeNautilus(data?.nautilus || data);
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
  if (data?.settings && !data?.cards) n.settings = incoming.settings;
  ensureNauJournal(n.selectedDate);
  await nauRefresh();
  toast(t('nau.imported', { count: added }));
  return true;
}
async function copyNauSummary() {
  const n = nau();
  const journal = n.journals[n.selectedDate];
  const rows = nauSortedBlocks(journal,
    nauSchedule(journal.blocks, n.settings, nauPlanFrom()));
  const lines = ['# ' + n.selectedDate, ''];
  for (const r of rows) {
    if (!r.parsed.description) continue;
    const map = r.parsed.mappedCard
      ? ' → ' + displayText(r.parsed.mappedCard).fields.title : '';
    lines.push('- [' + (r.parsed.done ? 'x' : ' ') + '] ' +
      r.parsed.description + ' (' + r.parsed.plannedDuration + 'm)' + map);
  }
  if (journal.notes.trim()) lines.push('', journal.notes.trim());
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    toast(t('nau.copied'));
  } catch { toast(t('error.import')); }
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
      `<h4 class="${isDefaultField(card, 'title', f.title) ? 'is-default-value' : ''}">${esc(f.title)}</h4>` +
      (isPurposeCard(card) && f.whyMatters
        ? `<p class="${isDefaultField(card, 'whyMatters', f.whyMatters) ? 'is-default-value' : ''}"><strong>${esc(t('card.whyMatters'))}</strong><br>${esc(f.whyMatters)}</p>` : '') +
      `<p class="${isDefaultField(card, 'front', f.front) ? 'is-default-value' : ''}">${esc(f.front)}</p>${foot}</div>`;
  }
  return `<div class="print-card"><p class="pk"><span>${esc(t('card.back'))}</span>` +
    `<span class="${isDefaultField(card, 'title', f.title) ? 'is-default-value' : ''}">${esc(f.title)}</span></p><p class="${isDefaultField(card, 'back', f.back) ? 'is-default-value' : ''}">${esc(f.back)}</p>` +
    (f.obstacle ? `<p class="${isDefaultField(card, 'obstacle', f.obstacle) ? 'is-default-value' : ''}"><strong>${esc(t('card.obstacle'))}</strong><br>${esc(f.obstacle)}</p>` : '') +
    (f.ifThen ? `<p class="${isDefaultField(card, 'ifThen', f.ifThen) ? 'is-default-value' : ''}"><strong>${esc(t('card.ifThen'))}</strong><br>${esc(f.ifThen)}</p>` : '') +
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

/* ---------- export / import ---------- */
function exportBackup() {
  const payload = {
    app: 'rpg-deck', schemaVersion: 16, appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    cards: sortedCards(), checkins: state.checkins, settings: state.settings,
    session: state.session, nautilus: state.nautilus,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rpg-deck-backup-' + todayKey() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(t('toast.exported'));
}
async function importBackup(file, mode) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { toast(t('error.import')); return false; }
  if (!data || (!Array.isArray(data.cards) && !data.journals && !data.nautilus)) {
    toast(t('error.import')); return false;
  }
  if (!Array.isArray(data.cards)) return importNautilusBackup(file);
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
  } else {
    const settings = state?.settings;
    state = emptyState();
    if (settings) state.settings = settings;
    state.cards = incoming;
    pruneLinks(state.cards);
    selectedRoleId = null; selectedPurposeId = null; selectedGameId = null;
    state.checkins = normalizeCheckins(data.checkins);
    if (typeof data.settings?.autoAdvance === 'boolean') {
      state.settings.autoAdvance = data.settings.autoAdvance;
    }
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
    if (SESSION_ORDERS.includes(data.settings?.sessionOrder)) {
      state.settings.sessionOrder = data.settings.sessionOrder;
    } else if (data.settings?.sessionOrder === 'deck') {
      state.settings.sessionOrder = 'hierarchy';
    } else if (data.settings?.sessionOrder === 'importance') {
      state.settings.sessionOrder = 'attention';
    }
    // Legacy Daily-only scope migrates to Games.
    state.settings.sessionScope = SESSION_SCOPES.includes(data.settings?.sessionScope)
      ? data.settings.sessionScope : 'game';
    state.session = normalizeSession(data.session, state.cards);
    if (data.nautilus) state.nautilus = normalizeNautilus(data.nautilus);
  }
  state.onboarded = true;
  cancelPendingAdvance(); reviewingSummary = false; sessionResumePending = true;
  currentIndex = state.session?.index || 0; flipped = false; editing = null; selfDrafts.clear();
  await save();
  // Over-limit imports are kept whole and flagged, never trimmed.
  toast(hasOverLimit() ? t('limits.overLimitImported') : t('toast.imported'));
 
  return true;
}

/* ---------- settings ---------- */
function renderStorageInfo() {
  if (state) $('storage-info').textContent = t('settings.storage', { cards: state.cards.length });
}
async function startWith(cards) {
  const settings = state?.settings;
  state = emptyState();
  if (settings) state.settings = settings;
  state.cards = cards;
  state.onboarded = true;
  cancelPendingAdvance(); reviewingSummary = false;
  currentIndex = 0; flipped = false; editing = null; selfDrafts.clear();
  await save();
  showView(cards.length ? 'today' : 'role');
 
}


/* ---------- tooltips ---------- */
let tipTimer = null, tipHideTimer = null, tipDescribedEl = null;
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
function showTooltip(target) {
  if (guide || !target?.dataset?.tip) return;
  const tip = $('tooltip');
  tip.textContent = t(target.dataset.tip) +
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
  positionTooltip(target);
}
function hideTooltip() {
  clearTimeout(tipTimer); clearTimeout(tipHideTimer);
  if (tipDescribedEl) tipDescribedEl.removeAttribute('aria-describedby');
  tipDescribedEl = null;
  $('tooltip').hidden = true;
}
function wireTooltips() {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTooltip(el), 350);
  });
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
    { target: '#card-title', title: 'guide.edit.title', body: 'guide.edit.body' },
    { target: '#btn-flip', title: 'guide.flip.title', body: 'guide.flip.body' },
    { target: '.today-actions', title: 'guide.move.title', body: 'guide.move.body' },
    { target: '.session-controls', title: 'guide.session.title', body: 'guide.session.body' },
    { target: '[data-view="role"]', title: 'guide.rpg.title', body: 'guide.rpg.body' },
    { target: '#today-self', title: 'guide.journal.title', body: 'guide.journal.body' },
    { target: '[data-view="settings"]', title: 'guide.language.title', body: 'guide.language.body' },
    { target: '[data-view="settings"]', title: 'guide.print.title', body: 'guide.print.body' },
  ].filter((step) => {
    const el = document.querySelector(step.target);
    return el && el.getClientRects().length > 0;
  });
}
function maybeAutoGuide() {
  if (guide || editing || !state?.onboarded) return;
  if (localStorage.getItem(LS_GUIDE)) return;
  if (!state.cards.length) return; // wait until there is a card to point at
  setTimeout(() => {
    if (!guide && !editing && !$('view-today').hidden &&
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
}
function guideMove(delta) {
  if (!guide) return;
  const next = guide.index + delta;
  if (next >= guide.steps.length) { endGuide(); return; }
  if (next < 0) return;
  guide.index = next;
  renderGuideStep();
}

/* ---------- wiring ---------- */
function wire() {
  document.querySelectorAll('.tabs [data-view]').forEach((b) => {
    b.addEventListener('click', () => showView(b.dataset.view));
  });
  $('btn-start-template').addEventListener('click', () => startWith(templateCards()));
  $('btn-start-blank').addEventListener('click', () => startWith([]));
  $('import-file-onboarding').addEventListener('change', async (e) => {
    if (e.target.files[0] && await importBackup(e.target.files[0], 'replace')) showView('today');
    e.target.value = '';
  });

  $('flip-card').addEventListener('click', (e) => {
    if (guide || pendingAdvance) return;
    if (window.getSelection?.().toString()) return; // selecting text, not a tap
    const field = e.target.closest?.('[data-edit-field]');
    if (field) { openInlineEditor(field.dataset.editField); return; }
    setFlipped(!flipped); // empty space flips; text edits
  });
  $('flip-card').addEventListener('keydown', (e) => {
    const field = e.target.closest?.('[data-edit-field]');
    if (field && (e.key === 'Enter' || e.key === 'F2')) {
      e.preventDefault(); openInlineEditor(field.dataset.editField);
    }
  });
  $('btn-flip').addEventListener('click', () => setFlipped(!flipped));
  $('btn-prev').addEventListener('click', () => move(-1));
  $('btn-next').addEventListener('click', () => move(1));
  $('btn-skip').addEventListener('click', skipToday);
  $('today-self').addEventListener('click', (e) => {
    const ratingBtn = e.target.closest?.('[data-self-rating]');
    const card = currentSessionCard();
    if (ratingBtn && card) {
      const rating = Number(ratingBtn.dataset.selfRating);
      persistDraftRating(card, rating).then((wasSameRating) => {
        $('today-self').dataset.sig = ''; renderToday();
        focusNoScroll(document.querySelector(`[data-self-rating="${rating}"]`), captureScrollState());
        scheduleRatingAdvance(card, wasSameRating);
      });
      return;
    }
    if (e.target.closest?.('#btn-save-self')) saveSelfRating();
    else if (e.target.closest?.('#btn-clear-self')) clearSelfRating();
  });
  $('today-self').addEventListener('input', (e) => {
    const card = currentSessionCard();
    if (!card) return;
    const draft = selfDraft(card);
    if (e.target.id === 'self-journal-text') draft.text = e.target.value;
    else return;
    draft.dirty = true;
    clearTimeout(draft.advanceTimer);
    const saveBtn = $('btn-save-self'); if (saveBtn) saveBtn.disabled = false;
  });
  $('today-self').addEventListener('focusin', (e) => {
    if (e.target.id === 'self-journal-text') {
      const card = currentSessionCard();
      if (card) clearTimeout(selfDraft(card).advanceTimer);
    }
  });
  $('btn-review-summary').addEventListener('click', () => {
    reviewingSummary = true;
    currentIndex = 0; flipped = false; touchSession(); renderToday();
    focusNoScroll($('flip-card'), captureScrollState());
  });
  $('btn-restart-today').addEventListener('click', restartToday);
  $('btn-end-session').addEventListener('click', endSession);
  $('btn-end-session-summary').addEventListener('click', endSession);
  $('btn-review-cooling').addEventListener('click', reviewCoolingCards);
  $('btn-continue-session').addEventListener('click', resumeSession);
  $('btn-new-session').addEventListener('click', newSession);
  $('session-order').addEventListener('change', changeSessionSetting);
  $('session-scope').addEventListener('change', changeSessionSetting);
  $('setting-auto-advance').addEventListener('change', async (e) => {
    state.settings.autoAdvance = e.target.checked;
    await save();
  });
  $('btn-edit-card').addEventListener('click', () => openInlineEditor('title'));
  $('inline-editor').addEventListener('input', onInlineInput);
  $('inline-editor').addEventListener('change', onInlineInput);
  $('inline-editor').addEventListener('submit', (e) => { e.preventDefault(); closeInlineEditor(true); });
  $('btn-inline-cancel').addEventListener('click', () => closeInlineEditor(false));
  document.addEventListener('keydown', (e) => {
    if (guide) {
      if (e.key === 'Escape') endGuide();
      else if (e.key === 'ArrowRight') guideMove(1);
      else if (e.key === 'ArrowLeft') guideMove(-1);
      return;
    }
    if (e.key === 'Escape') hideTooltip();
    if ($('card-dialog').open || $('picker-dialog').open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && editing) {
      e.preventDefault(); saveInlineEditor(); return;
    }
    if (e.key === 'Escape' && editing) { closeInlineEditor(false); return; }
    if ($('view-today').hidden) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (document.activeElement?.dataset?.editField && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      openInlineEditor(document.activeElement.dataset.editField);
      return;
    }
    if (e.key === 'ArrowLeft' && !editing) move(-1);
    else if (e.key === 'ArrowRight' && !editing) move(1);
    else if (e.key === ' ') { e.preventDefault(); setFlipped(!flipped); }
    else if (/^[0-9]$/.test(e.key) && !editing) {
      const card = currentSessionCard();
      if (card) {
        persistDraftRating(card, Number(e.key)).then((wasSameRating) => {
          $('today-self').dataset.sig = ''; renderToday();
          scheduleRatingAdvance(card, wasSameRating);
        });
      }
    } else if (e.key.toLowerCase() === 's') saveSelfRating(); // flushes editor first
    else if (e.key.toLowerCase() === 'e' && !editing) openInlineEditor('title');
  });
  let touchX = null;
  $('flip-card').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  $('flip-card').addEventListener('touchend', (e) => {
    if (touchX == null || editing) { touchX = null; return; }
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 60) move(dx < 0 ? 1 : -1);
  }, { passive: true });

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
    } else if (act === 'open') openCardInTodayOrEditor(card);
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
  $('btn-picker-cancel').addEventListener('click', closePicker);
  $('picker-search').addEventListener('input', renderPickerList);
  $('picker-list').addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-picker-option]');
    if (btn && !btn.disabled) pickerChoose(btn.dataset.pickerOption);
  });
  document.addEventListener('click', (e) => {
    const copyBtn = e.target.closest?.('button[data-copy-card]');
    if (copyBtn && !e.target.closest('#rpg-purpose-panel,#rpg-game-panel,#settings-archived')) {
      copyCardMarkdown(cardById(copyBtn.dataset.copyCard)); return;
    }
    const btn = e.target.closest?.('[data-open-picker]');
    if (btn) openPicker(btn.dataset.openPicker, btn.dataset.parentId);
  });
  $('btn-add-role').addEventListener('click', () => {
    if (roleCount() >= MAX_ROLES) { toast(limitMessage('roleFull')); return; }
    openEditor(null, { fields: { category: 'Role' } });
  });
  $('roles-sort').addEventListener('change', async (e) => {
    state.settings.roleSort = e.target.value;
    await save(); renderRoles();
  });
  $('btn-role-prev').addEventListener('click', () => stepRole(-1));
  $('btn-role-next').addEventListener('click', () => stepRole(1));
  $('btn-purpose-prev').addEventListener('click', () => stepPurpose(-1));
  $('btn-purpose-next').addEventListener('click', () => stepPurpose(1));
  $('btn-game-prev').addEventListener('click', () => stepGame(-1));
  $('btn-game-next').addEventListener('click', () => stepGame(1));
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
        if (isPurposeCard(rowCard)) { selectedPurposeId = rowCard.id; selectedGameId = null; renderRoles(); }
        else if (isGameCard(rowCard)) { selectedGameId = rowCard.id; renderRoles(); }
      }
      return;
    }
    const card = cardById(btn.dataset.id);
    const act = btn.dataset.hierAct;
    if (act === 'select-role') selectRole(btn.dataset.id);
    else if (act === 'crumb-roles') { selectedPurposeId = null; selectedGameId = null; renderRoles(); }
    else if (act === 'crumb-role') selectRole(btn.dataset.id);
    else if (act === 'select-purpose') {
      selectedPurposeId = btn.dataset.id; selectedGameId = null; renderRoles();
    } else if (act === 'back-purposes') {
      selectedPurposeId = null; selectedGameId = null; renderRoles();
    } else if ((act === 'view-purpose' || act === 'view-game') && card) gotoCard(card);
    else if (act === 'select-game' && card) { selectedGameId = card.id; renderRoles(); }
    else if (act === 'goto-role' && card) gotoCard(card);
    else if (act === 'open' || act === 'open-game') openCardInTodayOrEditor(card);
 else if (act === 'add-purpose') openPicker('role-purpose', btn.dataset.id);
    else if (act === 'add-game') openPicker('purpose-game', btn.dataset.id);
    else if (act === 'add-role') openPicker('purpose-role', btn.dataset.id); else if (act === 'attach-purpose' && card) {
      await setLink(card, 'roleIds', selectedRoleId, true); renderRoles();
    } else if (act === 'detach-purpose' && card) {
      await setLink(card, 'roleIds', selectedRoleId, false);
      selectedPurposeId = null; renderRoles();
    } else if (act === 'attach-game' && card) {
      await setLink(card, 'purposeIds', selectedPurposeId, true); renderRoles();
    } else if (act === 'detach-game' && card) {
      await setLink(card, 'purposeIds', selectedPurposeId, false);
      selectedGameId = null; renderRoles();
    }
  });
  $('f-category').addEventListener('input', (e) => {
    const card = cardById($('f-id').value);
    renderLinkEditor('f', card, e.target.value);
  });
  // Caps while ticking: Role -> Purposes at 4, Purpose -> Games at 2.
  for (const prefix of ['f', 'ie']) {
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
  $('ie-category').addEventListener('input', updateWhyEditorVisibility);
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
    if (editing) closeInlineEditor(true);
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
    cancelPendingAdvance(); reviewingSummary = false;
    state = emptyState(); currentIndex = 0; flipped = false; editing = null; selfDrafts.clear();
    toast(t('toast.cleared'));
    showView('onboarding');
  });
}

async function init() {
  applyTheme();
  await loadAllLocales();
  state = normalizeState(await storageGet());
  await applyLanguage();
  wire();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  showView(state.onboarded ? 'today' : 'onboarding');
  await save(); // persist v1 -> v2 migration (per-language texts, settings)
 
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', init);
