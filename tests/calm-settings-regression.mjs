// v3.52: Settings has four groups in a fixed order; rare and risky
// actions live in Advanced, and links into it open the outer group too.
import fs from 'node:fs'; import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const html = fs.readFileSync(root + 'index.html', 'utf8');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const settings = html.slice(html.indexOf('id="view-settings"'), html.indexOf('</main>'));
const at = ['settings.look', 'id="settings-data"', 'id="settings-help"', 'id="settings-advanced"', 'id="settings-about"']
  .map((x) => settings.indexOf(x));
assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])), 'group order');
const inside = (from, to, ids) => ids.forEach((id) =>
  assert.ok(settings.slice(from, to).includes(`id="${id}"`), id));
inside(at[1], at[2], ['btn-export', 'import-file', 'import-mode', 'storage-info']);
inside(at[2], at[3], ['btn-find-role-help', 'btn-replay-guide', 'btn-hotkeys']);
inside(at[3], at[4], ['settings-archived', 'settings-print', 'btn-print', 'btn-reset-template', 'btn-clear']);
assert.equal(source.split("$('settings-advanced').open = true").length - 1, 2, 'print and archived links open Advanced');
console.log('calm settings regression passed');
