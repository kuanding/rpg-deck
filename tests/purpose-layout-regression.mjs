// Regression: Purpose tab mirrors Role left/right layout (v3.20.0).
// Left Purpose list oldest-update first; right selected detail with
// Why/derived/linked chips/journal/copy/archive/inline autosave/picker.
// Game mirrors the same layout since v3.21.0 (see game-layout test).
// Run: node tests/purpose-layout-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{if(v)this.classList._s.add(c);else this.classList._s.delete(c);},contains:c=>this.classList._s.has(c)};}
 addEventListener(){} setAttribute(k,v){this[k]=v;} getAttribute(k){return this[k];}
 querySelector(){return new El('summary');} querySelectorAll(){return [];} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40};} }
const elements=new Map();
const context={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},
  querySelector(){return null;},querySelectorAll(){return[];},addEventListener(){},createElement(){return new El();},activeElement:null},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),innerWidth:1280},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const day=86400000, now=Date.now();
  const mk=(id,title,category,links={},daysAgo=null,why='')=>normalizeCard({id,
    sourceLocale:'en',texts:{en:{title,category,whyMatters:why,front:'front '+title,back:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},
    updatedAt:daysAgo==null?null:new Date(now-daysAgo*day).toISOString(),
    journal:id==='p-old'?[{id:'j1',createdAt:new Date(now-8*day).toISOString(),updatedAt:new Date(now-8*day).toISOString(),text:'old reflection'}]:[]});
  const cards=[mk('r1','Role One','Role'),
    mk('p-new','Purpose New','Purpose',{roleIds:['r1']},0,'new why'),
    mk('p-old','Purpose Old','Purpose',{roleIds:['r1']},9,'old difference'),
    mk('p-mid','Purpose Mid','Purpose',{},4,'mid why'),
    mk('g1','Game One','Game',{purposeIds:['p-old']},1)];
  state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true}});
  selectedPurposeId=null;
  showView('purpose');
  const list=document.getElementById('purpose-list').innerHTML;
  const order=[...list.matchAll(/data-id="(p-[^"]+)"/g)].map(m=>m[1]);
  if (order.join(',')!=='p-old,p-mid,p-new') throw new Error('oldest first: '+order);
  if (selectedPurposeId!=='p-old') throw new Error('auto-select oldest: '+selectedPurposeId);
  if (!list.includes('purpose-chip selected') || !list.includes('aria-pressed="true"'))
    throw new Error('selected chip state');
  const detail=document.getElementById('purpose-detail').innerHTML;
  for (const need of ['Purpose Old','old difference','data-kind="role"','data-kind="game"',
      'Game One','old reflection','journal-form','data-copy-card="p-old"',
      'data-type-act="archive"','data-detail-field="whyMatters"','data-detail-save-bar',
      'data-open-picker="purpose-role"','data-open-picker="purpose-game"'])
    if (!detail.includes(need)) throw new Error('purpose detail missing '+need);
  if (detail.includes('data-type-act="close-detail"')) throw new Error('close button in fixed detail');
  // Prev/next step through the oldest-first list and wrap.
  stepPurpose(1);
  if (selectedPurposeId!=='p-mid') throw new Error('step next '+selectedPurposeId);
  stepPurpose(-1); stepPurpose(-1);
  if (selectedPurposeId!=='p-new') throw new Error('step wrap '+selectedPurposeId);
  // Archiving the selected Purpose selects the next oldest remaining.
  cardById('p-new').archived=true; renderPurposeCards();
  if (selectedPurposeId!=='p-old') throw new Error('archive reselect '+selectedPurposeId);
  if (document.getElementById('purpose-list').innerHTML.includes('Purpose New'))
    throw new Error('archived purpose still listed');
  // Game tab mirrors the same left/right layout (v3.21.0): chips left,
  // self-rating in the right detail.
  showView('game');
  const games=document.getElementById('game-list').innerHTML;
  if (!games.includes('game-chip') ||
      !document.getElementById('game-detail').innerHTML.includes('data-attention-self-rate'))
    throw new Error('game layout not mirrored');
  console.log('purpose-layout regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// HTML: left aside (list) before right detail inside purpose layout.
const sec=html.slice(html.indexOf('id="view-purpose"'), html.indexOf('id="view-game"'));
for (const need of ['roles-layout purpose-layout','roles-left purpose-left','id="btn-purpose-prev"','id="btn-purpose-next"',
    'id="purpose-list" class="role-chips purpose-chips"','roles-right purpose-right','id="purpose-detail"','id="btn-add-purpose"'])
  if (!sec.includes(need)) { console.error('purpose html missing '+need); process.exit(1); }
if (!(sec.indexOf('id="purpose-list"') < sec.indexOf('id="purpose-detail"'))) {
  console.error('purpose list not left of detail'); process.exit(1); }
// Game section mirrors the same left/right structure (v3.21.0).
const gsec=html.slice(html.indexOf('id="view-game"'), html.indexOf('id="view-settings"'));
if (!gsec.includes('roles-layout game-layout') ||
    !gsec.includes('id="game-list" class="role-chips game-chips"')) {
  console.error('game html not mirrored'); process.exit(1); }
for (const need of ['.purpose-layout','.purpose-left .purpose-chips','@media (max-width:699px)'])
  if (!css.includes(need)) { console.error('css missing '+need); process.exit(1); }
let firstKeys=null;
for (const code of ['en','zh-TW','ja','ko','th']) {
  const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
  const keys=Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys=keys; else if (keys!==firstKeys) { console.error(code+' locale parity'); process.exit(1); }
  for (const k of ['hierarchy.prevPurpose','hierarchy.nextPurpose','tip.purposePrev','tip.purposeNext'])
    if (!(k in d)) { console.error(code+' missing '+k); process.exit(1); }
}
