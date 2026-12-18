'use strict';
const {C,layout,fmt,pct,inner}=require('./components');

function distribution(card,dist,score,height=316){
  const baseline=height-68;
  const {t,f}=dist||{};
  if(!t?.length||t.length!==f?.length||!Number.isFinite(score.T))return;
  const peak=Math.max(...f);
  if(!(peak>0))return;
  card.section('PR 分布',Number.isFinite(score.percentile)?'超过 '+pct(score.percentile)+' 的玩家':'');
  const left=layout.pad+32,right=layout.width-left,y=card.y;
  const max=Math.max(t.at(-1),Math.ceil(score.T/1000)*1000);
  const x=v=>left+(right-left)*v/max;
  card.box(layout.pad,y,inner,height);
  const path=t.map((v,i)=>(i?'L':'M')+x(v)+' '+(y+baseline-(baseline-80)*f[i]/peak)).join('');
  card.parts.push(`<path d="${path}V${y+baseline}H${left}Z" fill="url(#rb)" opacity=".12"/>
    <path d="${path}" fill="none" stroke="url(#rb)" stroke-width="4"/>`);
  card.box(left,y+baseline,right-left,2,C.line);
  for(let i=0;i<=5;i++)card.text(x(max*i/5),y+height-28,Math.round(max*i/5),'axis',C.dim,i===5);
  for(const [v,label,color,dy] of [[1400,'中位 1,400',C.dim,44],[score.T,'你的 PR  '+fmt(score.T),C.cyan,Math.abs(x(score.T)-x(1400))<220?80:44]]){
    card.parts.push(`<path d="M${x(v)} ${y+dy+12}V${y+baseline}" stroke="${color}" stroke-width="2" stroke-dasharray="6 6"/>`);
    card.text(x(v),y+dy,label,'caption',color,x(v)>right-230,260,true);
  }
  card.y+=height;
}
function tierHistogram(card,rows){
  const values=rows.map(r=>r.battles);
  const max=Math.max(1,...values.filter(Number.isFinite));
  const y=card.y,x=layout.pad+24,step=(inner-48)/rows.length;
  card.box(layout.pad,y,inner,430);
  for(let i=0;i<=4;i++)card.box(x,y+66+i*75,inner-48,2,C.line,1);
  rows.forEach(({name,battles},i)=>{
    const cx=x+(i+.5)*step,h=battles?300*battles/max:0;
    const color=battles===max?C.gold:C.cyan;
    if(h)card.box(cx-step*.29,y+366-h,step*.58,h,color,Math.min(8,h/2));
    card.text(cx,y+350-h,fmt(battles),'axis',h?color:C.dim,'middle',step,true);
    card.text(cx,y+407,name.replace(' 级',''),'caption',C.dim,'middle',step);
  });
  card.y+=430;
}
function classPie(card,rows){
  const colors=[C.gold,C.cyan,C.violet,'#48d9ac',C.pink];
  const y=card.y,cx=layout.pad+230,cy=y+195,r=165;
  const total=rows.reduce((n,row)=>n+(row.battles||0),0);
  card.box(layout.pad,y,inner,390);
  const point=a=>[cx+r*Math.sin(a),cy-r*Math.cos(a)].join(' ');
  let angle=0;
  if(!total){
    card.parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.line}"/>`);
    card.text(cx,cy+10,'暂无数据','body',C.dim,'middle');
  }
  rows.forEach(({name,battles},i)=>{
    const color=colors[i],value=battles||0;
    const part=total?value/total:0;
    if(part===1){
      card.parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`);
    }else if(part>0){
      const end=angle+Math.PI*2*part;
      const path=`M${cx} ${cy} L${point(angle)} A${r} ${r} 0 ${part>.5?1:0} 1 ${point(end)} Z`;
      card.parts.push(`<path d="${path}" fill="${color}" stroke="${C.bg2}" stroke-width="${Math.min(3,part*r*3)}"/>`);
      angle=end;
    }
    const base=y+65+i*70,share=total?pct(part*100):'—';
    card.box(532,base-21,22,22,value?color:C.line,5);
    card.text(576,base,name,'body',value?C.text:C.dim);
    card.text(974,base,total?fmt(value)+' 场':'—','body',C.dim,true);
    card.text(1184,base,share,'subtitle',value?color:C.dim,true);
    if(i<rows.length-1)card.box(532,base+23,652,1,C.line);
    card.lines.push([name,fmt(battles),share].join('  '));
  });
  card.y+=390;
}
module.exports={distribution,tierHistogram,classPie};
