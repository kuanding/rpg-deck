/* New releases must be installed from the server, not from the browser's
   10-minute HTTP cache, and must never reload a page that is in use. */
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
const app = fs.readFileSync(root + 'js/app.js', 'utf8');
const handlers = {}, added = [], fetched = [];
const cache = { addAll: async (list) => added.push(...list), put: async () => {} };
const ctx = { URL, Promise, Request: class { constructor(url, init) { this.url = url; Object.assign(this, init); } },
  caches: { open: async () => cache, keys: async () => [], match: async () => undefined },
  fetch: async (url, init) => { fetched.push([url, init]); return { ok: false }; },
  self: { addEventListener: (k, f) => { handlers[k] = f; }, skipWaiting: async () => {},
    clients: { claim: async () => {} }, location: { origin: 'https://x.test' } } };
vm.createContext(ctx); vm.runInContext(sw, ctx);
let done; handlers.install({ waitUntil: (p) => { done = p; } }); await done;
assert.ok(added.length > 15 && added.every((r) => r.cache === 'reload'), 'install bypasses HTTP cache');
for (const r of added) if (r.url !== './') assert.ok(fs.existsSync(root + r.url), r.url);
handlers.fetch({ request: { method: 'GET', url: 'https://x.test/js/app.js' }, respondWith: (p) => { done = p; } });
await done; assert.equal(fetched[0][1].cache, 'no-cache', 'refresh revalidates');

const start = app.indexOf('function watchForUpdate()');
const code = app.slice(start, app.indexOf('async function init()'));
async function run({ controller, touch, focusPlanner }) {
  const doc = {}, on = {}; const log = [];
  const frame = {};
  const c = { log, setTimeout, clearTimeout, toastTimer: 0, t: (k) => k, $: () => frame,
    flushAllDetailDrafts: () => log.push('flush'), save: async () => log.push('save'),
    toast: (m, a) => log.push('toast:' + m + ':' + a.label), location: { reload: () => log.push('reload') },
    document: { hidden: false, activeElement: focusPlanner ? frame : null, querySelector: () => null,
      addEventListener: (k, f) => { doc[k] = f; } },
    navigator: { serviceWorker: { controller, addEventListener: (k, f) => { on[k] = f; },
      register: async () => ({ update: async () => log.push('check') }) } } };
  vm.createContext(c); vm.runInContext(code + ';watchForUpdate()', c);
  await new Promise((r) => setTimeout(r, 5));
  if (touch) doc.pointerdown();
  on.controllerchange(); await new Promise((r) => setTimeout(r, 5));
  doc.visibilitychange();
  return log.join();
}
assert.equal(await run({ controller: null }), 'check', 'first install does not reload');
assert.equal(await run({ controller: {} }), 'flush,save,reload,check');
assert.equal(await run({ controller: {}, touch: true }), 'toast:update.ready:update.reload,check');
assert.equal(await run({ controller: {}, focusPlanner: true }), 'toast:update.ready:update.reload,check');
console.log('update regression passed');
