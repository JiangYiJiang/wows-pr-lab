'use strict';
const {renderPng}=require('./card');
const {shipCard}=require('./cards/combat');
const {model}=require('./pr3');
const {buildShipDetail}=require('./shipdetail');

const {matchShip}=require('./shipnames');

function detailFor(ship,data,baseline,sigma,all,allMeta) {
  const p=data.pvp;
  const base=model.base[ship.sid];
  if (!base) return null;
  const row={split:data,sid:ship.sid,b:p.battles,wins:p.wins,dmg:p.damage_dealt,frags:p.frags,
    scout:p.damage_scouting,pot:p.art_agro+p.torpedo_agro,cap:p.capture_points,
    surv:p.survived_battles,xp:p.xp,pvp:p};
  if (['wins','dmg','frags','scout','pot','cap','surv'].some(k=>!Number.isFinite(row[k]))) return null;
  const rows=all.filter(s=>s.ship_id!==ship.sid).map(s=>({sid:s.ship_id,split:s}));
  return buildShipDetail({row,rows,allMeta,meta:ship,base,sigma});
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
  if (!data?.pvp?.battles && !data?.rank_solo?.battles) return {text:player.name+' 没有可见的 '+(ship.zh||ship.name)+' 战绩。'};
  const {svg,text}=shipCard(player.name,ship,data,data.pvp?.battles?detailFor(ship,data,baseline,sigma,response[player.id],shipMeta):null);
  try { return {text,image:await renderPng(svg)}; }
  catch { return {text}; }
}
module.exports={shipReport,matchShip};
