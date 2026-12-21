// Regression v3.16: field-purpose tooltips on every field, localized
// en/zh-TW/zh-CN/ja/ko/th, hover/focus/touch, Escape, aria-describedby.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const html=fs.readFileSync(root+'index.html','utf8');
const codes=['en','zh-TW','zh-CN','ja','ko','th'];
const locales=Object.fromEntries(codes.map(c=>[c,JSON.parse(fs.readFileSync(root+`locales/${c}.json`,'utf8'))]));
const required=['fieldTitle','fieldCategory','fieldFront','fieldBack','fieldWhy',
 'fieldObstacle','fieldIfThen','fieldLinks','fieldArchive','fieldJournal',
 'fieldJournalSearch','fieldTheme',
 'fieldPrintLayout','fieldPrintScope','fieldPrintSides',
 'fieldImportMode','fieldImportFile','fieldPickerSearch','fieldPickerAdd',
 'fieldAddPurpose','fieldAddGame','fieldRestore','fieldCloseDetail','fieldExport','fieldResetTemplate',
 'fieldClearData','fieldReplayGuide'].map(k=>'tip.'+k);
const enKeys=Object.keys(locales.en).sort();
for(const c of codes){
  const keys=Object.keys(locales[c]).sort();
  if(JSON.stringify(keys)!==JSON.stringify(enKeys))throw new Error(c+' locale key parity');
  for(const k of required){
    if(!locales[c][k]||locales[c][k].length<45||locales[c][k].split('\n').length!==3)throw new Error(c+' missing/short/no-example '+k);
    if(c!=='en'&&locales[c][k]===locales.en[k])throw new Error(c+' untranslated '+k);
  }
  for(const k of ['tip.language','tip.selfRating','tip.today','tip.nauEvening','tip.nauUnlink','tip.pickerCancel'])
    if(!locales[c][k]||locales[c][k].length<15)throw new Error(c+' weak '+k);
}
// Every static/generated data-tip key resolves in English.
const referenced=[...new Set([...(html+source).matchAll(/data-tip="(tip\.[A-Za-z]+)"/g)].map(m=>m[1]))];
for(const k of referenced)if(!locales.en[k])throw new Error('unresolved tooltip '+k);
// Static field coverage: dialog fields once in HTML; detail fields are
// generated (fieldTips map, asserted in the driver below).
for(const k of ['fieldTitle','fieldCategory','fieldFront','fieldBack','fieldWhy','fieldObstacle','fieldIfThen'])
  if(!html.includes('data-tip="tip.'+k+'"'))throw new Error('html coverage '+k);
for(const k of ['fieldTitle','fieldFront','fieldBack','fieldWhy','fieldObstacle','fieldIfThen'])
  if(!source.includes('tip.'+k))throw new Error('generated coverage '+k);
for(const k of ['fieldArchive','fieldTheme','fieldPrintLayout','fieldPrintScope',
 'fieldPrintSides','fieldImportMode','fieldPickerSearch','fieldPickerAdd','fieldAddPurpose','fieldAddGame'])
  if(!html.includes('data-tip="tip.'+k+'"'))throw new Error('html missing '+k);
if(!source.includes("fieldTips")||!source.includes("tip.fieldJournalSearch")||
   !source.includes("tip.nauEvening")||!source.includes("tip.selfRating"))
  throw new Error('generated field tooltips missing');

class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;
 this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.offsetWidth=200;this.offsetHeight=60;this.attrs={};
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),
  remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),
  toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},
  contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this.attrs[k]=v} removeAttribute(k){delete this.attrs[k]}
 querySelector(){return null} querySelectorAll(){return[]} focus(){} scrollIntoView(){}
 getBoundingClientRect(){return{left:100,right:200,top:100,bottom:140,width:100,height:40}}
 matches(){return false} contains(){return false}}
const els=new Map();const listeners={};
const ctx={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],
  addEventListener:(type,fn)=>{listeners[type]=fn},createElement:()=>new El(),
  activeElement:null,scrollingElement:new El('scroll'),body:new El('body')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),
  innerWidth:800,innerHeight:600,addEventListener(){}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random()},CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis=ctx;vm.createContext(ctx);
const driver=`
;(async()=>{locale=${JSON.stringify(locales.en)};localeCode='en';guide=null;
 const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
  texts:{en:{title,category,whyMatters:'why',front:'front',back:'back',obstacle:'obs',ifThen:'if then'}},
  links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]}});
 state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
  mk('r1','Role One','Role'),mk('p1','Purpose One','Purpose',{roleIds:['r1']}),
  mk('g1','Game One','Game',{purposeIds:['p1']})]});
 const detail=cardDetailHtml(cardById('p1'));
 for(const k of ['fieldTitle','fieldWhy','fieldFront','fieldBack','fieldObstacle','fieldIfThen','fieldLinks','fieldJournal','fieldArchive'])
   if(!detail.includes('data-tip="tip.'+k+'"'))throw new Error('detail missing '+k);
 const journal=journalHtml(cardById('g1'));
 if(!journal.includes('data-tip="tip.fieldJournal"'))throw new Error('journal tooltip missing');
 // Tooltip behavior: label describes its control, Escape/focusout/touch.
 wireTooltips();
 const control={attrs:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}};
 const label={dataset:{tip:'tip.fieldTitle'},classList:{add(){},remove(){},toggle(){},contains:()=>false},matches:s=>s==='label',
   querySelector:()=>control,getBoundingClientRect:()=>({left:100,right:300,top:100,bottom:140,width:200,height:40})};
 const tip=document.getElementById('tooltip');
 showTooltip(label);
 if(tip.hidden||tip.textContent!==locale['tip.fieldTitle'])throw new Error('tooltip text not shown');
 if(control.attrs['aria-describedby']!=='tooltip')throw new Error('aria-describedby not set');
 ${''}hideTooltip();
 if(!tip.hidden||control.attrs['aria-describedby'])throw new Error('hide did not clean up');
 const handlers=${JSON.stringify(Object.keys(listeners))};
 // listeners were captured in the outer stub after wireTooltips via closure below
 console.log('field-tooltips regression: PASS');})().catch(e=>{console.error(e);process.exit(1)});`;
// Capture handlers registered by wireTooltips inside the VM by exposing them.
ctx.__listeners=listeners;
vm.runInContext(source+driver.replace("const handlers="+JSON.stringify(Object.keys(listeners))+";",
  "if(typeof __listeners.mouseover!=='function'||typeof __listeners.focusin!=='function'||typeof __listeners.pointerdown!=='function'||typeof __listeners.keydown!=='function')throw new Error('tooltip handlers not wired');"),
  ctx,{filename:'app.js'});
