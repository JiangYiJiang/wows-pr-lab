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

// 保留渲染主机默认字体，普通文字 400，强调文字 700。
const layout = { width:1280, pad:48, gap:16, radius:20 };
const type = { title:60, hero:52, metric:44, section:36, subtitle:30, body:28, label:26, caption:24, axis:22 };
const palette = ['#ff696f','#ff9e54','#ffda56','#86e970','#25c68b','#60adff','#d69aff','#a676ff','url(#rb)'];
const spectrum = ['#ff91bc','#d1a1ff','#89caff','#48f4ee','#81ffbd','#dafa89'];
const gradient = (id,colors)=>`<linearGradient id="${id}">${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const defs = gradient('rb',spectrum)+gradient('uiRail',palette.slice(0,8));
const glyphs = {
  rank:'M27 15H69V35Q68 54 48 62Q28 54 27 35Z M27 23H13Q13 46 29 46 M69 23H83Q83 46 67 46 M48 62V79 M31 80H65 M39 34L46 41L58 28',
  ships:'M14 26L32 19L50 26L43 39H21Z M46 53L64 46L82 53L75 66H53Z M32 20V12 M64 47V39 M14 51H33 M18 63H34 M17 78H80',
  search:'M62 62L82 82 M70 41A29 29 0 1 0 12 41A29 29 0 1 0 70 41 M27 42H55 M41 28V56',
  info:'M14 80H82 M21 66V43H32V66 M43 66V16H54V66 M65 66V30H76V66',
  oper:'M14 74L36 63L60 74L82 63V21L60 32L36 21L14 32Z M36 21V63 M60 32V74 M24 44L48 55L72 43',
  cw:'M17 14L38 23L73 62 M79 14L58 23L23 62 M15 16L24 37L61 74 M81 16L72 37L35 74 M17 55L41 79 M79 55L55 79 M28 68L15 81 M68 68L81 81',
  clan:'M48 12L79 24V44Q79 69 48 84Q17 69 17 44V24Z M32 43L48 32L64 43 M32 57L48 46L64 57',
  online:'M48 54V81 M40 81H56 M48 38A8 8 0 1 0 48 54A8 8 0 1 0 48 38 M32 28Q16 46 32 64 M64 28Q80 46 64 64 M22 16Q-2 46 22 76 M74 16Q98 46 74 76',
  ship:'M12 52L48 40L84 52L70 73H26Z M48 41V71 M29 45V30H67V45 M48 30V14L65 19L48 24 M16 82Q24 75 32 82T48 82T64 82T80 82',
  player:'M13 53L48 40L83 53L69 73H27Z M48 41V72 M28 46V32H68V46 M40 32V21H56V32 M19 82H77',
  port:'M48 31V79M30 42H66 M16 55Q20 74 48 80Q76 74 80 55 M14 66L16 54L28 58 M68 58L80 54L82 66 M48 15a8 8 0 1 0 .1 0',
  compare:'M15 34H80L62 16 M81 62H16L34 80',
  assets:'M48 17V80 M27 80H69 M14 30H82 M25 30L12 59H38Z M71 30L58 59H84Z',
  names:'M12 18H52L84 50L50 84L12 46Z M26 32A6 6 0 1 0 38 32A6 6 0 1 0 26 32 M38 54L54 38 M48 64L64 48',
  help:'M48 28Q32 16 12 22V72Q32 66 48 78Q64 66 84 72V22Q64 16 48 28V78 M23 37L36 40 M60 40L73 37',
  recent:'M16 46A32 32 0 1 1 23 68 M16 46L9 30 M16 46L32 38 M48 29V49L62 58',
  daily:'M17 25H79V79H17Z M17 41H79 M32 16V32 M64 16V32 M35 59L45 68L62 50',
  weekly:'M16 17V78H82 M24 61L42 43L56 52L80 24 M64 24H80V40',
};
function logo(kind,width=layout.width) {
  const size=108, top=32;
  if (!glyphs[kind]) throw Error('Unknown card icon');
  return `<g transform="translate(${width-layout.pad-size} ${top}) scale(${size/120})">
    <rect x="2" y="2" width="116" height="116" rx="32" fill="#13263d" stroke="#31516d" stroke-width="2"/>
    <path transform="translate(12 12)" d="${glyphs[kind]}" fill="none" stroke="url(#rb)" stroke-linecap="round" stroke-linejoin="round" stroke-width="5"/>
  </g>`;
}
function frame(kind,height,content,extra='',width=layout.width) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>${defs}${extra}</defs><rect width="100%" height="100%" fill="#0d1526"/>
    <rect width="100%" height="6" fill="url(#uiRail)"/>${logo(kind,width)}${content}</svg>`;
}
module.exports={C,layout,type,palette,defs,logo,frame};
