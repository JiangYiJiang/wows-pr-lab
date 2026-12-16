'use strict';
const {C,layout,fmt,pct}=require('./components');

function distribution(card,dist,score){
  const {t,f}=dist||{};
  if(!t?.length||t.length!==f?.length||!Number.isFinite(score.T))return;
  const peak=Math.max(...f);
  if(!(peak>0))return;
  card.section('PR 分布',Number.isFinite(score.percentile)?'超过 '+pct(score.percentile)+' 的玩家':'');
  const left=layout.pad+32,right=layout.width-left,y=card.y;
  const max=Math.max(t.at(-1),Math.ceil(score.T/1000)*1000);
  const x=v=>left+(right-left)*v/max;
  card.box(layout.pad,y,layout.width-2*layout.pad,316);
  const path=t.map((v,i)=>(i?'L':'M')+x(v)+' '+(y+248-168*f[i]/peak)).join('');
  card.parts.push(`<path d="${path}V${y+248}H${left}Z" fill="url(#rb)" opacity=".12"/>
    <path d="${path}" fill="none" stroke="url(#rb)" stroke-width="4"/>`);
  card.box(left,y+248,right-left,2,C.line);
  for(let i=0;i<=5;i++)card.text(x(max*i/5),y+288,Math.round(max*i/5),'axis',C.dim,i===5);
  for(const [v,label,color,dy] of [[1400,'中位 1,400',C.dim,44],[score.T,'你的 PR  '+fmt(score.T),C.cyan,Math.abs(x(score.T)-x(1400))<220?80:44]]){
    card.parts.push(`<path d="M${x(v)} ${y+dy+12}V${y+248}" stroke="${color}" stroke-width="2" stroke-dasharray="6 6"/>`);
    card.text(x(v),y+dy,label,'caption',color,x(v)>right-230,260,true);
  }
  card.y+=316;
}
module.exports={distribution};
