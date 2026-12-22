// Regression v3.25/v3.26: Today embeds Mick's ORIGINAL Nautilus (nautilus/,
// copied from github.com/kuanding/Nautilus html/) in a same-origin
// iframe; the only addition is a per-todo link chip to a Role/Purpose/
// Game card. Covers: iframe/CSP/frame CSS, Nautilus theme variables in
// RPG CSS, child normalize/carry/schedule ranking (linked first, urgent
// within group, fixed events keep time, overflow linked first),
// mapping rules incl. Role, picker (Add new on top, search below,
// Games/Purposes/Roles grouped, unlink), postMessage bridge (cards
// index, map/unmap, state mirror, seed vs standalone-wins), journal
// add/start/complete dedupe + uncomplete/re-complete, evening strip,
// locale parity (RPG + Nautilus translations), SW precache.
import fs from 'node:fs'; import vm from 'node:vm';
import { createRequire } from 'node:module';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const sw = fs.readFileSync(root + 'sw.js', 'utf8');
if (!html.includes('id="nautilus-frame"')) throw new Error('nautilus iframe missing');
if (!html.includes("frame-src 'self'")) throw new Error('CSP frame-src missing');
if (html.includes('id="today-card-session"'))
  throw new Error('card session must be removed from Today');
if (!(html.indexOf('id="nautilus-frame"') < html.indexOf('id="nautilus-evening"')))
  throw new Error('Nautilus must come before evening strip');
if (!html.includes('id="nautilus-evening"')) throw new Error('evening strip host missing');
if (!html.includes('id="btn-picker-unmap"')) throw new Error('picker unlink missing');
const addNewAt = html.indexOf('id="btn-picker-add-new"');
const searchAt = html.indexOf('id="picker-search"');
if (!(addNewAt > 0 && searchAt > addNewAt)) throw new Error('Add new must be above search');
if (!css.includes('#nautilus-frame') || !css.includes('min-height:640px') ||
    !css.includes('calc(100dvh'))
  throw new Error('frame height css missing');
if (!css.includes('--accent:#0d6f69') || !css.includes('--bg:#111816') ||
    !css.includes('--font-serif'))
  throw new Error('Nautilus theme variables missing in RPG css');
if (css.includes('.nau-spiral') || css.includes('.nau-blocks'))
  throw new Error('clean-room planner css should be gone');
if (!sw.includes('rpg-deck-v3-50-0')) throw new Error('sw cache not bumped');
for (const f of ['nautilus/index.html', 'nautilus/app.js',
                 'nautilus/styles.css', 'nautilus/translations.js'])
  if (!sw.includes(f)) throw new Error('sw precache missing ' + f);
if (source.includes('function renderNautilus()') ||
    source.includes('nauSpiralSvg'))
  throw new Error('clean-room planner UI should be removed');

// --- copied Nautilus child ---
const childHtml = fs.readFileSync(root + 'nautilus/index.html', 'utf8');
const childJs = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
const childCss = fs.readFileSync(root + 'nautilus/styles.css', 'utf8');
if (childHtml.includes('rel="canonical"') || childHtml.includes('property="og:'))
  throw new Error('canonical/og must be removed from embedded Nautilus');
if (!childHtml.includes('Tom Barys') || !childHtml.includes('Mick Huang'))
  throw new Error('Nautilus credit must be kept');
for (const needle of ['rpg-nautilus-open-picker', 'rpg-nautilus-cards',
                      'rpg-nautilus-map', 'rpg-nautilus-unmap',
                      'rpg-nautilus-state', 'rpg-nautilus-todo-event',
                      'mappingRules', 'lineageId', 'todoJournal',
                      'rpg-link-chip', 'nautilus-static-v1'])
  if (!childJs.includes(needle)) throw new Error('child bridge missing ' + needle);
if (!childCss.includes('.rpg-link-chip')) throw new Error('chip css missing');
const require = createRequire(import.meta.url);
const nau = require(root + 'nautilus/app.js');
const i18n = require(root + 'nautilus/translations.js');
const enKeys = Object.keys(i18n.dictionaries.en).sort();
for (const code of i18n.supported) {
  const keys = Object.keys(i18n.dictionaries[code]).sort();
  if (JSON.stringify(keys) !== JSON.stringify(enKeys))
    throw new Error('nautilus translation parity ' + code);
  if (!i18n.dictionaries[code].rpgLink) throw new Error('rpgLink missing ' + code);
}
const childState = nau.normalizeState({
  selectedDate: '2026-12-20',
  settings: { theme: 'dark', language: 'ja', showDone: false },
  mappingRules: { 'write post|45|false': { cardId: 'g1', kind: 'game' },
                  'bad|1|true': { cardId: 'r1', kind: 'role' } },
  journals: { '2026-12-20': { title: 'x', blocks: [
    { id: 'b1', text: 'Write post 45m', lineageId: 'lin1',
      rpg: { cardId: 'g1', kind: 'game', auto: true },
      todoJournal: { added: true } }] } },
});
if (childState.mappingRules['bad|1|true'].kind !== 'role')
  throw new Error('child role mapping rule lost');
if (childState.selectedDate !== '2026-12-20' ||
    childState.settings.theme !== 'dark' ||
    childState.settings.language !== 'ja' ||
    childState.settings.showDone !== false)
  throw new Error('child settings/selectedDate lost in normalize');
const childBlock = childState.journals['2026-12-20'].blocks[0];
if (childBlock.lineageId !== 'lin1' || childBlock.rpg.cardId !== 'g1' ||
    !childBlock.rpg.auto || !childBlock.todoJournal.added)
  throw new Error('child block lineage/rpg/flags lost');
const carried = nau.carryOverBlocks([
  { id: 'b1', text: 'TODO Write 45m d50%', indent: 0, lineageId: 'lin1',
    rpg: { cardId: 'g1', kind: 'game', auto: true },
    todoJournal: { added: true, started: true } }]);
if (carried[0].lineageId !== 'lin1' || carried[0].rpg.cardId !== 'g1' ||
    !carried[0].todoJournal.started || carried[0].id === 'b1')
  throw new Error('child carry lost lineage/rpg/flags');
const ruleBlock = { id: 'x', text: 'Write post 45m' };
if (!nau.applyMappingRule(ruleBlock, nau.DEFAULT_SETTINGS,
      childState.mappingRules) || ruleBlock.rpg.cardId !== 'g1' ||
    !ruleBlock.rpg.auto)
  throw new Error('child auto-map rule failed');
const roleRuleBlock = { id: 'y', text: 'Bad 1m !!!' };
if (!nau.applyMappingRule(roleRuleBlock, nau.DEFAULT_SETTINGS,
      childState.mappingRules) || roleRuleBlock.rpg.kind !== 'role')
  throw new Error('child role auto-map rule failed');
// Schedule: linked flexible first (urgent within group), event fixed.
const sched = nau.populateSchedule([
  { id: 'u1', text: 'Unmapped chore 30m' },
  { id: 'm1', text: 'Mapped work 30m', rpg: { cardId: 'g1', kind: 'game' } },
  { id: 'e1', text: '10:00-11:00 Meeting' },
  { id: 'u2', text: 'Urgent chore 30m !!!' },
  { id: 'm2', text: 'Mapped urgent 30m !!!', rpg: { cardId: 'r1', kind: 'role' } },
], 480, { ...nau.DEFAULT_SETTINGS });
const order = sched.scheduled.filter((e) => e.todo).map((e) => e.id);
if (order[0] !== 'm2' || order[1] !== 'm1')
  throw new Error('linked todos not scheduled first: ' + order);
const meeting = sched.scheduled.find((e) => e.id === 'e1');
if (meeting.start !== 600 || meeting.end !== 660)
  throw new Error('fixed event time moved');
// Overflow: linked first too (plan from end of day -> everything overflows).
const over = nau.populateSchedule([
  { id: 'u1', text: 'Unmapped 30m' },
  { id: 'm1', text: 'Mapped 30m', rpg: { cardId: 'g1', kind: 'game' } },
  { id: 'u2', text: 'Urgent unmapped 30m !!!' },
], 1320, { ...nau.DEFAULT_SETTINGS });
if (over.overflow.map((e) => e.id).join(',') !== 'm1,u2,u1')
  throw new Error('overflow order wrong: ' + over.overflow.map((e) => e.id));

// --- parent RPG Deck ---
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.scrollTop=0;this.scrollLeft=0;this.src='';
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} querySelector(){return null} querySelectorAll(){return[]}
 focus(){} scrollIntoView(){} showModal(){this.open=true} close(){this.open=false} contains(){return false}}
const els = new Map();
const store = new Map();
const ctx = { console, process, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new El(),
  activeElement:null,scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),scrollX:0,scrollY:0,scrollTo(){},location:{origin:'http://x'},addEventListener(){}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
 location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis = ctx; vm.createContext(ctx);
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
for (const code of ['zh-TW','ja','ko','th']) {
  const d = JSON.parse(fs.readFileSync(root + 'locales/' + code + '.json', 'utf8'));
  if (Object.keys(d).length !== Object.keys(en).length)
    throw new Error('locale parity ' + code);
  for (const k of Object.keys(en)) if (!(k in d)) throw new Error('missing ' + k + ' in ' + code);
}
const driver = `
;(async()=>{
locale=${JSON.stringify(en)};localeCode='en';
const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
 texts:{en:{title,category,whyMatters:'',front:'',back:'',obstacle:'',ifThen:''}},
 links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]}});
state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
 mk('r1','Creator','Role'),mk('p1','Make something','Purpose',{roleIds:['r1']}),
 mk('g1','Blogging','Game',{purposeIds:['p1']}),mk('g2','Music','Game')]});
if(state.schemaVersion!==17)throw new Error('schema not 17');
const today=todayKey();
// Parent normalize keeps Role links/rules + Nautilus settings.
const norm=normalizeNautilus({selectedDate:today,
 settings:{theme:'dark',language:'ko',showDone:false,workdayStart:540},
 mappingRules:{'write|45|false':{cardId:'r1',kind:'role'}},
 journals:{[today]:{title:'Plan',titleCustomized:true,notes:'hi',blocks:[
   {id:'b1',text:'Write 45m',lineageId:'lin1',rpg:{cardId:'r1',kind:'role'},
    todoJournal:{added:true}}]}}});
if(norm.mappingRules['write|45|false'].kind!=='role')throw new Error('role rule lost');
if(norm.settings.theme!=='dark'||norm.settings.language!=='ko'||
   norm.settings.showDone!==false||norm.settings.workdayStart!==540)
  throw new Error('nautilus settings lost in parent normalize');
if(norm.journals[today].blocks[0].rpg.kind!=='role')throw new Error('role link lost');
state.nautilus=norm;
// Cards index includes Role/Purpose/Game with kind/title/archived.
const index=nauCardsIndex();
if(index.length!==4||!index.some(c=>c.id==='r1'&&c.kind==='role'&&c.title==='Creator'))
  throw new Error('cards index wrong: '+JSON.stringify(index));
// Bridge capture via fake iframe contentWindow.
const sent=[];
const frame=document.getElementById('nautilus-frame');
frame.contentWindow={postMessage:(m)=>sent.push(m)};
sendCardsToNautilus(true);
if(!sent.some(m=>m.type==='rpg-nautilus-cards'&&m.cards.length===4))
  throw new Error('cards index not posted');
// Picker: grouped Games, Purposes, Roles; unlink visible when mapped.
openPicker('todo-map','b1',{selectedDate:today,currentCardId:'r1'});
let list=document.getElementById('picker-list').innerHTML;
for(const title of ['Blogging','Make something','Creator'])
  if(!list.includes(title))throw new Error('picker missing '+title);
if(!(list.indexOf('Blogging')<list.indexOf('Make something')&&
     list.indexOf('Make something')<list.indexOf('Creator')))
  throw new Error('picker group order wrong');
if(!list.includes('picker-group'))throw new Error('picker groups missing');
if(document.getElementById('btn-picker-unmap').hidden)
  throw new Error('unlink should show when mapped');
document.getElementById('picker-search').value='music';renderPickerList();
list=document.getElementById('picker-list').innerHTML;
if(list.includes('Blogging')||!list.includes('Music'))throw new Error('picker search failed');
document.getElementById('picker-search').value='';renderPickerList();
await pickerChoose('r1');
const mapMsg=sent.find(m=>m.type==='rpg-nautilus-map');
if(!mapMsg||mapMsg.blockId!=='b1'||mapMsg.card.id!=='r1'||mapMsg.card.kind!=='role')
  throw new Error('map message wrong: '+JSON.stringify(mapMsg));
openPicker('todo-map','b1',{selectedDate:today,currentCardId:'r1'});
pickerUnmap();
if(!sent.some(m=>m.type==='rpg-nautilus-unmap'&&m.blockId==='b1'))
  throw new Error('unmap message missing');
// Journal events from Nautilus: added/started/completed on the Role,
// deduped, uncomplete clears flag, re-complete journals again.
const snap=(flags)=>({id:'b1',text:'Write 45m',indent:0,lineageId:'lin1',
  rpg:{cardId:'r1',kind:'role',auto:false},todoJournal:flags});
await handleNauTodoEvent({event:'added',selectedDate:today,block:snap({added:true})});
await handleNauTodoEvent({event:'added',selectedDate:today,block:snap({added:true})});
await handleNauTodoEvent({event:'started',selectedDate:today,block:snap({added:true,started:true})});
await handleNauTodoEvent({event:'completed',selectedDate:today,block:snap({added:true,started:true,completed:true})});
await handleNauTodoEvent({event:'completed',selectedDate:today,block:snap({added:true,started:true,completed:true})});
let evs=cardById('r1').journal.filter(e=>e.kind==='todo').map(e=>e.todoEvent);
for(const ev of ['added','started','completed'])
  if(evs.filter(x=>x===ev).length!==1)throw new Error('journal dedupe '+ev+' '+evs);
await handleNauTodoEvent({event:'uncompleted',selectedDate:today,
  block:snap({added:true,started:true,completed:false})});
if(state.nautilus.journals[today].blocks[0].todoJournal.completed)
  throw new Error('uncomplete did not clear mirror flag');
await handleNauTodoEvent({event:'completed',selectedDate:today,block:snap({added:true,started:true,completed:true})});
evs=cardById('r1').journal.filter(e=>e.kind==='todo').map(e=>e.todoEvent);
if(evs.filter(x=>x==='completed').length!==2)
  throw new Error('re-complete should journal again: '+evs);
if(!cardMarkdown(cardById('r1')).includes('Write'))
  throw new Error('copy markdown missing todo journal');
// State mirror message replaces state.nautilus (normalized).
onNautilusMessage({origin:'http://x',source:frame.contentWindow,data:{
  type:'rpg-nautilus-state',state:{selectedDate:today,
  settings:{theme:'light'},mappingRules:{},
  journals:{[today]:{title:'Plan',blocks:[
    {id:'b9',text:'Mirror task 20m',lineageId:'lin9',
     rpg:{cardId:'g1',kind:'game'}}],notes:''}}}}});
if(!state.nautilus.journals[today].blocks.some(b=>b.id==='b9'))
  throw new Error('state mirror not applied');
// Wrong origin ignored.
onNautilusMessage({origin:'http://evil',source:frame.contentWindow,data:{
  type:'rpg-nautilus-state',state:{journals:{}}}});
if(!state.nautilus.journals[today])throw new Error('foreign message applied');
// Seed: empty Nautilus store seeded from mirror; standalone data wins.
nauFrameSeeded=false;
seedNautilusStorage();
if(!localStorage.getItem('nautilus-static-v1'))
  throw new Error('empty store not seeded from mirror');
localStorage.setItem('nautilus-static-v1',JSON.stringify({selectedDate:today,
  journals:{[today]:{title:'Standalone',blocks:[
    {id:'s1',text:'Standalone task 10m',lineageId:'lins'}],notes:''}}}));
nauFrameSeeded=false;
seedNautilusStorage();
if(!state.nautilus.journals[today].blocks.some(b=>b.id==='s1'))
  throw new Error('standalone Nautilus data should win and mirror in');
// Evening strip: Role-linked todo surfaces its Games.
state.nautilus.journals[today].blocks=[
  normalizeNauBlock({id:'e1',text:'Write 45m',lineageId:'line',
    rpg:{cardId:'r1',kind:'role'}})];
state.nautilus.selectedDate=today;
renderNautilusEvening();
const evening=document.getElementById('nautilus-evening').innerHTML;
if(!evening.includes('nau-evening')||!evening.includes('Blogging'))
  throw new Error('evening strip missing role-linked game');
// Round-trip keeps nautilus + todo journal.
const round=normalizeState(JSON.parse(JSON.stringify(state)));
if(!round.nautilus.journals[today])throw new Error('nautilus lost in round-trip');
if(!round.cards.find(c=>c.id==='r1').journal
    .some(e=>e.kind==='todo'&&e.todoEvent==='completed'))
  throw new Error('todo journal lost in round-trip');
console.log('nautilus-today regression ok');
})().catch(e=>{console.error(e);process.exit(1)});
`;
vm.runInContext(source + driver, ctx);
