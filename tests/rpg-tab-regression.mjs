// Regression: Roles/Attention/Deck merged into one RPG tab (v3.9.0).
// Tabs Today/RPG/Print/Settings; RPG panels Structure/Attention/Cards;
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
  // Legacy panel names in settings migrate; schema 12.
  for (const [legacy,want] of [['roles','structure'],['attention','attention'],['deck','cards'],['all','cards']]) {
    const s=normalizeState({cards,onboarded:true,settings:{rpgMode:legacy,gamesDefaultV34:true}});
    if (s.schemaVersion!==12 || s.settings.rpgMode!==want)
      throw new Error('migration '+legacy+' -> '+s.settings.rpgMode);
  }
  state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true}});
  selectedRoleId='r1'; selectedPurposeId='p1';
  // Structure: hierarchy, why matters, journal, last-update meta.
  setRpgMode('structure',false); renderRpg();
  if (document.getElementById('role-detail').hidden) throw new Error('structure hidden');
  if (!document.getElementById('rpg-attention-panel').hidden) throw new Error('attention panel visible');
  const detail=document.getElementById('role-detail').innerHTML;
  if (!detail.includes('difference') || !detail.includes('Game One') || !detail.includes('reflection'))
    throw new Error('structure detail incomplete');
  if (!document.getElementById('role-chips').innerHTML.includes('Role One'))
    throw new Error('left roles missing');
  // Attention panel: oldest-first list + self-rate row preserved.
  showView('attention'); // legacy destination
  if (rpgMode!=='attention' || document.getElementById('view-rpg').hidden)
    throw new Error('legacy attention did not open RPG attention');
  if (!document.getElementById('attention-list').innerHTML.includes('data-attention-self-rate'))
    throw new Error('attention self-rate missing');
  // Cards panel: archived restore + unattached badge preserved.
  showView('deck'); // legacy destination
  if (rpgMode!=='cards') throw new Error('legacy deck did not open RPG cards');
  const deck=document.getElementById('deck-list').innerHTML;
  if (!deck.includes('data-act="restore"') || !deck.includes('Unattached') || !deck.includes('Archived'))
    throw new Error('cards archived/unattached incomplete');
  showView('roles');
  if (rpgMode!=='structure') throw new Error('legacy roles did not open structure');
  console.log('rpg-tab regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
const tabs=[...html.matchAll(/data-view="([^"]+)"/g)].map(m=>m[1]);
if (tabs.join(',')!=='today,rpg,print,settings') { console.error('tabs '+tabs); process.exit(1); }
for (const gone of ['view-roles','view-attention','view-deck','data-view="roles"','data-view="attention"','data-view="deck"']) {
  if (html.includes(gone) || source.includes(gone)) { console.error('still contains '+gone); process.exit(1); }
}
for (const need of ['data-rpg-mode="structure"','data-rpg-mode="attention"','data-rpg-mode="cards"','id="rpg-attention-panel"','id="rpg-cards-panel"']) {
  if (!html.includes(need)) { console.error('missing '+need); process.exit(1); }
}
let firstKeys=null;
for (const code of ['en','zh-TW','ja','ko','th']) {
  const d=JSON.parse(fs.readFileSync(root+`locales/${code}.json`,'utf8'));
  const keys=Object.keys(d).sort().join(',');
  if (!firstKeys) firstKeys=keys; else if (keys!==firstKeys) { console.error(code+' locale parity'); process.exit(1); }
  for (const k of ['nav.rpg','rpg.modeStructure','rpg.modeAttention','rpg.modeCards','guide.rpg.title','attention.waiting','deck.restore','deck.unattached'])
    if (!(k in d)) { console.error(code+' missing '+k); process.exit(1); }
  for (const k of ['nav.roles','nav.attention','nav.deck','guide.roles.title','guide.attention.title'])
    if (k in d) { console.error(code+' still has '+k); process.exit(1); }
}
