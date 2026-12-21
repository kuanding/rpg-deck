// Regression v3.45: card edits lost when tab/browser closed inside the
// 600ms autosave debounce (async IndexedDB open in beforeunload never
// completed). Fix: synchronous localStorage write-ahead mirror on every
// keystroke and every save; load picks newest by savedAt.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const src = fs.readFileSync(root + 'js/app.js', 'utf8');
for (const needle of [
  "const MIRROR_KEY = 'rpg-deck:state-mirror'",
  'function writeMirrorSync()',
  'state.savedAt = Date.now()',
  'writeMirrorSync(); // synchronous, survives immediate tab/browser close',
  // commit + mirror on input, before debounce
  'commitCardText(card, draft.draft);\n  writeMirrorSync();',
  "window.addEventListener('pagehide', flushAllDetailDrafts)",
  // load picks newest candidate
  '.filter(Boolean).sort((a, b) => b.t - a.t)',
  // multi-tab adoption
  "if (e.key !== MIRROR_KEY || !state) return;",
  // clear removes mirror
  'localStorage.removeItem(MIRROR_KEY)',
  "s.savedAt = typeof raw.savedAt === 'number' ? raw.savedAt : 0;",
]) if (!src.includes(needle)) throw new Error('missing ' + needle);
// mirror write must precede the async IndexedDB open in storageSet
const setBody = src.slice(src.indexOf('async function storageSet'));
if (setBody.indexOf('writeMirrorSync()') > setBody.indexOf('await idb()'))
  throw new Error('mirror not written before async IDB');
console.log('persistence-mirror-regression OK');
