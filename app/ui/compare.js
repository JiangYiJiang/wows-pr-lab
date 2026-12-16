'use strict';
const {Card,C,layout,inner,fmt,stamp}=require('./components');
const colors=[C.cyan,C.gold];
function duel(kind,title,players,options){
  const card=new Card(kind);
  card.header(title,'双人对比','查询时间  '+stamp(Number(options.queriedAt||Date.now()))+'  UTC+8');
  card.panels(2,222,(i,x,y,width)=>{
    const p=players[i],color=colors[i];
    card.box(x,y+28,42,40,color,10,.16);
    card.text(x+10,y+58,i?'B':'A','label',color,false,40,true);
    card.text(x+60,y+58,p.name||'未知玩家','subtitle',C.text,false,width-60);
    card.text(x,y+102,[p.id,p.source].filter(Boolean).join('   ·   '),'caption',C.dim,false,width);
    card.text(x,y+180,p.hidden?'战绩隐藏':fmt(p.value),'hero',p.hidden?C.dim:p.ink||color,false,width-120);
    card.text(x+width,y+176,p.hidden?'':p.unit,'label',color,true);
  });
  return card;
}
function compareRows(card,title,rows,{mixed=false,unit='',format=fmt}={}){
  card.section(title,unit);
  const y=card.y,h=82;
  card.box(layout.pad,y,inner,68+h*rows.length);
  const text=(x,t,v,color=C.dim,max=240,heading=false)=>card.text(x,t,v,heading?'label':'body',color,true,max,!heading);
  for(const [i,v] of ['A','B',mixed?'差值':'A − B'].entries())text([492,948,1208][i],y+46,v,colors[i],240,true);
  rows.forEach(([label,a,b],i)=>{
    const top=y+68+i*h,t=top+51;
    if(i%2===0)card.box(layout.pad,top,inner,h,C.card,0);
    card.text(72,t,label,'body',C.text,false,200);
    text(492,t,format(a),C.cyan);
    text(948,t,format(b),C.gold);
    const valid=Number.isFinite(a)&&Number.isFinite(b)&&!mixed;
    const diff=valid?a-b:null;
    text(1208,t,valid?(diff>0?'+':'')+format(diff):'—',diff>0?C.cyan:diff<0?C.gold:C.dim);
    const w=202,x=522;
    card.box(x,t-16,w,12,C.line,6);
    if(valid&&a+b>0){
      const split=w*a/(a+b);
      if(split)card.box(x,t-16,split,12,C.cyan,5);
      if(split<w)card.box(x+split,t-16,w-split,12,C.gold,5);
    }
  });
  card.y+=68+h*rows.length;
}
module.exports={duel,compareRows};
