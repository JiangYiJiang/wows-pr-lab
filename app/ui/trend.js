'use strict';
const {C,layout,inner}=require('./components');
const md=d=>d.slice(4,6)+'/'+d.slice(6);
function weeklyTrend(card,trend){
    card.section('七日走势');
    const y=card.y;
    const axisMax=Math.max(3000,Math.ceil(Math.max(...trend.map(v=>v.pr||0))/500)*500);
    const series=[['pr','每日平均 PR',C.cyan,axisMax],['wr','每日平均胜率',C.gold,100]];
    const x=i=>192+i*150;
    const top=y+48;
    card.box(layout.pad,y,inner,490);
    for(let i=0;i<=5;i++) {
      const level=top+i*54;
      card.parts.push(`<path d="M170 ${level}H1112" stroke="${C.line}" stroke-width="2"/>`);
      card.text(148,level+9,axisMax-i*axisMax/5,'caption',C.cyan,true);
      card.text(1132,level+9,(100-i*20)+'%','caption',C.gold);
    }
    trend.forEach(({key},i)=>{
      card.text(x(i),top+320,md(key),'label',C.text,'middle');
    });
    series.forEach(([field,label,color,max],j)=>{
      const lx=712+j*246;
      card.box(lx,y-50,36,6,color,3);
      card.text(lx+48,y-37,label,'label',color);
      const line=[],dots=[];
      let connected=false;
      trend.forEach((point,i)=>{
        const v=point[field];
        const ok=Number.isFinite(v);
        card.text(x(i),top+368+j*44,ok?(j?v.toFixed(1)+'%':v):'—','label',ok?color:C.dim,'middle',140,true);
        if (!ok) { connected=false; return; }
        const cy=top+270*(1-v/max);
        line.push((connected?'L':'M')+x(i)+' '+cy);
        connected=true;
        dots.push(`<circle cx="${x(i)}" cy="${cy}" r="${j?6:10}" fill="${color}" stroke="${C.bg2}" stroke-width="2"/>`);
      });
      if (line.length) card.parts.push(`<path d="${line.join(' ')}" stroke="${color}" stroke-width="5" stroke-linejoin="round" fill="none"/>`,...dots);
    });
    card.y+=490;
}
module.exports={weeklyTrend};
