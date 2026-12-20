'use strict';
/* RPG Deck v2.8.0 — local-first daily index cards.
   Card text is stored per language (card.texts[locale]); the original is
   always preserved. Switching language translates card text too: on-device
   via the browser Translator API when available, otherwise via the MyMemory
   online service only with the user's explicit permission. Translations are
   cached locally and can be edited by hand. */

const APP_VERSION = '2.8.0';
const SUPPORTED = ['en', 'zh-TW', 'ja', 'ko', 'th'];
const TEXT_FIELDS = ['title', 'category', 'front', 'back', 'obstacle', 'ifThen'];
const FIELD_LIMITS = { title: 120, category: 40, front: 600, back: 600, obstacle: 200, ifThen: 200 };
const LS_THEME = 'rpg-deck:theme';
const LS_LANG = 'rpg-deck:lang';
const LS_GUIDE = 'rpg-deck:guide-seen';
const ROLE_SORTS = ['rating-desc', 'rating-asc', 'name', 'manual'];
const ATTENTION_FILTERS = ['all', 'role', 'purpose', 'game'];

let allLocales = {};      // code -> UI strings + template
let locale = {};          // active UI strings
let localeCode = 'en';
let state = null;         // {schemaVersion, cards:[], checkins:{}, onboarded, settings}
let currentIndex = 0;
let flipped = false;
let editing = null;       // inline editor session {cardId, snapshot, draft, timer}
let translating = false;
let translateError = false;
let bannerDismissed = false;
let guide = null;         // guided tour session {steps, index, returnFocus}
let pendingAdvance = null; // {timer, cardId} while self-rating feedback shows
let reviewingSummary = false; // user chose Review on the all-rated summary
let selfDrafts = new Map(); // cardId -> unsaved Today self-rating/journal draft
let rolesMode = 'hierarchy'; // hierarchy | all (compact, no page scroll)
let roleResortTimer = null;    // pending re-sort after a rating edit settles
let roleResortPending = false;
let lastRatedRoleId = null;    // highlighted briefly after a re-sort
let selectedRoleId = null;     // hierarchy navigation: chosen Role
let selectedPurposeId = null;  // hierarchy navigation: drilled-in Purpose
let hierarchyQuery = '';       // search filter inside the Roles hierarchy
let journalQuery = '';         // search filter inside a card's journal
let journalEditingId = null;   // journal entry being edited, if any
let attentionJournalId = null; // card whose journal quick-add is open in Attention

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
  try { await storageSet(state); }
  catch { toast(t('error.storage')); }
  renderStorageInfo();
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
  $('setting-language').value = localStorage.getItem(LS_LANG) || 'system';
  if (state) {
    $('setting-translate').value = translateMode();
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
      if (TEXT_FIELDS.every((f) => tpl[f] === fields[f])) return { templateId: 'template-' + i, code };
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
function cleanJournal(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e) => e && typeof e === 'object').slice(0, 500).map((e) => {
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
    sourceLocale = sourceLocale || Object.keys(texts)[0] || localeCode;
    if (!texts[sourceLocale]) return null;
    return {
      id: typeof e.id === 'string' && e.id ? e.id : uid(),
      createdAt: String(e.createdAt || '').slice(0, 40) || new Date().toISOString(),
      updatedAt: String(e.updatedAt || '').slice(0, 40) || new Date().toISOString(),
      sourceLocale, texts,
      // Legacy fields: preserved when present, never shown/edited/set anew.
      ...(JOURNAL_MOODS.includes(e.mood) && e.mood ? { mood: e.mood } : {}),
      ...(Number.isFinite(e.progress)
        ? { progress: Math.min(100, Math.max(0, Math.round(e.progress))) } : {}),
      kind: e.kind === 'daily-self-rating' ? e.kind : '',
      dateKey: /^\d{4}-\d{2}-\d{2}$/.test(e.dateKey || '') ? e.dateKey : '',
      selfRating: Number.isFinite(e.selfRating)
        ? Math.min(9, Math.max(0, e.selfRating)) : null,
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
    active: raw.active !== false,
    order: Number.isFinite(raw.order) ? raw.order : i,
    createdAt: String(raw.createdAt || '').slice(0, 40) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceLocale, templateId, texts, links: cleanLinks(raw.links),
    journal: cleanJournal(raw.journal),
  };
  seedTemplateTexts(card);
  if (!card.texts[card.sourceLocale].title) card.texts[card.sourceLocale].title = t('card.untitled');
  syncLegacy(card);
  return card;
}
function emptyState() {
  return { schemaVersion: 5, cards: [], checkins: {}, onboarded: false,
    settings: { translateMode: 'ask', autoAdvance: true, roleSort: 'rating-desc',
      attentionFilter: 'all' } };
}
function normalizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  s.cards = (Array.isArray(raw.cards) ? raw.cards : []).map(normalizeCard).filter(Boolean);
  inferLinks(s.cards);
  pruneLinks(s.cards);
  s.checkins = normalizeCheckins(raw.checkins);
  s.onboarded = raw.onboarded === true;
  const mode = raw.settings?.translateMode;
  if (['ask', 'online', 'device', 'off'].includes(mode)) s.settings.translateMode = mode;
  if (typeof raw.settings?.autoAdvance === 'boolean') {
    s.settings.autoAdvance = raw.settings.autoAdvance;
  }
  if (ROLE_SORTS.includes(raw.settings?.roleSort)) s.settings.roleSort = raw.settings.roleSort;
  if (ATTENTION_FILTERS.includes(raw.settings?.attentionFilter)) {
    s.settings.attentionFilter = raw.settings.attentionFilter;
  }
  return s;
}
function templateCards() {
  const cards = (locale.template || []).map((c, i) => normalizeCard({
    title: c.title, category: c.category,
    rating: ['role','purpose'].includes(categoryKind({ category: c.category, texts: {} }))
      ? null : (c.rating ?? null),
    front: c.front, back: c.back, obstacle: c.obstacle || '', ifThen: c.ifThen || '',
    active: c.active !== false, order: i,
    sourceLocale: localeCode, templateId: 'template-' + i,
  }, i));
  inferLinks(cards); // bundled template indices demonstrate the hierarchy
  pruneLinks(cards);
  return cards;
}
const sortedCards = () => [...state.cards].sort((a, b) => a.order - b.order);
const dailyCards = () => sortedCards().filter((c) => c.active);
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
        if (!record || typeof record !== 'object' || !Number.isFinite(record.rating)) continue;
        selfRatings[String(cardId).slice(0, 120)] = {
          rating: Math.min(9, Math.max(0, record.rating)),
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
const selfRatingRecord = (cardId, date = todayKey()) =>
  state?.checkins?.[date]?.selfRatings?.[cardId] || null;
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
    Number.isFinite(e.selfRating));
  return entry ? { date: entry.dateKey || entry.createdAt.slice(0, 10),
    rating: entry.selfRating, journalEntryId: entry.id } : null;
}
function selfRatingBadge(card) {
  const latest = latestSelfRating(card.id);
  if (!latest) return '';
  const rating = formatRatingValue(latest.rating, false);
  const label = latest.date === todayKey()
    ? t('self.today', { rating }) : t('self.badge', { rating });
  return ` <span class="badge self-badge" title="${esc(t('self.badgeTitle',
    { rating, date: latest.date }))}">${esc(label)}</span>`;
}
const translateMode = () => state?.settings?.translateMode || 'ask';
const autoAdvance = () => state?.settings?.autoAdvance !== false; // default on
const roleSortMode = () => ROLE_SORTS.includes(state?.settings?.roleSort)
  ? state.settings.roleSort : 'rating-desc'; // default: rating high -> low
const attentionFilterMode = () => ATTENTION_FILTERS.includes(state?.settings?.attentionFilter)
  ? state.settings.attentionFilter : 'all';

/* Display text for a card in a language: exact entry if present, else the
   original (flagged as fallback so the UI can offer translation/editing). */
function displayText(card, code = localeCode) {
  const exact = card.texts[code];
  if (exact) return { fields: exact, exact: true, stale: exact.stale === true, origin: exact.origin };
  const src = card.texts[card.sourceLocale] || cleanFields(card);
  return { fields: src, exact: false, stale: false, origin: 'original' };
}
function journalText(entry, code = localeCode) {
  const exact = entry.texts[code];
  if (exact) return { text: exact.text, exact: true, stale: exact.stale === true };
  const src = entry.texts[entry.sourceLocale];
  return { text: src?.text || '', exact: false, stale: false };
}
const journalEntries = (card) => [...(card?.journal || [])]
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
function latestJournal(card) { return journalEntries(card)[0] || null; }
function markStaleAfterEdit(card, editedLocale) {
  for (const [code, entry] of Object.entries(card.texts)) {
    if (code === editedLocale) continue;
    // Editing the original makes every translation stale. Editing a
    // translation never marks the original stale, only other translations.
    if (editedLocale === card.sourceLocale || code !== card.sourceLocale) entry.stale = true;
  }
}
function commitCardText(card, code, fields, origin = 'manual') {
  const clean = cleanFields(fields);
  if (!clean.title) clean.title = t('card.untitled');
  const prev = card.texts[code];
  const changed = !prev || TEXT_FIELDS.some((f) => prev[f] !== clean[f]);
  card.texts[code] = { ...clean, origin, stale: false, updatedAt: new Date().toISOString() };
  if (changed && origin === 'manual') markStaleAfterEdit(card, code);
  card.updatedAt = new Date().toISOString();
  syncLegacy(card);
  return changed;
}

/* ---------- translation engine ---------- */
function needsTranslation(card, code = localeCode, forceStale = false) {
  if (code === card.sourceLocale) return false;
  const entry = card.texts[code];
  if (!entry) return true;
  if (!entry.stale) return false;
  // Hand-edited translations are never auto-overwritten; they need the
  // explicit Retranslate button (forceStale) with confirmation.
  return forceStale || entry.origin !== 'manual';
}
function needsJournalTranslation(entry, code = localeCode, forceStale = false) {
  if (code === entry.sourceLocale) return false;
  const x = entry.texts[code];
  if (!x) return true;
  if (!x.stale) return false;
  return forceStale || x.origin !== 'manual';
}
function translationCounts(code = localeCode) {
  let missing = 0, staleAuto = 0, staleManual = 0;
  const count = (entry) => {
    if (!entry) missing++;
    else if (entry.stale && entry.origin === 'manual') staleManual++;
    else if (entry.stale) staleAuto++;
  };
  for (const card of state.cards) {
    if (code !== card.sourceLocale) count(card.texts[code]);
    for (const entry of card.journal || []) {
      if (code !== entry.sourceLocale) count(entry.texts[code]);
    }
  }
  return { missing, staleAuto, staleManual, total: missing + staleAuto + staleManual };
}

const deviceTranslators = new Map();
function apiLangCandidates(code) {
  if (code === 'zh-TW') return ['zh-Hant', 'zh-TW', 'zh'];
  return [code];
}
async function getDeviceTranslator(source, target) {
  const key = source + '>' + target;
  if (deviceTranslators.has(key)) return deviceTranslators.get(key);
  let translator = null;
  const TranslatorCtor = globalThis.Translator;
  if (TranslatorCtor?.create) {
    for (const s of apiLangCandidates(source)) {
      for (const tg of apiLangCandidates(target)) {
        try {
          if (TranslatorCtor.availability) {
            const avail = await TranslatorCtor.availability({ sourceLanguage: s, targetLanguage: tg });
            if (avail === 'unavailable') continue;
          }
          translator = await TranslatorCtor.create({ sourceLanguage: s, targetLanguage: tg });
          break;
        } catch { translator = null; }
      }
      if (translator) break;
    }
  }
  deviceTranslators.set(key, translator);
  return translator;
}
async function translateFieldsDevice(fields, source, target) {
  const translator = await getDeviceTranslator(source, target);
  if (!translator) return null; // signal: device path unavailable
  const out = {};
  for (const f of TEXT_FIELDS) {
    out[f] = fields[f] ? await translator.translate(fields[f]) : '';
  }
  return out;
}
function chunkText(text, max = 450) {
  if (text.length <= max) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('. ', max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.4) cut = max;
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
async function translateTextOnline(text, source, target) {
  const chunks = chunkText(text);
  const translated = [];
  for (const chunk of chunks) {
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(chunk) +
      '&langpair=' + encodeURIComponent(source + '|' + target);
    const res = await fetch(url);
    if (!res.ok) throw new Error('translate http ' + res.status);
    const data = await res.json();
    const out = data?.responseData?.translatedText;
    if (!out || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(out)) {
      throw new Error('translate service limit');
    }
    translated.push(out);
  }
  return translated.join(' ');
}
async function translateFieldsOnline(fields, source, target) {
  const out = {};
  for (const f of TEXT_FIELDS) {
    out[f] = fields[f] ? await translateTextOnline(fields[f], source, target) : '';
  }
  return out;
}
function askTranslateConsent() {
  return new Promise((resolve) => {
    const dlg = $('translate-dialog');
    $('translate-dialog-body').textContent = t('translate.body', { language: langName(localeCode) });
    const done = (choice) => { dlg.close(); resolve(choice); };
    $('btn-consent-online').onclick = () => done('online');
    $('btn-consent-device').onclick = () => done('device');
    $('btn-consent-no').onclick = () => done('no');
    dlg.oncancel = () => resolve('no');
    dlg.showModal();
  });
}
function setBanner(text, showButton, buttonLabel) {
  const banner = $('translate-banner');
  if (!text) { banner.hidden = true; return; }
  banner.hidden = false;
  $('translate-banner-text').textContent = text;
  const btn = $('btn-translate-now');
  btn.hidden = !showButton;
  if (buttonLabel) btn.textContent = buttonLabel;
}
function updateTranslateBanner() {
  if (!state || translating || bannerDismissed) {
    if (!translating) setBanner(null);
    return;
  }
  const counts = translationCounts();
  if (!counts.total) { setBanner(null); return; }
  const parts = [];
  if (counts.missing) parts.push(t('translate.missing',
    { count: counts.missing, language: langName(localeCode) }));
  const stale = counts.staleAuto + counts.staleManual;
  if (stale) parts.push(t('translate.stale', { count: stale, language: langName(localeCode) }));
  if (translateError) parts.push(t('translate.failed'));
  const onlyStaleManual = !counts.missing && !counts.staleAuto && counts.staleManual;
  setBanner(parts.join(' '), true,
    translateError ? t('translate.retry')
      : onlyStaleManual ? t('translate.retranslate') : t('translate.now'));
}
async function ensureTranslations({ interactive = false, forceStale = false } = {}) {
  if (!state || translating) return;
  const target = localeCode;
  let queue = [
    ...state.cards.filter((c) => needsTranslation(c, target, forceStale))
      .map((card) => ({ kind: 'card', card })),
    ...state.cards.flatMap((card) => (card.journal || [])
      .filter((entry) => needsJournalTranslation(entry, target, forceStale))
      .map((entry) => ({ kind: 'journal', card, entry }))),
  ];
  if (!queue.length) { updateTranslateBanner(); return; }
  let mode = translateMode();
  if (mode === 'off' && !interactive) { updateTranslateBanner(); return; }
  translating = true; translateError = false; bannerDismissed = false;
  const total = queue.length;
  let doneCount = 0, failures = 0;
  const deviceFailed = [];
  const runPass = async (items, useOnline) => {
    for (const item of items) {
      setBanner(t('translate.working', { done: doneCount, total }), false);
      const isJournal = item.kind === 'journal';
      const source = isJournal ? item.entry.sourceLocale : item.card.sourceLocale;
      const fields = isJournal
        ? { title: item.entry.texts[source]?.text || '', category: '', front: '',
            back: '', obstacle: '', ifThen: '' }
        : item.card.texts[source] || cleanFields(item.card);
      try {
        let out = await translateFieldsDevice(fields, source, target);
        if (!out && useOnline) out = await translateFieldsOnline(fields, source, target);
        if (!out) { deviceFailed.push(item); continue; }
        if (isJournal) {
          item.entry.texts[target] = { text: String(out.title || '').slice(0, 2000),
            origin: 'machine', stale: false, updatedAt: new Date().toISOString() };
        } else {
          commitCardText(item.card, target, out, 'machine');
        }
        doneCount++;
      } catch {
        if (useOnline) failures++;
        else deviceFailed.push(item);
      }
    }
  };
  try {
    if (mode === 'online') {
      await runPass(queue, true);
    } else {
      // Device first for ask/device/off-manual; online only after consent.
      await runPass(queue, false);
      if (deviceFailed.length && mode !== 'device') {
        let choice = 'no';
        if (interactive) choice = await askTranslateConsent();
        if (choice === 'online' || choice === 'device') {
          state.settings.translateMode = choice;
          $('setting-translate').value = choice;
          await save();
        }
        if (choice === 'online') {
          const retry = deviceFailed.splice(0);
          await runPass(retry, true);
        } else {
          failures += deviceFailed.length;
        }
      } else if (deviceFailed.length) {
        failures += deviceFailed.length;
      }
    }
  } finally {
    translating = false;
    translateError = failures > 0;
    await save();
    renderToday(); renderDeck(); renderRoles(); renderPrintSummary();
    updateTranslateBanner();
    if (!failures && doneCount) toast(t('translate.done'));
    else if (failures && interactive) toast(t('translate.failed'));
  }
}
async function translateButtonClicked() {
  const counts = translationCounts();
  const forceStale = counts.staleManual > 0;
  if (forceStale && !counts.missing && !counts.staleAuto) {
    if (!confirm(t('translate.confirmRetranslate', { language: langName(localeCode) }))) return;
  }
  bannerDismissed = false;
  await ensureTranslations({ interactive: true, forceStale });
}

/* ---------- views ---------- */
function showView(name) {
  for (const v of ['onboarding', 'today', 'roles', 'attention', 'deck', 'print', 'settings']) {
    $('view-' + v).hidden = v !== name;
  }
  document.querySelectorAll('.tabs [data-view]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === name));
  });
  if (name === 'today') renderToday();
  if (name === 'roles') renderRoles();
  if (name === 'attention') renderAttention();
  if (name === 'deck') renderDeck();
  if (name === 'print') renderPrintSummary();
  if (name === 'settings') renderStorageInfo();
  if (name === 'today') maybeAutoGuide();
}

function renderCardFace(card) {
  const isEditingThis = editing && editing.cardId === card.id;
  const fields = isEditingThis ? editing.draft : displayText(card).fields;
  const draftKind = isEditingThis
    ? categoryKind({ category: editing.draft.category, texts: {} }) : null;
  const info = ratingInfo(card, state.cards, draftKind,
    isEditingThis ? editing.draftRating : undefined);
  $('card-category').textContent = fields.category || '';
  const ratingEl = $('card-rating');
  ratingEl.textContent = info.value != null
    ? t('rating.importance', { rating: formatRatingValue(info.value, info.calculated) })
    : t('rating.importanceUnrated');
  ratingEl.classList.toggle('editable-field', !info.calculated);
  ratingEl.classList.toggle('calculated-rating', info.calculated);
  if (info.calculated) {
    ratingEl.removeAttribute('data-edit-field');
    ratingEl.removeAttribute('tabindex'); ratingEl.removeAttribute('role');
    ratingEl.dataset.tip = 'tip.calculatedRating';
    ratingEl.title = ratingExplanation(card, info);
    ratingEl.setAttribute('aria-label', ratingExplanation(card, info));
  } else {
    ratingEl.dataset.editField = 'rating'; ratingEl.tabIndex = 0;
    ratingEl.setAttribute('role', 'button'); ratingEl.dataset.tip = 'tip.editField';
    ratingEl.removeAttribute('title'); ratingEl.removeAttribute('aria-label');
  }
  $('card-title').textContent = fields.title;
  $('card-front-text').textContent = fields.front;
  $('card-back-text').textContent = fields.back;
  $('card-obstacle').textContent = fields.obstacle;
  $('card-ifthen').textContent = fields.ifThen;
  $('card-obstacle-wrap').hidden = !fields.obstacle;
  $('card-ifthen-wrap').hidden = !fields.ifThen;
  $('flip-card').setAttribute('aria-label', fields.title + ' — ' + t('today.flipHint'));
  $('card-front-text').dataset.placeholder = t('card.emptyFront');
  $('card-back-text').dataset.placeholder = t('card.emptyBack');
  const fieldLabels = { title: 'card.title', category: 'card.category', rating: 'card.rating',
    front: 'card.front', back: 'card.backText', obstacle: 'card.obstacle', ifThen: 'card.ifThen' };
  document.querySelectorAll('[data-edit-field]').forEach((el) => {
    el.setAttribute('aria-label', t('card.editFieldLabel', { field: t(fieldLabels[el.dataset.editField]) }));
  });
}
function ratedTodayCards(cards = dailyCards()) {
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
    selfDrafts.set(card.id, {
      rating: record?.rating ?? null,
      text: entry ? journalText(entry).text : '',
      dirty: false,
    });
  }
  return selfDrafts.get(card.id);
}
function renderSelfPanel(card) {
  const panel = $('today-self');
  const record = selfRatingRecord(card.id);
  const entry = todayJournalEntry(card);
  const draft = selfDraft(card);
  if (!draft.dirty) {
    draft.rating = record?.rating ?? null;
    draft.text = entry ? journalText(entry).text : '';
  }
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
      ${record ? `<span class="badge self-badge">${esc(t('self.today',
        { rating: formatRatingValue(record.rating, false) }))}</span>` : ''}
    </div>
    ${record ? `<p class="muted small self-state">${esc(t('today.selfRatedState',
      { rating: formatRatingValue(record.rating, false) }))}</p>` : ''}
    <div class="self-rating-row" role="group" aria-label="${esc(t('today.selfRatingLabel'))}"
      data-tip="tip.selfRating">${ratingButtons}</div>
    <div class="self-scale muted small"><span>${esc(t('today.selfLow'))}</span><span>${esc(t('today.selfHigh'))}</span></div>
    <label class="self-journal-label"><span>${esc(t('today.selfJournalLabel'))}</span>
      <textarea id="self-journal-text" rows="2" maxlength="2000"
        placeholder="${esc(t('today.selfJournalPlaceholder'))}">${esc(draft.text)}</textarea></label>
    <div class="row wrap self-actions">
      <button type="button" id="btn-save-self" class="primary" data-tip="tip.saveSelf"
        ${draft.rating == null || pendingAdvance ? 'disabled' : ''}>${esc(t(record ? 'today.updateSelf' : 'today.saveSelf'))}</button>
      ${record ? `<button type="button" id="btn-clear-self">${esc(t('today.clearSelf'))}</button>` : ''}
    </div>`;
}
function renderTodaySummary(cards) {
  const rated = ratedTodayCards(cards);
  const allRated = cards.length > 0 && rated.length === cards.length;
  if (!allRated) reviewingSummary = false;
  $('today-summary').hidden = !(allRated && !reviewingSummary && !pendingAdvance);
  if (!allRated) return;
  const records = rated.map((card) => selfRatingRecord(card.id));
  const average = records.reduce((sum, record) => sum + record.rating, 0) / records.length;
  const journals = rated.filter((card) => {
    const entry = todayJournalEntry(card);
    return entry && Object.values(entry.texts).some((x) => x.text.trim());
  }).length;
  $('today-summary-body').textContent = t('today.summaryBody',
    { rated: rated.length, total: cards.length, journals });
  $('today-summary-average').textContent = t('today.summaryAverage',
    { average: average.toLocaleString(localeCode,
      { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  const counts = Array(10).fill(0);
  records.forEach((record) => { counts[Math.min(9, Math.max(0, Math.round(record.rating)))]++; });
  const max = Math.max(1, ...counts);
  $('today-summary-distribution').setAttribute('aria-label', t('today.summaryDistribution'));
  $('today-summary-distribution').innerHTML =
    `<span class="muted small">${esc(t('today.summaryDistribution'))}</span>` +
    counts.map((count, value) =>
      `<span class="dist-item" title="${value}: ${count}"><span class="dist-bar" style="height:${Math.max(4, count / max * 34)}px"></span><small>${value}</small><strong>${count}</strong></span>`).join('');
}
function renderToday() {
  $('today-date').textContent = new Intl.DateTimeFormat(localeCode,
    { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const cards = dailyCards();
  $('today-empty').hidden = cards.length > 0;
  $('today-stage').hidden = cards.length === 0;
  if (!cards.length) {
    $('today-progress').textContent = ''; $('progress-bar').style.width = '0';
    $('today-summary').hidden = true;
    return;
  }
  currentIndex = Math.min(Math.max(currentIndex, 0), cards.length - 1);
  const card = cards[currentIndex];
  const rated = ratedTodayCards(cards);
  $('today-progress').textContent = rated.length === cards.length
    ? t('today.allRated')
    : t('today.progress', { rated: rated.length, total: cards.length, current: currentIndex + 1 });
  $('progress-bar').style.width = Math.round((rated.length / cards.length) * 100) + '%';
  renderCardFace(card);
  setFlipped(flipped);
  $('btn-prev').disabled = currentIndex === 0 || !!pendingAdvance;
  $('btn-next').disabled = currentIndex === cards.length - 1 || !!pendingAdvance;
  $('btn-skip').disabled = !!pendingAdvance || !!selfRatingRecord(card.id);
  $('btn-flip').disabled = !!pendingAdvance;
  $('btn-edit-card').disabled = !!editing || !!pendingAdvance;
  renderSelfPanel(card);
  renderTodaySummary(cards);
  const journalSig = card.id + ':' + (card.journal || []).length + ':' +
    (latestJournal(card)?.updatedAt || '') + ':' + localeCode + ':' + journalQuery +
    ':' + (journalEditingId || '');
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
    const card = dailyCards()[currentIndex];
    if (card && !checkin().reviewed.includes(card.id)) {
      checkin().reviewed.push(card.id); save();
    }
  }
}
function move(delta) {
  if (pendingAdvance) return;
  const cards = dailyCards();
  const next = currentIndex + delta;
  if (next < 0 || next >= cards.length) return;
  if (editing) closeInlineEditor(true);
  currentIndex = next; flipped = false; renderToday();
}
/* Next unrated daily card after fromIndex, wrapping around. Skipped-for-now
   cards are avoided first; -1 when every daily card is self-rated. */
function nextUnratedIndex(cards, fromIndex, avoidSkipped = true) {
  const day = checkin();
  const skipped = new Set(day.skipped);
  for (let step = 1; step <= cards.length; step++) {
    const idx = (fromIndex + step) % cards.length;
    if (!day.selfRatings[cards[idx].id] &&
        (!avoidSkipped || !skipped.has(cards[idx].id))) return idx;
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
  if (snapshot.record) day.selfRatings[card.id] = clone(snapshot.record);
  else delete day.selfRatings[card.id];
  day.skipped = day.skipped.filter((id) => id !== card.id);
  if (snapshot.skipped) day.skipped.push(card.id);
  const currentEntry = todayJournalEntry(card);
  card.journal = (card.journal || []).filter((entry) =>
    entry.id !== currentEntry?.id && entry.id !== snapshot.entry?.id);
  if (snapshot.entry) card.journal.unshift(clone(snapshot.entry));
  selfDrafts.delete(card.id);
  reviewingSummary = false;
  const idx = dailyCards().findIndex((c) => c.id === card.id);
  if (idx >= 0) { currentIndex = idx; flipped = false; }
  await save(); renderToday(); renderDeck(); renderRoles(); updateTranslateBanner();
  toast(t('today.undone'));
}
function flushInlineEditorForToday() {
  if (!editing) return dailyCards()[currentIndex] || null;
  const editingId = editing.cardId;
  closeInlineEditor(true);
  const cards = dailyCards();
  const idx = cards.findIndex((c) => c.id === editingId);
  if (idx < 0) { renderToday(); return null; }
  currentIndex = idx;
  return cards[idx];
}
async function saveSelfRating() {
  if (pendingAdvance) return;
  const card = flushInlineEditorForToday();
  if (!card) return;
  const draft = selfDraft(card);
  if (draft.rating == null) { toast(t('today.chooseSelf')); return; }
  const snapshot = selfSnapshot(card);
  const day = checkin();
  const now = new Date().toISOString();
  let entry = todayJournalEntry(card);
  const text = String(draft.text || '').trim().slice(0, 2000);
  if (text) {
    if (!entry) {
      entry = { id: uid(), createdAt: now, updatedAt: now, sourceLocale: localeCode,
        texts: {}, kind: 'daily-self-rating',
        dateKey: todayKey(), selfRating: draft.rating };
      card.journal = card.journal || [];
      card.journal.unshift(entry);
    }
    const shown = journalText(entry).text;
    if (shown !== text || !entry.texts[localeCode]) {
      entry.texts[localeCode] = { text,
        origin: localeCode === entry.sourceLocale ? 'original' : 'manual',
        stale: false, updatedAt: now };
      for (const [code, x] of Object.entries(entry.texts)) {
        if (code !== localeCode &&
            (localeCode === entry.sourceLocale || code !== entry.sourceLocale)) x.stale = true;
      }
    }
    entry.kind = 'daily-self-rating'; entry.dateKey = todayKey();
    entry.selfRating = draft.rating;
    entry.updatedAt = now;
  } else if (entry) {
    card.journal = (card.journal || []).filter((x) => x.id !== entry.id);
    entry = null;
  }
  day.selfRatings[card.id] = { rating: draft.rating,
    journalEntryId: entry?.id || '', updatedAt: now };
  day.skipped = day.skipped.filter((id) => id !== card.id);
  draft.dirty = false;
  reviewingSummary = false;
  card.updatedAt = now;
  await save();
  const cards = dailyCards();
  const target = autoAdvance() ? nextUnratedIndex(cards, currentIndex, true) : -2;
  const fallbackTarget = target === -1 ? nextUnratedIndex(cards, currentIndex, false) : target;
  const allRated = nextUnratedIndex(cards, currentIndex, false) === -1;
  pendingAdvance = { cardId: card.id, timer: null };
  $('today-self').dataset.sig = '';
  renderToday(); renderDeck(); renderRoles(); updateTranslateBanner();
  $('flip-card').classList.add('just-rated');
  $('rating-feedback').hidden = false;
  toast(allRated ? t('today.savedAll')
      : fallbackTarget >= 0 ? t('today.savedNext') : t('today.savedStay'),
    { label: t('today.undo'), run: () => undoSelfRating(snapshot) });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  pendingAdvance.timer = setTimeout(() => {
    pendingAdvance = null;
    $('rating-feedback').hidden = true;
    $('flip-card').classList.remove('just-rated');
    if (fallbackTarget >= 0) { currentIndex = fallbackTarget; flipped = false; }
    renderToday();
    if (allRated && !$('today-summary').hidden) $('today-summary-title').focus();
  }, reduced ? 300 : 650);
  ensureTranslations({ interactive: false });
}
async function clearSelfRating() {
  if (pendingAdvance) return;
  const card = dailyCards()[currentIndex];
  if (!card || !selfRatingRecord(card.id)) return;
  const snapshot = selfSnapshot(card);
  delete checkin().selfRatings[card.id];
  const entry = todayJournalEntry(card);
  if (entry) entry.selfRating = null;
  selfDrafts.delete(card.id);
  reviewingSummary = false;
  await save();
  $('today-self').dataset.sig = '';
  renderToday(); renderDeck(); renderRoles();
  toast(t('today.undone'), { label: t('today.undo'), run: () => undoSelfRating(snapshot) });
}
async function skipToday() {
  if (pendingAdvance) return;
  const card = flushInlineEditorForToday();
  if (!card || selfRatingRecord(card.id)) return;
  const day = checkin();
  if (!day.skipped.includes(card.id)) day.skipped.push(card.id);
  await save();
  const cards = dailyCards();
  let target = nextUnratedIndex(cards, currentIndex, true);
  let onlySkipped = false;
  if (target === -1) {
    target = nextUnratedIndex(cards, currentIndex, false);
    onlySkipped = target >= 0;
  }
  if (target >= 0 && target !== currentIndex) {
    currentIndex = target; flipped = false;
  }
  renderToday();
  toast(t(onlySkipped ? 'today.skippedLast' : 'today.skipped'));
}
async function restartToday() {
  if (!confirm(t('today.restartConfirm'))) return;
  cancelPendingAdvance();
  const day = checkin();
  // Legacy done/reviewed history is preserved; only the new self-rating
  // flow resets. Journal entries stay and are reused on re-rating.
  day.selfRatings = {};
  day.skipped = [];
  for (const card of state.cards) {
    for (const entry of card.journal || []) {
      if (entry.kind === 'daily-self-rating' && entry.dateKey === todayKey()) {
        entry.selfRating = null;
      }
    }
  }
  selfDrafts.clear();
  reviewingSummary = false;
  currentIndex = 0; flipped = false;
  $('today-self').dataset.sig = '';
  await save(); renderToday(); renderDeck(); renderRoles();
  toast(t('today.restarted'));
}

/* ---------- inline editor (Today) ---------- */
function updateInlineNote(card) {
  const disp = displayText(card);
  $('inline-lang-note').textContent = disp.exact
    ? t('today.editLang', { language: langName(localeCode) })
    : t('today.editFallback', { language: langName(localeCode) });
}
const EDIT_INPUTS = { title: 'ie-title', category: 'ie-category', rating: 'ie-rating',
  front: 'ie-front', back: 'ie-back', obstacle: 'ie-obstacle', ifThen: 'ie-ifthen' };
function focusEditField(field) {
  const input = $(EDIT_INPUTS[field] || 'ie-title');
  if (!input) return;
  input.focus();
  if (input.select) input.select();
  input.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function openInlineEditor(focusField = 'title') {
  if (pendingAdvance) return;
  const card = dailyCards()[currentIndex];
  if (!card) return;
  if (editing) { focusEditField(focusField); return; }
  if (['back', 'obstacle', 'ifThen'].includes(focusField)) setFlipped(true);
  else if (['title', 'category', 'rating', 'front'].includes(focusField)) setFlipped(false);
  const disp = displayText(card);
  editing = {
    cardId: card.id,
    snapshot: clone({ texts: card.texts, rating: card.rating, active: card.active,
      sourceLocale: card.sourceLocale, templateId: card.templateId,
      linksById: Object.fromEntries(state.cards.map((c) => [c.id, c.links])) }),
    draft: { ...cleanFields(disp.fields) },
    draftRating: card.rating,
    draftActive: card.active,
    draftSource: card.sourceLocale,
    timer: null,
  };
  $('ie-title').value = editing.draft.title;
  $('ie-category').value = editing.draft.category;
  $('ie-rating').value = card.rating ?? '';
  updateRatingEditor('ie', editing.draft.category, card);
  $('ie-front').value = editing.draft.front;
  $('ie-back').value = editing.draft.back;
  $('ie-obstacle').value = editing.draft.obstacle;
  $('ie-ifthen').value = editing.draft.ifThen;
  $('ie-source').value = card.sourceLocale;
  $('ie-active').checked = card.active;
  renderLinkEditor('ie', card, editing.draft.category);
  $('inline-save-state').textContent = '';
  renderToday();
  focusEditField(focusField);
}
function readInlineDraft() {
  editing.draft = {
    title: $('ie-title').value, category: $('ie-category').value,
    front: $('ie-front').value, back: $('ie-back').value,
    obstacle: $('ie-obstacle').value, ifThen: $('ie-ifthen').value,
  };
  const r = $('ie-rating').value;
  editing.draftRating = r === '' ? null : Math.min(9, Math.max(0, Number(r) || 0));
  editing.draftActive = $('ie-active').checked;
  editing.draftSource = $('ie-source').value;
}
async function autosaveInline(final = false) {
  if (!editing) return;
  const card = state.cards.find((c) => c.id === editing.cardId);
  if (!card) return;
  $('inline-save-state').textContent = t('today.saving');
  commitCardText(card, localeCode, editing.draft, 'manual');
  applyLinkSelection(card, readLinkEditor('ie'));
  card.rating = ['role', 'purpose'].includes(
    categoryKind({ category: editing.draft.category, texts: {} }))
    ? null : editing.draftRating;
  // Apply daily/parking only when finishing, so unchecking it mid-edit
  // doesn't make the card vanish from under the editor.
  if (final) card.active = editing.draftActive;
  if (editing.draftSource !== card.sourceLocale) {
    card.sourceLocale = editing.draftSource;
    if (!card.texts[card.sourceLocale]) {
      commitCardText(card, card.sourceLocale, editing.draft, 'manual');
    }
    markStaleAfterEdit(card, card.sourceLocale);
    syncLegacy(card);
  }
  await save();
  if (editing) $('inline-save-state').textContent = t('today.autosaved');
  updateTranslateBanner();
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
  if (cardNow) updateRatingEditor('ie', editing.draft.category, cardNow);
  const card = dailyCards()[currentIndex];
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
    card.texts = wasEditing.snapshot.texts;
    card.rating = wasEditing.snapshot.rating;
    card.active = wasEditing.snapshot.active;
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
    pending.then(() => { renderToday(); renderDeck(); updateTranslateBanner(); });
  }
  renderToday(); renderDeck(); updateTranslateBanner();
}

function renderDeck() {
  const list = $('deck-list');
  const cards = sortedCards();
  $('deck-empty').hidden = cards.length > 0;
  list.innerHTML = cards.map((c, i) => {
    const f = displayText(c).fields;
    return `
    <li class="deck-item">
      <div class="grow">
        <div class="title">${esc(f.title)}
          <span class="badge${c.active ? '' : ' parking'}">${esc(c.active ? t('deck.daily') : t('deck.parking'))}</span>
        </div>
        <div class="meta">${esc(f.category)} · ${esc(ratingText(c))}${selfRatingBadge(c)}${journalBadge(c)}</div>
        ${latestJournalHtml(c)}
      </div>
      <button class="icon-btn" data-act="up" data-id="${esc(c.id)}" ${i === 0 ? 'disabled' : ''}
        aria-label="${esc(t('deck.up'))}" title="${esc(t('deck.up'))}">↑</button>
      <button class="icon-btn" data-act="down" data-id="${esc(c.id)}" ${i === cards.length - 1 ? 'disabled' : ''}
        aria-label="${esc(t('deck.down'))}" title="${esc(t('deck.down'))}">↓</button>
      <button data-act="edit" data-id="${esc(c.id)}" title="${esc(t('tip.edit'))}">${esc(t('deck.editBtn'))}</button>
    </li>`;
  }).join('');
}
async function reorder(id, delta) {
  const cards = sortedCards();
  const i = cards.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= cards.length) return;
  [cards[i], cards[j]] = [cards[j], cards[i]];
  cards.forEach((c, idx) => { c.order = idx; });
  state.cards = cards;
  await save(); renderDeck();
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
/* Bundled example hierarchy by template index (indices never change):
   Purpose 1 -> Role 0; Games 3-7 -> Purpose 1;
   Purpose 10 -> Roles 8+9; Game 11 -> Purpose 10. */
const TEMPLATE_LINKS = { 1: { roleIdx: [0] }, 3: { purposeIdx: [1] },
  4: { purposeIdx: [1] }, 5: { purposeIdx: [1] }, 6: { purposeIdx: [1] },
  7: { purposeIdx: [1] }, 10: { roleIdx: [8, 9] }, 11: { purposeIdx: [10] } };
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

/* ---------- rating model (same calculation as Mick's Notion RPG) ----------
   Game: manual number input.
   Purpose: arithmetic mean of its linked Games' manual ratings.
   Role: arithmetic mean of its linked Purposes' calculated ratings.
   This is a mean of means, deliberately NOT weighted by Game count.
   A child with no rating is excluded; a parent with no rated children
   (including no children) is unrated. A multi-parent child counts once
   in each parent. Sorting uses the exact mean; display rounds to 1 dp. */
function ratingChildren(card, cards) {
  const kind = categoryKind(card);
  if (kind === 'purpose') return cards.filter((c) => isGameCard(c) &&
    c.links?.purposeIds?.includes(card.id));
  if (kind === 'role') return cards.filter((c) => isPurposeCard(c) &&
    c.links?.roleIds?.includes(card.id));
  return [];
}
function ratingInfo(card, cards = state?.cards || [], kindOverride = null,
    manualOverride = undefined) {
  const kind = kindOverride || categoryKind(card);
  if (kind !== 'role' && kind !== 'purpose') {
    const value = manualOverride !== undefined ? manualOverride : card?.rating;
    return { value: Number.isFinite(value) ? value : null, kind,
      calculated: false, ratedChildren: 0, totalChildren: 0 };
  }
  const children = ratingChildren({ ...card, category: kind === 'role' ? 'Role' : 'Purpose',
    texts: {} }, cards);
  const values = children.map((child) => ratingInfo(child, cards).value)
    .filter((value) => Number.isFinite(value));
  return {
    value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
    kind, calculated: true, ratedChildren: values.length,
    totalChildren: children.length,
  };
}
const effectiveRating = (card, cards) => ratingInfo(card, cards).value;
function formatRatingValue(value, calculated = false) {
  if (!Number.isFinite(value)) return '';
  return value.toLocaleString(localeCode, calculated
    ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
    : { maximumFractionDigits: 2 });
}
function ratingExplanation(card, info = ratingInfo(card)) {
  if (!info.calculated) return t('rating.manualFormula');
  const key = info.kind === 'role' ? 'rating.roleFormula' : 'rating.purposeFormula';
  return t(key, { rated: info.ratedChildren, total: info.totalChildren });
}
function updateRatingEditor(prefix, category, card) {
  const input = $(prefix + '-rating');
  const note = $(prefix + '-rating-note');
  if (!input || !note) return;
  const kind = category == null && card ? categoryKind(card)
    : categoryKind({ category: category || '', texts: {} });
  const calculated = kind === 'role' || kind === 'purpose';
  input.disabled = calculated;
  if (calculated) {
    const info = card ? ratingInfo(card, state.cards, kind)
      : { kind, calculated: true, ratedChildren: 0, totalChildren: 0, value: null };
    input.value = info.value == null ? '' : formatRatingValue(info.value, true);
    note.textContent = ratingExplanation(card || {}, info);
  } else {
    note.textContent = t('rating.manualFormula');
    if (card && document.activeElement !== input) input.value = card.rating ?? '';
  }
  note.hidden = false;
}
const purposesForRole = (roleId) => sortedCards()
  .filter((c) => isPurposeCard(c) && c.links.roleIds.includes(roleId))
  .sort((a, b) => compareRoles(a, b, 'rating-desc'));
const gamesForPurpose = (purposeId) => sortedCards()
  .filter((c) => isGameCard(c) && c.links.purposeIds.includes(purposeId))
  .sort((a, b) => compareRoles(a, b, 'rating-desc'));
const rolesForPurpose = (purpose) => (purpose?.links.roleIds || [])
  .map(cardById).filter(Boolean);
const purposesForGame = (game) => (game?.links.purposeIds || [])
  .map(cardById).filter(Boolean);
const unattachedPurposes = () => sortedCards()
  .filter((c) => isPurposeCard(c) && !c.links.roleIds.length)
  .sort((a, b) => compareRoles(a, b, 'rating-desc'));
const unattachedGames = () => sortedCards()
  .filter((c) => isGameCard(c) && !c.links.purposeIds.length)
  .sort((a, b) => compareRoles(a, b, 'rating-desc'));
async function setLink(child, field, parentId, on) {
  const set = new Set(child.links[field]);
  if (on) set.add(parentId); else set.delete(parentId);
  child.links[field] = [...set];
  child.updatedAt = new Date().toISOString();
  pruneLinks(state.cards);
  await save();
}
function matchesQuery(card) {
  if (!hierarchyQuery) return true;
  const f = displayText(card).fields;
  return (f.title + ' ' + f.front).toLowerCase().includes(hierarchyQuery);
}

/* ---------- Roles view: toggle Roles, drill Purpose -> Games ---------- */
function compareRoles(a, b, mode) {
  const byOrder = a.order - b.order;
  const byName = displayText(a).fields.title
    .localeCompare(displayText(b).fields.title, localeCode);
  if (mode === 'manual') return byOrder || byName;
  if (mode === 'name') return byName || byOrder;
  // Rating sorts: unrated roles always wait at the bottom (they have no
  // score yet — that is different from a rating of 0), ties keep the
  // manual Deck order so equal ratings never shuffle.
  const ar = effectiveRating(a), br = effectiveRating(b);
  if (ar == null && br == null) return byOrder || byName;
  if (ar == null) return 1;
  if (br == null) return -1;
  const diff = mode === 'rating-asc' ? ar - br : br - ar;
  return diff || byOrder || byName;
}
const roleCards = () => sortedCards().filter(isRoleCard)
  .sort((a, b) => compareRoles(a, b, roleSortMode()));
function ratingSegmentsHtml(rating) {
  let html = '';
  for (let i = 1; i <= 9; i++) html += `<span class="${rating != null && i <= Math.round(rating) ? 'on' : ''}"></span>`;
  return html;
}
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
  return `<p class="journal-latest"><span class="muted">${esc(t('journal.latest'))} · ${esc(journalDate(latest.createdAt))}</span><br>${esc(text.length > 140 ? text.slice(0, 140) + '…' : text)}</p>`;
}
function journalEntryHtml(card, entry) {
  const disp = journalText(entry);
  if (journalEditingId === entry.id) {
    return `<li class="journal-entry editing">
      <form class="journal-edit-form" data-card-id="${esc(card.id)}" data-entry-id="${esc(entry.id)}">
        <label><span>${esc(t('journal.entryText'))}</span>
          <textarea name="text" rows="3" maxlength="2000" required>${esc(disp.text)}</textarea></label>
        <p class="muted small">${esc(t('journal.editLang', { language: langName(localeCode) }))}</p>
        <div class="row">
          <button type="button" data-journal-act="cancel-edit">${esc(t('common.cancel'))}</button>
          <button type="submit" class="primary">${esc(t('common.save'))}</button>
        </div>
      </form></li>`;
  }
  return `<li class="journal-entry">
    <div class="row between wrap">
      <time datetime="${esc(entry.createdAt)}">${esc(journalDate(entry.createdAt))}</time>
      <span class="journal-meta">${entry.kind === 'daily-self-rating'
        ? esc(t('journal.dailyEntry')) + ' · ' : ''}${Number.isFinite(entry.selfRating)
        ? esc(t('journal.selfRatingValue', { rating: formatRatingValue(entry.selfRating, false) })) + ' ' : ''}</span>
    </div>
    <p class="journal-text">${esc(disp.text)}</p>
    ${!disp.exact ? `<p class="muted small">${esc(t('journal.originalLang', { language: langName(entry.sourceLocale) }))}</p>` : ''}
    ${disp.stale ? `<p class="muted small">${esc(t('journal.stale'))}</p>` : ''}
    <div class="row">
      <button data-journal-act="edit" data-card-id="${esc(card.id)}" data-entry-id="${esc(entry.id)}">${esc(t('journal.edit'))}</button>
      <button data-journal-act="delete" data-card-id="${esc(card.id)}" data-entry-id="${esc(entry.id)}" class="danger">${esc(t('journal.delete'))}</button>
    </div></li>`;
}
function journalHtml(card, { search = true, form = true } = {}) {
  if (!card) return '';
  const all = journalEntries(card);
  const q = journalQuery.trim().toLowerCase();
  const entries = q ? all.filter((e) =>
    Object.values(e.texts).some((x) => x.text.toLowerCase().includes(q))) : all;
  return `<section class="journal" aria-label="${esc(t('journal.title'))}">
    <div class="row between wrap">
      <h4>${esc(t('journal.title'))} <span class="badge journal-badge">${all.length}</span></h4>
      ${search && all.length > 3 ? `<label class="journal-search-wrap"><span class="sr-only">${esc(t('journal.search'))}</span>
        <input type="search" class="journal-search" data-card-id="${esc(card.id)}"
          placeholder="${esc(t('journal.search'))}" value="${esc(journalQuery)}"></label>` : ''}
    </div>
    ${form ? `<form class="journal-form" data-card-id="${esc(card.id)}">
      <label><span>${esc(t('journal.addLabel'))}</span>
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
  card.updatedAt = now;
  await save();
}
function rerenderJournalHosts() {
  renderToday(); renderRoles(); renderAttention(); renderDeck(); updateTranslateBanner();
  const dlg = $('card-dialog');
  if (dlg.open && $('f-id').value) {
    const card = cardById($('f-id').value);
    if (card) $('dialog-journal').innerHTML = journalHtml(card);
  }
}

/* ---------- hierarchy rendering ---------- */
let selectedGameId = null;
function ratingText(card) {
  const info = ratingInfo(card);
  return info.value != null
    ? t('rating.importance', { rating: formatRatingValue(info.value, info.calculated) })
    : t('rating.importanceUnrated');
}
function hierarchyRow(card, act, extra = '') {
  const f = displayText(card).fields;
  return `<li class="hierarchy-row">
    <button class="hierarchy-main" data-hier-act="${act}" data-id="${esc(card.id)}"
      data-tip="tip.hierarchyOpen">
      <span class="hierarchy-title">${esc(f.title)}${selfRatingBadge(card)}${journalBadge(card)}</span>
      <span class="badge${card.active ? '' : ' parking'}">${esc(card.active ? t('deck.daily') : t('deck.parking'))}</span>
      <span class="hierarchy-rating">${esc(ratingText(card))}</span>
      ${extra}
      ${f.front ? `<span class="hierarchy-front">${esc(f.front)}</span>` : ''}
    </button>
    ${latestJournalHtml(card)}
    <div class="row wrap hierarchy-row-actions">
      <button data-hier-act="edit" data-id="${esc(card.id)}">${esc(t('deck.editBtn'))}</button>
      <button data-hier-act="journal" data-id="${esc(card.id)}">${esc(t('journal.title'))} (${(card.journal || []).length})</button>
      ${isGameCard(card) ? `<span class="game-rating-controls" aria-label="${esc(t('rating.manualFormula'))}">
        <button data-hier-act="rating-down" data-id="${esc(card.id)}" aria-label="${esc(t('roles.decrease'))}">−</button>
        <span>${esc(ratingText(card))}</span>
        <button data-hier-act="rating-up" data-id="${esc(card.id)}" aria-label="${esc(t('roles.increase'))}">+</button>
      </span>` : ''}
    </div>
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
  const visibleRoles = roles.filter(matchesQuery);
  chips.innerHTML = visibleRoles.map((r) => {
    const f = displayText(r).fields;
    const count = purposesForRole(r.id).length;
    return `<button class="role-chip${r.id === selectedRoleId ? ' selected' : ''}"
      data-hier-act="select-role" data-id="${esc(r.id)}" aria-pressed="${r.id === selectedRoleId}"
      data-tip="tip.roleSelect">${esc(f.title)} <span>${esc(ratingText(r))}</span>${selfRatingBadge(r)}
      <span class="chip-count">${esc(t('hierarchy.purposeCount', { count }))}</span>${journalBadge(r)}</button>`;
  }).join('') || `<p class="muted">${esc(t('hierarchy.noResults'))}</p>`;
  const purposes = purposesForRole(role.id).filter(matchesQuery);
  const allPurposes = purposesForRole(role.id);
  const gameCount = allPurposes.reduce((n, p) => n + gamesForPurpose(p.id).length, 0);
  const purpose = selectedPurposeId ? cardById(selectedPurposeId) : null;
  const rf = displayText(role).fields;
  let html = `<div class="panel hierarchy-detail">
    <nav class="breadcrumb" aria-label="breadcrumb">
      <button data-hier-act="crumb-roles">${esc(t('nav.roles'))}</button> ›
      <button data-hier-act="crumb-role" data-id="${esc(role.id)}">${esc(rf.title)}</button>
      ${purpose ? ` › <span aria-current="page">${esc(displayText(purpose).fields.title)}</span>` : ''}
    </nav>
    <div class="row between wrap">
      <h3>${esc(rf.title)}${selfRatingBadge(role)}${journalBadge(role)}</h3>
      <span class="role-score${effectiveRating(role) == null ? ' unrated' : ''}">${esc(ratingText(role))}</span>
    </div>
    ${rf.front ? `<p>${esc(rf.front)}</p>` : ''}
    <p class="muted">${esc(t('hierarchy.roleCounts', { purposes: allPurposes.length, games: gameCount }))}<br>${esc(ratingExplanation(role))}</p>
    <div class="row wrap">
      <button data-hier-act="open" data-id="${esc(role.id)}">${esc(role.active ? t('roles.openToday') : t('roles.editRole'))}</button>
      <button data-hier-act="edit" data-id="${esc(role.id)}">${esc(t('roles.editRole'))}</button>
      <button data-hier-act="add-purpose" data-id="${esc(role.id)}" class="primary">${esc(t('hierarchy.addPurpose'))}</button>
    </div>
    ${journalHtml(role)}`;
  if (!purpose) {
    html += `<h4>${esc(t('hierarchy.purposesOf', { title: rf.title }))}</h4>`;
    html += purposes.length
      ? `<ol class="hierarchy-list">${purposes.map((p) => hierarchyRow(p, 'select-purpose',
          `<span class="chip-count">${esc(t('hierarchy.gameCount', { count: gamesForPurpose(p.id).length }))}</span>`)).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noPurposes'))}</p>`;
    const un = unattachedPurposes().filter(matchesQuery);
    if (un.length) {
      html += `<h4>${esc(t('hierarchy.unattachedPurposes'))}</h4>
        <ol class="hierarchy-list">${un.map((p) => `<li class="hierarchy-row">
          <span class="hierarchy-title">${esc(displayText(p).fields.title)}${selfRatingBadge(p)}${journalBadge(p)}</span>
          <span>${esc(ratingText(p))}</span>
          <button data-hier-act="attach-purpose" data-id="${esc(p.id)}">${esc(t('hierarchy.attach'))}</button>
          <button data-hier-act="edit" data-id="${esc(p.id)}">${esc(t('deck.editBtn'))}</button>
        </li>`).join('')}</ol>`;
    }
  } else {
    const pf = displayText(purpose).fields;
    const games = gamesForPurpose(purpose.id).filter(matchesQuery);
    const allGames = gamesForPurpose(purpose.id);
    html += `<div class="purpose-detail">
      <button data-hier-act="back-purposes">${esc(t('hierarchy.backToPurposes'))}</button>
      <div class="row between wrap"><h4>${esc(pf.title)}${selfRatingBadge(purpose)}${journalBadge(purpose)}</h4>
      <span class="role-score${effectiveRating(purpose) == null ? ' unrated' : ''}">${esc(ratingText(purpose))}</span></div>
      ${pf.front ? `<p>${esc(pf.front)}</p>` : ''}
      <p class="muted small">${esc(ratingExplanation(purpose))}</p>
      <p class="muted">${esc(t('hierarchy.purposeRoles'))}:
        ${rolesForPurpose(purpose).map((r) =>
          `<button class="role-chip small" data-hier-act="select-role" data-id="${esc(r.id)}">${esc(displayText(r).fields.title)}</button>`).join(' ') || esc(t('hierarchy.none'))}</p>
      <div class="row wrap">
        <button data-hier-act="edit" data-id="${esc(purpose.id)}">${esc(t('deck.editBtn'))}</button>
        <button data-hier-act="detach-purpose" data-id="${esc(purpose.id)}">${esc(t('hierarchy.detachFromRole'))}</button>
        <button data-hier-act="add-game" data-id="${esc(purpose.id)}" class="primary">${esc(t('hierarchy.addGame'))}</button>
      </div>
      ${journalHtml(purpose)}
      <h4>${esc(t('hierarchy.gamesOf', { title: pf.title }))} (${allGames.length})</h4>`;
    html += games.length
      ? `<ol class="hierarchy-list">${games.map((g) => hierarchyRow(g, 'open-game')).join('')}</ol>`
      : `<p class="muted">${esc(t('hierarchy.noGames'))}</p>`;
    const game = selectedGameId ? cardById(selectedGameId) : null;
    if (game && allGames.some((g) => g.id === game.id)) {
      html += `<div class="panel game-journal">
        <div class="row between wrap"><h4>${esc(displayText(game).fields.title)}${selfRatingBadge(game)}</h4>
        <span>${esc(ratingText(game))}</span></div>
        <div class="row wrap">
          <button data-hier-act="open-game" data-id="${esc(game.id)}">${esc(game.active ? t('roles.openToday') : t('deck.editBtn'))}</button>
          <button data-hier-act="detach-game" data-id="${esc(game.id)}">${esc(t('hierarchy.detachFromPurpose'))}</button>
        </div>${journalHtml(game)}</div>`;
    }
    const un = unattachedGames().filter(matchesQuery);
    if (un.length) {
      html += `<h4>${esc(t('hierarchy.unattachedGames'))}</h4>
        <ol class="hierarchy-list">${un.map((g) => `<li class="hierarchy-row">
          <span class="hierarchy-title">${esc(displayText(g).fields.title)}${selfRatingBadge(g)}${journalBadge(g)}</span>
          <span>${esc(ratingText(g))}</span>
          <button data-hier-act="attach-game" data-id="${esc(g.id)}">${esc(t('hierarchy.attach'))}</button>
          <button data-hier-act="edit" data-id="${esc(g.id)}">${esc(t('deck.editBtn'))}</button>
        </li>`).join('')}</ol>`;
    }
    html += '</div>';
  }
  html += '</div>';
  detail.innerHTML = html;
}
function selectRole(id, keepPurpose = false) {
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
  if (card.active) {
    const idx = dailyCards().findIndex((c) => c.id === card.id);
    if (idx >= 0) {
      if (editing) closeInlineEditor(true);
      currentIndex = idx; flipped = true; // back/detail shows journal below
      showView('today');
      $('flip-card').focus();
      return;
    }
  }
  openEditor(card);
}

function renderRoles() {
  if (!state) return;
  $('roles-sort').value = roleSortMode();
  $('btn-roles-hierarchy').setAttribute('aria-pressed', String(rolesMode === 'hierarchy'));
  $('btn-roles-all').setAttribute('aria-pressed', String(rolesMode === 'all'));
  document.querySelector('.hierarchy-tools').hidden = rolesMode !== 'hierarchy';
  $('role-chips').hidden = rolesMode !== 'hierarchy';
  $('role-detail').hidden = rolesMode !== 'hierarchy';
  $('roles-list-title').hidden = rolesMode !== 'all';
  $('roles-list').hidden = rolesMode !== 'all';
  const roles = roleCards();
  $('roles-empty').hidden = roles.length > 0;
  const rated = roles.filter((c) => effectiveRating(c) != null);
  const average = rated.length
    ? t('roles.average', { average: (rated.reduce((sum, c) => sum + effectiveRating(c), 0) / rated.length)
        .toLocaleString(localeCode, { maximumFractionDigits: 1 }) })
    : '';
  $('roles-summary').textContent = roles.length
    ? t('roles.summary', { count: roles.length, rated: rated.length, average }) : '';
  renderHierarchy(roles);
  $('roles-list').innerHTML = roles.map((c, i) => {
    const f = displayText(c).fields;
    const info = ratingInfo(c);
    const ratingLabel = info.value != null
      ? t('roles.ratingOf', { rating: formatRatingValue(info.value, true) }) : t('roles.unrated');
    return `
    <li class="role-item${i === 0 && info.value != null ? ' top' : ''}${c.id === lastRatedRoleId ? ' moved' : ''}"
        data-role-id="${esc(c.id)}">
      <div class="role-rank" aria-hidden="true">${i + 1}</div>
      <div class="role-main">
        <button class="role-title" data-role-act="select" data-id="${esc(c.id)}"
          aria-pressed="${c.id === selectedRoleId}"
          data-tip="tip.roleSelect">${esc(f.title)}${selfRatingBadge(c)}${journalBadge(c)}</button>
        <span class="badge${c.active ? '' : ' parking'}">${esc(c.active ? t('deck.daily') : t('deck.parking'))}</span>
        ${f.front ? `<p class="role-front">${esc(f.front)}</p>` : ''}
        <div class="role-rating">
          <span class="role-score${info.value == null ? ' unrated' : ''}" data-role-score title="${esc(ratingExplanation(c, info))}">${
            info.value != null ? esc(t('rating.importance', { rating: formatRatingValue(info.value, true) })) + ' <small>/ 9</small>' : esc(t('rating.importanceUnrated'))}</span>
          <span class="rating-segments" data-role-segments role="img"
            aria-label="${esc(ratingLabel)}">${ratingSegmentsHtml(info.value)}</span>
        </div>
      </div>
      <p class="muted small role-formula">${esc(ratingExplanation(c, info))}</p>
      <div class="role-actions">
        <button data-role-act="open" data-id="${esc(c.id)}">${
          esc(c.active ? t('roles.openToday') : t('roles.editRole'))}</button>
        ${c.active ? `<button data-role-act="edit" data-id="${esc(c.id)}">${esc(t('roles.editRole'))}</button>` : ''}
      </div>
    </li>`;
  }).join('');
}
function openRole(card) {
  if (!card) return;
  if (card.active) {
    const idx = dailyCards().findIndex((c) => c.id === card.id);
    if (idx >= 0) {
      if (editing) closeInlineEditor(true);
      currentIndex = idx; flipped = false;
      showView('today');
      $('flip-card').focus();
      return;
    }
  }
  openEditor(card); // parked roles open in the editor
}


/* ---------- Needs Attention: automatic, no labels or pins ----------
   attention = (importance - recent self-rating average)
             + journal-staleness bonus weighted by importance.
   Recent self-ratings: last 30 days, at most the 7 most recent.
   Staleness bonus = min(days since latest journal / 30, 2) * importance/9
   (never journaled counts as the full 2 before weighting), so a
   low-importance card cannot climb the list just by being quiet.
   With no recent self-rating there is no gap yet: the provisional score
   is importance + bonus, flagged "needs first self-rating", so new users
   see their most important, quietest cards first. Cards with no
   importance rating cannot be scored and wait at the bottom. */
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
  const all = [];
  for (const [date, day] of Object.entries(state?.checkins || {})) {
    const record = day?.selfRatings?.[cardId];
    if (record && Number.isFinite(record.rating)) {
      all.push({ date, rating: record.rating, ageDays: dateKeyAgeDays(date) });
    }
  }
  all.sort((a, b) => b.date.localeCompare(a.date));
  const recent = all.filter((r) => r.ageDays != null &&
    r.ageDays < ATTENTION_WINDOW_DAYS).slice(0, ATTENTION_MAX_RATINGS);
  return { recent, latest: all[0] || null };
}
function attentionInfo(card, now = new Date()) {
  const importance = effectiveRating(card);
  const { recent, latest } = recentSelfRatings(card.id);
  const selfAverage = recent.length
    ? recent.reduce((sum, r) => sum + r.rating, 0) / recent.length : null;
  const journal = latestJournal(card);
  const journalDays = journal
    ? Math.max(0, Math.floor((now - new Date(journal.createdAt)) / 86400000))
    : null; // null = never journaled
  const staleRaw = journalDays == null ? 2 : Math.min(journalDays / 30, 2);
  const bonus = importance == null ? 0 : staleRaw * (importance / 9);
  const needsFirstSelf = selfAverage == null;
  const gap = importance == null ? null
    : needsFirstSelf ? importance : importance - selfAverage;
  return {
    card, kind: categoryKind(card), importance, selfAverage,
    selfCount: recent.length, latestSelf: latest, journalDays,
    staleRaw, bonus, gap, needsFirstSelf,
    score: gap == null ? null : gap + bonus,
  };
}
function compareAttention(a, b) {
  if (a.score == null && b.score == null) {
    return (b.staleRaw - a.staleRaw) || (a.card.order - b.card.order);
  }
  if (a.score == null) return 1; // no importance rating: bottom
  if (b.score == null) return -1;
  return (b.score - a.score) ||
    ((b.importance ?? -1) - (a.importance ?? -1)) ||
    (b.staleRaw - a.staleRaw) ||
    (a.card.order - b.card.order) ||
    displayText(a.card).fields.title
      .localeCompare(displayText(b.card).fields.title, localeCode);
}
function attentionItems(filter = attentionFilterMode(), now = new Date()) {
  return sortedCards()
    .filter((card) => filter === 'all' || categoryKind(card) === filter)
    .map((card) => attentionInfo(card, now))
    .sort(compareAttention);
}
const fmtAttention = (value) => Number.isFinite(value)
  ? value.toLocaleString(localeCode,
      { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
function attentionKindLabel(kind) {
  return t({ role: 'attention.kindRole', purpose: 'attention.kindPurpose',
    game: 'attention.kindGame' }[kind] || 'attention.kindOther');
}
function renderAttention() {
  if (!state || !$('attention-list')) return;
  const filter = attentionFilterMode();
  document.querySelectorAll('[data-attention-filter]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.attentionFilter === filter));
  });
  const items = attentionItems(filter);
  const needsFirst = items.filter((i) => i.needsFirstSelf && i.score != null).length;
  $('attention-summary').textContent = items.length
    ? t('attention.summary', { count: items.length, needsFirst }) : '';
  // No recent self-rating anywhere in this filter: explain provisional order.
  $('attention-nodata').hidden = !(items.length && items.every((i) => i.needsFirstSelf));
  $('attention-empty').hidden = items.length > 0;
  $('attention-empty').textContent = state.cards.length
    ? t('attention.emptyFilter') : t('attention.empty');
  $('attention-list').innerHTML = items.map((info, i) => {
    const card = info.card;
    const f = displayText(card).fields;
    const journalLabel = info.journalDays == null
      ? t('attention.journalNever')
      : info.journalDays === 0 ? t('attention.journalToday')
      : t('attention.journalDays', { days: info.journalDays });
    const selfLabel = info.selfAverage == null
      ? (info.latestSelf
          ? t('attention.selfStale', { date: info.latestSelf.date })
          : t('attention.selfNone'))
      : t('attention.selfAverage', { average: fmtAttention(info.selfAverage),
          count: info.selfCount });
    const breakdown = info.score == null
      ? t('attention.needsImportance')
      : t('attention.breakdown', {
          gap: fmtAttention(info.gap), bonus: fmtAttention(info.bonus),
          score: fmtAttention(info.score) });
    const journalOpen = attentionJournalId === card.id;
    return `<li class="attention-item${i === 0 && info.score != null ? ' top' : ''}">
      <div class="attention-rank" aria-hidden="true">${i + 1}</div>
      <div class="attention-main">
        <button class="attention-title" data-attention-act="open" data-id="${esc(card.id)}"
          data-tip="tip.attentionOpen">${esc(f.title)}${journalBadge(card)}</button>
        <span class="badge">${esc(attentionKindLabel(info.kind))}</span>
        <span class="badge${card.active ? '' : ' parking'}">${esc(card.active ? t('deck.daily') : t('deck.parking'))}</span>
        ${info.needsFirstSelf && info.score != null
          ? `<span class="badge attention-flag">${esc(t('attention.needsFirst'))}</span>` : ''}
        <p class="attention-breakdown" title="${esc(t('attention.formula'))}">
          <span>${esc(t('attention.importance', {
            rating: info.importance == null ? '—' : fmtAttention(info.importance) }))}</span>
          <span>${esc(selfLabel)}</span>
          <span>${esc(journalLabel)}</span>
          <strong>${esc(breakdown)}</strong>
        </p>
      </div>
      <div class="attention-score${info.score == null ? ' unrated' : ''}"
        aria-label="${esc(t('attention.scoreLabel', {
          score: info.score == null ? '—' : fmtAttention(info.score) }))}">${
        info.score == null ? '—' : esc(fmtAttention(info.score))}</div>
      <div class="attention-actions">
        <button data-attention-act="open" data-id="${esc(card.id)}">${
          esc(card.active ? t('roles.openToday') : t('deck.editBtn'))}</button>
        ${card.active ? `<button data-attention-act="edit" data-id="${esc(card.id)}">${esc(t('deck.editBtn'))}</button>` : ''}
        <button data-attention-act="journal" data-id="${esc(card.id)}"
          aria-expanded="${journalOpen}">${esc(t('journal.title'))} (${(card.journal || []).length})</button>
      </div>
      ${journalOpen ? `<div class="attention-journal">${journalHtml(card, { search: false })}</div>` : ''}
    </li>`;
  }).join('');
}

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
    return sortedCards().filter(isPurposeCard)
      .sort((a, b) => compareRoles(a, b, 'rating-desc'))
      .map((x) => ({ id: x.id, card: x, checked: checked.has(x.id) }));
  }
  if (mode === 'role-purposes') {
    return sortedCards().filter(isPurposeCard)
      .sort((a, b) => compareRoles(a, b, 'rating-desc'))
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
  if (!mode) { $(prefix + '-links').innerHTML = ''; return; }
  $(prefix + '-links-legend').textContent = mode === 'roles'
    ? t('hierarchy.attachRoles')
    : mode === 'purposes' ? t('hierarchy.attachPurposes')
    : t('hierarchy.attachPurposesToRole');
  const options = linkOptions(mode, card, preset)
    .filter((o) => o.id !== card?.id);
  $(prefix + '-links').innerHTML = options.length ? options.map((o) =>
    `<label class="check link-option"><input type="checkbox" value="${esc(o.id)}"${
      o.checked ? ' checked' : ''}> <span>${esc(displayText(o.card).fields.title)}
      (${esc(ratingText(o.card))})</span></label>`).join('')
    : `<p class="muted small">${esc(t('hierarchy.noLinkOptions'))}</p>`;
}
function readLinkEditor(prefix) {
  const wrap = $(prefix + '-links-wrap');
  if (wrap.hidden) return null;
  return { mode: wrap.dataset.mode,
    ids: [...$(prefix + '-links').querySelectorAll('input:checked')].map((i) => i.value) };
}
function applyLinkSelection(card, selection) {
  if (!card || !selection) return;
  if (selection.mode === 'roles') card.links.roleIds = selection.ids;
  else if (selection.mode === 'purposes') card.links.purposeIds = selection.ids;
  else if (selection.mode === 'role-purposes') {
    for (const purpose of state.cards.filter(isPurposeCard)) {
      const set = new Set(purpose.links.roleIds);
      if (selection.ids.includes(purpose.id)) set.add(card.id);
      else set.delete(card.id);
      purpose.links.roleIds = [...set];
    }
  }
  pruneLinks(state.cards);
}

/* ---------- card editor dialog (Deck) ---------- */
function openEditor(card, preset) {
  $('dialog-title').textContent = card ? t('deck.edit') : t('deck.new');
  $('dialog-lang-note').textContent = card
    ? t('deck.editLang', { language: langName(localeCode) }) : '';
  const f = card ? displayText(card).fields : { ...cleanFields({}), ...(preset?.fields || {}) };
  $('f-id').value = card?.id || '';
  $('f-title').value = f.title;
  $('f-category').value = f.category;
  $('f-rating').value = card?.rating ?? '';
  updateRatingEditor('f', f.category, card);
  $('f-front').value = f.front;
  $('f-back').value = f.back;
  $('f-obstacle').value = f.obstacle;
  $('f-ifthen').value = f.ifThen;
  $('f-active').checked = card ? card.active : preset?.active === true;
  renderLinkEditor('f', card, f.category, preset);
  $('dialog-journal').innerHTML = card ? journalHtml(card)
    : `<p class="muted small">${esc(t('journal.afterSave'))}</p>`;
  $('btn-delete-card').hidden = !card;
  $('card-dialog').showModal();
  $('f-title').focus();
}
async function submitCard(ev) {
  ev.preventDefault();
  const id = $('f-id').value;
  const ratingRaw = $('f-rating').value;
  const fields = {
    title: $('f-title').value.trim() || t('card.untitled'),
    category: $('f-category').value.trim(),
    front: $('f-front').value.trim(), back: $('f-back').value.trim(),
    obstacle: $('f-obstacle').value.trim(), ifThen: $('f-ifthen').value.trim(),
  };
  const kind = categoryKind({ category: fields.category, texts: {} });
  const rating = ['role', 'purpose'].includes(kind) || ratingRaw === '' ? null
    : Math.min(9, Math.max(0, Number(ratingRaw)));
  const linkSelection = readLinkEditor('f');
  if (id) {
    const card = state.cards.find((c) => c.id === id);
    if (card) {
      commitCardText(card, localeCode, fields, 'manual');
      card.rating = rating;
      card.active = $('f-active').checked;
      applyLinkSelection(card, linkSelection);
    }
  } else {
    const card = normalizeCard({ ...fields, rating, active: $('f-active').checked,
      order: state.cards.length, sourceLocale: localeCode }, state.cards.length);
    state.cards.push(card);
    applyLinkSelection(card, linkSelection);
  }
  state.onboarded = true;
  await save();
  $('card-dialog').close();
  toast(t('toast.saved'));
  renderDeck(); renderRoles(); renderToday(); updateTranslateBanner();
}
async function deleteCard() {
  const id = $('f-id').value;
  if (!id || !confirm(t('deck.confirmDelete'))) return;
  state.cards = state.cards.filter((c) => c.id !== id);
  pruneLinks(state.cards);
  if (selectedRoleId === id) selectedRoleId = null;
  if (selectedPurposeId === id) selectedPurposeId = null;
  if (selectedGameId === id) selectedGameId = null;
  sortedCards().forEach((c, i) => { c.order = i; });
  await save();
  $('card-dialog').close();
  toast(t('toast.deleted'));
  renderDeck(); renderRoles(); renderToday(); updateTranslateBanner();
}

/* ---------- print ---------- */
const LAYOUTS = { wallet: { perPage: 8, cols: 2 }, notebook: { perPage: 4, cols: 2 }, a6: { perPage: 4, cols: 2 } };
function printCards() {
  return $('print-scope').value === 'all' ? sortedCards() : dailyCards();
}
function renderPrintSummary() {
  if (!state) return;
  const layout = LAYOUTS[$('print-layout').value];
  const n = printCards().length;
  const sheets = n === 0 ? 0 : Math.ceil(n / layout.perPage);
  $('print-summary').textContent = t('print.summary', { cards: n, sheets });
}
function printCardHtml(card, side) {
  const f = displayText(card).fields;
  const foot = '<p class="foot">RPG Deck</p>';
  if (side === 'front') {
    return `<div class="print-card"><p class="pk"><span>${esc(f.category)}</span>` +
      `<span>${esc(ratingText(card))}</span></p>` +
      `<h4>${esc(f.title)}</h4><p>${esc(f.front)}</p>${foot}</div>`;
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

/* ---------- export / import ---------- */
function exportBackup() {
  const payload = {
    app: 'rpg-deck', schemaVersion: 5, appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    cards: sortedCards(), checkins: state.checkins, settings: state.settings,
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
  if (!data || !Array.isArray(data.cards)) { toast(t('error.import')); return false; }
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
      c.order = base + i;
      state.cards.push(c);
    });
    pruneLinks(state.cards);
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
    const modeIn = data.settings?.translateMode;
    if (['ask', 'online', 'device', 'off'].includes(modeIn)) state.settings.translateMode = modeIn;
    if (typeof data.settings?.autoAdvance === 'boolean') {
      state.settings.autoAdvance = data.settings.autoAdvance;
    }
    if (ROLE_SORTS.includes(data.settings?.roleSort)) {
      state.settings.roleSort = data.settings.roleSort;
    }
    if (ATTENTION_FILTERS.includes(data.settings?.attentionFilter)) {
      state.settings.attentionFilter = data.settings.attentionFilter;
    }
  }
  state.onboarded = true;
  cancelPendingAdvance(); reviewingSummary = false;
  currentIndex = 0; flipped = false; editing = null; selfDrafts.clear();
  await save();
  toast(t('toast.imported'));
  updateTranslateBanner();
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
  showView(cards.length ? 'today' : 'deck');
  updateTranslateBanner();
}


/* ---------- tooltips ---------- */
let tipTimer = null, tipHideTimer = null;
function positionTooltip(target) {
  const tip = $('tooltip');
  const r = target.getBoundingClientRect();
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.min(Math.max(left, 8), window.innerWidth - w - 8);
  let top = r.top - h - 8;
  if (top < 8) top = r.bottom + 8;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}
function showTooltip(target) {
  if (guide || !target?.dataset?.tip) return;
  const tip = $('tooltip');
  tip.textContent = t(target.dataset.tip);
  positionTooltip(target);
}
function hideTooltip() {
  clearTimeout(tipTimer); clearTimeout(tipHideTimer);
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
    if (e.target.closest?.('[data-tip]')) hideTooltip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) showTooltip(el);
  });
  document.addEventListener('focusout', hideTooltip);
  document.addEventListener('pointerdown', (e) => {
    // Touch: brief tooltip alongside the tap, so the control explains itself.
    if (e.pointerType !== 'touch') return;
    const el = e.target.closest?.('[data-tip]');
    if (!el || el.dataset.editField) return; // tapping text opens the editor
    showTooltip(el);
    clearTimeout(tipHideTimer);
    tipHideTimer = setTimeout(hideTooltip, 1400);
  }, { passive: true });
  window.addEventListener('scroll', hideTooltip, { passive: true });
  window.addEventListener('resize', () => { hideTooltip(); if (guide) positionGuide(); });
}

/* ---------- guided tour (coach marks) ---------- */
function guideSteps() {
  return [
    { target: '#card-title', title: 'guide.edit.title', body: 'guide.edit.body' },
    { target: '#btn-flip', title: 'guide.flip.title', body: 'guide.flip.body' },
    { target: '.today-actions', title: 'guide.move.title', body: 'guide.move.body' },
    { target: '[data-view="roles"]', title: 'guide.roles.title', body: 'guide.roles.body' },
    { target: '[data-view="attention"]', title: 'guide.attention.title', body: 'guide.attention.body' },
    { target: '#today-self', title: 'guide.journal.title', body: 'guide.journal.body' },
    { target: '[data-view="settings"]', title: 'guide.language.title', body: 'guide.language.body' },
    { target: '[data-view="print"]', title: 'guide.print.title', body: 'guide.print.body' },
  ].filter((step) => {
    const el = document.querySelector(step.target);
    return el && el.getClientRects().length > 0;
  });
}
function maybeAutoGuide() {
  if (guide || editing || !state?.onboarded) return;
  if (localStorage.getItem(LS_GUIDE)) return;
  if (!dailyCards().length) return; // wait until there is a card to point at
  setTimeout(() => {
    if (!guide && !editing && !$('view-today').hidden &&
        !$('card-dialog').open && !$('translate-dialog').open) startGuide(false);
  }, 400);
}
function startGuide(force) {
  if (guide) return;
  if (!dailyCards().length) {
    if (force) { toast(t('guide.needCard')); showView('deck'); }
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
    const card = dailyCards()[currentIndex];
    if (ratingBtn && card) {
      const draft = selfDraft(card);
      draft.rating = Number(ratingBtn.dataset.selfRating);
      draft.dirty = true;
      document.querySelectorAll('[data-self-rating]').forEach((btn) => {
        const selected = Number(btn.dataset.selfRating) === draft.rating;
        btn.classList.toggle('selected', selected);
        btn.setAttribute('aria-pressed', String(selected));
      });
      const saveBtn = $('btn-save-self');
      if (saveBtn) saveBtn.disabled = !!pendingAdvance;
      return;
    }
    if (e.target.closest?.('#btn-save-self')) saveSelfRating();
    else if (e.target.closest?.('#btn-clear-self')) clearSelfRating();
  });
  $('today-self').addEventListener('input', (e) => {
    const card = dailyCards()[currentIndex];
    if (!card) return;
    const draft = selfDraft(card);
    if (e.target.id === 'self-journal-text') draft.text = e.target.value;
    else return;
    draft.dirty = true;
  });
  $('btn-review-summary').addEventListener('click', () => {
    reviewingSummary = true;
    currentIndex = 0; flipped = false; renderToday();
    $('flip-card').focus();
  });
  $('btn-restart-today').addEventListener('click', restartToday);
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
    if ($('card-dialog').open || $('translate-dialog').open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && editing) {
      e.preventDefault(); closeInlineEditor(true); return;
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
      const card = dailyCards()[currentIndex];
      if (card) {
        const draft = selfDraft(card);
        draft.rating = Number(e.key); draft.dirty = true;
        $('today-self').dataset.sig = ''; renderToday();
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

  document.querySelectorAll('[data-attention-filter]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.settings.attentionFilter = btn.dataset.attentionFilter;
      attentionJournalId = null;
      await save(); renderAttention();
    });
  });
  $('btn-attention-formula').addEventListener('click', () => {
    const panel = $('attention-formula');
    panel.hidden = !panel.hidden;
    $('btn-attention-formula').setAttribute('aria-expanded', String(!panel.hidden));
  });
  $('attention-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-attention-act]');
    if (!btn) return;
    const card = cardById(btn.dataset.id);
    if (!card) return;
    const act = btn.dataset.attentionAct;
    if (act === 'open') openCardInTodayOrEditor(card);
    else if (act === 'edit') openEditor(card);
    else if (act === 'journal') {
      attentionJournalId = attentionJournalId === card.id ? null : card.id;
      renderAttention();
      if (attentionJournalId) {
        document.querySelector('.attention-journal .journal-form textarea')?.focus();
      }
    }
  });
  $('btn-add-card').addEventListener('click', () => openEditor(null));
  $('deck-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    if (act === 'edit') openEditor(state.cards.find((c) => c.id === id));
    if (act === 'up') reorder(id, -1);
    if (act === 'down') reorder(id, 1);
  });
  $('btn-add-role').addEventListener('click', () =>
    openEditor(null, { fields: { category: 'Role' }, active: false }));
  $('roles-sort').addEventListener('change', async (e) => {
    state.settings.roleSort = e.target.value;
    lastRatedRoleId = null;
    await save(); renderRoles();
  });
  $('btn-roles-hierarchy').addEventListener('click', () => {
    rolesMode = 'hierarchy'; renderRoles();
  });
  $('btn-roles-all').addEventListener('click', () => {
    rolesMode = 'all'; renderRoles();
  });
  $('roles-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-role-act]');
    if (!btn) return;
    const card = state.cards.find((c) => c.id === btn.dataset.id);
    if (!card) return;
    const act = btn.dataset.roleAct;
    if (act === 'select') selectRole(card.id);
    else if (act === 'open') openRole(card);
    else if (act === 'edit') openEditor(card);
  });
  $('btn-role-prev').addEventListener('click', () => stepRole(-1));
  $('btn-role-next').addEventListener('click', () => stepRole(1));
  $('hierarchy-search').addEventListener('input', (e) => {
    hierarchyQuery = e.target.value.trim().toLowerCase();
    renderRoles();
    const input = $('hierarchy-search');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  $('role-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hier-act]');
    if (btn) selectRole(btn.dataset.id);
  });
  $('role-detail').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-hier-act]');
    if (!btn) return;
    const card = cardById(btn.dataset.id);
    const act = btn.dataset.hierAct;
    if (act === 'select-role') selectRole(btn.dataset.id);
    else if (act === 'crumb-roles') { selectedPurposeId = null; selectedGameId = null; renderRoles(); }
    else if (act === 'crumb-role') selectRole(btn.dataset.id);
    else if (act === 'select-purpose') {
      selectedPurposeId = btn.dataset.id; selectedGameId = null; renderRoles();
    } else if (act === 'back-purposes') {
      selectedPurposeId = null; selectedGameId = null; renderRoles();
    } else if (act === 'open' || act === 'open-game') openCardInTodayOrEditor(card);
    else if (act === 'edit') openEditor(card);
    else if (act === 'journal') {
      if (isGameCard(card)) { selectedGameId = card.id; renderRoles(); }
      else if (isPurposeCard(card)) { selectedPurposeId = card.id; renderRoles(); }
      else renderRoles();
      document.querySelector('#role-detail .journal-form textarea')?.focus();
    } else if (act === 'add-purpose') {
      openEditor(null, { fields: { category: 'Purpose' }, active: false,
        linkRoleId: btn.dataset.id });
    } else if (act === 'add-game') {
      openEditor(null, { fields: { category: 'Game' }, active: false,
        linkPurposeId: btn.dataset.id });
    } else if (act === 'attach-purpose' && card) {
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
    updateRatingEditor('f', e.target.value, card);
  });
  /* Journal: add / edit / delete / search, wherever the form appears. */
  document.addEventListener('submit', async (e) => {
    const addForm = e.target.closest?.('.journal-form');
    const editForm = e.target.closest?.('.journal-edit-form');
    if (!addForm && !editForm) return;
    e.preventDefault();
    const form = addForm || editForm;
    const card = cardById(form.dataset.cardId);
    if (!card) return;
    const data = new FormData(form);
    const text = String(data.get('text') || '').trim();
    if (!text) return;
    if (addForm) {
      await addJournalEntry(card, text);
      toast(t('journal.added'));
      ensureTranslations({ interactive: false });
    } else {
      const entry = (card.journal || []).find((x) => x.id === form.dataset.entryId);
      if (!entry) return;
      const prev = entry.texts[localeCode];
      entry.texts[localeCode] = { text: text.slice(0, 2000),
        origin: localeCode === entry.sourceLocale ? 'original' : 'manual',
        stale: false, updatedAt: new Date().toISOString() };
      if (!prev || prev.text !== text) {
        for (const [code, x] of Object.entries(entry.texts)) {
          if (code !== localeCode &&
              (localeCode === entry.sourceLocale || code !== entry.sourceLocale)) {
            x.stale = true;
          }
        }
      }
      entry.updatedAt = new Date().toISOString();
      journalEditingId = null;
      await save();
      toast(t('toast.saved'));
    }
    rerenderJournalHosts();
  });
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest?.('button[data-journal-act]');
    if (!btn) return;
    const act = btn.dataset.journalAct;
    if (act === 'cancel-edit') { journalEditingId = null; rerenderJournalHosts(); return; }
    const card = cardById(btn.dataset.cardId);
    if (!card) return;
    if (act === 'edit') { journalEditingId = btn.dataset.entryId; rerenderJournalHosts(); }
    else if (act === 'delete') {
      if (!confirm(t('journal.confirmDelete'))) return;
      card.journal = (card.journal || []).filter((x) => x.id !== btn.dataset.entryId);
      await save();
      toast(t('journal.deleted'));
      rerenderJournalHosts();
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
  $('btn-cancel-card').addEventListener('click', () => $('card-dialog').close());
  $('btn-delete-card').addEventListener('click', deleteCard);

  for (const id of ['print-layout', 'print-scope', 'print-sides']) {
    $(id).addEventListener('change', renderPrintSummary);
  }
  $('btn-print').addEventListener('click', async () => {
    await ensureTranslations({ interactive: true });
    buildPrintArea(); window.print();
  });

  $('btn-translate-now').addEventListener('click', translateButtonClicked);
  $('btn-translate-settings').addEventListener('click', translateButtonClicked);
  $('btn-translate-dismiss').addEventListener('click', () => {
    bannerDismissed = true; setBanner(null);
  });
  $('setting-translate').addEventListener('change', async (e) => {
    state.settings.translateMode = e.target.value;
    await save();
    bannerDismissed = false;
    updateTranslateBanner();
    if (e.target.value === 'online' || e.target.value === 'device') {
      ensureTranslations({ interactive: false });
    }
  });
  $('btn-clear-translations').addEventListener('click', async () => {
    if (!confirm(t('translate.confirmClear'))) return;
    for (const card of state.cards) {
      for (const [code, entry] of Object.entries(card.texts)) {
        if (entry.origin === 'machine') delete card.texts[code];
      }
      for (const entry of card.journal || []) {
        for (const [code, x] of Object.entries(entry.texts)) {
          if (x.origin === 'machine') delete entry.texts[code];
        }
      }
    }
    await save();
    toast(t('translate.cleared'));
    renderToday(); renderDeck(); renderRoles(); renderAttention(); bannerDismissed = false; updateTranslateBanner();
  });

  $('setting-theme').addEventListener('change', (e) => {
    localStorage.setItem(LS_THEME, e.target.value); applyTheme();
  });
  $('setting-language').addEventListener('change', async (e) => {
    if (editing) closeInlineEditor(true);
    localStorage.setItem(LS_LANG, e.target.value);
    bannerDismissed = false; translateError = false;
    await applyLanguage();
    renderToday(); renderDeck(); renderRoles(); renderAttention(); renderPrintSummary(); renderStorageInfo();
    updateTranslateBanner();
    // Card text follows the UI language (device first; online only with consent).
    ensureTranslations({ interactive: true });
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
    setBanner(null);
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
  bannerDismissed = false;
  updateTranslateBanner();
  if (state.onboarded && (translateMode() === 'online' || translateMode() === 'device')) {
    ensureTranslations({ interactive: false });
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', init);
