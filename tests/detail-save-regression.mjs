// Regression v3.18: reliable autosave in card detail, no Save button.
// Debounce while typing + blur/click-out flush, Saving/Saved status,
// error retry; saved fields survive reload/export.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const html=fs.readFileSync(root+'index.html','utf8');
const css=fs.readFileSync(root+'css/styles.css','utf8');
if(html.includes('id="btn-inline-save"')||html.includes('id="inline-save-state-bar"')||
   html.includes('id="inline-editor"'))
  throw new Error('removed Today inline editor remains');
if(!css.includes('.detail-save-bar')||!css.includes('position:sticky'))
  throw new Error('sticky detail save bar css missing');
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;
 this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;this.checked=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),
  remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),
  toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},
  contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} removeAttribute(k){delete this[k]}
 querySelector(){return new El()} querySelectorAll(){return[]} focus(){} scrollIntoView(){}
 getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40}}}
const els=new Map();const store=new Map();
const ctx={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById:id=>{if(!els.has(id))els.set(id,new El(id));return els.get(id)},
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new El(),
  activeElement:null,scrollingElement:new El('scroll')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''}),
  scrollX:0,scrollY:0,scrollTo(){},addEventListener(){}},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 location:{origin:'http://x'},crypto:{randomUUID:()=>'id-'+Math.random()},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
ctx.globalThis=ctx;vm.createContext(ctx);
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
const driver=`
;(async()=>{locale=${JSON.stringify(en)};localeCode='en';
 const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
  texts:{en:{title,category,whyMatters:'why',front:'old front',back:'old back',obstacle:'',ifThen:''}},
  links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]}});
 state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
  mk('r1','Role One','Role'),mk('p1','Purpose One','Purpose',{roleIds:['r1']}),
  mk('g1','Game One','Game',{purposeIds:['p1']})]});
 // Detail renders a sticky Save bar, clean at first.
 let detail=cardDetailHtml(cardById('g1'));
 if(detail.includes('data-detail-save=')||detail.includes('data-detail-revert='))
   throw new Error('detail should autosave, no Save/Cancel buttons');
 if(!detail.includes('data-detail-retry="g1"')||!detail.includes('No changes'))
   throw new Error('clean detail status/retry missing');
 // Typing stages a draft: dirty, but card/export unchanged until Save.
 updateDetailDraftField('g1','front','new front');
 updateDetailDraftField('g1','title','Game One edited');
 const draft=detailDraft(cardById('g1'));
 if(!draft.dirty)throw new Error('draft not dirty after edit');
 // v3.45: input commits + mirrors synchronously so immediate tab close
 // cannot lose the edit; dirty still tracks vs snapshot for history.
 if(displayText(cardById('g1')).fields.front!=='new front')
   throw new Error('draft not committed+mirrored on input');
 detail=cardDetailHtml(cardById('g1'));
 if(!detail.includes('Unsaved changes')||!detail.includes('new front'))
   throw new Error('dirty detail does not show draft/unsaved state');
 // Debounce autosave while typing: wait past 600ms, field persists.
 await new Promise(r=>setTimeout(r,750));
 if(displayText(cardById('g1')).fields.front!=='new front')
   throw new Error('debounce autosave did not save Game field');
 if(detailDraft(cardById('g1')).dirty)throw new Error('still dirty after debounce');
 // Blur/click-out flush: edit, flush immediately without waiting.
 updateDetailDraftField('g1','front','saved front');
 if(!await flushDetailDraft('g1'))throw new Error('blur flush failed');
 const after=detailDraft(cardById('g1'));
 if(after.dirty||!after.savedAt)throw new Error('saved state/time missing');
 detail=cardDetailHtml(cardById('g1'));
 if(!detail.includes('Saved ✓')||!detail.includes('saved front'))
   throw new Error('saved confirmation/fields not shown');
 const stored=JSON.parse(localStorage.getItem('rpg-deck:state'));
 const reloaded=normalizeState(stored);
 const rg=reloaded.cards.find(c=>c.id==='g1');
 if(displayText(rg).fields.front!=='saved front')
   throw new Error('saved field did not survive reload');
 const exported=JSON.stringify({cards:sortedCards()});
 if(!exported.includes('saved front'))throw new Error('saved field missing from export');
 // Save-state text helpers.
 if(saveStateText({dirty:true,saving:false,savedAt:''})!=='Unsaved changes')
   throw new Error('unsaved label wrong');
 if(!saveStateText({dirty:false,saving:false,savedAt:new Date().toISOString()}).startsWith('Saved ✓'))
   throw new Error('saved label wrong');
 // Error path: storage throws once -> Save failed + retry succeeds.
 const realSet=localStorage.setItem;let failOnce=true;
 localStorage.setItem=(k,v)=>{if(failOnce){throw new Error('quota')}return realSet(k,v)};
 updateDetailDraftField('g1','back','retry back');
 clearTimeout(detailDraft(cardById('g1')).timer);
 if(await flushDetailDraft('g1'))throw new Error('flush should report failure');
 if(!detailDraft(cardById('g1')).error||
    !cardDetailHtml(cardById('g1')).includes('Save failed'))
   throw new Error('error status/retry not shown');
 failOnce=false; // storage recovers, retry succeeds
 if(!await saveDetailCard('g1'))throw new Error('retry failed');
 if(detailDraft(cardById('g1')).error||detailDraft(cardById('g1')).dirty)
   throw new Error('retry did not clear error/dirty');
 localStorage.setItem=realSet;
 console.log('detail-save regression: PASS');})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,ctx,{filename:'app.js'});
