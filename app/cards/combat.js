'use strict';
const {Card,C,fmt,stamp}=require('../ui/components');
const {distribution}=require('../ui/charts');
const {CLASS_NAME}=require('../shipdetail');
const roman='0 I II III IV V VI VII VIII IX X XI'.split(' ');
const {radar}=require('../ui/radar');
const {details}=require('../ui/details');
const {modeRows,fromWG,row}=require('./modes');

function modes(card,rows,dual=false){
  card.section('模式战绩',rows[3]?.T!=null?(dual?'排位 PR 及五维参照随机战基准':'排位 PR 参照随机战基准'):'');
  card.battles('模式',rows,true);
}

function playerCard({player={},score,metaWarning,realm},opt={}){
  const card=new Card('player'),s=score||{};
  const meta=[player.id,player.clan&&'['+player.clan+']',player.created&&'注册于 '+stamp(player.created*1000).slice(0,10)];
  card.header(player.name||player.nickname||'未知玩家','账号总览',meta.filter(Boolean).join('    ·    '),realm);
  card.banner(s.T,'可评分数据不足');
  card.metrics({...player.pvp,z:s.dims});
  if(metaWarning)card.note(metaWarning,C.gold);
  radar(card,s.dims);
  if(player.modes)modes(card,player.modes);
  if(s.classes?.length){
    card.section('舰种战绩');
    card.battles('舰种',s.classes.map(r=>({...r,name:CLASS_NAME[r.type]||r.type})),true);
  }
  if(s.tiers?.length){
    card.section('等级战绩');
    card.battles('等级',s.tiers.map(r=>({...r,name:(roman[r.tier]||r.tier)+' 级'})),true);
  }
  distribution(card,opt.dist,s);
  const time=new Date(opt.queriedAt).getTime();
  if(Number.isFinite(time))card.note('查询时间  '+stamp(time)+'  UTC+8');
  return card.finish();
}

function playerCardSvg(payload,opt){return playerCard(payload,opt).svg;}

function shipCard(player,ship,data,detail){
  const card=new Card('ship'),p=data.pvp||{};
  card.header(ship.zh||ship.name||ship.idStr,p.battles?'单船随机战绩':'单船排位战绩',
    [player,(roman[ship.tier]||ship.tier)+' 级',CLASS_NAME[ship.type]||ship.type,ship.zh&&ship.name].filter(Boolean).join('    ·    '));
  const sid=data.ship_id??ship.sid;
  const rows=modeRows([{...data,ship_id:sid}],{[sid]:ship},'ship');
  if(p.battles){
    card.banner(detail?.score.tShip,'可评分数据不足');
    card.metrics(fromWG('总体',p,!detail));
    radar(card,detail?.abilities);
  }else{
    card.banner(rows[3].T,'可评分数据不足');
    card.metrics(rows[3]);
  }
  modes(card,rows);
  details(card,p.battles?p:data.rank_solo);
  return card.finish();
}
function recentCard(name,rank,range,{totals,modeRows,rating,rankedRating,radar:randomRadar,random,ranked}){
  const card=new Card('recent');
  card.header(name,(rank?'排位':'随机')+'近期战绩',range);
  const selected=rank?rankedRating:rating;
  card.banner(selected?.T,'可评分数据不足');
  const top=row('总体',totals[rank?4:0],selected);
  card.metrics({...top,unrated:false});
  card.lines.push('总体  '+top.battles+'  '+top.winrate.toFixed(2)+'%');
  radar(card,randomRadar?.dims,rankedRating?.dims);
  modes(card,modeRows,true);
  const lists=[['单船随机数据',random,rating],['单船排位数据',ranked,rankedRating]];
  for(const [title,ships,pr] of rank?lists.reverse():lists){
    if(!ships.length)continue;
    card.section(title,ships.length+' 艘'+(pr?'  ·  计分 '+fmt(pr.battles)+' 场':''));
    card.battles('舰船',ships,true);
  }
  return card.finish();
}
module.exports={playerCard,playerCardSvg,shipCard,recentCard,fromWG};
