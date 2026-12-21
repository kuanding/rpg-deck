// Regression: Purpose whyMatters field, migration and display.
// Run: node tests/why-matters-regression.mjs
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
  locale = ${JSON.stringify(en)}; localeCode = 'en'; allLocales = { en: locale };
  // Old backup without whyMatters migrates to empty string, schema 13.
  state = normalizeState({ schemaVersion: 8, onboarded: true, cards: [
    { id:'p', order:0, active:true, sourceLocale:'en',
      texts:{en:{title:'Purpose',category:'Purpose',front:'front',back:'',obstacle:'',ifThen:''}},
      links:{roleIds:[],purposeIds:[]}, journal:[] },
    { id:'g', order:1, active:true, sourceLocale:'en',
      texts:{en:{title:'Game',category:'Game',front:'',back:'',obstacle:'',ifThen:''}},
      links:{roleIds:[],purposeIds:['p']}, journal:[] },
  ], checkins:{}, settings:{gamesDefaultV34:true} });
  if (state.schemaVersion!==17) throw new Error('schema');
  if (cardById('p').whyMatters !== '') throw new Error('old migration');
  // Dedicated field commits, syncs legacy mirror, survives export-shaped JSON.
  commitCardText(cardById('p'), { ...displayText(cardById('p')).fields,
    whyMatters:'讓家人更安心 <not html>' });
  if (cardById('p').whyMatters !== '讓家人更安心 <not html>') throw new Error('commit');
  const roundTrip = normalizeState(JSON.parse(JSON.stringify(state)));
  if (roundTrip.cards.find(c=>c.id==='p').whyMatters !== '讓家人更安心 <not html>')
    throw new Error('round trip / user text changed');
  // Purpose detail shows the field; Game detail has no why field.
  const pDetail=cardDetailHtml(cardById('p'),{hideClose:true});
  if (!pDetail.includes('data-detail-field="whyMatters"') ||
      !pDetail.includes('讓家人更安心 &lt;not html&gt;'))
    throw new Error('purpose detail why');
  if (cardDetailHtml(cardById('g'),{hideClose:true})
      .includes('data-detail-field="whyMatters"'))
    throw new Error('game should hide why');
  // Purpose view/detail and print front include escaped text + label;
  // v3.26 hierarchy rows are title+meta+copy only (no why/front preview).
  renderDeck();
  if (!$('purpose-detail').innerHTML.includes('讓家人更安心 &lt;not html&gt;')) throw new Error('purpose view');
  const row = hierarchyRow(cardById('p'), 'select-purpose');
  if (row.includes('Why this matters') || row.includes('&lt;not html&gt;') ||
      !row.includes('hierarchy-meta') || !row.includes('data-copy-card')) throw new Error('hierarchy row not simplified');
  const print = printCardHtml(cardById('p'), 'front');
  if (!print.includes('Why this matters') || !print.includes('&lt;not html&gt;')) throw new Error('print');
  if (printCardHtml(cardById('g'), 'front').includes('Why this matters')) throw new Error('print game');
  // Bundled template Purpose examples carry the field; old template text
  // without it is recognised and seeded.
  const tpl = templateCards();
  const purposes = tpl.filter(isPurposeCard);
  if (!purposes.length || purposes.some(c => !displayText(c).fields.whyMatters))
    throw new Error('template examples');
  const oldTpl = { ...locale.template[1] }; delete oldTpl.whyMatters;
  const migrated = normalizeCard({ ...oldTpl, order:0, sourceLocale:'en' }, 0);
  if (!migrated.templateId || !displayText(migrated).fields.whyMatters)
    throw new Error('old template seed');
  console.log('why-matters regression: PASS');
})().catch(e=>{ console.error(e); throw e; });
`;
vm.runInContext(source + driver, context, { filename:'app.js' });
