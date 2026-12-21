// Regression v3.43: Traditional Chinese tooltips in plain language a
// 12-year-old can follow: 為什麼/怎麼用/例子, short concrete example,
// no jargon, hotkeys preserved.
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const zh = JSON.parse(fs.readFileSync(root + 'locales/zh-TW.json', 'utf8'));
const en = JSON.parse(fs.readFileSync(root + 'locales/en.json', 'utf8'));
const tips = Object.keys(en).filter((k) => k.startsWith('tip.'));
if (tips.length < 50) throw new Error('tip count ' + tips.length);
const jargon = ['journal', 'tooltip', 'LLM', 'fork', '階層', '推導', '佇列',
  '脈絡', '範例牌組', '冷卻', '輪替', '核取方塊', '對話框', '抽屜'];
for (const k of tips) {
  const v = zh[k];
  if (!v) throw new Error('missing ' + k);
  const lines = v.split('\n');
  if (lines.length !== 3 || !lines[0].startsWith('為什麼：') ||
      !lines[1].startsWith('怎麼用：') || !lines[2].startsWith('例子：'))
    throw new Error(k + ' shape: ' + v);
  if (v.length > 180) throw new Error(k + ' too long ' + v.length);
  for (const j of jargon)
    if (v.includes(j)) throw new Error(k + ' jargon ' + j);
}
// Hotkeys / concrete numbers preserved.
for (const [k, need] of [['tip.hotkeys', '?'], ['tip.hotkeys', '1–6'],
  ['tip.hotkeys', 'Ctrl/Cmd+K'], ['tip.hotkeys', 'j／k'], ['tip.hotkeys', 'e '],
  ['tip.cardTodo', 'Enter'], ['tip.cardTodo', '45m'],
  ['tip.addRole', '9'], ['tip.fieldAddPurpose', '3'], ['tip.fieldAddGame', '3'],
  ['tip.fieldLinks', '9'], ['tip.fieldUnlink', '×'], ['tip.selfRating', '0–9']])
  if (!zh[k].includes(need)) throw new Error(k + ' missing ' + need);
// Nautilus zh tooltips: same plain shape.
const nau = fs.readFileSync(root + 'nautilus/translations.js', 'utf8');
const zhStart = nau.indexOf('tipToday: "為什麼');
const zhBlock = nau.slice(zhStart, nau.indexOf('\n    "zh-CN": {', zhStart));
const nauTips = [...zhBlock.matchAll(/(tip\w+): "((?:[^"\\]|\\.)*)"/g)];
if (nauTips.length < 30) throw new Error('nautilus zh tips ' + nauTips.length);
for (const [, k, raw] of nauTips) {
  const v = JSON.parse('"' + raw + '"');
  const lines = v.split('\n');
  if (lines.length !== 3 || !lines[0].startsWith('為什麼：') ||
      !lines[1].startsWith('怎麼用：') || !lines[2].startsWith('例子：'))
    throw new Error('nautilus ' + k + ' shape');
  for (const j of jargon)
    if (v.includes(j)) throw new Error('nautilus ' + k + ' jargon ' + j);
}
if (!zhBlock.includes('Enter') || !zhBlock.includes('Tab'))
  throw new Error('nautilus hotkeys lost');
console.log('zh-tooltip-plain regression: PASS');

// Simplified Chinese: same plain shape, 为什么/怎么用/例子, no jargon,
// and no Traditional-only vocabulary leaking through.
const cn = JSON.parse(fs.readFileSync(root + 'locales/zh-CN.json', 'utf8'));
for (const k of tips) {
  const v = cn[k];
  if (!v) throw new Error('zh-CN missing ' + k);
  const lines = v.split('\n');
  if (lines.length !== 3 || !lines[0].startsWith('为什么：') ||
      !lines[1].startsWith('怎么用：') || !lines[2].startsWith('例子：'))
    throw new Error('zh-CN ' + k + ' shape: ' + v);
  if (v.length > 180) throw new Error('zh-CN ' + k + ' too long ' + v.length);
  for (const j of ['journal', 'tooltip', 'LLM', '阶层', '推导', '队列',
    '脉络', '冷卻', '輪替', '核取方塊', '對話框', '抽屜', '設定', '檔案',
    '螢幕', '列印', '預設', '儲存', '匯入', '匯出', '連結', '點選'])
    if (v.includes(j)) throw new Error('zh-CN ' + k + ' jargon/trad ' + j);
}
for (const [k, need] of [['tip.hotkeys', '?'], ['tip.hotkeys', '1–6'],
  ['tip.hotkeys', 'Ctrl/Cmd+K'], ['tip.cardTodo', 'Enter'],
  ['tip.cardTodo', '45m'], ['tip.addRole', '9'], ['tip.selfRating', '0–9']])
  if (!cn[k].includes(need)) throw new Error('zh-CN ' + k + ' missing ' + need);
const cnStart = nau.indexOf('tipToday: "为什么');
const cnBlock = nau.slice(cnStart, nau.indexOf('\n    ja: {', cnStart));
const cnTips = [...cnBlock.matchAll(/(tip\w+): "((?:[^"\\]|\\.)*)"/g)];
if (cnTips.length < 30) throw new Error('nautilus zh-CN tips ' + cnTips.length);
for (const [, k, raw] of cnTips) {
  const v = JSON.parse('"' + raw + '"');
  const lines = v.split('\n');
  if (lines.length !== 3 || !lines[0].startsWith('为什么：') ||
      !lines[1].startsWith('怎么用：') || !lines[2].startsWith('例子：'))
    throw new Error('nautilus zh-CN ' + k + ' shape');
}
if (!cnBlock.includes('Enter') || !cnBlock.includes('Tab'))
  throw new Error('nautilus zh-CN hotkeys lost');
console.log('zh-CN tooltip-plain regression: PASS');

// v3.49 audit: mainland vocabulary across the whole zh-CN locale and
// the Nautilus zh-CN block — no Taiwan terms leaking through.
const taiwanTerms = ['封存', '还原', '目前', '备份档', '送出', '变更',
  '导航', '略过', '授权', '改作', '联络', '追踪', '日志', '阖上',
  '图示', '剪贴簿', '外挂', '排程', '即时', '空白键', '信件', '记号',
  '时间戳记', '接续', '区段', '冷却', '推导', '琥珀', 'to-do', 'chip',
  '只印', '存成', '保存空间', '日本语', '关机开关'];
const cnAll = JSON.stringify(cn);
const nauCn = nau.slice(nau.indexOf('"zh-CN": {'), nau.indexOf('\n    ja: {'));
for (const term of taiwanTerms) {
  if (cnAll.includes(term)) throw new Error('zh-CN taiwan term ' + term);
  if (nauCn.includes(term)) throw new Error('nautilus zh-CN taiwan term ' + term);
}
if (!cn['deck.archive'].includes('归档')) throw new Error('zh-CN archive term');
if (!nauCn.includes('已归档')) throw new Error('nautilus zh-CN archive term');
console.log('zh-CN mainland-vocab regression: PASS');
