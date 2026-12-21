// Regression: Games default queue, derived Purpose/Role, reflection.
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
  const mk = (id,title,order,category,links={roleIds:[],purposeIds:[]}) => normalizeCard({id,order,active:true,
    sourceLocale:'en', texts:{en:{title,category,front:'',back:'',obstacle:'',ifThen:''}}, links, journal:[]});
  const rawCards=[
    {id:'r',order:0,active:true,sourceLocale:'en',texts:{en:{title:'Role',category:'Role',front:'',back:'',obstacle:'',ifThen:''}},links:{roleIds:[],purposeIds:[]},journal:[]},
    {id:'p',order:1,active:true,sourceLocale:'en',texts:{en:{title:'Purpose',category:'Purpose',front:'',back:'',obstacle:'',ifThen:''}},links:{roleIds:['r'],purposeIds:[]},journal:[]},
    {id:'g1',order:2,active:true,sourceLocale:'en',texts:{en:{title:'Game1',category:'Game',front:'',back:'',obstacle:'',ifThen:''}},links:{roleIds:[],purposeIds:['p']},journal:[]},
    {id:'g2',order:3,active:true,sourceLocale:'en',texts:{en:{title:'Game2',category:'Game',front:'',back:'',obstacle:'',ifThen:''}},links:{roleIds:[],purposeIds:['p']},journal:[]},
  ];
  const today=todayKey();
  const checkins={[today]:{reviewed:[],done:[],skipped:[],selfRatings:{
    r:{rating:0,journalEntryId:'',updatedAt:new Date().toISOString()},
    p:{rating:0,journalEntryId:'',updatedAt:new Date().toISOString()},
    g1:{rating:8,journalEntryId:'',updatedAt:new Date().toISOString()},
    g2:{rating:6,journalEntryId:'',updatedAt:new Date().toISOString()}}}};
  // Old backup: scope all, no marker -> migrate once to Games, queue filtered.
  state=normalizeState({schemaVersion:7,cards:rawCards,checkins,onboarded:true,
    settings:{sessionScope:'all',sessionOrder:'attention'},
    session:{id:'s',order:'attention',scope:'all',queueIds:['r','p','g1','g2'],index:0,seenIds:[],ratedIds:[],skippedIds:[],journalEntryIds:[]}});
  if(state.settings.sessionScope!=='game'||state.session.scope!=='game') throw new Error('migration scope');
  if(state.session.queueIds.join(',')!=='g1,g2') throw new Error('migration queue '+state.session.queueIds);
  if(state.schemaVersion!==17) throw new Error('schema');
  // Explicit All after marker is preserved.
  const explicit=normalizeState({cards:rawCards,checkins,onboarded:true,
    settings:{sessionScope:'all',gamesDefaultV34:true}});
  if(explicit.settings.sessionScope!=='all') throw new Error('explicit all not preserved');
  // Derived mean ignores legacy direct 0 ratings: Purpose=(8+6)/2=7, Role=7.
  const pInfo=attentionSelfInfo(cardById('p')); const rInfo=attentionSelfInfo(cardById('r'));
  if(pInfo.average!==7||rInfo.average!==7) throw new Error('derived '+pInfo.average+' '+rInfo.average);
  if(!selfRatingBadge(cardById('r')).includes('Derived')) throw new Error('derived badge');
  // Parent reflection does not cool; Game rating does.
  if(attentionInfo(cardById('r')).cooling) throw new Error('role cooled');
  if(!attentionInfo(cardById('g1')).cooling) throw new Error('game not cooling');
  // Opening Role in Games session shows reflection, saving writes no rating.
  sessionResumePending=false; jumpToCardInSession(cardById('r'),false); renderToday();
  if(currentSessionCard().id!=='r') throw new Error('role open bounced');
  const html=$('today-self').innerHTML;
  if(html.includes('data-self-rating')||!html.includes('Reflection journal')) throw new Error('reflection panel');
  selfDraft(cardById('r')).text='pattern noticed'; selfDraft(cardById('r')).dirty=true;
  await saveSelfRating();
  const refl=cardById('r').journal.find(e=>e.kind==='reflection');
  if(!refl||refl.selfRating!==null) throw new Error('reflection entry');
  if(state.checkins[today].selfRatings.r.rating!==0) throw new Error('legacy direct rating not preserved');
  if(pendingAdvance) finishPendingAdvance();
  console.log('games-default regression: PASS');
})().catch(e=>{ console.error(e); throw e; });
`;
vm.runInContext(source + driver, context, { filename:'app.js' });
