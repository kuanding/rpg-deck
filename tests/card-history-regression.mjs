// Regression v3.22: card update history in append-only journal stream.
import fs from 'node:fs'; import vm from 'node:vm';
const root=new URL('..',import.meta.url).pathname;
const source=fs.readFileSync(root+'js/app.js','utf8');
const en=JSON.parse(fs.readFileSync(root+'locales/en.json','utf8'));
class El{constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{v?this.classList._s.add(c):this.classList._s.delete(c)},contains:c=>this.classList._s.has(c)}}
 addEventListener(){} setAttribute(k,v){this[k]=v} getAttribute(k){return this[k]}
 querySelector(){return new El('summary')} querySelectorAll(){return[]} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40}}}
const elements=new Map(); const storage=new Map();
const context={console,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id)},
  querySelector(){return null},querySelectorAll(){return[]},addEventListener(){},
  createElement(){return new El()},activeElement:null,body:new El('body')},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),
 navigator:{languages:['en'],language:'en',storage:{},clipboard:{writeText:async()=>{}}},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async()=>{
 locale=${JSON.stringify(en)}; localeCode='en';
 const mk=(id,title,category,links={},journal=[])=>normalizeCard({id,sourceLocale:'en',
   updatedAt:'2026-12-19T00:00:00.000Z',
   texts:{en:{title,category,whyMatters:category==='Purpose'?'why '+title:'',
     front:'front '+title,back:'back '+title,obstacle:'phone',ifThen:'If phone, then kitchen'}},
   links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},journal});
 const oldJournal={id:'j1',createdAt:'2026-12-19T08:00:00.000Z',updatedAt:'2026-12-19T08:00:00.000Z',
   sourceLocale:'en',texts:{en:{text:'original thought',origin:'original',stale:false,updatedAt:'2026-12-19T08:00:00.000Z'}},
   kind:'',dateKey:'',selfRating:null};
 state=normalizeState({onboarded:true,settings:{gamesDefaultV34:true},cards:[
   mk('r1','Present parent','Role'),mk('p1','Kids heard','Purpose',{roleIds:['r1']}),
   mk('p2','Calm home','Purpose',{roleIds:['r1']}),
   mk('g1','Phones away','Game',{purposeIds:['p1']},[oldJournal])],
  checkins:{'2026-12-19':{selfRatings:{g1:{rating:5,journalEntryId:'',updatedAt:'2026-12-19T09:00:00.000Z'}}}}});
 if(state.schemaVersion!==16)throw new Error('schema not 14');
 const game=cardById('g1');
 // Typing/autosave coalesces: no history until blur/flush, then one entry.
 updateDetailDraftField('g1','title','Phones');
 updateDetailDraftField('g1','title','Phones in kitchen');
 updateDetailDraftField('g1','front','Dinner without phones');
 await saveDetailCard('g1');
 if(game.journal.some(e=>e.kind==='card-update'))throw new Error('history before blur/flush');
 await flushDetailDraft('g1');
 let hist=game.journal.filter(e=>e.kind==='card-update');
 if(hist.length!==1)throw new Error('coalesced history count '+hist.length);
 const text=journalEntryText(hist[0]);
 if(!text.includes('Title: Phones away → Phones in kitchen')||
    !text.includes('Front: front Phones away → Dinner without phones'))
   throw new Error('old/new text missing: '+text);
 await flushDetailDraft('g1');
 if(game.journal.filter(e=>e.kind==='card-update').length!==1)
   throw new Error('duplicate history on second flush');
 // Links record on both cards; unlink too; same-state is a no-op.
 await setLink(game,'purposeIds','p2',true);
 if(!journalEntryText(game.journal[0]).includes('Linked Purpose “Calm home”'))
   throw new Error('game link history missing');
 if(!journalEntryText(cardById('p2').journal[0]).includes('Linked Game “Phones in kitchen”'))
   throw new Error('purpose link history missing');
 const beforeNoop=game.journal.length;
 await setLink(game,'purposeIds','p2',true);
 if(game.journal.length!==beforeNoop)throw new Error('noop link recorded');
 await setLink(game,'purposeIds','p2',false);
 if(!journalEntryText(game.journal[0]).includes('Unlinked Purpose “Calm home”'))
   throw new Error('unlink history missing');
 // Archive/restore history.
 game.archived=true; recordArchiveHistory(game,false,true,'2026-12-20T10:00:00.000Z');
 game.archived=false; recordArchiveHistory(game,true,false,'2026-12-20T11:00:00.000Z');
 if(!journalEntryText(game.journal[0]).includes('Restored from archive')||
    !journalEntryText(game.journal[1]).includes('Archived'))
   throw new Error('archive history missing');
 // Self-rating history once per actual change.
 state.session={id:'s',startedAt:'',updatedAt:'',endedAt:'',exhaustedAt:'',order:'attention',
   scope:'game',queueIds:['g1'],index:0,seenIds:[],ratedIds:[],skippedIds:[],journalEntryIds:[]};
 currentIndex=0;
 await persistDraftRating(game,7);
 if(!journalEntryText(game.journal[0]).includes('Self-rating: 5/9 → 7/9'))
   throw new Error('rating history missing: '+journalEntryText(game.journal[0]));
 const beforeSame=game.journal.length;
 await persistDraftRating(game,7);
 if(game.journal.length!==beforeSame)throw new Error('same rating recorded twice');
 // Journal UI: latest top, text left / datetime right structure, search finds history.
 const jh=journalHtml(game);
 if(jh.indexOf('Self-rating: 5/9')>jh.indexOf('original thought'))
   throw new Error('latest journal/history not on top');
 if(!jh.includes('journal-history')||!jh.includes('Card update'))
   throw new Error('history UI label/class missing');
 journalQuery='Phones in kitchen';
 if(!journalHtml(game).includes('Title: Phones away'))throw new Error('history search failed');
 journalQuery='';
 // Copy Markdown chronological journal + history with old/new.
 const md=cardMarkdown(game,new Date('2026-12-21T01:00:00.000Z'));
 if(!md.includes('## Journal and card history')||
    md.indexOf('original thought')>md.indexOf('Title: Phones away')||
    !md.includes('Self-rating: 5/9 → 7/9'))throw new Error('markdown history wrong\\n'+md);
 // Export/import normalization preserves structured changes; merge remaps target ids.
 const round=normalizeState(JSON.parse(JSON.stringify({cards:state.cards,checkins:state.checkins,
   settings:state.settings,onboarded:true})));
 const rh=round.cards.find(c=>c.id==='g1').journal.find(e=>e.kind==='card-update');
 if(!rh?.changes?.length)throw new Error('history lost in round-trip');
 const incoming=JSON.parse(JSON.stringify({cards:[cardById('p2'),game],checkins:{},settings:{}}));
 await importBackup({text:async()=>JSON.stringify(incoming)},'merge');
 const merged=state.cards.filter(c=>displayText(c).fields.title==='Phones in kitchen').at(-1);
 const mergedLink=merged.journal.flatMap(e=>e.changes||[]).find(c=>c.field==='links');
 if(!mergedLink||mergedLink.targetId==='p2')throw new Error('merge did not remap history target');
 console.log('card-history regression: PASS');
})().catch(e=>{console.error(e);process.exit(1)});`;
vm.runInContext(source+driver,context,{filename:'app.js'});
for(const code of ['en','zh-TW','ja','ko','th']){
 const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
 for(const k of ['journal.historyEntry','journal.historyCreatedEntry','journal.historyCreated',
  'journal.historyEmpty','journal.historyArchived','journal.historyRestored',
  'journal.historyLinkAdded','journal.historyLinkRemoved','journal.historySelfRating'])
  if(!d[k]){console.error(code+' missing '+k);process.exit(1)}
 if(d['app.version']!=='Version 3.25.0'&&!d['app.version'].includes('3.25.0')){
  console.error(code+' version '+d['app.version']);process.exit(1)}
}
