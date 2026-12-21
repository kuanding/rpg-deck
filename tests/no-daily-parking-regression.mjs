// Regression: daily/parking （每日/停車） removed entirely (v3.8.0).
// All live Games rotate regardless of legacy card.active; archived are
// excluded/restorable; legacy Daily-only scopes migrate to Games;
// legacy active field preserved in data/export.
// Run: node tests/no-daily-parking-regression.mjs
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
const context={console,process,setTimeout,clearTimeout,Intl,Date,Math,JSON,Map,Set,Promise,
 document:{getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},
  querySelector(){return null;},querySelectorAll(){return[];},addEventListener(){},createElement(){return new El();},activeElement:null},
 window:{matchMedia:()=>({matches:false}),getSelection:()=>({toString:()=>''})},
 matchMedia:()=>({matches:false}),navigator:{languages:['en'],language:'en',storage:{}},
 localStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{origin:'http://x'},
 crypto:{randomUUID:()=>'id-'+Math.random().toString(36).slice(2)},
 CSS:{escape:s=>String(s)},Blob:class{},URL};
context.globalThis=context; vm.createContext(context);
const driver=`
;(async () => {
  locale = ${JSON.stringify(en)}; localeCode = 'en';
  const mk=(id,title,category,active,archived=false)=>normalizeCard({id,active,archived,
    sourceLocale:'en',texts:{en:{title,category,front:'f',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:[],purposeIds:[]},journal:[]});
  const cards=[
    mk('g-off','Formerly Parked Game','Game',false),
    mk('g-on','Formerly Daily Game','Game',true),
    mk('g-arch','Archived Game','Game',false,true),
    mk('r1','Role One','Role',false),
    mk('p1','Purpose One','Purpose',false),
  ];
  // Legacy field preserved exactly.
  if (cards[0].active!==false || cards[1].active!==true) throw new Error('legacy active not preserved');
  // Legacy Daily-only settings + session migrate to Games; schema 13.
  const legacy=normalizeState({cards, onboarded:true,
    settings:{sessionScope:'daily',gamesDefaultV34:true},
    session:{order:'attention',scope:'daily',queueIds:['g-off','g-on'],index:0}});
  if (legacy.schemaVersion!==16) throw new Error('schema '+legacy.schemaVersion);
  if (legacy.settings.sessionScope!=='game') throw new Error('settings scope '+legacy.settings.sessionScope);
  if (legacy.session?.scope!=='game') throw new Error('session scope '+legacy.session?.scope);
  if (SESSION_SCOPES.includes('daily')) throw new Error('daily scope still offered');
  state=legacy;
  // All live Games rotate regardless of legacy flag; archived excluded.
  const gameIds=sessionScopeCards('game').map(c=>c.id).sort().join(',');
  if (gameIds!=='g-off,g-on') throw new Error('games scope '+gameIds);
  const rot=rotationInfo();
  if (rot.total!==2 || rot.waiting!==2) throw new Error('rotation '+JSON.stringify(rot));
  const queue=buildSessionQueue('attention','game').sort().join(',');
  if (queue!=='g-off,g-on') throw new Error('queue '+queue);
  // Print: all live cards, or Games only; archived never prints.
  document.getElementById('print-scope').value='all';
  let printIds=printCards().map(c=>c.id).sort().join(',');
  if (printIds!=='g-off,g-on,p1,r1') throw new Error('print all '+printIds);
  document.getElementById('print-scope').value='game';
  printIds=printCards().map(c=>c.id).sort().join(',');
  if (printIds!=='g-off,g-on') throw new Error('print games '+printIds);
  // No daily/parking badges in Purpose / Role / Game rendering.
  renderDeck(); renderRoles(); renderAttention();
  const rendered=document.getElementById('purpose-list').innerHTML
    + document.getElementById('role-detail').innerHTML
    + document.getElementById('game-list').innerHTML;
  if (/parking|>daily<|>parking</i.test(rendered)) throw new Error('daily/parking badge rendered');
  if (document.getElementById('game-list').innerHTML.includes('Archived'))
    throw new Error('archived card cluttering Game view');
  renderArchivedSettings();
  if (!document.getElementById('archived-cards').innerHTML.includes('data-type-act="restore"'))
    throw new Error('archived restore missing in Settings');
  console.log('no-daily-parking regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// Removed UI + strings in every locale.
for (const gone of ['value="daily"', 'ie-active', 'f-active', 'card.daily',
    'session.scopeDaily', 'print.dailyOnly', 'deck.daily', 'deck.parking']) {
  if (html.includes(gone)) { console.error('index still contains ' + gone); process.exit(1); }
}
for (const code of ['en','zh-TW','ja','ko','th']) {
  const d = JSON.parse(fs.readFileSync(root + `locales/${code}.json`, 'utf8'));
  for (const k of ['deck.daily','deck.parking','card.daily','print.dailyOnly','session.scopeDaily']) {
    if (k in d) { console.error(code + ' still has ' + k); process.exit(1); }
  }
  if ((d.template || []).some((c) => 'active' in c)) {
    console.error(code + ' template still carries active'); process.exit(1);
  }
}
if (!source.includes('schemaVersion: 16')) { console.error('export schema not 16'); process.exit(1); }
