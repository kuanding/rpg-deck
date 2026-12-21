// Regression: Game tab mirrors Role/Purpose left/right layout (v3.21.0).
// Left Game list oldest-update first with waiting/cooling + self score;
// right selected detail with self-rating, linked Purpose chips, journal
// append, copy, archive, inline autosave, picker add. Rating sinks the
// card to the bottom while selection stays at the top (next waiting).
// Run: node tests/game-layout-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.scrollTop=0;this.scrollLeft=0;this.focusOpts=null;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{if(v)this.classList._s.add(c);else this.classList._s.delete(c);},contains:c=>this.classList._s.has(c)};}
 addEventListener(){} setAttribute(k,v){this[k]=v;} getAttribute(k){return this[k];}
 querySelector(){return new El('summary');} querySelectorAll(){return [];}
 focus(opts){this.focusOpts=opts||{};}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40};} }
const elements=new Map();
const context={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},
  querySelector(){return null;},querySelectorAll(){return[];},addEventListener(){},createElement(){return new El();},activeElement:null,scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),innerWidth:1280,scrollX:0,scrollY:0,scrollTo(x,y){this.scrollX=x;this.scrollY=y;}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const day=86400000, now=Date.now();
  const mk=(id,title,category,links={},daysAgo=null)=>normalizeCard({id,
    sourceLocale:'en',texts:{en:{title,category,whyMatters:'',front:'front '+title,back:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},
    updatedAt:daysAgo==null?null:new Date(now-daysAgo*day).toISOString(),
    journal:id==='g-old'?[{id:'j1',createdAt:new Date(now-8*day).toISOString(),updatedAt:new Date(now-8*day).toISOString(),text:'old game note'}]:[]});
  const cards=[mk('r1','Role One','Role'),
    mk('p1','Purpose One','Purpose',{roleIds:['r1']},3),
    mk('g-new','Game New','Game',{purposeIds:['p1']},0),
    mk('g-old','Game Old','Game',{purposeIds:['p1']},9),
    mk('g-mid','Game Mid','Game',{},4)];
  state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true}});
  selectedGameId=null;
  showView('game');
  const list=document.getElementById('game-list').innerHTML;
  const order=[...list.matchAll(/data-id="(g-[^"]+)"/g)].map(m=>m[1]);
  if (order.join(',')!=='g-old,g-mid,g-new') throw new Error('oldest first: '+order);
  if (selectedGameId!=='g-old') throw new Error('auto-select oldest: '+selectedGameId);
  if (!list.includes('game-chip selected') || !list.includes('aria-pressed="true"'))
    throw new Error('selected chip state');
  if (!list.includes('Waiting') || !list.includes('Cooling down') || !list.includes('Unattached'))
    throw new Error('waiting/cooling/unattached meta missing: '+list);
  if (/data-type-act="(edit|journal|open|restore|archive)"/.test(list))
    throw new Error('row action buttons remain');
  const detail=document.getElementById('game-detail').innerHTML;
  for (const need of ['Game Old','data-kind="purpose"','Purpose One',
      'data-attention-self-rate="g-old"','old game note','journal-form',
      'data-copy-card="g-old"','data-type-act="archive"',
      'data-detail-field="front"','data-detail-save-bar',
      'data-open-picker="game-purpose"'])
    if (!detail.includes(need)) throw new Error('game detail missing '+need);
  if (detail.includes('data-type-act="close-detail"')) throw new Error('close button in fixed detail');
  // Prev/next step through the oldest-first list and wrap.
  stepGame(1);
  if (selectedGameId!=='g-mid') throw new Error('step next '+selectedGameId);
  stepGame(-1); stepGame(-1);
  if (selectedGameId!=='g-new') throw new Error('step wrap '+selectedGameId);
  // Archiving the selected Game selects the next oldest remaining.
  cardById('g-new').archived=true; renderGameCards();
  if (selectedGameId!=='g-old') throw new Error('archive reselect '+selectedGameId);
  if (document.getElementById('game-list').innerHTML.includes('Game New'))
    throw new Error('archived game still listed');
  cardById('g-new').archived=false;
  // Rating the selected top Game sinks it to the bottom; selection and
  // detail move to the next waiting Game at the top, scroll stays top.
  selectedGameId='g-old'; renderGameCards();
  window.scrollY=0;
  await selfRateFromAttention(cardById('g-old'), 8);
  if (selectedGameId!=='g-mid') throw new Error('selection not at top after rating: '+selectedGameId);
  const order2=[...document.getElementById('game-list').innerHTML
    .matchAll(/data-id="(g-[^"]+)"/g)].map(m=>m[1]);
  if (order2.join(',')!=='g-mid,g-new,g-old') throw new Error('rated card not at bottom: '+order2);
  if (!document.getElementById('game-detail').innerHTML.includes('Game Mid'))
    throw new Error('detail not on next waiting game');
  if (window.scrollY!==0) throw new Error('scroll followed updated card');
  console.log('game-layout regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// HTML: left aside (list) before right detail inside game layout.
const sec=html.slice(html.indexOf('id="view-game"'), html.indexOf('id="view-settings"'));
for (const need of ['roles-layout game-layout','roles-left game-left','id="btn-game-prev"','id="btn-game-next"',
    'id="game-list" class="role-chips game-chips"','roles-right game-right','id="game-detail"','id="btn-add-game"','id="game-summary"'])
  if (!sec.includes(need)) { console.error('game html missing '+need); process.exit(1); }
if (!(sec.indexOf('id="game-list"') < sec.indexOf('id="game-detail"'))) {
  console.error('game list not left of detail'); process.exit(1); }
for (const need of ['.game-layout','.game-left .game-chips','@media (max-width:699px)'])
  if (!css.includes(need)) { console.error('css missing '+need); process.exit(1); }
let firstKeys=null;
for (const code of ['en','zh-TW','ja','ko','th']) {
  const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
  const keys=Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys=keys; else if (keys!==firstKeys) { console.error(code+' locale parity'); process.exit(1); }
  for (const k of ['hierarchy.prevGame','hierarchy.nextGame','tip.gamePrev','tip.gameNext'])
    if (!(k in d)) { console.error(code+' missing '+k); process.exit(1); }
  if (!d['app.version'].includes('3.24.0')) { console.error(code+' version'); process.exit(1); }
}
