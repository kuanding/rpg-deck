'use strict';
/* RPG Deck — local-first daily index cards. No accounts, no analytics,
   no network calls after load. Data lives in IndexedDB on this device. */

const SUPPORTED = ['en', 'zh-TW', 'ja', 'ko', 'th'];
const LS_THEME = 'rpg-deck:theme';
const LS_LANG = 'rpg-deck:lang';

let locale = {};          // active UI strings
let localeCode = 'en';
let state = null;         // {schemaVersion, cards:[], checkins:{}, onboarded:bool}
let currentIndex = 0;
let flipped = false;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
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
let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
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
      // Traditional Chinese only; Simplified falls through to next preference.
      if (loc.script === 'Hant' || ['TW', 'HK', 'MO'].includes(loc.region)) return 'zh-TW';
      continue;
    }
    if (SUPPORTED.includes(loc.language)) return loc.language;
  }
  return 'en';
}
async function loadLocale(code) {
  const res = await fetch('locales/' + code + '.json');
  if (!res.ok) throw new Error('locale ' + code);
  return res.json();
}
async function applyLanguage() {
  localeCode = detectLocale();
  try { locale = await loadLocale(localeCode); }
  catch { localeCode = 'en'; locale = await loadLocale('en'); }
  document.documentElement.lang = localeCode;
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  $('setting-language').value = localStorage.getItem(LS_LANG) || 'system';
}

/* ---------- theme ---------- */
function applyTheme() {
  const saved = localStorage.getItem(LS_THEME) || 'system';
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;
  $('setting-theme').value = saved;
}

/* ---------- state helpers ---------- */
function emptyState() { return { schemaVersion: 1, cards: [], checkins: {}, onboarded: false }; }
function templateCards() {
  return (locale.template || []).map((c, i) => ({
    id: uid(), title: c.title, category: c.category, rating: c.rating ?? null,
    front: c.front, back: c.back, obstacle: c.obstacle || '', ifThen: c.ifThen || '',
    active: c.active !== false, order: i,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  }));
}
const sortedCards = () => [...state.cards].sort((a, b) => a.order - b.order);
const dailyCards = () => sortedCards().filter((c) => c.active);
function checkin() {
  const k = todayKey();
  if (!state.checkins[k]) state.checkins[k] = { reviewed: [], done: [] };
  return state.checkins[k];
}
function sanitizeCard(raw, i) {
  if (!raw || typeof raw !== 'object') return null;
  const str = (v, max) => String(v ?? '').slice(0, max);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    title: str(raw.title, 120) || t('card.untitled'),
    category: str(raw.category, 40),
    rating: Number.isFinite(raw.rating) ? Math.min(9, Math.max(0, Math.round(raw.rating))) : null,
    front: str(raw.front, 600), back: str(raw.back, 600),
    obstacle: str(raw.obstacle, 200), ifThen: str(raw.ifThen, 200),
    active: raw.active !== false,
    order: Number.isFinite(raw.order) ? raw.order : i,
    createdAt: str(raw.createdAt, 40) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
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

  $('card-category').textContent = card.category || '';
  $('card-rating').textContent = card.rating != null ? '★ ' + card.rating : '';
  $('card-title').textContent = card.title;
  $('card-front-text').textContent = card.front;
  $('card-back-text').textContent = card.back;
  $('card-obstacle').textContent = card.obstacle;
  $('card-ifthen').textContent = card.ifThen;
  $('card-obstacle-wrap').hidden = !card.obstacle;
  $('card-ifthen-wrap').hidden = !card.ifThen;
  $('flip-card').setAttribute('aria-label', card.title + ' — ' + t('today.flipHint'));
  setFlipped(flipped);
  const isDone = checkin().done.includes(card.id);
  const btn = $('btn-done');
  btn.textContent = isDone ? t('today.doneState') : t('today.done');
  btn.classList.toggle('is-done', isDone);
  $('btn-prev').disabled = currentIndex === 0;
  $('btn-next').disabled = currentIndex === cards.length - 1;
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

function renderDeck() {
  const list = $('deck-list');
  const cards = sortedCards();
  $('deck-empty').hidden = cards.length > 0;
  list.innerHTML = cards.map((c, i) => `
    <li class="deck-item">
      <div class="grow">
        <div class="title">${esc(c.title)}
          <span class="badge${c.active ? '' : ' parking'}">${esc(c.active ? t('deck.daily') : t('deck.parking'))}</span>
        </div>
        <div class="meta">${esc(c.category)}${c.rating != null ? ' · ★ ' + c.rating : ''}</div>
      </div>
      <button class="icon-btn" data-act="up" data-id="${esc(c.id)}" ${i === 0 ? 'disabled' : ''}
        aria-label="${esc(t('deck.up'))}">↑</button>
      <button class="icon-btn" data-act="down" data-id="${esc(c.id)}" ${i === cards.length - 1 ? 'disabled' : ''}
        aria-label="${esc(t('deck.down'))}">↓</button>
      <button data-act="edit" data-id="${esc(c.id)}">${esc(t('deck.editBtn'))}</button>
    </li>`).join('');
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

/* ---------- card editor ---------- */
function openEditor(card) {
  $('dialog-title').textContent = card ? t('deck.edit') : t('deck.new');
  $('f-id').value = card?.id || '';
  $('f-title').value = card?.title || '';
  $('f-category').value = card?.category || '';
  $('f-rating').value = card?.rating ?? '';
  $('f-front').value = card?.front || '';
  $('f-back').value = card?.back || '';
  $('f-obstacle').value = card?.obstacle || '';
  $('f-ifthen').value = card?.ifThen || '';
  $('f-active').checked = card ? card.active : true;
  $('btn-delete-card').hidden = !card;
  $('card-dialog').showModal();
  $('f-title').focus();
}
async function submitCard(ev) {
  ev.preventDefault();
  const id = $('f-id').value;
  const ratingRaw = $('f-rating').value;
  const data = {
    title: $('f-title').value.trim() || t('card.untitled'),
    category: $('f-category').value.trim(),
    rating: ratingRaw === '' ? null : Math.min(9, Math.max(0, Math.round(Number(ratingRaw)))),
    front: $('f-front').value.trim(), back: $('f-back').value.trim(),
    obstacle: $('f-obstacle').value.trim(), ifThen: $('f-ifthen').value.trim(),
    active: $('f-active').checked, updatedAt: new Date().toISOString(),
  };
  if (id) {
    const card = state.cards.find((c) => c.id === id);
    if (card) Object.assign(card, data);
  } else {
    state.cards.push({ id: uid(), order: state.cards.length,
      createdAt: new Date().toISOString(), ...data });
  }
  state.onboarded = true;
  await save();
  $('card-dialog').close();
  toast(t('toast.saved'));
  renderDeck(); renderToday();
}
async function deleteCard() {
  const id = $('f-id').value;
  if (!id || !confirm(t('deck.confirmDelete'))) return;
  state.cards = state.cards.filter((c) => c.id !== id);
  sortedCards().forEach((c, i) => { c.order = i; });
  await save();
  $('card-dialog').close();
  toast(t('toast.deleted'));
  renderDeck(); renderToday();
}

/* ---------- print ---------- */
const LAYOUTS = { wallet: { perPage: 8, cols: 2 }, notebook: { perPage: 4, cols: 2 }, a6: { perPage: 4, cols: 2 } };
function printCards() {
  return $('print-scope').value === 'all' ? sortedCards() : dailyCards();
}
function renderPrintSummary() {
  const layout = LAYOUTS[$('print-layout').value];
  const n = printCards().length;
  const sheets = n === 0 ? 0 : Math.ceil(n / layout.perPage);
  $('print-summary').textContent = t('print.summary', { cards: n, sheets });
}
function printCardHtml(card, side) {
  const foot = '<p class="foot">RPG Deck</p>';
  if (side === 'front') {
    return `<div class="print-card"><p class="pk"><span>${esc(card.category)}</span>` +
      `<span>${card.rating != null ? '★ ' + card.rating : ''}</span></p>` +
      `<h4>${esc(card.title)}</h4><p>${esc(card.front)}</p>${foot}</div>`;
  }
  return `<div class="print-card"><p class="pk"><span>${esc(t('card.back'))}</span>` +
    `<span>${esc(card.title)}</span></p><p>${esc(card.back)}</p>` +
    (card.obstacle ? `<p><strong>${esc(t('card.obstacle'))}</strong><br>${esc(card.obstacle)}</p>` : '') +
    (card.ifThen ? `<p><strong>${esc(t('card.ifThen'))}</strong><br>${esc(card.ifThen)}</p>` : '') +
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
      // Mirror columns so backs align when flipping on the long edge.
      const mirrored = [];
      for (let r = 0; r < page.length; r += layout.cols) {
        const row = page.slice(r, r + layout.cols);
        while (row.length < layout.cols) row.push(null); // keep backs aligned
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
    app: 'rpg-deck', schemaVersion: 1, exportedAt: new Date().toISOString(),
    cards: sortedCards(), checkins: state.checkins,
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
  const incoming = data.cards.map(sanitizeCard).filter(Boolean);
  if (mode === 'merge' && state) {
    const seen = new Set(state.cards.map((c) => c.id));
    const base = state.cards.length;
    incoming.forEach((c, i) => {
      if (seen.has(c.id)) c.id = uid();
      c.order = base + i;
      state.cards.push(c);
    });
  } else {
    state = emptyState();
    state.cards = incoming;
    state.checkins = (data.checkins && typeof data.checkins === 'object') ? data.checkins : {};
  }
  state.onboarded = true;
  currentIndex = 0; flipped = false;
  await save();
  toast(t('toast.imported'));
  return true;
}

/* ---------- settings ---------- */
function renderStorageInfo() {
  if (state) $('storage-info').textContent = t('settings.storage', { cards: state.cards.length });
}
async function startWith(cards) {
  state = emptyState();
  state.cards = cards;
  state.onboarded = true;
  currentIndex = 0; flipped = false;
  await save();
  showView(cards.length ? 'today' : 'deck');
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
  document.addEventListener('keydown', (e) => {
    if ($('view-today').hidden || $('card-dialog').open) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowLeft') move(-1);
    else if (e.key === 'ArrowRight') move(1);
    else if (e.key === ' ') { e.preventDefault(); setFlipped(!flipped); }
    else if (e.key.toLowerCase() === 'd') toggleDone();
  });
  let touchX = null;
  $('flip-card').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  $('flip-card').addEventListener('touchend', (e) => {
    if (touchX == null) return;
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
  $('btn-print').addEventListener('click', () => { buildPrintArea(); window.print(); });

  $('setting-theme').addEventListener('change', (e) => {
    localStorage.setItem(LS_THEME, e.target.value); applyTheme();
  });
  $('setting-language').addEventListener('change', async (e) => {
    localStorage.setItem(LS_LANG, e.target.value);
    await applyLanguage();
    renderToday(); renderDeck(); renderPrintSummary(); renderStorageInfo();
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
    state = emptyState(); currentIndex = 0; flipped = false;
    toast(t('toast.cleared'));
    showView('onboarding');
  });
}

async function init() {
  applyTheme();
  await applyLanguage();
  state = (await storageGet()) || emptyState();
  if (!Array.isArray(state.cards)) state = emptyState();
  wire();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  showView(state.onboarded ? 'today' : 'onboarding');
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', init);
