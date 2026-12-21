// Regression v3.15: add-card picker (Add new above search, existing
// searchable, linked/full/archived disabled, add-new links) and
// post-update focus/scroll staying at top with next waiting focused.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const html=fs.readFileSync(root+'index.html','utf8');
const css=fs.readFileSync(root+'css/styles.css','utf8');
const addNewAt=html.indexOf('id="btn-picker-add-new"');
const searchAt=html.indexOf('id="picker-search"');
if(!(addNewAt>0&&searchAt>addNewAt))throw new Error('Add new must be above search bar');
if(!css.includes('.picker-list'))throw new Error('picker css missing');
if(source.includes('[data-attention-self-rate="${CSS.escape(card.id)}"][data-rating="${rating}"]`)?.focus()'))
  throw new Error('rating still focuses updated bottom card');
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.scrollTop=0;this.scrollLeft=0;this.focusOpts=null;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} querySelector(){return new El()} querySelectorAll(){return[]}
 focus(opts){this.focusOpts=opts||{}} scrollIntoView(){} showModal(){this.open=true} close(){this.open=false}}
const els=new Map();
const ctx={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new El(),
  activeElement:null,scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),scrollX:0,scrollY:0,scrollTo(x,y){this.scrollX=x;this.scrollY=y}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random()},CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis=ctx;vm.createContext(ctx);
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
const driver=`
;(async()=>{locale=${JSON.stringify(en)};localeCode='en';
 const mk=(id,title,category,links={},archived=false)=>normalizeCard({id,archived,sourceLocale:'en',
  texts:{en:{title,category,whyMatters:'why '+title,front:'front '+title,back:'',obstacle:'',ifThen:''}},
  links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]}});
 state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
  mk('r1','Role One','Role'),mk('r2','Role Two','Role'),
  mk('p1','Alpha Purpose','Purpose',{roleIds:['r1']}),
  mk('p2','Beta Purpose','Purpose'),
  mk('p3','Old Purpose','Purpose',{},true),
  mk('g1','Alpha Game','Game',{purposeIds:['p1']}),
  mk('g2','Beta Game','Game'),mk('g3','Gamma Game','Game'),mk('g4','Spare Game','Game')]});
 // Role -> Purpose picker: linked disabled, archived excluded, free enabled, search filters.
 openPicker('role-purpose','r1');
 let list=document.getElementById('picker-list').innerHTML;
 if(!list.includes('Alpha Purpose')||!list.includes('Beta Purpose')||list.includes('Old Purpose'))
   throw new Error('existing live purposes not shown / archived not excluded');
 if(!/data-picker-option="p1"[^>]*disabled/.test(list))throw new Error('linked purpose not disabled');
 if(list.includes('data-picker-option="p3"')) throw new Error('archived purpose in picker');
 if(/data-picker-option="p2"[^>]*disabled/.test(list))throw new Error('free purpose disabled');
 document.getElementById('picker-search').value='beta';renderPickerList();
 list=document.getElementById('picker-list').innerHTML;
 if(list.includes('Alpha Purpose')||!list.includes('Beta Purpose'))throw new Error('search does not filter');
 document.getElementById('picker-search').value='';
 await pickerChoose('p2');
 if(!cardById('p2').links.roleIds.includes('r1'))throw new Error('existing purpose not linked');
 // Purpose -> Game picker + add-new preset links to purpose.
 openPicker('purpose-game','p1');
 list=document.getElementById('picker-list').innerHTML;
 if(!/data-picker-option="g1"[^>]*disabled/.test(list))throw new Error('linked game not disabled');
 let preset=null;const realOpen=openEditor;openEditor=(c,p)=>{preset=p};
 pickerAddNew();openEditor=realOpen;
 if(preset?.fields?.category!=='Game'||preset?.linkPurposeId!=='p1')
   throw new Error('add new game not preset-linked');
 // Full purpose: existing + add-new disabled.
 cardById('g2').links.purposeIds=['p1'];cardById('g3').links.purposeIds=['p1']; // 3 Games = full under 9/3/3
 openPicker('purpose-game','p1');
 if(!document.getElementById('btn-picker-add-new').disabled)throw new Error('add new enabled when full');
 list=document.getElementById('picker-list').innerHTML;
 if(!list.includes('Full')||!/data-picker-option="g4"[^>]*disabled/.test(list))throw new Error('full state not shown');
 closePicker();
 // Purpose editor add Roles: existing roles shown, linked disabled.
 openPicker('purpose-role','p1');
 list=document.getElementById('picker-list').innerHTML;
 if(!list.includes('Role One')||!/data-picker-option="r1"[^>]*disabled/.test(list))
   throw new Error('purpose-role picker wrong');
 closePicker();
 // Focus/scroll: restore top, focus with preventScroll.
 window.scrollY=0;const st=captureScrollState();window.scrollY=999;
 const btn=document.getElementById('btn-add-game');btn.focusOpts=null;
 focusNoScroll(btn,st);
 if(window.scrollY!==0)throw new Error('scroll not restored to top');
 if(btn.focusOpts?.preventScroll!==true)throw new Error('focus may scroll to bottom');
 if(!firstWaitingGame())throw new Error('no waiting game for focus');
 console.log('picker-focus regression: PASS');})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,ctx,{filename:'app.js'});
