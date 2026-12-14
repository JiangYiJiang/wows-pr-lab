// 生成可复查的本地样张，不读取玩家数据、不发送消息。
import fs from 'node:fs';
import { renderPng,playerCardSvg } from '../app/card.js';
import { computeFleet } from '../app/valuation.js';
import { valuationCardSvg } from '../app/valuationcard.js';
import { valPkCardSvg } from '../app/valpkcard.js';
import { pkCardSvg } from '../app/pkcard.js';
import { commands,guide } from '../app/wws.mjs';
import { helpCardSvg } from '../app/helpcard.js';
import { dailyCard } from '../app/dailycard.mjs';
import ui from '../app/cardui.js';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

const dir=new URL('../data/',import.meta.url);
fs.mkdirSync(dir,{recursive:true});
const table=JSON.parse(fs.readFileSync(new URL('../app/data/valuation.json',import.meta.url))).ships;
const sample=(name,step)=>({player:{name,id:2000000000+step},source:'official-played',
  ...computeFleet(Object.keys(table).filter((_,i)=>i%step===0),table)});
const a=sample('Ocean_Atlas',6),b=sample('BlueOcean',10);
const rows=['Sailor_01','BlueOcean','Captain_03','NorthStar'].map((name,i)=>({
  name,pr:[2656,1921,1456,865][i],total:[12-i*2,8-i*2,880000-i*150000,10-i*2,16600-i*3000,0]}));
const trend=[1450,1870,1695,2150,1890,2310,2010].map((pr,i)=>({
  key:String(20261214+i),pr,wr:[51,63,48,57,52,71,59][i]}));
const valuation=valuationCardSvg(a);
const cards={
  valuation,vpk:valPkCardSvg(a,b),
  pk:pkCardSvg({a:{name:a.player.name,T:2660},b:{name:b.player.name,T:1850}}),
  help:helpCardSvg(commands),guide:helpCardSvg(commands,guide),
  player:playerCardSvg({player:{...a.player,pvp:{winrate:64,avgDamage:98230,avgXp:1718,avgFrags:1.3}},
    score:{T:2660,battles:5000,shipsCount:55,percentile:99,dims:{dmg:0.4,frags:0.35}}}),
  daily:dailyCard('20261214',{rows}).svg,weekly:dailyCard('20261220',{rows,trend}).svg,
};
for (const [name,svg] of Object.entries(cards)) {
  fs.writeFileSync(new URL(name+'-preview.png',dir),await renderPng(svg));
}
const crops=[];
for(const n of [1,2,3]){
  const png=await renderPng(valuation,n);
  crops.push({input:await sharp(png).extract({left:54,top:453,width:570,height:140}).toBuffer(),left:0,top:(n-1)*140});
}
await sharp({create:{width:570,height:420,channels:3,background:'black'}})
  .composite(crops).png().toFile(fileURLToPath(new URL('compare-detail.png',dir)));
const icons=['player','port','compare','assets','recent','daily','weekly','help'];
const labels=['战绩','港口','战绩对比','估值对比','近期','日报','周报','帮助'];
const legend=['红','橙','黄','绿','深绿','蓝','紫','深紫','炫彩'];
const sheet=`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="460">
<defs>${ui.defs}</defs><rect width="100%" height="100%" fill="${ui.C.bg2}"/>
${icons.map((icon,i)=>`<g transform="translate(${-1084+i*154} 0)">${ui.logo(icon,108,50)}</g>
<text x="${94+i*154}" y="211" font-size="26" text-anchor="middle" fill="${ui.C.text}">${labels[i]}</text>`).join('')}
${ui.palette.map((color,i)=>`<rect x="${40+134*i}" y="286" width="124" height="52" rx="12" fill="${color}"/>
<text x="${102+134*i}" y="392" font-size="28" text-anchor="middle" fill="${color}">${legend[i]}</text>`).join('')}</svg>`;
fs.writeFileSync(new URL('style-preview.png',dir),await renderPng(sheet));
