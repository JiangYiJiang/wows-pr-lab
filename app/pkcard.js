'use strict';
const {C,Q,layout,fmt,pct,signed,metric}=require('./ui/components');
const {duel}=require('./ui/compare');
const {radar,axes}=require('./ui/radar');
const {tierOf}=require('./ui/ratings');
const {scoreOf,model}=require('./pr3');
const {CLASS_NAME}=require('./shipdetail');
function pkCardSvg({a={},b={},l1={}},opt={}){
  const players=[a,b].map(p=>({...p,value:p.T,unit:'PR 3.0',ink:Q.score(p.T)}));
  const card=duel('compare','战绩对比',players,opt);
  const valid=players.every(p=>!p.hidden&&Number.isFinite(p.T));
  const desc=p=>p.hidden?'战绩隐藏':Number.isFinite(p.T)?tierOf(p.T).zh+(Number.isFinite(p.percentile)?'   ·   超过 '+pct(p.percentile)+' 的玩家':''):'暂不评分';
  const gap=a.T-b.T;
  card.note(valid?(gap?(gap>0?'A':'B')+' 领先 '+fmt(Math.abs(gap))+' PR':'双方 PR 相同')+'      ·      五维领先项   '+(l1.dimWinsA??0)+'  /  '+(l1.dimWinsB??0):'资料不全，暂不比较高低',C.cyan);
  const dims=players.map((p,i)=>p.hidden?null:Object.fromEntries(axes.map(([k])=>{
    const v=l1.dims?.find(d=>d.key===k)?.[i?'b':'a']??(Array.isArray(p.dims)?p.dims.find(d=>d.key===k)?.z:p.dims?.[k]);
    return [k,v];
  })));
  const labels=['A','B'];
  radar(card,...dims,{labels,delta:signed});
  const types=Object.entries(CLASS_NAME);
  const values=players.map(p=>p.hidden?null:Object.fromEntries((p.classes||[]).map(r=>[r.type,
    r.T??(Number.isFinite(r.zs)&&r.battles?Math.round(scoreOf(r.zs,model.knots.class)):null)])));
  radar(card,...values,{labels,dimensions:types,title:'舰种 PR',aside:'虚线为 1,400 PR',normalize:v=>Math.min(1,v/2800),format:fmt,paint:Q.score,delta:v=>(v>0?'+':'')+fmt(v)});
  card.section('账号概览');
  card.table(['项目','A','B'],[1,2,2],[
    ['评级',...players.map(desc)],
    ...[['计分场次','battles'],['计分舰船','shipsCount']].map(([name,k])=>[name,...players.map(p=>p.hidden?'—':fmt(p[k]))]),
    ...[['胜率','winrate'],['场均伤害','avgDamage'],['场均击沉','avgFrags'],['场均经验','avgXp']].map(([name,k])=>[name,...players.map(p=>p.hidden?'—':metric(k,p.pvp||{}))])
  ]);
  return card.finish().svg;
}
module.exports={pkCardSvg,PK_CARD_WIDTH:layout.width};
