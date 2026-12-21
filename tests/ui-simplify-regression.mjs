// Regression v3.26: UI consolidation/simplification. Removed duplicate
// controls/help stay removed; preserved functions/data/schema/locales/
// PWA stay; card session locked to Games + needs-attention (stored
// settings preserved harmlessly); embedded Nautilus hides duplicate
// chrome only when framed. Run: node tests/ui-simplify-regression.mjs
import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
const nauJs = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const nauCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
const nauHtml = fs.readFileSync(root + 'nautilus/index.html', 'utf8');
const fail = (m) => { throw new Error(m); };

// Removed IDs / blocks absent from the shell.
for (const gone of [
  'app.tagline', 'app-footer', 'today-head', 'id="today-date"',
  'id="today-progress"', 'id="session-order"', 'id="session-scope"',
  'id="btn-end-session"', 'id="progress-track"', 'id="progress-bar"',
  'id="btn-flip"', 'id="btn-edit-card"', 'id="btn-skip"', 'today-keys',
  'id="today-summary-stats"', 'id="today-summary-distribution"',
  'id="btn-new-session"', 'id="btn-review-summary"',
  'id="btn-restart-today"', 'id="roles-sort"', 'roles-sort-wrap',
  'id="btn-role-prev"', 'id="btn-role-next"', 'id="btn-purpose-prev"',
  'id="btn-purpose-next"', 'id="btn-game-prev"', 'id="btn-game-next"',
  'roles-hint', 'id="purpose-summary"', 'id="game-summary"',
  'settings.autoAdvanceBody', 'print.body', 'settings.archivedBody',
  'settings.dataBody', 'guide.helpBody', 'settings.privacy',
]) if (html.includes(gone)) fail('removed UI still in html: ' + gone);
// Removed render/wiring hooks absent from app.js (locale keys may stay).
for (const gone of [
  "$('today-date')", "$('today-progress')", "$('session-order')",
  "$('session-scope')", "$('btn-flip')", "$('btn-skip')",
  "$('btn-edit-card')", "$('roles-sort')", "$('purpose-summary')",
  "$('game-summary')", 'today.derivedHelp', 'today.selfHelp',
  'self-scale', 'class="breadcrumb"', 'roles.openToday',
  'hierarchy-why', 'hierarchy-front', "target: '#btn-flip'",
  "target: '.session-controls'",
]) if (source.includes(gone)) fail('removed hook still in app.js: ' + gone);

// Preserved controls present.
for (const need of [
  'id="nautilus-frame"', 'id="nautilus-evening"',
  'id="today-card-session"', 'id="flip-card"', 'id="btn-prev"',
  'id="btn-next"', 'id="today-self"', 'id="today-journal-details"',
  'id="btn-review-cooling"', 'id="btn-continue-session"',
  'id="btn-end-session-summary"', 'id="today-summary-body"',
  'id="today-summary-average"', 'id="roles-summary"',
  'id="btn-add-role"', 'id="btn-add-purpose"', 'id="btn-add-game"',
  'id="role-chips"', 'id="purpose-list"', 'id="game-list"',
  'id="setting-theme"', 'id="setting-language"',
  'id="setting-auto-advance"', 'id="settings-print"',
  'id="print-layout"', 'id="btn-print"', 'id="settings-archived"',
  'id="archived-cards"', 'id="btn-export"', 'id="import-file"',
  'id="import-mode"', 'id="btn-reset-template"', 'id="btn-clear"',
  'id="btn-replay-guide"', 'app.version', 'Version 3.28.0',
  'id="btn-picker-add-new"', 'id="picker-search"',
]) if (!html.includes(need)) fail('preserved control missing: ' + need);
// Summary actions: exactly Review cooling / Resume / End, in that order.
const sumAt = html.indexOf('id="today-summary"');
const sum = html.slice(sumAt, html.indexOf('</details>', sumAt));
const order = ['btn-review-cooling', 'btn-continue-session',
  'btn-end-session-summary'].map((id) => sum.indexOf(id));
if (!(order[0] > 0 && order[0] < order[1] && order[1] < order[2]))
  fail('summary action order');
// Card session collapsed below Nautilus/evening strip.
if (/<details id="today-card-session"[^>]*\bopen\b/.test(html))
  fail('card session must start collapsed');
if (!(html.indexOf('id="nautilus-frame"') <
      html.indexOf('id="nautilus-evening"') &&
      html.indexOf('id="nautilus-evening"') <
      html.indexOf('id="today-card-session"')))
  fail('Nautilus/evening/card-session order');
// Settings: theme+language+auto-advance in one panel; Print/Archived/
// Data/Help are collapsed <details> sections.
const setAt = html.indexOf('id="view-settings"');
const settings = html.slice(setAt, html.indexOf('</main>', setAt));
const firstPanelEnd = settings.indexOf('</div>');
for (const id of ['setting-theme', 'setting-language', 'setting-auto-advance'])
  if (!(settings.indexOf(id) > 0 && settings.indexOf(id) < firstPanelEnd))
    fail(id + ' not in first settings panel');
for (const id of ['settings-print', 'settings-archived',
                  'settings-data', 'settings-help']) {
  const m = settings.match(new RegExp(`<details[^>]*id="${id}"[^>]*>`));
  if (!m) fail(id + ' is not a details section');
  if (/\bopen\b/.test(m[0])) fail(id + ' must start collapsed');
}
if (!css.includes('details.settings-section>summary') ||
    !css.includes('#today-card-session>summary'))
  fail('unified details summary css missing');
// Picker: Add new on top, search below, search label sr-only.
if (!(html.indexOf('id="btn-picker-add-new"') <
      html.indexOf('id="picker-search"'))) fail('picker order');
if (!html.includes('<span class="sr-only" data-i18n="picker.search">'))
  fail('picker search label not sr-only');
// Guide flip step points at the flip card.
if (!source.includes("{ target: '#flip-card', title: 'guide.flip.title'"))
  fail('guide flip target');
// Version / SW cache.
if (!source.includes("const APP_VERSION = '3.28.0'")) fail('APP_VERSION');
if (!sw.includes("const CACHE = 'rpg-deck-v3-28-0'")) fail('SW cache');
// Locale parity + version, keys preserved (removed UI keys may remain).
let firstKeys = null;
for (const code of ['en', 'zh-TW', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  const keys = Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys = keys;
  else if (keys !== firstKeys) fail(code + ' locale parity');
  if (!d['app.version'].includes('3.28.0')) fail(code + ' version');
}
// Embedded Nautilus hooks: JS adds html.embedded only when framed;
// CSS hides duplicates, keeps Today/gear/syntax/legend/notes/copy.
if (!nauJs.includes('document.documentElement.classList.add("embedded")') ||
    !nauJs.includes('window.parent !== window'))
  fail('nautilus embedded detection missing');
for (const sel of ['html.embedded .brand', 'html.embedded #import-button',
    'html.embedded #export-button', 'html.embedded .site-credit',
    'html.embedded .edition-nav', 'html.embedded .interaction-note',
    'html.embedded #work-notes-hint', 'html.embedded .copy-summary-hint'])
  if (!nauCss.includes(sel)) fail('embedded css missing ' + sel);
for (const id of ['today-button', 'settings-button', 'settings-drawer',
    'syntax-card', 'work-notes-input', 'copy-summary'])
  if (!nauHtml.includes(`id="${id}"`)) fail('nautilus preserved missing ' + id);
for (const sel of ['html.embedded #today-button',
    'html.embedded #settings-button', 'html.embedded .legend',
    'html.embedded .syntax-card'])
  if (new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\{[^}]*display:\\s*none')
      .test(nauCss))
    fail('embedded css hides a preserved Nautilus control: ' + sel);

// Runtime: locked queue/order despite stored settings; panels simplified.
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} getAttribute(k){return this[k]}
 querySelector(){return new El('summary')} querySelectorAll(){return[]} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40}}}
const elements=new Map(); const storage=new Map();
const context={console,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id)},
  querySelector(){return null},querySelectorAll(){return[]},addEventListener(){},
  createElement(){return new El()},activeElement:null,body:new El('body')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),
 navigator:{languages:['en'],language:'en',storage:{},clipboard:{writeText:async()=>{}}},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 location:{origin:'http://x'},crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
const driver=`
(async()=>{
  locale=${JSON.stringify(en)}; localeCode='en'; allLocales={en:locale};
  const mk=(id,cat,order,extra={})=>normalizeCard({id,category:cat,order,
    title:id,front:'front '+id,back:'back '+id,whyMatters:'why '+id,
    texts:{en:{title:id,category:cat,front:'front '+id,back:'back '+id,
      whyMatters:'why '+id,obstacle:'',ifThen:''}},
    links:{roleIds:[],purposeIds:[]},journal:[],...extra},order);
  // Stored non-default settings/session survive normalize (harmless),
  // but the live queue/order are locked to Games + attention.
  state=normalizeState({schemaVersion:16,onboarded:true,
    settings:{roleSort:'name',sessionOrder:'random',sessionScope:'all',gamesDefaultV34:true},
    cards:[mk('r','Role',0),mk('p','Purpose',1),mk('g-old','Game',2),mk('g-new','Game',3)],
    session:{id:'s',order:'random',scope:'all',queueIds:['r','p','g-old','g-new'],index:0,seenIds:[],ratedIds:[],skippedIds:[],journalEntryIds:[]},
    checkins:{}});
  if(state.settings.sessionScope!=='all'||state.settings.sessionOrder!=='random'||state.settings.roleSort!=='name')
    throw new Error('stored settings not preserved');
  if(sessionScopeMode()!=='game'||sessionOrderMode()!=='attention'||roleSortMode()!=='attention')
    throw new Error('modes not locked');
  cardById('g-old').updatedAt='2020-01-01T00:00:00.000Z';
  cardById('g-new').updatedAt='2020-06-01T00:00:00.000Z';
  const queue=sessionCards().map(c=>c.id);
  if(queue.join(',')!=='g-old,g-new') throw new Error('locked Games queue '+queue);
  if(state.session.scope!=='game'||state.session.order!=='attention')
    throw new Error('live session not locked');
  // Self panel: rating/journal/save/clear kept, help + scale gone.
  renderToday();
  const self=$('today-self').innerHTML;
  if(self.includes('self-scale')||self.includes(locale['today.selfHelp'])||
     self.includes(locale['today.selfLow'])) throw new Error('self help/scale remains');
  if(!self.includes('data-self-rating="9"')||!self.includes('id="self-journal-text"')||
     !self.includes('id="btn-save-self"')) throw new Error('self controls missing');
  // Derived panel: score/reflection kept, help gone.
  jumpToCardInSession(cardById('p'),false); renderToday();
  const derived=$('today-self').innerHTML;
  if(derived.includes(locale['today.derivedHelp'])) throw new Error('derived help remains');
  if(!derived.includes('derived-score')) throw new Error('derived score missing');
  // Detail: no derived help / Open in Today; archive+copy+journal kept.
  const detail=cardDetailHtml(cardById('p'),{hideClose:true});
  if(detail.includes('openToday')||detail.includes(locale['roles.openToday'])||
     detail.includes(locale['today.derivedHelp'])) throw new Error('detail duplicates remain');
  if(!detail.includes('data-type-act="archive"')||!detail.includes('data-copy-card')||
     !detail.includes('journal-form')) throw new Error('detail preserved controls missing');
  // Hierarchy row: title+meta+copy only.
  const row=hierarchyRow(cardById('p'),'select-purpose');
  if(row.includes('why p')||row.includes('front p')||row.includes('journal-latest'))
    throw new Error('hierarchy row previews remain');
  if(!row.includes('hierarchy-title')||!row.includes('hierarchy-meta')||
     !row.includes('data-copy-card')) throw new Error('hierarchy row simplified parts missing');
  // Journal: add label sr-only, search only when >3 entries.
  const g=cardById('g-old');
  let j=journalHtml(g);
  if(!j.includes('<span class="sr-only">'+locale['journal.addLabel']+'</span>'))
    throw new Error('journal add label not sr-only');
  if(j.includes('journal-search')) throw new Error('journal search shown at <=3');
  for(let i=0;i<4;i++) g.journal.push({id:'j'+i,createdAt:'2020-01-0'+(i+1)+'T00:00:00.000Z',
    updatedAt:'2020-01-0'+(i+1)+'T00:00:00.000Z',sourceLocale:'en',
    texts:{en:{text:'entry '+i,origin:'original'}},kind:'',dateKey:'',selfRating:null});
  j=journalHtml(g);
  if(!j.includes('journal-search')) throw new Error('journal search missing at >3');
  // Role summary element is warning-only (empty when within limit).
  renderRpg();
  if($('roles-summary').textContent!=='') throw new Error('role summary not warning-only');
  console.log('ui-simplify regression: PASS');
})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source + driver, context, { filename: 'app.js' });
