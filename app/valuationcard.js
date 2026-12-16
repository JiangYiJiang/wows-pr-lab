'use strict';
const {Card,C,fmt,pct,stamp}=require('./ui/components');
const {port,breakdown,rates}=require('./ui/ports');
function valuationCardSvg(data,opt={}){
  const card=new Card('port');
  const {name,id,source,value,count,average,groups,ships}=port(data);
  card.header(name||'未知玩家','港口估值',[id,source,'查询时间  '+stamp(Number(opt.queriedAt||Date.now()))+'  UTC+8'].filter(Boolean).join('    ·    '));
  card.grid([['总估值 · 达布隆',fmt(value),C.gold],['已计价舰船',fmt(count)+' 艘',C.cyan],['单船均值',fmt(average),C.text]],3,true);
  card.section('估值构成','折合达布隆');
  breakdown(card,groups,value);
  if(count){
    card.section('高价值舰船','按单船估值排序');
    card.table(['舰船','舰种','折合达布隆','估值占比'],[420,220,290,254],
      ships.slice(0,5).map(s=>[s.name||String(s.sid),s.typeCn||'—',[fmt(s.dv),C.gold],[value?pct(100*s.dv/value):'—',C.cyan]]));
  }
  card.note(rates);
  return card.finish().svg;
}
module.exports={valuationCardSvg};
