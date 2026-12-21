// Regression v3.19: archive-only cards, archived in Settings,
// append-only journal, copy-card Markdown.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const html=fs.readFileSync(root+'index.html','utf8');
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} getAttribute(k){return this[k]}
 querySelector(){return new El('summary')} querySelectorAll(){return[]} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40}}}
const elements=new Map(); const storage=new Map(); let copied='';
const context={console,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id)},
  querySelector(){return null},querySelectorAll(){return[]},addEventListener(){},
  createElement(){return new El()},activeElement:null,body:new El('body')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),
 navigator:{languages:['en'],language:'en',storage:{},clipboard:{writeText:async t=>{copied=t}}},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async()=>{
 locale=${JSON.stringify(en)}; localeCode='en';
 const entry=(id,createdAt,text,rating=null)=>({id,createdAt,updatedAt:createdAt,
   sourceLocale:'en',texts:{en:{text,origin:'original',stale:false,updatedAt:createdAt}},
   kind:rating==null?'':'daily-self-rating',dateKey:createdAt.slice(0,10),selfRating:rating});
 const mk=(id,title,category,links={},archived=false,journal=[])=>normalizeCard({id,archived,
   sourceLocale:'en',updatedAt:'2026-12-20T00:00:00.000Z',
   texts:{en:{title,category,whyMatters:category==='Purpose'?'Kids feel heard':'',
     front:'front '+title,back:'back '+title,obstacle:'phone',ifThen:'If phone, then kitchen'}},
   links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},journal});
 const oldEntry=entry('j-old','2026-12-19T08:00:00.000Z','first note',5);
 const newEntry=entry('j-new','2026-12-20T09:30:00.000Z','second note',7);
 const cards=[mk('r1','Present parent','Role'),
   mk('p1','Kids feel heard','Purpose',{roleIds:['r1']}),
   mk('g1','Phones away','Game',{purposeIds:['p1']},false,[newEntry,oldEntry]),
   mk('g2','Walk','Game',{purposeIds:['p1']}),
   mk('arch','Old Game','Game',{},true)];
 state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true},
   checkins:{'2026-12-19':{selfRatings:{g1:{rating:5,journalEntryId:'j-old',updatedAt:'2026-12-19T08:00:00.000Z'}}},
             '2026-12-20':{selfRatings:{g1:{rating:7,journalEntryId:'j-new',updatedAt:'2026-12-20T09:30:00.000Z'}}}}});
 // Main lists exclude archived; Settings shows view/restore.
 renderRpg();
 const main=document.getElementById('game-list').innerHTML+document.getElementById('purpose-list').innerHTML;
 if(main.includes('Old Game'))throw new Error('archived in main lists');
 selectedArchivedId='arch'; renderArchivedSettings();
 const arch=document.getElementById('archived-cards').innerHTML+
   document.getElementById('archived-detail').innerHTML;
 if(!arch.includes('Old Game')||!arch.includes('data-type-act="restore"')||
    !arch.includes('data-copy-card="arch"'))throw new Error('settings archived incomplete');
 // Copy Markdown: type/title/why/front/back/links/ratings/journal chronological.
 const md=cardMarkdown(cardById('g1'),new Date('2026-12-21T01:00:00.000Z'));
 for(const needle of ['# Game: Phones away','Exported: 2026-12-21T01:00:00.000Z',
   '## Front','## Back','Purpose: Kids feel heard','Role: Present parent',
   '2026-12-19','5/9','2026-12-20','7/9','### 2026-12-19T08:00:00.000Z','first note',
   '### 2026-12-20T09:30:00.000Z','second note'])
   if(!md.includes(needle))throw new Error('markdown missing '+needle+'\\n'+md);
 if(md.indexOf('first note')>md.indexOf('second note'))throw new Error('journal not chronological');
 if(!await copyCardMarkdown(cardById('g1')))throw new Error('copy failed');
 // Journal UI append-only: add form present, no edit/delete actions.
 const jh=journalHtml(cardById('g1'));
 if(!jh.includes('journal-form')||jh.includes('data-journal-act'))throw new Error('journal not append-only UI');
 const before=JSON.stringify(cardById('g1').journal.find(e=>e.id==='j-old'));
 await addJournalEntry(cardById('g1'),'third note');
 if(cardById('g1').journal.length!==3||
    JSON.stringify(cardById('g1').journal.find(e=>e.id==='j-old'))!==before)
   throw new Error('append changed existing journal');
 // Save-self appends once per distinct text; same save does not duplicate,
 // changed text appends a new entry and leaves prior entries untouched.
 state.session={id:'s',startedAt:'',updatedAt:'',endedAt:'',exhaustedAt:'',
   order:'attention',scope:'game',queueIds:['g1','g2'],index:0,
   seenIds:[],ratedIds:[],skippedIds:[],journalEntryIds:[]};
 currentIndex=0; explicitOpenCardId='g1';
 const draft=selfDraft(cardById('g1')); draft.rating=8; draft.text='fourth note'; draft.dirty=true;
 await saveSelfRating(); finishPendingAdvance();
 const countAfterFirst=cardById('g1').journal.length;
 explicitOpenCardId='g1'; jumpToCardInSession(cardById('g1'),false);
 const draft2=selfDraft(cardById('g1')); draft2.rating=8; draft2.text='fourth note'; draft2.dirty=true;
 await saveSelfRating(); finishPendingAdvance();
 if(cardById('g1').journal.length!==countAfterFirst)throw new Error('duplicate append on same save');
 explicitOpenCardId='g1'; jumpToCardInSession(cardById('g1'),false);
 const draft3=selfDraft(cardById('g1')); draft3.rating=9; draft3.text='fifth note'; draft3.dirty=true;
 await saveSelfRating(); finishPendingAdvance();
 if(cardById('g1').journal.length!==countAfterFirst+2)throw new Error('changed text + rating history did not append');
 if(JSON.stringify(cardById('g1').journal.find(e=>e.id==='j-old'))!==before)
   throw new Error('save-self edited old journal');
 console.log('archive-copy-journal regression: PASS');
})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,context,{filename:'app.js'});
if(!copied.includes('# Game: Phones away')){console.error('clipboard capture missing');process.exit(1)}
for(const gone of ['btn-delete-card','deck.delete','journal.delete','journal.edit']){
 if(html.includes(gone)||source.includes(gone)){console.error('delete/edit UI remains '+gone);process.exit(1)}
}
for(const code of ['en','zh-TW','ja','ko','th']){
 const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
 for(const k of ['deck.delete','deck.confirmDelete','toast.deleted','journal.delete','journal.deleted','journal.confirmDelete','journal.edit','journal.editLang'])
  if(k in d){console.error(code+' still has '+k);process.exit(1)}
 for(const k of ['settings.archivedTitle','settings.archivedBody','settings.archivedEmpty','card.copyMarkdown','tip.fieldCopyCard','toast.copiedCard','toast.copyFailed'])
  if(!d[k]){console.error(code+' missing '+k);process.exit(1)}
}
