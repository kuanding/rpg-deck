// Regression v3.44: Nautilus todo row shows only a compact kind dot
// (R/P/G, + unlinked); name/details/actions expand in popover/sheet.
import fs from 'node:fs';
const root=new URL('..',import.meta.url).pathname;
const nau=fs.readFileSync(root+'nautilus/app.js','utf8');
const css=fs.readFileSync(root+'nautilus/styles.css','utf8');
const app=fs.readFileSync(root+'js/app.js','utf8');
const tr=fs.readFileSync(root+'nautilus/translations.js','utf8');
for(const n of ['rpg-kind-dot','openLinkPopover','closeLinkPopover','rpg-link-popover',
  'rpg-nautilus-open-card','aria-haspopup','aria-expanded','dataset.hotkey = "Alt+L"',
  'rpgOpenCard','rpgCardDetails','tipOpenCard'])
  if(!nau.includes(n)) throw new Error('nautilus missing '+n);
if(nau.includes('rpg-link-unlink')) throw new Error('row unlink button remains');
if(/chip\.textContent\s*=\s*\n?\s*kindLabel/.test(nau)) throw new Error('card name still in row chip');
for(const n of ['.rpg-link-popover','kind-role','kind-purpose','kind-game',
  'bottom:calc(12px + env(safe-area-inset-bottom))','width:44px;min-width:44px;max-width:44px'])
  if(!css.includes(n)) throw new Error('css missing '+n);
if(!app.includes("data.type === 'rpg-nautilus-open-card'")||!app.includes('gotoCard(cardById(data.cardId))'))
  throw new Error('parent open-card handler missing');
for(const k of ['rpgOpenCard','rpgCardDetails','tipOpenCard'])
  if((tr.match(new RegExp(k+':','g'))||[]).length!==6) throw new Error('locale count '+k);
console.log('compact-link-indicator ok');
