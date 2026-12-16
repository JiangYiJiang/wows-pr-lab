'use strict';
const {C,layout,fmt}=require('./ui/components');
const {port,rates}=require('./ui/ports');
const {duel,compareRows}=require('./ui/compare');
function valPkCardSvg(a,b,opt={}){
  const players=[port(a),port(b)];
  const [left,right]=players,mixed=left.full!==right.full;
  const card=duel('assets','港口估值对比',players,opt);
  const diff=left.value-right.value;
  const ids=new Set(left.ships.map(s=>s.sid));
  const common=right.ships.filter(s=>ids.has(s.sid)).length;
  const ratio=Math.max(left.value,right.value)/Math.min(left.value,right.value);
  const result=mixed?'统计范围不同，不比较高低':!diff?'总估值相同':
    (diff>0?'A':'B')+' 领先 '+fmt(Math.abs(diff))+' 达布隆'+(Number.isFinite(ratio)?'   ·   '+ratio.toFixed(2)+' 倍':'');
  card.note(result+'      ·      共同计价 '+common+' 艘',mixed?C.gold:C.cyan);
  for(const [key,label] of [['type','舰种估值'],['kind','计价货币']]){
    const maps=players.map(p=>new Map(p.groups.find(g=>g.key===key).rows.map(r=>[r.name,r.value])));
    const names=[...new Set(maps.flatMap(m=>[...m.keys()]))];
    if(names.length)compareRows(card,label,names.map(n=>[n,...maps.map(m=>Math.round(m.get(n)||0))]),{mixed,unit:'折合达布隆'});
  }
  compareRows(card,'船池概览',[['计价舰船数',...players.map(p=>p.count)],['单船均值',...players.map(p=>p.average)],
    ['最高单船估值',...players.map(p=>Math.round(p.ships[0]?.dv||0))]],{mixed});
  card.note(rates);
  return card.finish().svg;
}
module.exports={valPkCardSvg,VPK_CARD_WIDTH:layout.width};
