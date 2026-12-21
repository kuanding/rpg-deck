// Regression v3.24: Nautilus Today (blocks+spiral+notes), todo mapping
// to Game/Purpose with picker (Add new on top, search existing), mapping
// rules auto-map, mapped flexible todos ranked/scheduled above unmapped,
// fixed events keep time, unmapped filter, carry-over lineage, mapped
// todo journal add/start/complete deduped, Nautilus backup import shape.
import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
if (!html.includes('id="nautilus-today"')) throw new Error('nautilus host missing');
if (!(html.indexOf('id="nautilus-today"') < html.indexOf('id="today-stage"')))
  throw new Error('Nautilus must come before card session');
if (!css.includes('.nau-spiral') || !css.includes('.nau-chip'))
  throw new Error('nautilus css missing');
const addNewAt = html.indexOf('id="btn-picker-add-new"');
const searchAt = html.indexOf('id="picker-search"');
if (!(addNewAt > 0 && searchAt > addNewAt)) throw new Error('Add new must be above search');
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.scrollTop=0;this.scrollLeft=0;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} querySelector(){return null} querySelectorAll(){return[]}
 focus(){} scrollIntoView(){} showModal(){this.open=true} close(){this.open=false} contains(){return false}}
const els = new Map();
const ctx = { console, process, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new El(),
  activeElement:null,scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),scrollX:0,scrollY:0,scrollTo(){}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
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
if(state.schemaVersion!==16)throw new Error('schema not 16');
const today=todayKey();
const yday=nauShiftDate(today,-1);
// Yesterday: mapped unfinished + unmapped + done + event.
state.nautilus.journals[yday]={title:'',notes:'',rolledOverFrom:null,blocks:[
 normalizeNauBlock({id:'b-old',text:'Write post 45m',lineageId:'lin-1'}),
 normalizeNauBlock({id:'b-un',text:'Buy milk 15m',lineageId:'lin-2'}),
 normalizeNauBlock({id:'b-done',text:'DONE Old task 10m d9:00',lineageId:'lin-3'}),
 normalizeNauBlock({id:'b-ev',text:'09:00-10:00 Standup',lineageId:'lin-4'})]};
state.nautilus.selectedDate=today;
// Map yesterday's block -> rule + journal added; carry to today.
const oldBlk=state.nautilus.journals[yday].blocks[0];
if(!nauMapBlock(oldBlk,cardById('g1')))throw new Error('map failed');
let g1=cardById('g1');
let todoEntries=g1.journal.filter(e=>e.kind==='todo');
if(todoEntries.length!==1||todoEntries[0].todoEvent!=='added')
  throw new Error('added journal entry missing');
if(!journalEntryText(todoEntries[0]).includes('Write post'))
  throw new Error('journal text missing task');
const journal=ensureNauJournal(today);
const carried=journal.blocks.find(b=>b.lineageId==='lin-1');
if(!carried)throw new Error('carry-over lineage lost');
if(carried.rpg?.cardId!=='g1')throw new Error('carry-over mapping lost');
if(journal.blocks.some(b=>b.lineageId==='lin-3'))throw new Error('done carried');
if(journal.blocks.some(b=>b.lineageId==='lin-4'))throw new Error('event carried');
// Re-ensure must not duplicate carry or journal.
ensureNauJournal(today);
if(journal.blocks.filter(b=>b.lineageId==='lin-1').length!==1)
  throw new Error('carry duplicated');
nauTodoJournal(carried,'added');
if(cardById('g1').journal.filter(e=>e.kind==='todo'&&e.todoEvent==='added').length!==1)
  throw new Error('added journal duplicated after carry');
// Auto-map rule: same signature new block maps itself.
const fresh=normalizeNauBlock({id:'b-new',text:'Write post 45m'});
if(!nauApplyRule(fresh)||fresh.rpg.cardId!=='g1'||!fresh.rpg.auto)
  throw new Error('mapping rule auto-map failed');
// Started + completed journal, deduped.
nauTodoJournal(carried,'started');nauTodoJournal(carried,'started');
nauTodoJournal(carried,'completed');nauTodoJournal(carried,'completed');
const evs=cardById('g1').journal.filter(e=>e.kind==='todo').map(e=>e.todoEvent);
for(const ev of ['added','started','completed'])
  if(evs.filter(x=>x===ev).length!==1)throw new Error('journal dedupe '+ev+' '+evs);
// Copy markdown includes todo journal.
const md=cardMarkdown(cardById('g1'));
if(!md.includes('Write post'))throw new Error('copy markdown missing todo journal');
// Scheduling: mapped flexible before unmapped, event fixed.
journal.blocks=[
 normalizeNauBlock({id:'u1',text:'Unmapped chore 30m',lineageId:'u1'}),
 normalizeNauBlock({id:'m1',text:'Mapped work 30m',lineageId:'m1',rpg:{cardId:'g1',kind:'game'}}),
 normalizeNauBlock({id:'e1',text:'10:00-11:00 Meeting',lineageId:'e1'}),
 normalizeNauBlock({id:'u2',text:'Another chore 30m',lineageId:'u2'})];
const sched=nauSchedule(journal.blocks,state.nautilus.settings,480);
const order=sched.scheduled.filter(s=>s.block).map(s=>s.id);
if(order[0]!=='m1')throw new Error('mapped not scheduled first: '+order);
const meeting=sched.scheduled.find(s=>s.id==='e1');
if(meeting.start!==600||meeting.end!==660)throw new Error('event time moved');
const rows=nauSortedBlocks(journal,sched);
if(rows[0].block.id!=='m1')throw new Error('mapped not ranked top in list');
if(rows[rows.length-1].block.id!=='e1')throw new Error('event not after todos in list');
// Picker: todo-map shows Games then Purposes, search filters.
openPicker('todo-map','u1');
let list=document.getElementById('picker-list').innerHTML;
if(!list.includes('Blogging')||!list.includes('Make something'))
  throw new Error('picker missing game/purpose options');
if(list.indexOf('Blogging')>list.indexOf('Make something'))
  throw new Error('games should list before purposes');
document.getElementById('picker-search').value='music';renderPickerList();
list=document.getElementById('picker-list').innerHTML;
if(list.includes('Blogging')||!list.includes('Music'))throw new Error('picker search failed');
document.getElementById('picker-search').value='';
await pickerChoose('g2');
const u1=journal.blocks.find(b=>b.id==='u1');
if(u1.rpg?.cardId!=='g2')throw new Error('picker choose did not map');
if(!cardById('g2').journal.some(e=>e.kind==='todo'&&e.todoEvent==='added'))
  throw new Error('picker map journal missing');
// Unmap removes rule.
nauUnmapBlock(u1);
if(u1.rpg)throw new Error('unmap failed');
// Render: spiral, chips, filters, evening strip.
state.nautilus.filter='unmapped';
renderNautilus();
let host=document.getElementById('nautilus-today').innerHTML;
if(!host.includes('nau-spiral'))throw new Error('spiral not rendered');
if(!host.includes('data-nau-filter="unmapped"'))throw new Error('unmapped filter missing');
if(host.includes('value="Mapped work 30m"'))throw new Error('unmapped filter shows mapped block');
state.nautilus.filter='all';renderNautilus();
host=document.getElementById('nautilus-today').innerHTML;
if(!host.includes('Game · Blogging'))throw new Error('mapping chip missing');
if(!host.includes('nau-evening'))throw new Error('evening strip missing');
if(!host.includes('Creator'))throw new Error('role legend missing');
// Nautilus backup normalize/import shape.
const inc=normalizeNautilus({selectedDate:today,settings:{workdayStart:540},
 journals:{[today]:{blocks:[{id:'x1',text:'Imported 20m'}],notes:'hi'}}});
if(inc.journals[today].blocks[0].lineageId!=='x1')throw new Error('import lineage');
if(inc.settings.workdayStart!==540)throw new Error('import settings');
// Export payload carries nautilus (source check via normalize round-trip).
const round=normalizeState(JSON.parse(JSON.stringify(state)));
if(!round.nautilus.journals[today])throw new Error('nautilus lost in round-trip');
const g1r=round.cards.find(c=>c.id==='g1');
if(!g1r.journal.some(e=>e.kind==='todo'&&e.todoEvent==='completed'))
  throw new Error('todo journal lost in round-trip');
console.log('nautilus-today regression ok');
})().catch(e=>{console.error(e);process.exit(1)});
`;
vm.runInContext(source + driver, ctx);
