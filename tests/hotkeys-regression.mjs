import fs from 'node:fs';
const fail=m=>{console.error(m);process.exit(1)};
const app=fs.readFileSync('js/app.js','utf8'), nau=fs.readFileSync('nautilus/app.js','utf8'),
 html=fs.readFileSync('index.html','utf8'), sw=fs.readFileSync('sw.js','utf8');
for(const x of ["APP_VERSION = '3.56.0'","HOTKEY_VIEWS","openCommandPalette","openHotkeyHelp","isTypingTarget","hotkeyGoAt","Alt+0–9","Ctrl/Cmd+K","wireHotkeys()"]) if(!app.includes(x)) fail('app '+x);
for(const x of ['id="command-dialog"','id="hotkeys-dialog"','id="btn-hotkeys"','aria-keyshortcuts="6"']) if(!html.includes(x)) fail('html '+x);
for(const x of ['wireRpgHotkeys','rpg-nautilus-hotkey','addBlock()']) if(!nau.includes(x)) fail('nau '+x);
if(!sw.includes('rpg-deck-v3-56-0')) fail('cache');
const codes=['en','zh-TW','zh-CN','ja','ko','th'], loc={};
for(const c of codes){loc[c]=JSON.parse(fs.readFileSync(`locales/${c}.json`,'utf8'));
 if(!loc[c]['app.version'].includes('3.56.0')) fail(c+' version');
 for(const k of ['hotkeys.title','hotkeys.tabs','hotkeys.palette','hotkeys.rate','tip.hotkeys']) if(!loc[c][k]) fail(c+' '+k);}
const keys=Object.keys(loc.en).sort();
for(const c of codes) if(JSON.stringify(Object.keys(loc[c]).sort())!==JSON.stringify(keys)) fail(c+' locale parity');
console.log('hotkeys ok',keys.length,'keys');
const css=fs.readFileSync('css/styles.css','utf8');
for(const x of ['hotkeyForTooltip','hotkeys.tooltip','g then']) if(!app.includes(x)) fail('tooltip hotkey '+x);
for(const x of ['hotkeyForTooltip','tipHotkey']) if(!nau.includes(x)) fail('nau tooltip '+x);
for(const x of ['.tabs{align-items:stretch}','align-self:stretch','.tabs .tab-settings-icon{flex:0 0 52px']) if(!css.includes(x)) fail('gear inline '+x);
for(const c of codes) if(!loc[c]['hotkeys.tooltip']?.includes('{keys}')) fail(c+' hotkeys.tooltip');
console.log('tooltip hotkeys + gear inline ok');
// v3.41 context priority
for(const x of ["addEventListener('keydown',handleHotkey,true)","currentView==='settings'&&key.startsWith('Arrow')","e.stopPropagation();hotkeyStep(1)","ArrowLeft/Right handled once"]) if(!app.includes(x)) fail('context '+x);
if(app.includes("stepCardsView(1); }")) fail('duplicate cards arrow step');
for(const x of ['e.altKey && /^[1-6]$/.test(e.key)','e.key.startsWith("Arrow")','ArrowRight")?1:-1']) if(!nau.includes(x)) fail('nau context '+x);
console.log('hotkey context priority ok');
