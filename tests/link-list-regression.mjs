// Regression: link pickers show every option (v3.11.0).
// 8 Roles / all Purposes render; CSS has no truncating inner scroll,
// two columns on desktop, visible dialog scrollbar, sticky actions.
// Run: node tests/link-list-regression.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const source = fs.readFileSync(root + 'js/app.js', 'utf8');
const css = fs.readFileSync(root + 'css/styles.css', 'utf8');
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
  const mk=(id,title,category,links={})=>normalizeCard({id,sourceLocale:'en',
    texts:{en:{title,category,whyMatters:'',front:'f',back:'',obstacle:'',ifThen:''}},
    links:{roleIds:links.roleIds||[],purposeIds:links.purposeIds||[]},journal:[]});
  const cards=[];
  for (let i=1;i<=8;i++) cards.push(mk('r'+i,'Role Number '+i,'Role'));
  for (let i=1;i<=11;i++) cards.push(mk('p'+i,'Purpose Number '+i,'Purpose',{roleIds:['r1']}));
  cards.push(mk('g1','Game One','Game',{purposeIds:['p1']}));
  state=normalizeState({cards,onboarded:true,settings:{gamesDefaultV34:true}});
  const count=(html)=> (html.match(/type="checkbox"/g)||[]).length;
  // Purpose editor (dialog + inline): all 8 Roles.
  const purpose=state.cards.find(c=>c.id==='p1');
  renderLinkEditor('f',purpose,'Purpose');
  let list=document.getElementById('f-links').innerHTML;
  if (count(list)!==8) throw new Error('dialog roles '+count(list));
  for (let i=1;i<=8;i++) if (!list.includes('Role Number '+i)) throw new Error('missing role '+i);
  renderLinkEditor('ie',purpose,'Purpose');
  if (count(document.getElementById('ie-links').innerHTML)!==8) throw new Error('inline roles');
  // Game editor: all 11 Purposes. Role editor: all 11 Purposes.
  const game=state.cards.find(c=>c.id==='g1');
  renderLinkEditor('f',game,'Game');
  list=document.getElementById('f-links').innerHTML;
  if (count(list)!==11) throw new Error('game purposes '+count(list));
  // Purpose editor second list: all Games, capped selection applies.
  renderLinkEditor('f',purpose,'Purpose');
  if (count(document.getElementById('f-game-links').innerHTML)!==1) throw new Error('purpose games list');
  const sel={mode:'roles',ids:['r1','r2'],gameIds:['g1']};
  if (validateLinkSelection(purpose,sel)) throw new Error('purpose both-sides validate');
  applyLinkSelection(purpose,sel);
  if (!purpose.links.roleIds.includes('r2')) throw new Error('purpose roles not applied');
  if (!game.links.purposeIds.includes('p1')) throw new Error('purpose games not applied');
  if (!validateLinkSelection(purpose,{mode:'roles',ids:['r1'],gameIds:['g1','x','y']}))
    throw new Error('purpose games cap not validated');
  const role=state.cards.find(c=>c.id==='r1');
  renderLinkEditor('ie',role,'Role');
  if (count(document.getElementById('ie-links').innerHTML)!==11) throw new Error('role purposes');
  console.log('link-list regression: PASS');
})().catch(e=>{console.error(e);process.exit(1);});
`;
vm.runInContext(source+driver, context, {filename:'app.js'});
// CSS: final link-list rules must not truncate; desktop two columns;
// visible scrollbar + sticky actions; mobile one column.
const tail = css.slice(css.indexOf('v3.12: link pickers'));
for (const need of ['max-height:none','overflow:visible',
  'grid-template-columns:repeat(2,minmax(0,1fr))',
  'scrollbar-gutter:stable','::-webkit-scrollbar',
  '.editor-actions','position:sticky']) {
  if (!tail.includes(need)) { console.error('css missing '+need); process.exit(1); }
}
if (/\.link-list\{[^}]*max-height:(?!none)/.test(tail)) {
  console.error('link-list still truncates'); process.exit(1);
}
for (const need of ['id="f-links" class="link-list"','id="ie-links" class="link-list"','editor-actions']) {
  if (!html.includes(need)) { console.error('html missing '+need); process.exit(1); }
}
