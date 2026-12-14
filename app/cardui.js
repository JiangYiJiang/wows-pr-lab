'use strict';

const C = {
  bg1: '#0a0f1a',
  bg2: '#0d1526',
  card: 'rgba(255,255,255,0.035)',
  line: 'rgba(255,255,255,0.09)',
  line2: 'rgba(255,255,255,0.055)',
  text: '#e8eef7',
  dim: '#a8b9cf',
  dim2: '#92a3ba',
  cyan: '#4cc9f0',
  violet: '#8b7cf6',
  gold: '#e8b455',
  pink: '#ff7ab8',
  bad: '#ff7a59',
};

/** 全局字号表：三张卡片（战绩 / PK / 估值）共用，改这里就一起变 */
const F = {
  time: 12.5,   // 查询时间（带 letter-spacing 0.6）
  meta: 14.5,   // 区服 — account_id
  note: 13.5,   // 次要说明行（工会、注册时间、数据来源）
  label: 12.5,  // 小标签、表头
  tiny: 11.5,   // 最小注（轴刻度、英文缩写、页脚）
  section: 16,  // 段标题（700 + letter-spacing 1）
  row: 15,      // 表格主值（700）；同行的名称用 15 常规
  rowDim: 13,   // 表格次要列
  hero: 46,     // 卡片主数字
  heroSm: 30,   // 次主数字（PR 分）
  kpi: 26,      // KPI 数字
};

// 保留渲染主机默认字体，普通文字 400，强调文字 700。
const layout = { width:1280, pad:48, gap:16, radius:20 };
const type = { title:60, value:48, section:36, row:28, note:24 };
const palette = ['#ff696f','#ff9e54','#ffda56','#86e970','#25c68b','#60adff','#d69aff','#a676ff','url(#rb)'];
const spectrum = ['#ff91bc','#d1a1ff','#89caff','#48f4ee','#81ffbd','#dafa89'];
const gradient = (id,colors)=>`<linearGradient id="${id}">${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const defs = gradient('rb',spectrum)+gradient('uiRail',palette.slice(0,8));
const glyphs = {
  ship:'M12 52L48 40L84 52L70 73H26Z M48 41V71 M29 45V30H67V45 M48 30V14L65 19L48 24 M16 82Q24 75 32 82T48 82T64 82T80 82',
  player:'M13 53L48 40L83 53L69 73H27Z M48 41V72 M28 46V32H68V46 M40 32V21H56V32 M19 82H77',
  port:'M48 31V79M30 42H66 M16 55Q20 74 48 80Q76 74 80 55 M14 66L16 54L28 58 M68 58L80 54L82 66 M48 15a8 8 0 1 0 .1 0',
  compare:'M15 34H80L62 16 M81 62H16L34 80',
  assets:'M48 17V80 M27 80H69 M14 30H82 M25 30L12 59H38Z M71 30L58 59H84Z',
  help:'M48 28Q32 16 12 22V72Q32 66 48 78Q64 66 84 72V22Q64 16 48 28V78 M23 37L36 40 M60 40L73 37',
  recent:'M16 46A32 32 0 1 1 23 68 M16 46L9 30 M16 46L32 38 M48 29V49L62 58',
  daily:'M17 25H79V79H17Z M17 41H79 M32 16V32 M64 16V32 M35 59L45 68L62 50',
  weekly:'M16 17V78H82 M24 61L42 43L56 52L80 24 M64 24H80V40',
};
function logo(kind) {
  const size=108, top=32;
  if (!glyphs[kind]) throw Error('Unknown card icon');
  return `<g transform="translate(${layout.width-layout.pad-size} ${top}) scale(${size/120})">
    <rect x="2" y="2" width="116" height="116" rx="32" fill="#13263d" stroke="#31516d" stroke-width="2"/>
    <path transform="translate(12 12)" d="${glyphs[kind]}" fill="none" stroke="url(#rb)" stroke-linecap="round" stroke-linejoin="round" stroke-width="5"/>
  </g>`;
}
function frame(kind,height,content,extra='') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${height}">
    <defs>${defs}${extra}</defs><rect width="100%" height="100%" fill="#0d1526"/>
    <rect width="100%" height="6" fill="url(#uiRail)"/>${logo(kind)}${content}</svg>`;
}
module.exports={C,F,layout,type,palette,defs,logo,frame};
