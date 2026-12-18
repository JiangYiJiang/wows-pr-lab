'use strict';
const {Card,C,fmt,pct,stamp,inner,layout}=require('../ui/components');
const {frame}=require('../cardui');
const {CLASS_NAME}=require('../shipdetail');
const {radar}=require('../ui/radar');
const {details}=require('../ui/details');
const {distribution,tierHistogram,classPie}=require('../ui/charts');
const {names}=require('./modes');

const order=['AirCarrier','Battleship','Cruiser','Destroyer','Submarine'];
const levels='I II III IV V VI VII VIII IX X XI'.split(' ');
const fixed={wrapNames:false};
const date=t=>t?stamp(t*1000).slice(0,10):'';
const sum=(rows,value)=>rows.reduce((n,r)=>n+(value(r)||0),0);

function performance(card,p,tiers){
  const deaths=p.battles-p.survived_battles;
  const count=sum(tiers,t=>t.battles);
  const average=sum(tiers,t=>t.battles*t.tier)/count;
  const cells=[
    ['平均等级',fmt(average,2)],['击沉 / 阵亡',deaths>0?fmt(p.frags/deaths,2):'—'],
    ['场均发现',fmt(p.ships_spotted/p.battles,2)],['胜局存活率',p.wins?pct(100*p.survived_wins/p.wins):'—'],
    ['胜场',fmt(p.wins)],['击沉总数',fmt(p.frags)],['存活场次',fmt(p.survived_battles)],
    ['胜局存活场次',fmt(p.survived_wins)]
  ];
  card.section('战斗表现');
  card.grid(cells.map(([k,v])=>[k,v,v==='—'?C.dim:C.cyan]),4);
}

function infoCard({player,score:s,metaWarning,realm},{detail:p,meta,dist}){
  const columns=Array.from({length:3},()=>new Card('info'));
  const [left,middle,right]=columns;
  const tiers=levels.map((name,i)=>({...s.tiers?.find(t=>t.tier===i+1),name:name+' 级'}));
  const classes=order.map(type=>({...s.classes?.find(c=>c.type===type),name:CLASS_NAME[type]}));
  const modes=names.map((name,i)=>({...player.modes?.[i],name}));
  const top=[...(s.ships||[])].sort((a,b)=>b.battles-a.battles).slice(0,10);
  const identity=[player.id,player.clan&&'['+player.clan+']',player.created&&'注册于 '+date(player.created),
    player.lastBattle&&'最后战斗 '+date(player.lastBattle)];
  left.header(player.name||player.nickname||'未知玩家','详细随机战绩',identity.filter(Boolean).join('    ·    '),realm);
  middle.y=48;
  middle.metrics({...player.pvp,z:s.dims});
  right.y=48;
  right.banner(s.T,'可评分数据不足',inner-144);
  const note=metaWarning||'计分舰船 '+fmt(s.shipsCount)+' 艘    ·    计分场次 '+fmt(s.battles)+' 场';
  right.text(layout.pad,180,note,'caption',metaWarning?C.gold:C.dim,false,inner-144);
  right.lines.push(note);

  // 每栏宽度与竖版卡一致，固定三个图表和三张战绩表的起点。
  for(const col of columns)col.y=212;
  radar(left,s.dims);
  distribution(middle,dist,s,430);
  right.section('等级出场分布','按计分场次统计');
  tierHistogram(right,tiers);

  const tableStart=Math.max(...columns.map(col=>col.y));
  for(const col of columns)col.y=tableStart;
  left.section('模式战绩','排位 PR 参照随机战基准');
  left.battles('模式',modes,true,false,{...fixed,rowHeight:76.8});
  details(left,p,meta);
  performance(left,p,tiers);

  middle.section('舰种战绩');
  middle.battles('舰种',classes,true,false,fixed);
  middle.section('常用舰船','按计分场次排列  ·  前 10 艘');
  middle.battles('舰船',top.map(r=>({name:r.name||String(r.sid),battles:r.battles,winrate:100*r.wins/r.battles,
    avgDamage:r.dmg/r.battles,avgFrags:r.frags/r.battles,avgXp:r.xp/r.battles,T:r.tShip})),true,false,{...fixed,rowHeight:70});

  right.section('等级战绩');
  right.battles('等级',tiers.slice().reverse(),true,false,fixed);
  right.section('舰种出场占比','按计分场次统计');
  classPie(right,classes);

  const width=layout.width*3;
  const content=columns.map((card,i)=>'<g transform="translate('+i*layout.width+' 0)">'+card.parts.join('')+'</g>').join('');
  return {svg:frame('info',2160,content,'',width),text:columns.flatMap(c=>c.lines).join('\n')};
}
module.exports={infoCard};
