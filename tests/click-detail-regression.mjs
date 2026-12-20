// Regression v3.13: click card -> detail with inline editing + journal;
// no View/Edit/Journal row buttons; duplicate title/count fixed; left
// Role list meta is one simplified line under the title.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const css=fs.readFileSync(root+'css/styles.css','utf8');
const zh=JSON.parse(fs.readFileSync(root+'locales/zh-TW.json','utf8'));
if(zh['app.title']!=='RPG 卡片'||JSON.stringify(zh).includes('RPG RPG'))throw new Error('duplicate RPG title');
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} querySelector(){return new El()} querySelectorAll(){return[]} focus(){} scrollIntoView(){}}
const els=new Map();
const ctx={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new El(),activeElement:null},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},matchMedia:()=>({matches:false}),
 navigator:{languages:['en'],language:'en',storage:{}},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
 location:{origin:'http://x'},crypto:{randomUUID:()=>'id-'+Math.random()},CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis=ctx;vm.createContext(ctx);
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
const driver=`
;(async()=>{locale=${JSON.stringify(en)};localeCode='en';
 const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
  texts:{en:{title,category,whyMatters:'why',front:'front',back:'back',obstacle:'',ifThen:''}},
  links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},
  journal:id==='g1'?[{id:'j1',createdAt:new Date().toISOString(),text:'note'}]:[]});
 state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
  mk('r1','graceful gentleman','Role'),mk('p1','Purpose One','Purpose',{roleIds:['r1']}),
  mk('g1','Game One','Game',{purposeIds:['p1']}),mk('g2','Game Two','Game',{purposeIds:['p1']})]});
 selectedRoleId='r1';selectedPurposeId=null;selectedGameId=null;showView('role');
 const chips=document.getElementById('role-chips').innerHTML;
 if(!chips.includes('role-chip-title')||!chips.includes('role-chip-meta')||chips.includes('Purposes 1/4')||!chips.includes('Never updated'))
   throw new Error('left role meta not simplified');
 let detail=document.getElementById('role-detail').innerHTML;
 if(/data-hier-act="(view-card|edit|journal)"/.test(detail))throw new Error('hierarchy row buttons remain');
 if(detail.includes('Games 2/2')||detail.includes('Purposes 1/4'))throw new Error('limit counts in detail');
 if(!detail.includes('data-detail-field="title"'))throw new Error('role inline editing missing');
 selectedPurposeId='p1';renderRoles();detail=document.getElementById('role-detail').innerHTML;
 if(!detail.includes('data-hier-act="select-game"')||!detail.includes('data-detail-field="whyMatters"'))
   throw new Error('purpose detail incomplete');
 selectedGameId='g1';renderRoles();detail=document.getElementById('role-detail').innerHTML;
 if(!detail.includes('note')||!detail.includes('data-detail-card="g1"'))throw new Error('game detail journal/edit missing');
 showView('purpose');selectedPurposeId='p1';renderPurposeCards();
 const pd=document.getElementById('purpose-detail').innerHTML;
 if(!pd.includes('data-detail-field="whyMatters"')||!pd.includes('journal'))throw new Error('purpose tab detail missing');
 showView('game');selectedGameId='g1';renderGameCards();
 const gd=document.getElementById('game-detail').innerHTML;
 if(!gd.includes('data-detail-field="front"')||!gd.includes('note'))throw new Error('game tab detail missing');
 const rows=document.getElementById('purpose-list').innerHTML+document.getElementById('game-list').innerHTML;
 if(/data-type-act="(edit|journal|open|restore|archive)"/.test(rows))throw new Error('type row buttons remain');
 console.log('click-detail regression: PASS');})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,ctx,{filename:'app.js'});
for(const need of ['.roles-layout{grid-template-columns:minmax(340px,430px)','.role-chip-title','.card-detail-fields'])
 if(!css.includes(need))throw new Error('css missing '+need);
