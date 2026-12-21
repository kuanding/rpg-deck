// Regression v3.29: add today's Nautilus todo from Role/Purpose/Game
// card detail — auto-linked, mapping rule, journal "added", duplicate
// guard, feedback + Go to Today, child add-block handler, locales.
import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const child = fs.readFileSync(root + 'nautilus/app.js', 'utf8');
if (!child.includes('rpg-nautilus-add-block')) throw new Error('child handler');
if (!source.includes("postToNautilus({ type: 'rpg-nautilus-add-block'"))
  throw new Error('parent post');
if (!source.includes("run: () => showView('today')")) throw new Error('go today');
let firstKeys = null;
for (const code of ['en', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  const keys = Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys = keys;
  else if (keys !== firstKeys) throw new Error(code + ' parity');
  for (const k of ['cardTodo.label', 'cardTodo.placeholder',
    'cardTodo.button', 'cardTodo.added', 'cardTodo.exists',
    'cardTodo.goToday'])
    if (!d[k]) throw new Error(code + ' missing ' + k);
  if (!d['cardTodo.added'].includes('{title}')) throw new Error(code + ' title var');
  if ((d['tip.cardTodo'] || '').split('\n').length !== 3)
    throw new Error(code + ' tip format');
}
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} getAttribute(k){return this[k]}
 querySelector(){return new El('summary')} querySelectorAll(){return[]} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40}}}
const elements=new Map(); const storage=new Map();
const context={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id)},
  querySelector(){return null},querySelectorAll(){return[]},addEventListener(){},
  createElement(){return new El()},activeElement:null,body:new El('body'),
  scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),
  innerWidth:1200,scrollX:0,scrollY:0,scrollTo(){},addEventListener(){}},
 matchMedia:()=>({matches:false}),
 navigator:{languages:['en'],language:'en',storage:{},clipboard:{writeText:async()=>{}}},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 location:{origin:'http://x'},crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
const driver=`
(async()=>{
  locale=${JSON.stringify(en)}; localeCode='en'; allLocales={en:locale};
  const mk=(id,cat,order,links={})=>normalizeCard({id,category:cat,order,
    texts:{en:{title:id+' title',category:cat,front:'',back:'',whyMatters:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},journal:[]},order);
  state=normalizeState({onboarded:true,cards:[
    mk('r','Role',0),mk('p','Purpose',1,{roleIds:['r']}),
    mk('g','Game',2,{purposeIds:['p']})],checkins:{}});
  // Form in every card detail kind; archived cards get none.
  for(const id of ['r','p','g']){
    const detail=cardDetailHtml(cardById(id),{hideClose:true});
    if(!detail.includes('data-card-todo-form="'+id+'"')||
       !detail.includes('data-tip="tip.cardTodo"')||
       !detail.includes('data-card-todo-input'))
      throw new Error('form missing '+id);
  }
  cardById('g').archived=true;
  if(cardTodoFormHtml(cardById('g'))!=='') throw new Error('archived form');
  if(addTodoFromCard(cardById('g'),'nope')) throw new Error('archived add');
  cardById('g').archived=false;
  // Add from Game: today journal, plain text (no TODO prefix), link,
  // rule, journal entry.
  const res=addTodoFromCard(cardById('g'),'Draft the outline 30m');
  if(!res||res.existed) throw new Error('add failed');
  if(res.dateKey!==todayKey()||nau().selectedDate!==todayKey())
    throw new Error('not today');
  const journal=nau().journals[todayKey()];
  if(!journal.blocks.some(b=>b.id===res.block.id)) throw new Error('block not in today');
  if(res.block.text!=='Draft the outline 30m') throw new Error('text '+res.block.text);
  if(res.block.rpg?.cardId!=='g'||res.block.rpg.kind!=='game') throw new Error('link');
  const sig=nauSignature(parseNauBlock(res.block));
  if(nau().mappingRules[sig]?.cardId!=='g') throw new Error('mapping rule');
  const entries=cardById('g').journal.filter(e=>e.kind==='todo'&&e.todoEvent==='added');
  if(entries.length!==1||!entries[0].texts.en.text.includes('Draft the outline'))
    throw new Error('journal added');
  // Duplicate guard: same text+card today returns existing, no 2nd journal.
  const dup=addTodoFromCard(cardById('g'),'TODO Draft the outline 30m');
  if(!dup.existed||dup.block.id!==res.block.id) throw new Error('duplicate guard');
  if(cardById('g').journal.filter(e=>e.todoEvent==='added').length!==1)
    throw new Error('duplicate journal');
  // Role/Purpose adds link with their kind; timed event keeps its time.
  const rr=addTodoFromCard(cardById('r'),'Call parents');
  if(rr.block.rpg.kind!=='role'||rr.block.text!=='Call parents')
    throw new Error('role plain text '+rr.block.text);
  if(parseNauBlock(rr.block).type!=='task') throw new Error('plain text task');
  const rp=addTodoFromCard(cardById('p'),'14:00-15:00 Family walk');
  if(rp.block.rpg.kind!=='purpose'||rp.block.text.startsWith('TODO'))
    throw new Error('purpose timed '+rp.block.text);
  if(parseNauBlock(rp.block).type!=='event') throw new Error('timed type');
  // Empty / DONE-only text adds nothing.
  if(addTodoFromCard(cardById('g'),'   ')) throw new Error('empty add');
  const done=addTodoFromCard(cardById('g'),'DONE Water plants');
  if(!done||done.block.text!=='Water plants'||parseNauBlock(done.block).done)
    throw new Error('DONE prefix kept '+done?.block.text);
  console.log('card-todo regression: PASS');
})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source + driver, context, { filename: 'app.js' });
