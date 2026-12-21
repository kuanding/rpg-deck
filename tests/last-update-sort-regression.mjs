// Regression: Needs Attention + session queue sort by last update
// ascending (never/oldest first); updating moves a card to the bottom.
// Run: node tests/last-update-sort-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{if(v)this.classList._s.add(c);else this.classList._s.delete(c);},contains:c=>this.classList._s.has(c)};}
 addEventListener(){} setAttribute(k,v){this[k]=v;} getAttribute(k){return this[k];}
 querySelector(){return new El('summary');} querySelectorAll(){return [];} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40};} }
const elements=new Map();
const context={console,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},
  querySelector(){return null;},querySelectorAll(){return[];},addEventListener(){},createElement(){return new El();},activeElement:null},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const mk=(id,title,order,updatedAt)=>normalizeCard({id,order,active:true,updatedAt,
    sourceLocale:'en',texts:{en:{title,category:'Game',front:'f',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:[],purposeIds:[]},journal:[]});
  const now=Date.now(), iso=(ms)=>new Date(ms).toISOString();
  const cards=[
    mk('recent','Recent',0,iso(now-3600e3)),
    mk('never-b','Never B',1,''),
    mk('old','Old',2,iso(now-10*86400e3)),
    mk('never-a','Never A',3,''),
    mk('mid','Mid',4,iso(now-3*86400e3)),
  ];
  // Legacy normalize must not stamp never-updated cards as updated now.
  if (cards[1].updatedAt) throw new Error('never card gained updatedAt '+cards[1].updatedAt);
  state=emptyState(); state.onboarded=true; state.cards=cards;
  let ids=attentionItems('game').map(i=>i.card.id);
  // never first (score tie -> deck order), then oldest -> newest.
  if (ids.join(',')!=='never-b,never-a,old,mid,recent') throw new Error('attention order '+ids);
  // Waiting list: same order, cooling (recent, <2d) excluded.
  let queue=attentionItems('game').filter(i=>!i.cooling).map(i=>i.card.id);
  if (queue.join(',')!=='never-b,never-a,old,mid') throw new Error('queue '+queue);
  // Self-rating from Attention moves the card to the bottom immediately.
  await selfRateFromAttention(cardById('never-b'), 5);
  ids=attentionItems('game').map(i=>i.card.id);
  if (ids[ids.length-1]!=='never-b') throw new Error('rated card not bottom '+ids);
  if (!cardById('never-b').updatedAt) throw new Error('rating did not stamp card');
  queue=attentionItems('game').filter(i=>!i.cooling).map(i=>i.card.id);
  if (queue.includes('never-b')) throw new Error('cooling rated card still waiting '+queue);
  // Journal update sinks the next card (delay avoids same-ms ties).
  await new Promise(r=>setTimeout(r,3));
  await addJournalEntry(cardById('never-a'),'note');
  ids=attentionItems('game').map(i=>i.card.id);
  if (ids[ids.length-1]!=='never-a') throw new Error('journal card not bottom '+ids);
  // Card edit sinks it too.
  await new Promise(r=>setTimeout(r,3));
  commitCardText(cardById('old'), {...displayText(cardById('old')).fields, front:'edited'});
  ids=attentionItems('game').map(i=>i.card.id);
  if (ids[ids.length-1]!=='old') throw new Error('edited card not bottom '+ids);
  // Display carries date + time.
  const info=attentionItems('game').at(-1);
  if (!/\\d{1,2}:\\d{2}/.test(fmtDateTime(info.lastUpdateAt))) throw new Error('no time in '+fmtDateTime(info.lastUpdateAt));
  console.log('last-update sort regression: PASS', ids);
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// Rating row: label + 10 buttons in one grid row (9 must not wrap).
if (!css.includes('grid-template-columns:auto repeat(10,minmax(0,1fr))')) {
  console.error('attention rating row is not label + 10 one-line columns'); process.exit(1);
}
