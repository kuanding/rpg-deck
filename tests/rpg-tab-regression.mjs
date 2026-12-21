// Regression: Role/Purpose/Game are top tabs (v3.12.0).
// Tabs Today/RPG/Print/Settings; sub-tabs Role/Purpose/Game;
// legacy view/settings names migrate; archived/unattached preserved.
// Run: node tests/rpg-tab-regression.mjs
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
  const mk=(id,title,category,links={},archived=false,why='')=>normalizeCard({id,archived,
    sourceLocale:'en',texts:{en:{title,category,whyMatters:why,front:'f',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},
    journal:id==='p1'?[{id:'j1',createdAt:new Date().toISOString(),text:'reflection'}]:[]});
  const cards=[mk('r1','Role One','Role'),mk('p1','Purpose One','Purpose',{roleIds:['r1']},false,'difference'),
    mk('g1','Game One','Game',{purposeIds:['p1']}),mk('loose','Loose Game','Game'),
    mk('arch','Archived Game','Game',{},true)];
  // Legacy panel names in settings migrate; schema 13.
  for (const [legacy,want] of [['roles','role'],['structure','role'],['attention','game'],['deck','role'],['cards','role'],['all','role'],['purpose','purpose'],['game','game']]) {
    const s=normalizeState({cards,onboarded:true,settings:{rpgMode:legacy,gamesDefaultV34:true}});
    if (s.schemaVersion!==17 || s.settings.rpgMode!==want)
      throw new Error('migration '+legacy+' -> '+s.settings.rpgMode);
  }
  state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true}});
  selectedRoleId='r1'; selectedPurposeId='p1';
  const filtered=normalizeState({cards,onboarded:true,settings:{rpgMode:'attention',attentionFilter:'purpose',gamesDefaultV34:true}});
  if (filtered.settings.rpgMode!=='purpose') throw new Error('attention filter migration');
  // Role tab: hierarchy, why matters, journal, last-update meta.
  showView('role');
  if (document.getElementById('view-role').hidden) throw new Error('role view hidden');
  if (!document.getElementById('view-purpose').hidden) throw new Error('purpose view visible');
  const detail=document.getElementById('role-detail').innerHTML;
  if (!detail.includes('difference') || !detail.includes('Game One') || !detail.includes('reflection') || /data-hier-act="(view-card|edit|journal)"/.test(detail) || detail.includes('Games 1/2'))
    throw new Error('role detail incomplete');
  if (!document.getElementById('role-chips').innerHTML.includes('Role One'))
    throw new Error('left roles missing');
  // Purpose view: why matters, linked Role/Game chips, journal.
  showView('purpose');
  const purposes=document.getElementById('purpose-list').innerHTML;
  const purposeDetail=document.getElementById('purpose-detail').innerHTML;
  if (!purposes.includes('Purpose One') || !purposeDetail.includes('difference') ||
      !purposeDetail.includes('data-kind="role"') ||
      !purposeDetail.includes('data-kind="game"') || !purposeDetail.includes('reflection'))
    throw new Error('purpose view incomplete');
  // Game view via legacy attention: self-rate, linked Purpose,
  // archived excluded from Game list; restore lives in Settings.
  showView('attention');
  if (rpgMode!=='game' || document.getElementById('view-game').hidden)
    throw new Error('legacy attention did not open Game cards');
  const games=document.getElementById('game-list').innerHTML;
  const gameDetail=document.getElementById('game-detail').innerHTML;
  if (!gameDetail.includes('data-attention-self-rate') || !gameDetail.includes('data-kind="purpose"') ||
      /data-type-act="(edit|journal|open|restore|archive)"/.test(games) ||
      !games.includes('Unattached') || games.includes('Archived Game') || !games.includes('Waiting'))
    throw new Error('game view incomplete');
  selectedArchivedId='arch'; renderArchivedSettings();
  if (!document.getElementById('archived-detail').innerHTML.includes('data-type-act="restore"'))
    throw new Error('restore missing from Settings archived detail');
  selectedGameId=null;
  showView('deck');
  if (rpgMode!=='role' || document.getElementById('view-role').hidden) throw new Error('legacy deck did not open Role tab');
  showView('roles');
  if (rpgMode!=='role') throw new Error('legacy roles did not open Role tab');
  showView('game'); showView('rpg');
  if (document.getElementById('view-game').hidden) throw new Error('legacy rpg did not return to last tab');
  // Bidirectional chips: Purpose -> Role/Game, Game -> Purpose.
  gotoCard(state.cards.find(c=>c.id==='p1'));
  if (document.getElementById('view-purpose').hidden) throw new Error('goto purpose');
  gotoCard(state.cards.find(c=>c.id==='g1'));
  if (document.getElementById('view-game').hidden) throw new Error('goto game');
  gotoCard(state.cards.find(c=>c.id==='r1'));
  if (document.getElementById('view-role').hidden) throw new Error('goto role');
  // Legacy Print destination opens Settings (Print section lives there).
  showView('print');
  if (document.getElementById('view-settings').hidden)
    throw new Error('legacy print did not open Settings');
  console.log('rpg-tab regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
const tabs=[...html.matchAll(/data-view="([^"]+)"/g)].map(m=>m[1]);
if (tabs.join(',')!=='today,role,purpose,game,settings') { console.error('tabs '+tabs); process.exit(1); }
for (const gone of ['view-roles','view-attention','view-deck','view-print','view-rpg','data-view="rpg"','data-rpg-mode','data-view="roles"','data-view="attention"','data-view="deck"','data-view="print"']) {
  if (html.includes(gone) || source.includes(gone)) { console.error('still contains '+gone); process.exit(1); }
}
for (const need of ['id="view-role"','id="view-purpose"','id="view-game"','id="rpg-purpose-panel"','id="rpg-game-panel"','id="settings-print"','id="print-layout"','id="print-scope"','id="print-sides"','id="btn-print"','id="f-game-links"','id="ie-game-links"']) {
  if (!html.includes(need)) { console.error('missing '+need); process.exit(1); }
}
let firstKeys=null;
for (const code of ['en','zh-TW','ja','ko','th']) {
  const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
  const keys=Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys=keys; else if (keys!==firstKeys) { console.error(code+' locale parity'); process.exit(1); }
  for (const k of ['nav.role','nav.purpose','nav.game','guide.rpg.title','attention.waiting','deck.restore','deck.unattached','hierarchy.attachGamesToPurpose'])
    if (!(k in d)) { console.error(code+' missing '+k); process.exit(1); }
  for (const k of ['nav.roles','nav.attention','nav.deck','nav.rpg','tip.rpg','rpg.modeRole','guide.roles.title','guide.attention.title','rpg.modeStructure','rpg.modeAttention','rpg.modeCards'])
    if (k in d) { console.error(code+' still has '+k); process.exit(1); }
}

const settingsAt=html.indexOf('id="view-settings"'), printAt=html.indexOf('id="settings-print"');
if (!(settingsAt>-1 && printAt>settingsAt)) { console.error('print section not in Settings'); process.exit(1); }
