// Regression: pre-rated cooling current card must not strand Today.
// Run: node tests/rotation-regression.mjs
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
  console, setTimeout, clearTimeout, Intl, Date, Math, JSON, Map, Set, Promise,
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
  const mk = (id,title,order,category='Game') => normalizeCard({id,order,active:true,
    sourceLocale:'en', texts:{en:{title,category,front:'front '+title,back:'',obstacle:'',ifThen:''}},
    links:{roleIds:[],purposeIds:[]}, journal:[]});
  const cards = [mk('graceful','Gentle Role',0,'Role')];
  for (let i=1;i<40;i++) cards.push(mk('c'+i,'Card '+i,i));
  state = emptyState(); state.onboarded = true; state.cards = cards;
  const today = todayKey();
  state.checkins[today] = {reviewed:[],done:[],skipped:[],selfRatings:{}};
  // v3.4: Games are the rating queue. Graceful (Role) has a legacy direct
  // rating (preserved, not cooling/derived); 6 Games cooling, 33 waiting.
  for (const id of ['graceful','c1','c2','c3','c4','c5','c6']) {
    state.checkins[today].selfRatings[id] = {rating:6,journalEntryId:'',updatedAt:new Date().toISOString()};
  }
  state.session = {id:'s',startedAt:'',updatedAt:'',endedAt:'',exhaustedAt:'',
    order:'attention',scope:'game',queueIds:cards.slice(1).map(c=>c.id),index:0,
    seenIds:[],ratedIds:['graceful'],skippedIds:[],journalEntryIds:[]};
  currentIndex = 0; sessionResumePending = true;
  const counts = rotationCounts();
  if (counts.waiting !== 33 || counts.cooling !== 6) throw new Error('counts '+JSON.stringify(counts));
  renderToday();
  const first = currentSessionCard();
  if (!first || categoryKind(first) !== 'game') throw new Error('default queue not Games: '+first?.id);
  if (attentionInfo(first).cooling) throw new Error('resume landed on cooling card '+first.id);
  const panelHtml = $('today-self').innerHTML;
  if (/id="btn-save-self"[^>]*disabled/.test(panelHtml)) throw new Error('Save & next rendered disabled');
  if ($('btn-next').disabled || $('btn-prev').disabled || $('btn-skip').disabled) {
    throw new Error('Next/Prev/Skip disabled with full queue');
  }
  // Next click path (move) advances and wraps.
  const beforeNext = currentIndex; move(1);
  if (currentIndex === beforeNext) throw new Error('Next did not advance');
  move(-1);
  if (currentIndex !== beforeNext) throw new Error('Prev did not return');
  // Explicitly opening a Role shows derived/reflection panel (no rating
  // buttons) and Save reflection & next advances without direct rating.
  jumpToCardInSession(cardById('graceful'), false); renderToday();
  if ($('today-self').innerHTML.includes('data-self-rating')) throw new Error('Role panel still has rating buttons '+currentSessionCard().id+' '+categoryKind(currentSessionCard())+' '+$('today-self').innerHTML.slice(0,300));
  if (!$('today-self').innerHTML.includes('Derived from your Games')) throw new Error('Role derived panel missing');
  if (/id="btn-save-self"[^>]*disabled/.test($('today-self').innerHTML)) {
    throw new Error('Save & next disabled on pre-rated card');
  }
  await saveSelfRating();
  if (!pendingAdvance) throw new Error('Save & next created no pending advance');
  finishPendingAdvance();
  if (currentSessionCard().id === 'graceful') throw new Error('Save reflection & next stayed on graceful');
  // Tapping the same rating advances (force), even if auto-advance off.
  state.settings.autoAdvance = false;
  jumpToCardInSession(cardById('c1'), false); renderToday();
  const wasSame = await persistDraftRating(cardById('c1'), 6);
  if (!wasSame) throw new Error('same-rating not detected');
  scheduleRatingAdvance(cardById('c1'), wasSame);
  await new Promise(r=>setTimeout(r,1000));
  if (pendingAdvance) finishPendingAdvance();
  if (currentSessionCard().id === 'c1') throw new Error('same-rating tap did not advance');
  // Skip always rotates.
  const beforeSkip = currentSessionCard().id;
  await skipToday();
  if (currentSessionCard().id === beforeSkip) throw new Error('Skip did not advance');
  // Next during pending feedback interrupts instead of dead-ending.
  const cur = currentSessionCard();
  await persistDraftRating(cur, 5);
  await saveSelfRating();
  if (!pendingAdvance) throw new Error('expected pending feedback');
  const pendingCard = currentSessionCard().id;
  move(1);
  if (pendingAdvance) throw new Error('Next did not cancel pending feedback');
  if (currentSessionCard().id === pendingCard) throw new Error('Next during pending did not move');
  console.log('rotation regression: PASS', {first:first.id, counts});
})().catch(e=>{ console.error(e); process.exit(1); });
`;
vm.runInContext(source + driver, context, { filename:'app.js' });
