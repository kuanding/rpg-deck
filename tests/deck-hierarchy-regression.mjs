// Regression: Deck lists Role -> Purpose -> Game hierarchy, archived
// last, Open/Restore + Edit (no move up/down arrows, no manual ordering UI).
// Legacy manual/deck settings migrate; stored card.order is preserved.
// Run: node tests/deck-hierarchy-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
class El { constructor(id=''){this.id=id;this.dataset={};this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.innerHTML='';this.className='';this.open=false;
 this.classList={_s:new Set(),add:(...c)=>c.forEach(x=>this.classList._s.add(x)),remove:(...c)=>c.forEach(x=>this.classList._s.delete(x)),toggle:(c,v)=>{if(v)this.classList._s.add(c);else this.classList._s.delete(c);},contains:c=>this.classList._s.has(c)};}
 addEventListener(){} setAttribute(k,v){this[k]=v;} getAttribute(k){return this[k];}
 querySelector(){return new El('summary');} querySelectorAll(){return [];} focus(){} click(){}
 scrollIntoView(){} getBoundingClientRect(){return{left:0,right:100,top:0,bottom:40,width:100,height:40};} }
const elements=new Map();
const context={console,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},
  querySelector(){return null;},querySelectorAll(){return[];},addEventListener(){},createElement(){return new El();},activeElement:null},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const mk=(id,title,category,order,links={},archived=false)=>normalizeCard({id,order,archived,
    active:true,sourceLocale:'en',
    texts:{en:{title,category,front:'f',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},journal:[]});
  // Stored order deliberately shuffled vs hierarchy.
  const cards=[
    mk('g2','Game Two','Game',0,{purposeIds:['p1']}),
    mk('arch-g','Archived Game','Game',1,{purposeIds:['arch-p']},true),
    mk('p1','Purpose One','Purpose',2,{roleIds:['r1']}),
    mk('loose-g','Loose Game','Game',3),
    mk('r1','Role One','Role',4),
    mk('g1','Game One','Game',5,{purposeIds:['p1']}),
    mk('arch-r','Archived Role','Role',6,{},true),
    mk('loose-p','Loose Purpose','Purpose',7),
    mk('arch-p','Archived Purpose','Purpose',8,{roleIds:['arch-r']},true),
    mk('r2','Role Two','Role',9),
    mk('other','Other Card','Note',10),
  ];
  state=emptyState(); state.onboarded=true; state.cards=cards;
  const ids=deckHierarchyCards().map(c=>c.id);
  const want='r1,p1,g2,g1,r2,loose-p,loose-g,other,arch-r,arch-p,arch-g';
  if (ids.join(',')!==want) throw new Error('deck hierarchy order '+ids.join(','));
  // Archived strictly last.
  if (ids.slice(-3).join(',')!=='arch-r,arch-p,arch-g') throw new Error('archived not last '+ids);
  // Stored order preserved (only a sibling tie-break: g2 order 0 before g1 order 5).
  if (cardById('g2').order!==0 || cardById('r1').order!==4) throw new Error('stored order changed');
  // Rendered rows: Open/Restore + Edit, no arrows / up / down actions.
  renderDeck();
  const listHtml=document.getElementById('deck-list').innerHTML;
  if (/data-act="(up|down)"/.test(listHtml) || listHtml.includes('↑') || listHtml.includes('↓'))
    throw new Error('move arrows still rendered');
  const edits=(listHtml.match(/data-act="edit"/g)||[]).length;
  if (edits!==cards.length) throw new Error('edit buttons '+edits+' != '+cards.length);
  const rendered=[...listHtml.matchAll(/data-act="edit" data-id="([^"]+)"/g)].map(m=>m[1]);
  if (!listHtml.includes('data-act="restore"') || !listHtml.includes('data-act="open"'))
    throw new Error('restore/open actions missing');
  if (rendered.join(',')!==want) throw new Error('rendered order '+rendered.join(','));
  // Legacy settings migrate: manual role sort -> attention,
  // deck session order -> hierarchy (settings + resumed session).
  const legacy=normalizeState({cards, onboarded:true,
    settings:{roleSort:'manual',sessionOrder:'deck',sessionScope:'game',gamesDefaultV34:true},
    session:{order:'deck',scope:'game',queueIds:['g1'],index:0}});
  if (legacy.settings.roleSort!=='attention') throw new Error('manual sort not migrated '+legacy.settings.roleSort);
  if (legacy.settings.sessionOrder!=='hierarchy') throw new Error('deck order not migrated '+legacy.settings.sessionOrder);
  if (legacy.session?.order!=='hierarchy') throw new Error('session deck order not migrated '+legacy.session?.order);
  if (ROLE_SORTS.includes('manual') || SESSION_ORDERS.includes('deck'))
    throw new Error('manual/deck order still offered');
  console.log('deck hierarchy regression: PASS', ids);
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// Manual-order UI and strings are gone.
for (const gone of ['value="manual"', 'value="deck"', 'roles.sortManual', 'session.orderDeck']) {
  if (html.includes(gone)) { console.error('index still contains ' + gone); process.exit(1); }
}
for (const code of ['en', 'zh-TW', 'ja', 'ko', 'th']) {
  const loc = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of ['deck.up', 'deck.down', 'roles.sortManual', 'session.orderDeck']) {
    if (k in loc) { console.error(code + ' still has ' + k); process.exit(1); }
  }
}
