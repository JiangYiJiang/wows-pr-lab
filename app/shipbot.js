'use strict';
const {frame,C}=require('./cardui');
const {esc,cut,Q,tierOf,renderPng,rainbow}=require('./card');
const {findBaseline}=require('./scorer');
const {buildShipDetail,CLASS_NAME}=require('./shipdetail');
const extra=require('./data/ship-search.json');

function normalize(name) {
  return String(name||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
}

function matchShip(name,meta) {
  const key=normalize(name);
  if (!key) return {error:'请填写舰名，例如 wws me ship 大和'};
  const literal=[],exact=[],partial=[];
  for (const [sid,m] of Object.entries({...extra,...meta})) {
    const item={sid:Number(sid),...m};
    if (sid===name || (m.idStr && normalize(m.idStr)===key)) return item;
    const names=[m.name,m.zh].filter(Boolean);
    if (names.some(v=>v.toLowerCase()===name.toLowerCase())) literal.push(item);
    const aliases=[...names,m.slug].map(normalize);
    if (aliases.includes(key)) exact.push(item);
    else if (aliases.some(x=>x.includes(key))) partial.push(item);
  }
  if (literal.length===1) return literal[0];
  if (exact.length===1) return exact[0];
  const candidates=exact.length?exact:partial;
  if (!candidates.length) return {error:'找不到该舰船，请检查亚服舰名或改用英文全名。'};
  return {error:['请用完整舰名或数字 ID 查询，例如 wws me ship '+candidates[0].sid,
    ...candidates.slice(0,8).map(s=>[s.zh,s.name,s.sid].filter(Boolean).join(' · '))].join('\n')};
}

const fmt=(n,d=0)=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const pct=n=>Number.isFinite(n)?fmt(n,2)+'%':'—';
const rate=v=>v?.shots?pct(100*v.hits/v.shots):'—';
function detailFor(ship,data,baseline,sigma) {
  const p=data.pvp;
  const base=findBaseline(baseline,ship);
  if (!base) return null;
  const row={sid:ship.sid,b:p.battles,wins:p.wins,dmg:p.damage_dealt,frags:p.frags,
    scout:p.damage_scouting,pot:p.art_agro+p.torpedo_agro,cap:p.capture_points,
    surv:p.survived_battles,xp:p.xp,pvp:p};
  if (['wins','dmg','frags','scout','pot','cap','surv'].some(k=>!Number.isFinite(row[k]))) return null;
  return buildShipDetail({row,meta:ship,base,sigma});
}

function shipCard(player,ship,data,detail) {
  const p=data.pvp;
  const pr=detail?.score.tShip;
  const ink=(v)=>detail?v:C.dim;
  const body=[],plain=[];
  function text(x,y,value,size=28,color=C.text,end=false) {
    body.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${size>=28?700:400}" fill="${color}" text-anchor="${end?'end':'start'}">${esc(String(value))}</text>`);
  }
  function rect(y,h,fill=C.card) {
    body.push(`<rect x="48" y="${y}" width="1184" height="${h}" rx="16" fill="${fill}"/>`);
  }
  const title=[ship.tier+' 级',CLASS_NAME[ship.type]||ship.type,ship.zh||ship.name].join('   ');
  text(52,57,'WOWS   /   ASIA     ·     单船随机战绩',26,C.cyan);
  text(48,131,cut(title,30),title.length>20?40:54);
  text(52,183,cut(player,25)+'    /    '+cut(ship.name||ship.idStr,32),28,C.dim);
  const band=pr>=2500;
  rect(216,86,band?'url(#rb)':C.card);
  const color=band?C.bg1:detail?Q.score(pr):C.dim;
  const label=detail?tierOf(pr).zh:'暂不评分';
  text(76,273,label,36,color);
  text(1204,273,'PR   '+(detail?pr:'—'),40,color,true);
  plain.push(player+' · '+title,label+'  PR '+(detail?pr:'—'));
  let y=370;
  function section(label) {
    text(52,y,label,34,C.cyan);
    plain.push(label);
    y+=28;
  }
  function line(values,cols,colors) {
    rect(y,62);
    values.forEach((v,i)=>text(cols[i],y+41,v,colors?28:25,colors?.[i]||C.dim,i>0));
    plain.push(values.join('  '));
    y+=66;
  }
  section('出击表现');
  const cols=[74,350,538,754,954,1202];
  line(['类型','场次','胜率','场均伤害','场均击沉','场均经验'],cols);
  for (const [name,m] of [['总体',p],['单野',data.pvp_solo],['双排',data.pvp_div2],['三排',data.pvp_div3]]) {
    const n=m?.battles;
    const wr=n?100*m.wins/n:NaN,dmg=n?m.damage_dealt/n:NaN,k=n?m.frags/n:NaN,xp=n?m.xp/n:NaN;
    line([name,fmt(n),pct(wr),fmt(dmg),fmt(k,2),fmt(xp)],cols,
      [C.text,...[Q.battles(n),Q.wr(wr),rainbow((dmg-20000)/100000),rainbow(k/2),Q.xp(xp)].map(c=>n?ink(c):C.dim)]);
  }
  y+=62;
  section('单场纪录与命中率');
  const records=[['最高伤害',fmt(p.max_damage_dealt)],['最多击沉',fmt(p.max_frags_battle)],['最高经验',fmt(p.max_xp)],
    ['主炮命中率',rate(p.main_battery)],['鱼雷命中率',rate(p.torpedoes)],['存活率',pct(100*p.survived_battles/p.battles)]];
  rect(y,212);
  records.forEach(([k,v],i)=>{
    const x=78+i%3*390,top=y+38+Math.floor(i/3)*98;
    text(x,top,k,24,C.dim);
    text(x,top+45,v,34,ink(C.text));
    plain.push(k+' '+v);
  });
  y+=276;
  if (detail) {
    section('七维对比');
    const grid=[74,462,732,1000,1204];
    line(['指标','个人','同船基准','差值','权重'],grid);
    for(const d of detail.dims) {
      const show=n=>Number.isFinite(n)?fmt(n,d.digits)+d.suffix:'—';
      const diff=d.actual-d.base;
      const shade=d.base>0?Q.z(d.z):C.dim;
      line([d.label,show(d.actual),show(d.base),d.base>0?(diff>0?'+':'')+show(diff):'—',d.weight+'%'],
        grid,[C.text,shade,C.dim,shade,C.text]);
    }
  } else {
    text(52,y,'评分数据不足，仅展示实际战绩。',26,C.dim);
  }
  return {svg:frame('ship',y+52,body.join('')),text:plain.join('\n')};
}

async function shipReport(target,name,{lookup,shipMeta,baseline,sigma,fetchShips}) {
  const ship=matchShip(name,shipMeta);
  if (ship.error) return {text:ship.error};
  const player=target.id?target:await lookup(target.nick);
  if (!player || (target.nick && player.name?.toLowerCase()!==target.nick.toLowerCase()))
    return {text:'找不到该玩家，请填写完整亚服昵称。'};
  const response=await fetchShips(player.id,ship.sid);
  if (!response) return {text:'WG 战绩接口暂不可用，请稍后重试。'};
  const data=response[player.id]?.find(s=>s.ship_id===ship.sid);
  if (!data?.pvp?.battles) return {text:player.name+' 没有可见的 '+(ship.zh||ship.name)+' 随机战记录。'};
  const {svg,text}=shipCard(player.name,ship,data,detailFor(ship,data,baseline,sigma));
  try { return {text,image:await renderPng(svg)}; }
  catch { return {text}; }
}
module.exports={shipReport,matchShip};
