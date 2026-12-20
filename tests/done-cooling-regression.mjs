// Regression: waiting=0 shows done/cooling, never cycles rated-today Games.
// Run: node tests/done-cooling-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));

class El {
  constructor(id='') {
    this.id=id; this.dataset={}; this.style={}; this.children=[];
    this.hidden=false; this.disabled=false; this.value=''; this.textContent='';
    this.innerHTML=''; this.className=''; this.open=false;
    this.classList={ _s:new Set(), add:(...c)=>c.forEach(x=>this.classList._s.add(x)),
      remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),
      toggle:(c,v)=>{ if(v) this.classList._s.add(c); else this.classList._s.delete(c); },
      contains:(c)=>this.classList._s.has(c) };
  }
  addEventListener() {}
  setAttribute(k,v){ this[k]=v; }
  getAttribute(k){ return this[k]; }
  querySelector(){ return new El('summary'); }
  querySelectorAll(){ return []; }
  focus(){ this.focused=true; }
  click(){ if(this.onclick) this.onclick(); }
  scrollIntoView() {}
  getBoundingClientRect(){ return {left:0,right:100,top:0,bottom:40,width:100,height:40}; }
}
const elements = new Map();
const documentStub = {
  getElementById(id){ if(!elements.has(id)) elements.set(id,new El(id)); return elements.get(id); },
  querySelector(){ return null; },
  querySelectorAll(){ return []; },
  addEventListener() {},
  createElement(){ return new El(); },
  activeElement: null,
};
const storage = new Map();
const context = {
  console, process, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise,
  document: documentStub,
  window: { matchMedia: () => ({ matches:false }), getSelection: () => ({ toString:() => '' }) },
  matchMedia: () => ({ matches:false }),
  navigator: { languages:['en'], language:'en', storage:{} },
  localStorage: { getItem:k=>storage.get(k)||null, setItem:(k,v)=>storage.set(k,String(v)), removeItem:k=>storage.delete(k) },
  crypto: { randomUUID: () => 'id-' + Math.random().toString(36).slice(2) },
  CSS: { escape: (s)=>String(s) },
  Blob: class {}, URL,
};
context.globalThis = context;
vm.createContext(context);

// Append test driver in same lexical scope as app.js.
const driver = `
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const mk=(id,order)=>normalizeCard({id,order,active:true,sourceLocale:'en',
    texts:{en:{title:id,category:'Game',front:'',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:[],purposeIds:[]},journal:[]});
  const cards=Array.from({length:20},(_,i)=>mk('g'+i,i));
  state=emptyState(); state.onboarded=true; state.cards=cards;
  const today=todayKey(), yesterday=addDaysKey(today,-1);
  state.checkins[today]={reviewed:[],done:[],skipped:[],selfRatings:{}};
  state.checkins[yesterday]={reviewed:[],done:[],skipped:[],selfRatings:{}};
  // Screenshot: 16 rated today (current g0 rated 3), 4 updated yesterday.
  for(let i=0;i<16;i++) state.checkins[today].selfRatings['g'+i]={rating:i===0?3:5,journalEntryId:'',updatedAt:new Date().toISOString()};
  for(let i=16;i<20;i++) state.checkins[yesterday].selfRatings['g'+i]={rating:5,journalEntryId:'',updatedAt:new Date(yesterday+'T12:00:00').toISOString()};
  state.session={id:'s',startedAt:'',updatedAt:'',endedAt:'',exhaustedAt:'',order:'attention',scope:'game',queueIds:cards.map(c=>c.id),index:0,seenIds:[],ratedIds:cards.slice(0,16).map(c=>c.id),skippedIds:[],journalEntryIds:[]};
  currentIndex=0; sessionResumePending=true; explicitOpenCardId=''; reviewCooling=false;
  const info=rotationInfo();
  if(info.waiting!==0||info.cooling!==20||info.total!==20) throw new Error('counts '+JSON.stringify(info));
  if(info.nextReturnKey!==addDaysKey(today,1)||info.nextReturnCount!==4) throw new Error('return '+JSON.stringify(info));
  renderToday();
  if(!$('today-stage').hidden) throw new Error('cooling card auto-presented');
  if($('today-summary').hidden) throw new Error('done summary hidden');
  if($('today-summary-title').textContent!==locale['session.doneTitle']) throw new Error('done title');
  if(!$('today-summary-next').textContent.includes('4')) throw new Error('next return text');
  if($('btn-review-cooling').hidden||$('btn-end-session-summary').hidden) throw new Error('review/end buttons hidden');
  if(!$('btn-continue-session').hidden||!$('btn-new-session').hidden) throw new Error('loop buttons visible');
  if(!$('today-progress').textContent.includes('20 Games cooling')) throw new Error('progress counts '+$('today-progress').textContent);
  move(1); await skipToday(); renderToday();
  if(!$('today-stage').hidden||reviewCooling) throw new Error('Next/Skip cycled cooling');
  // Explicit opt-in review cycles cooling only.
  await reviewCoolingCards();
  if(!reviewCooling||$('today-stage').hidden) throw new Error('review did not open');
  const first=currentSessionCard().id; move(1);
  if(currentSessionCard().id===first) throw new Error('review Next did not cycle');
  // Explicit direct open still allows editing a rated-today card, then
  // Save/next stops at done instead of cycling another cooling card.
  jumpToCardInSession(cardById('g0'),false); renderToday();
  if(reviewCooling||$('today-stage').hidden||currentSessionCard().id!=='g0') throw new Error('explicit open failed');
  await saveSelfRating();
  if(!pendingAdvance?.queueDone) throw new Error('save did not stop at done');
  finishPendingAdvance(); renderToday();
  if(!$('today-stage').hidden||$('today-summary').hidden) throw new Error('after save not done');
  await endSession();
  if(!state.session.endedAt||reviewCooling) throw new Error('end session');
  console.log('done-cooling regression: PASS',info);
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});

`;
vm.runInContext(source + driver, context, { filename:'app.js' });
