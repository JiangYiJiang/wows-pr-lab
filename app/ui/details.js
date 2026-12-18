'use strict';
const {layout,C,pct,fmt,fit}=require('./components');
const {type}=require('../cardui');
function details(card,p,meta){
  const n=p.battles;
  if(!n)return;
  const avg=(v,d=0)=>fmt(v/n,d);
  const ratio=(v,t)=>t>0?pct(100*v/t):'—';
  const other=[['存活率',ratio(p.survived_battles,n)],['场均击落',avg(p.planes_killed,2)],
    ['场均潜伤',avg(p.art_agro+p.torpedo_agro)],['场均侦伤',avg(p.damage_scouting)],
    ['占领贡献',ratio(p.capture_points,p.team_capture_points)],['防御贡献',ratio(p.dropped_capture_points,p.team_dropped_capture_points)]];
  const best=[['击沉',p.max_frags_battle],['伤害',p.max_damage_dealt],['潜在伤害',p.max_total_agro],
    ['经验',p.max_xp],['侦察伤害',p.max_damage_scouting],['飞机击落',p.max_planes_killed]].map(([k,v])=>[k,fmt(v)]);
  const records=['max_frags','max_damage_dealt','max_total_agro','max_xp','max_scouting_damage','max_planes_killed']
    .map(key=>meta?.[p[key+'_ship_id']]);
  const accuracy=[['主炮',p.main_battery],['副炮',p.second_battery],['鱼雷',p.torpedoes]]
    .flatMap(([k,v])=>{
      const counts=v?.shots&&Number.isFinite(v.hits)?fmt(v.hits)+' / '+fmt(v.shots):'—';
      const compact=fit(counts,type.axis,234)===counts?counts:counts.replaceAll(',','').replace(' / ','/');
      return [[k,ratio(v?.hits,v?.shots)],['命中 / 发射',compact]];
    });
  card.section('详细数据');
  const y=card.y,w=(layout.width-layout.pad*2)/3;
  card.box(layout.pad,y,w*3,442);
  [['其他数据',other],['命中率',accuracy],['单场最高纪录',best]].forEach(([title,rows],j)=>{
    const x=layout.pad+j*w;
    if(j)card.box(x,y+24,2,394,C.line);
    card.text(x+24,y+51,title,'subtitle',C.cyan);
    card.lines.push(title);
    rows.forEach(([label,value],i)=>{
      const t=y+112+58*i,sub=j===1&&i%2;
      const ship=j===2&&records[i];
      const base=ship?t-10:t;
      card.text(x+24,base,label,sub?'axis':'label',C.dim);
      card.text(x+w-24,base,value,sub?'axis':'body',sub?C.dim:C.text,true,w-160,!sub);
      if(ship){
        card.text(x+w-24,base+25,ship.zh||ship.name,'axis',C.dim,true,w-48);
        card.lines.push(ship.zh||ship.name);
      }
      card.lines.push(label+'  '+value);
    });
  });
  card.y+=442;
}
module.exports={details};
