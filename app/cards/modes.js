'use strict';
const {displayScore}=require('../pr3');
const modes=['pvp_solo','pvp_div2','pvp_div3','rank_solo'];
const names=['单排','双排','三排','排位'];
const fields=['battles','wins','damage_dealt','frags','xp','survived_battles'];
function row(name,[n,w,d,f,x,s],rating){
  if(!n)return {name,unrated:true};
  return {name,battles:n,winrate:100*w/n,avgDamage:d/n,avgFrags:f/n,avgXp:x/n,
    survival:100*s/n,T:rating?.T,unrated:!rating};
}
function fromWG(name,p,unrated=false){
  return {...row(name,fields.map(k=>p?.[k])),unrated};
}
function modeRows(ships,meta,scope='account'){
  return modes.map((key,i)=>{
    const active=ships.filter(s=>s[key]?.battles>0);
    const totals=fields.map(k=>active.reduce((a,s)=>a+s[key][k],0));
    const rows=active.map(s=>({sid:s.ship_id,...s[key]}));
    return row(names[i],totals,displayScore(rows,meta,scope));
  });
}
module.exports={row,fromWG,modeRows,modes,names};
