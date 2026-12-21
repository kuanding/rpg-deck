// Regression v3.29: 2-day Game rotation in list/evening strip; rating
// cools + sinks; Roles never cool and have no direct rating.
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
  for(const c of cards) if(!['graceful','c1','c2','c3','c4','c5','c6'].includes(c.id)) c.updatedAt='';
  const infos=attentionItems('game');
  const counts={waiting:infos.filter(i=>!i.cooling).length,
    cooling:infos.filter(i=>i.cooling).length};
  if (counts.waiting !== 33 || counts.cooling !== 6) throw new Error('counts '+JSON.stringify(counts));
  if (attentionInfo(cardById('graceful')).cooling) throw new Error('Role must not cool');
  const first=infos.find(i=>!i.cooling)?.card;
  if (!first || categoryKind(first) !== 'game') throw new Error('first waiting not Game');
  renderToday();
  const evening=$('nautilus-evening').innerHTML;
  if(!evening.includes('data-nau-rate="'+first.id+'"')) throw new Error('evening missing waiting game');
  if(evening.includes('data-nau-rate="c1"')) throw new Error('cooling game in evening strip');
  // Rating a waiting Game from detail/evening cools it and sinks it last.
  await selfRateFromAttention(first, 7, {quiet:true});
  const after=attentionItems('game');
  if(!attentionInfo(first).cooling) throw new Error('rated game not cooling');
  if(after.at(-1).card.id!==first.id) throw new Error('rated game not bottom');
  if(after.filter(i=>!i.cooling).length!==32) throw new Error('waiting after rating');
  // Role detail: derived badge, no direct rating buttons, todo form kept.
  const roleDetail=cardDetailHtml(cardById('graceful'),{hideClose:true});
  if(roleDetail.includes('data-attention-self-rate')) throw new Error('Role direct rating');
  if(!roleDetail.includes('data-card-todo-form="graceful"')) throw new Error('Role todo form');
  console.log('rotation regression: PASS', {first:first.id, counts});
})().catch(e=>{ console.error(e); process.exit(1); });
`;
vm.runInContext(source + driver, context, { filename:'app.js' });
