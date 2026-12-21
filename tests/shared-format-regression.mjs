// Regression v3.28: one shared rpg-nautilus backup file for both apps.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const root = new URL('..', import.meta.url).pathname;
const fail = (m) => { console.error(m); process.exit(1); };
const require = createRequire(import.meta.url);
const nau = require(root + 'nautilus/app.js');
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const nauSource = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
if (!source.includes("const APP_VERSION = '3.30.0'")) fail('APP_VERSION');
if (!source.includes('schemaVersion: 17')) fail('schema 17');
for (const needle of ["SHARED_FORMAT = 'rpg-nautilus'",
  'function parseSharedBackup', 'function buildSharedBackup',
  'rpg-nautilus-backup-', 'rpg-nautilus-shared-rpg'])
  if (!source.includes(needle)) fail('rpg missing ' + needle);
for (const needle of ['SHARED_FORMAT = "rpg-nautilus"',
  'function parseSharedBackup', 'function buildSharedBackup',
  'rpg-nautilus-backup-', 'stashRpg(shared.rpg)'])
  if (!nauSource.includes(needle)) fail('nautilus missing ' + needle);
if (!fs.existsSync(root + 'DATA_FORMAT.md')) fail('DATA_FORMAT.md missing');

// Extract RPG parseSharedBackup and run it.
const start = source.indexOf("const SHARED_FORMAT = 'rpg-nautilus';");
const end = source.indexOf('function stashSharedRpg()');
if (start < 0 || end < 0) fail('rpg shared block not found');
const rpgParse = new Function(
  source.slice(start, end) + '; return parseSharedBackup;')();

const rpgSection = { cards: [{ id: 'g1' }], checkins: {}, settings: {},
  session: null, onboarded: true };
const nauState = { version: 1, selectedDate: '2026-12-21', settings: {},
  journals: { '2026-12-21': { title: '', blocks: [
    { id: 'b1', text: 'Write 45m', lineageId: 'l1',
      rpg: { cardId: 'g1', kind: 'game' } }], notes: '' } },
  mappingRules: { 'write|45|false': { cardId: 'g1', kind: 'game' } } };

// Nautilus export -> RPG import shape.
const fromNau = nau.buildSharedBackup(nauState, rpgSection);
if (fromNau.format !== 'rpg-nautilus' || fromNau.formatVersion !== 1)
  fail('nautilus envelope');
const parsedByRpg = rpgParse(fromNau);
if (!parsedByRpg || parsedByRpg.source !== 'shared' ||
    parsedByRpg.rpg.cards[0].id !== 'g1' ||
    parsedByRpg.nautilus.journals['2026-12-21'].blocks[0].rpg.cardId !== 'g1' ||
    parsedByRpg.nautilus.mappingRules['write|45|false'].cardId !== 'g1')
  fail('rpg cannot read nautilus export');

// RPG export shape -> Nautilus import.
const fromRpg = { format: 'rpg-nautilus', formatVersion: 1,
  app: 'rpg-deck', schemaVersion: 17, rpg: rpgSection, nautilus: nauState };
const parsedByNau = nau.parseSharedBackup(fromRpg);
if (!parsedByNau || parsedByNau.rpg.cards[0].id !== 'g1' ||
    !parsedByNau.nautilus.journals['2026-12-21'])
  fail('nautilus cannot read rpg export');

// Legacy files still parse in both.
for (const [name, parse] of [['rpg', rpgParse], ['nau', nau.parseSharedBackup]]) {
  const legacyRpg = parse({ app: 'rpg-deck', schemaVersion: 16,
    cards: [{ id: 'g1' }], nautilus: nauState });
  if (!legacyRpg?.rpg?.cards?.length || !legacyRpg.nautilus?.journals)
    fail(name + ' legacy rpg');
  const legacyNau = parse({ app: 'Nautilus Static', ...nauState });
  if (!legacyNau?.nautilus?.journals || legacyNau.rpg)
    fail(name + ' legacy nautilus');
  // Validation: future version / wrong format / bad section types.
  if (parse({ format: 'rpg-nautilus', formatVersion: 99,
      rpg: rpgSection, nautilus: nauState })) fail(name + ' future version');
  if (parse({ format: 'other', formatVersion: 1, rpg: rpgSection }))
    fail(name + ' wrong format');
  if (parse({ format: 'rpg-nautilus', formatVersion: 1,
      rpg: { cards: 'nope' } })) fail(name + ' bad cards');
  if (parse({ format: 'rpg-nautilus', formatVersion: 1,
      nautilus: { journals: [] } })) fail(name + ' bad journals');
  if (parse(null) || parse({}) || parse('x')) fail(name + ' empty');
}
console.log('shared-format ok');
