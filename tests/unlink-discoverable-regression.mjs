// Regression v3.40: explicit × Unlink on linked chips/rows/picker,
// Shift+U tooltip/hotkey, no confirm, journal history on both cards.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const css=fs.readFileSync(root+'css/styles.css','utf8');
for(const needle of ['data-unlink-card','data-picker-unlink','tip.fieldUnlink',
  "return 'Shift+U'",'unlinkButtonHtml(role, p','unlinkButtonHtml(purpose, g'])
  if(!source.includes(needle)) throw new Error('missing '+needle);
if(source.includes('detach-purpose')||source.includes('detach-game'))
  throw new Error('old hidden detach buttons remain');
if(!css.includes('.linked-chip')||!css.includes('.picker-option-row'))
  throw new Error('unlink css missing');
const locales=['en','zh-TW','zh-CN','ja','ko','th'].map(l=>
  JSON.parse(fs.readFileSync(root+`locales/${l}.json`,'utf8')));
for(const d of locales) for(const k of ['hierarchy.unlink','hierarchy.unlinkTitle',
  'hierarchy.unlinked','hotkeys.unlink','tip.fieldUnlink'])
  if(!d[k]) throw new Error('locale key missing '+k);
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;
 this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.open=false;
 this.scrollTop=0;this.scrollLeft=0;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),
 remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),
 toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},
 contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} removeAttribute(){}
 querySelector(){return new El()} querySelectorAll(){return[]}
 focus(){} scrollIntoView(){} showModal(){this.open=true} close(){this.open=false}}
const els=new Map();
const ctx={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},
  createElement:()=>new El(),activeElement:null,scrollingElement:new El('scroll'),
  body:new El('body')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),
  scrollX:0,scrollY:0,scrollTo(){},addEventListener(){}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random()},CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis=ctx;vm.createContext(ctx);
const en=locales[0];
const driver=`
;(async()=>{locale=${JSON.stringify(en)};localeCode='en';
 const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
  texts:{en:{title,category,whyMatters:'why',front:'front',back:'',obstacle:'',ifThen:''}},
  links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]}});
 state=normalizeState({onboarded:true,cards:[
  mk('r1','Role One','Role'),
  mk('p1','Purpose One','Purpose',{roleIds:['r1']}),
  mk('g1','Game One','Game',{purposeIds:['p1']}),
  mk('g2','Game Two','Game',{purposeIds:['p1']}),
  mk('g3','Game Three','Game',{purposeIds:['p1']}),
  mk('g4','Game Four','Game',{purposeIds:['p1']})]}); // 4 Games: over the 3-per-Purpose limit, preserved
 renderRpg=()=>{};renderCardsView=()=>{};renderToday=()=>{};
 // Purpose detail chips: linked Roles + Games each carry × Unlink.
 let html=typeCardLinks(cardById('p1'));
 if((html.match(/data-unlink-card="p1"/g)||[]).length!==5)
   throw new Error('purpose chips missing unlink: '+html);
 if(html.includes('× Unlink')||!html.includes('>×</button>')||!html.includes('data-tip="tip.fieldUnlink"'))
   throw new Error('unlink label/tooltip missing');
 // Game detail chip.
 html=typeCardLinks(cardById('g1'));
 if(!html.includes('data-unlink-relation="game-purpose"'))
   throw new Error('game chip unlink missing');
 // Picker linked row has enabled unlink beside disabled linked option.
 openPicker('purpose-game','p1');
 let list=document.getElementById('picker-list').innerHTML;
 if(!list.includes('data-picker-unlink="g1"')) throw new Error('picker unlink missing');
 await pickerUnlink('g4'); // over-limit fix path
 if(cardById('g4').links.purposeIds.includes('p1')) throw new Error('picker unlink failed');
 list=document.getElementById('picker-list').innerHTML;
 if(list.includes('data-picker-unlink="g4"')) throw new Error('picker did not rerender');
 closePicker();
 // Journal history on both cards, no confirm involved.
 const hist=(id)=>JSON.stringify(cardById(id).journal||[]);
 if(!hist('p1').includes('Game Four')||!hist('g4').includes('Purpose One'))
   throw new Error('unlink journal history missing both sides');
 // Direct chip unlink relation.
 await unlinkCards(cardById('p1'),cardById('r1'),'purpose-role');
 if(cardById('p1').links.roleIds.length) throw new Error('chip unlink failed');
 if(hotkeyForTooltip({dataset:{unlinkCard:'p1'}})!=='Shift+U')
   throw new Error('tooltip hotkey wrong');
 console.log('unlink-discoverable regression: PASS');})()
 .catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,ctx,{filename:'app.js'});

// v3.41 compact × before chip/row
const appSrc=fs.readFileSync('js/app.js','utf8');
if(!appSrc.includes('linked-chip${defaultCardClass(c)}" data-default-card="${esc(c.id)}">${unlinkButtonHtml')||!appSrc.includes('picker-option-row">${unlink}<button')) throw new Error('unlink not in front');
console.log('compact unlink ok');
