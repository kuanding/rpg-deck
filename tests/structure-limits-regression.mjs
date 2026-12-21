// Regression v3.42: structure limits 9 Roles / 3 Purposes per Role /
// 3 Games per Purpose. At-cap is full (not over); imported over-limit
// data is preserved whole, flagged, growth blocked, shrink allowed.
import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
for (const need of ['const MAX_ROLES = 9', 'const MAX_PURPOSES_PER_ROLE = 3',
  'const MAX_GAMES_PER_PURPOSE = 3'])
  if (!source.includes(need)) throw new Error('missing ' + need);
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  const joined = [d['limits.overLimitImported'], d['tip.addRole'], d['tip.role'],
    d['tip.purpose'], d['guide.rpg.body'], d['tip.fieldLinks']].join(' ');
  if (!joined.includes('9') || !joined.includes('3'))
    throw new Error(code + ' limits text missing 9/3');
  if (/8 Roles|8 個|8つ|8개|8 บทบาท/.test(joined))
    throw new Error(code + ' stale 8-role text');
}
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;
  this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.open=false;
  this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),
    remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),
    toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c);},
    contains:c=>this.classList._s.has(c)};}
  addEventListener(){} setAttribute(k,v){this[k]=v;} querySelector(){return new El();}
  querySelectorAll(){return [];} focus(){} scrollIntoView(){}
  getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40};} }
const els = new Map(); const store = new Map();
const ctx = { console, process, setTimeout, clearTimeout, Intl, Date, Math, JSON,
  Map, Set, Promise,
  document: { getElementById:(id)=>{if(!els.has(id))els.set(id,new El(id));return els.get(id);},
    querySelector:()=>null, querySelectorAll:()=>[], addEventListener(){},
    createElement:()=>new El(), activeElement:null },
  window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),
    addEventListener(){}}, matchMedia:()=>({matches:false}),
  navigator:{languages:['en'],language:'en',storage:{}},
  localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),
    removeItem:k=>store.delete(k)}, location:{origin:'http://x'},
  crypto:{randomUUID:()=>'id-'+Math.random()}, CSS:{escape:s=>String(s)},
  Blob:class{}, URL };
ctx.globalThis = ctx; vm.createContext(ctx);
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
const driver = `
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en'; allLocales = { en: locale };
  const mk = (id, title, category, links = {}, archived = false) =>
    normalizeCard({ id, sourceLocale: 'en', archived,
      texts: { en: { title, category, whyMatters: 'w', front: 'f', back: 'b',
        obstacle: 'o', ifThen: 'i' } },
      links: { roleIds: links.roleIds || [], purposeIds: links.purposeIds || [] },
      journal: [] });
  const build = (roles, purposes, games) => {
    const cards = [];
    for (let i = 1; i <= roles; i++) cards.push(mk('r' + i, 'Role ' + i, 'Role'));
    for (let i = 1; i <= purposes; i++)
      cards.push(mk('p' + i, 'Purpose ' + i, 'Purpose', { roleIds: ['r1'] }));
    for (let i = 1; i <= games; i++)
      cards.push(mk('g' + i, 'Game ' + i, 'Game', { purposeIds: ['p1'] }));
    cards.push(mk('px', 'Spare Purpose', 'Purpose'));
    cards.push(mk('gx', 'Spare Game', 'Game'));
    cards.push(mk('parch', 'Archived Purpose', 'Purpose', { roleIds: ['r1'] }, true));
    cards.push(mk('garch', 'Archived Game', 'Game', { purposeIds: ['p1'] }, true));
    return normalizeState({ cards, onboarded: true,
      settings: { gamesDefaultV34: true } });
  };
  // Exactly at cap: 9 / 3 / 3 is full, not over. Archived do not count.
  state = build(9, 3, 3);
  if (roleCount() !== 9 || purposeCountForRole('r1') !== 3 ||
      gameCountForPurpose('p1') !== 3) throw new Error('at-cap counts');
  if (isOverLimit(cardById('r1')) || isOverLimit(cardById('p1')) ||
      hasOverLimit()) throw new Error('at-cap flagged over limit');
  pickerContext = { relation: 'purpose-role', parentId: 'px' };
  if (!pickerAddNewDisabled()) throw new Error('add Role allowed at 9');
  if (!pickerOptionDisabled(cardById('r1'))) throw new Error('full Role selectable');
  pickerContext = { relation: 'role-purpose', parentId: 'r1' };
  if (!pickerAddNewDisabled() || !pickerOptionDisabled(cardById('px')))
    throw new Error('full Role purpose picker not disabled');
  pickerContext = { relation: 'purpose-game', parentId: 'p1' };
  if (!pickerAddNewDisabled() || !pickerOptionDisabled(cardById('gx')))
    throw new Error('full Purpose game picker not disabled');
  if (await setLink(cardById('px'), 'roleIds', 'r1', true))
    throw new Error('growth past 3 Purposes allowed');
  if (await setLink(cardById('gx'), 'purposeIds', 'p1', true))
    throw new Error('growth past 3 Games allowed');
  // Over limit import: 10 / 4 / 4 preserved whole and flagged.
  state = build(10, 4, 4);
  if (roleCount() !== 10 || purposeCountForRole('r1') !== 4 ||
      gameCountForPurpose('p1') !== 4) throw new Error('over-limit trimmed');
  const o = overLimitSummary();
  if (o.rolesOver !== 1 || o.purposesOver < 1 || o.gamesOver < 1)
    throw new Error('over-limit summary ' + JSON.stringify(o));
  if (!isOverLimit(cardById('r1')) || !isOverLimit(cardById('p1')))
    throw new Error('over-limit cards not flagged');
  if (await setLink(cardById('px'), 'roleIds', 'r1', true))
    throw new Error('over-limit growth allowed');
  // Shrink stays allowed.
  if (!await setLink(cardById('p4'), 'roleIds', 'r1', false))
    throw new Error('unlink over-limit Purpose blocked');
  if (!await setLink(cardById('g4'), 'purposeIds', 'p1', false))
    throw new Error('unlink over-limit Game blocked');
  if (purposeCountForRole('r1') !== 3 || gameCountForPurpose('p1') !== 3)
    throw new Error('shrink counts');
  console.log('structure-limits regression: PASS');
})().catch((e) => { console.error(e); process.exit(1); });`;
vm.runInContext(source + driver, ctx, { filename: 'app.js' });
