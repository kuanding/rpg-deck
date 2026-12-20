'use strict';
/* RPG Deck v2 — local-first daily index cards.
   Card text is stored per language (card.texts[locale]); the original is
   always preserved. Switching language translates card text too: on-device
   via the browser Translator API when available, otherwise via the MyMemory
   online service only with the user's explicit permission. Translations are
   cached locally and can be edited by hand. */

const APP_VERSION = '2.0.0';
const SUPPORTED = ['en', 'zh-TW', 'ja', 'ko', 'th'];
const TEXT_FIELDS = ['title', 'category', 'front', 'back', 'obstacle', 'ifThen'];
const FIELD_LIMITS = { title: 120, category: 40, front: 600, back: 600, obstacle: 200, ifThen: 200 };
const LS_THEME = 'rpg-deck:theme';
const LS_LANG = 'rpg-deck:lang';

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
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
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
  if (state) $('setting-translate').value = translateMode();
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
    rating: Number.isFinite(raw.rating) ? Math.min(9, Math.max(0, Math.round(raw.rating))) : null,
    active: raw.active !== false,
    order: Number.isFinite(raw.order) ? raw.order : i,
    createdAt: String(raw.createdAt || '').slice(0, 40) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceLocale, templateId, texts,
  };
  seedTemplateTexts(card);
  if (!card.texts[card.sourceLocale].title) card.texts[card.sourceLocale].title = t('card.untitled');
  syncLegacy(card);
  return card;
}
function emptyState() {
  return { schemaVersion: 2, cards: [], checkins: {}, onboarded: false,
    settings: { translateMode: 'ask' } };
}
function normalizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  s.cards = (Array.isArray(raw.cards) ? raw.cards : []).map(normalizeCard).filter(Boolean);
  s.checkins = (raw.checkins && typeof raw.checkins === 'object') ? raw.checkins : {};
  s.onboarded = raw.onboarded === true;
  const mode = raw.settings?.translateMode;
  if (['ask', 'online', 'device', 'off'].includes(mode)) s.settings.translateMode = mode;
  return s;
}
function templateCards() {
  return (locale.template || []).map((c, i) => normalizeCard({
    title: c.title, category: c.category, rating: c.rating ?? null,
    front: c.front, back: c.back, obstacle: c.obstacle || '', ifThen: c.ifThen || '',
    active: c.active !== false, order: i,
    sourceLocale: localeCode, templateId: 'template-' + i,
  }, i));
}
const sortedCards = () => [...state.cards].sort((a, b) => a.order - b.order);
const dailyCards = () => sortedCards().filter((c) => c.active);
function checkin() {
  const k = todayKey();
  if (!state.checkins[k]) state.checkins[k] = { reviewed: [], done: [] };
  return state.checkins[k];
}
const translateMode = () => state?.settings?.translateMode || 'ask';

/* Display text for a card in a language: exact entry if present, else the
   original (flagged as fallback so the UI can offer translation/editing). */
function displayText(card, code = localeCode) {
  const exact = card.texts[code];
  if (exact) return { fields: exact, exact: true, stale: exact.stale === true, origin: exact.origin };
  const src = card.texts[card.sourceLocale] || cleanFields(card);
  return { fields: src, exact: false, stale: false, origin: 'original' };
}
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
function translationCounts(code = localeCode) {
  let missing = 0, staleAuto = 0, staleManual = 0;
  for (const card of state.cards) {
    if (code === card.sourceLocale) continue;
    const entry = card.texts[code];
    if (!entry) missing++;
    else if (entry.stale && entry.origin === 'manual') staleManual++;
    else if (entry.stale) staleAuto++;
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
  let queue = state.cards.filter((c) => needsTranslation(c, target, forceStale));
  if (!queue.length) { updateTranslateBanner(); return; }
  let mode = translateMode();
  if (mode === 'off' && !interactive) { updateTranslateBanner(); return; }
  translating = true; translateError = false; bannerDismissed = false;
  const total = queue.length;
  let doneCount = 0, failures = 0;
  const deviceFailed = [];
  const runPass = async (cards, useOnline) => {
    for (const card of cards) {
      setBanner(t('translate.working', { done: doneCount, total }), false);
      const source = card.sourceLocale;
      const fields = card.texts[source] || cleanFields(card);
      try {
        let out = await translateFieldsDevice(fields, source, target);
        if (!out && useOnline) out = await translateFieldsOnline(fields, source, target);
        if (!out) { deviceFailed.push(card); continue; }
        commitCardText(card, target, out, 'machine');
        doneCount++;
      } catch {
        if (useOnline) failures++;
        else deviceFailed.push(card);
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
    renderToday(); renderDeck(); renderPrintSummary();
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
  for (const v of ['onboarding', 'today', 'deck', 'print', 'settings']) {
    $('view-' + v).hidden = v !== name;
  }
  document.querySelectorAll('.tabs [data-view]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === name));
  });
  if (name === 'today') renderToday();
  if (name === 'deck') renderDeck();
  if (name === 'print') renderPrintSummary();
  if (name === 'settings') renderStorageInfo();
}

function renderCardFace(card) {
  const isEditingThis = editing && editing.cardId === card.id;
  const fields = isEditingThis ? editing.draft : displayText(card).fields;
  const rating = isEditingThis ? editing.draftRating : card.rating;
  $('card-category').textContent = fields.category || '';
  $('card-rating').textContent = rating != null ? '★ ' + rating : '';
  $('card-title').textContent = fields.title;
  $('card-front-text').textContent = fields.front;
  $('card-back-text').textContent = fields.back;
  $('card-obstacle').textContent = fields.obstacle;
  $('card-ifthen').textContent = fields.ifThen;
  $('card-obstacle-wrap').hidden = !fields.obstacle;
  $('card-ifthen-wrap').hidden = !fields.ifThen;
  $('flip-card').setAttribute('aria-label', fields.title + ' — ' + t('today.flipHint'));
}
function renderToday() {
  $('today-date').textContent = new Intl.DateTimeFormat(localeCode,
    { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const cards = dailyCards();
  $('today-empty').hidden = cards.length > 0;
  $('today-stage').hidden = cards.length === 0;
  if (!cards.length) { $('today-progress').textContent = ''; $('progress-bar').style.width = '0'; return; }
  currentIndex = Math.min(Math.max(currentIndex, 0), cards.length - 1);
  const card = cards[currentIndex];
  const done = checkin().done.filter((id) => cards.some((c) => c.id === id));
  $('today-progress').textContent = done.length === cards.length
    ? t('today.allDone')
    : t('today.progress', { done: done.length, total: cards.length, current: currentIndex + 1 });
  $('progress-bar').style.width = Math.round((done.length / cards.length) * 100) + '%';
  renderCardFace(card);
  setFlipped(flipped);
  const isDone = checkin().done.includes(card.id);
  const btn = $('btn-done');
  btn.textContent = isDone ? t('today.doneState') : t('today.done');
  btn.classList.toggle('is-done', isDone);
  $('btn-prev').disabled = currentIndex === 0;
  $('btn-next').disabled = currentIndex === cards.length - 1;
  $('btn-edit-card').disabled = !!editing;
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
  const cards = dailyCards();
  const next = currentIndex + delta;
  if (next < 0 || next >= cards.length) return;
  if (editing) closeInlineEditor(true);
  currentIndex = next; flipped = false; renderToday();
}
async function toggleDone() {
  const card = dailyCards()[currentIndex];
  if (!card) return;
  const c = checkin();
  const i = c.done.indexOf(card.id);
  if (i >= 0) c.done.splice(i, 1); else c.done.push(card.id);
  await save(); renderToday();
}

/* ---------- inline editor (Today) ---------- */
function updateInlineNote(card) {
  const disp = displayText(card);
  $('inline-lang-note').textContent = disp.exact
    ? t('today.editLang', { language: langName(localeCode) })
    : t('today.editFallback', { language: langName(localeCode) });
}
function openInlineEditor() {
  const card = dailyCards()[currentIndex];
  if (!card || editing) return;
  const disp = displayText(card);
  editing = {
    cardId: card.id,
    snapshot: clone({ texts: card.texts, rating: card.rating, active: card.active,
      sourceLocale: card.sourceLocale, templateId: card.templateId }),
    draft: { ...cleanFields(disp.fields) },
    draftRating: card.rating,
    draftActive: card.active,
    draftSource: card.sourceLocale,
    timer: null,
  };
  $('ie-title').value = editing.draft.title;
  $('ie-category').value = editing.draft.category;
  $('ie-rating').value = card.rating ?? '';
  $('ie-front').value = editing.draft.front;
  $('ie-back').value = editing.draft.back;
  $('ie-obstacle').value = editing.draft.obstacle;
  $('ie-ifthen').value = editing.draft.ifThen;
  $('ie-source').value = card.sourceLocale;
  $('ie-active').checked = card.active;
  $('inline-save-state').textContent = '';
  renderToday();
  $('ie-title').focus();
  $('ie-title').select();
}
function readInlineDraft() {
  editing.draft = {
    title: $('ie-title').value, category: $('ie-category').value,
    front: $('ie-front').value, back: $('ie-back').value,
    obstacle: $('ie-obstacle').value, ifThen: $('ie-ifthen').value,
  };
  const r = $('ie-rating').value;
  editing.draftRating = r === '' ? null : Math.min(9, Math.max(0, Math.round(Number(r) || 0)));
  editing.draftActive = $('ie-active').checked;
  editing.draftSource = $('ie-source').value;
}
async function autosaveInline(final = false) {
  if (!editing) return;
  const card = state.cards.find((c) => c.id === editing.cardId);
  if (!card) return;
  $('inline-save-state').textContent = t('today.saving');
  commitCardText(card, localeCode, editing.draft, 'manual');
  card.rating = editing.draftRating;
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
  readInlineDraft();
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
        <div class="meta">${esc(f.category)}${c.rating != null ? ' · ★ ' + c.rating : ''}</div>
      </div>
      <button class="icon-btn" data-act="up" data-id="${esc(c.id)}" ${i === 0 ? 'disabled' : ''}
        aria-label="${esc(t('deck.up'))}">↑</button>
      <button class="icon-btn" data-act="down" data-id="${esc(c.id)}" ${i === cards.length - 1 ? 'disabled' : ''}
        aria-label="${esc(t('deck.down'))}">↓</button>
      <button data-act="edit" data-id="${esc(c.id)}">${esc(t('deck.editBtn'))}</button>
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

/* ---------- card editor dialog (Deck) ---------- */
function openEditor(card) {
  $('dialog-title').textContent = card ? t('deck.edit') : t('deck.new');
  $('dialog-lang-note').textContent = card
    ? t('deck.editLang', { language: langName(localeCode) }) : '';
  const f = card ? displayText(card).fields : cleanFields({});
  $('f-id').value = card?.id || '';
  $('f-title').value = f.title;
  $('f-category').value = f.category;
  $('f-rating').value = card?.rating ?? '';
  $('f-front').value = f.front;
  $('f-back').value = f.back;
  $('f-obstacle').value = f.obstacle;
  $('f-ifthen').value = f.ifThen;
  $('f-active').checked = card ? card.active : true;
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
  const rating = ratingRaw === '' ? null
    : Math.min(9, Math.max(0, Math.round(Number(ratingRaw))));
  if (id) {
    const card = state.cards.find((c) => c.id === id);
    if (card) {
      commitCardText(card, localeCode, fields, 'manual');
      card.rating = rating;
      card.active = $('f-active').checked;
    }
  } else {
    const card = normalizeCard({ ...fields, rating, active: $('f-active').checked,
      order: state.cards.length, sourceLocale: localeCode }, state.cards.length);
    state.cards.push(card);
  }
  state.onboarded = true;
  await save();
  $('card-dialog').close();
  toast(t('toast.saved'));
  renderDeck(); renderToday(); updateTranslateBanner();
}
async function deleteCard() {
  const id = $('f-id').value;
  if (!id || !confirm(t('deck.confirmDelete'))) return;
  state.cards = state.cards.filter((c) => c.id !== id);
  sortedCards().forEach((c, i) => { c.order = i; });
  await save();
  $('card-dialog').close();
  toast(t('toast.deleted'));
  renderDeck(); renderToday(); updateTranslateBanner();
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
      `<span>${card.rating != null ? '★ ' + card.rating : ''}</span></p>` +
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
    app: 'rpg-deck', schemaVersion: 2, appVersion: APP_VERSION,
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
    incoming.forEach((c, i) => {
      if (seen.has(c.id)) c.id = uid();
      c.order = base + i;
      state.cards.push(c);
    });
  } else {
    const settings = state?.settings;
    state = emptyState();
    if (settings) state.settings = settings;
    state.cards = incoming;
    state.checkins = (data.checkins && typeof data.checkins === 'object') ? data.checkins : {};
    const modeIn = data.settings?.translateMode;
    if (['ask', 'online', 'device', 'off'].includes(modeIn)) state.settings.translateMode = modeIn;
  }
  state.onboarded = true;
  currentIndex = 0; flipped = false; editing = null;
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
  currentIndex = 0; flipped = false; editing = null;
  await save();
  showView(cards.length ? 'today' : 'deck');
  updateTranslateBanner();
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

  $('flip-card').addEventListener('click', () => setFlipped(!flipped));
  $('btn-prev').addEventListener('click', () => move(-1));
  $('btn-next').addEventListener('click', () => move(1));
  $('btn-done').addEventListener('click', toggleDone);
  $('btn-edit-card').addEventListener('click', openInlineEditor);
  $('inline-editor').addEventListener('input', onInlineInput);
  $('inline-editor').addEventListener('change', onInlineInput);
  $('inline-editor').addEventListener('submit', (e) => { e.preventDefault(); closeInlineEditor(true); });
  $('btn-inline-cancel').addEventListener('click', () => closeInlineEditor(false));
  document.addEventListener('keydown', (e) => {
    if ($('card-dialog').open || $('translate-dialog').open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && editing) {
      e.preventDefault(); closeInlineEditor(true); return;
    }
    if (e.key === 'Escape' && editing) { closeInlineEditor(false); return; }
    if ($('view-today').hidden) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowLeft' && !editing) move(-1);
    else if (e.key === 'ArrowRight' && !editing) move(1);
    else if (e.key === ' ') { e.preventDefault(); setFlipped(!flipped); }
    else if (e.key.toLowerCase() === 'd' && !editing) toggleDone();
    else if (e.key.toLowerCase() === 'e' && !editing) openInlineEditor();
  });
  let touchX = null;
  $('flip-card').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  $('flip-card').addEventListener('touchend', (e) => {
    if (touchX == null || editing) { touchX = null; return; }
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 60) move(dx < 0 ? 1 : -1);
  }, { passive: true });

  $('btn-add-card').addEventListener('click', () => openEditor(null));
  $('deck-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    if (act === 'edit') openEditor(state.cards.find((c) => c.id === id));
    if (act === 'up') reorder(id, -1);
    if (act === 'down') reorder(id, 1);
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
    }
    await save();
    toast(t('translate.cleared'));
    renderToday(); renderDeck(); bannerDismissed = false; updateTranslateBanner();
  });

  $('setting-theme').addEventListener('change', (e) => {
    localStorage.setItem(LS_THEME, e.target.value); applyTheme();
  });
  $('setting-language').addEventListener('change', async (e) => {
    if (editing) closeInlineEditor(true);
    localStorage.setItem(LS_LANG, e.target.value);
    bannerDismissed = false; translateError = false;
    await applyLanguage();
    renderToday(); renderDeck(); renderPrintSummary(); renderStorageInfo();
    updateTranslateBanner();
    // Card text follows the UI language (device first; online only with consent).
    ensureTranslations({ interactive: true });
  });
  $('btn-export').addEventListener('click', exportBackup);
  $('import-file').addEventListener('change', async (e) => {
    if (e.target.files[0]) {
      await importBackup(e.target.files[0], $('import-mode').value);
      renderToday(); renderDeck(); renderStorageInfo();
    }
    e.target.value = '';
  });
  $('btn-reset-template').addEventListener('click', async () => {
    if (confirm(t('settings.confirmReset'))) { await startWith(templateCards()); showView('settings'); }
  });
  $('btn-clear').addEventListener('click', async () => {
    if (!confirm(t('settings.confirmClear'))) return;
    await storageClear();
    state = emptyState(); currentIndex = 0; flipped = false; editing = null;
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
