'use strict';
const {C,Q,layout,signed}=require('./components');
const axes=[['wr','取胜'],['output','输出'],['scout','情报'],['pressure','承压'],['control','控场']];
const scale=z=>.5+.5*Math.tanh(z/2);
function radar(card,random,ranked,{labels=['随机','排位'],dimensions=axes,title='五维表现',aside='标准分  ·  虚线为同船基准',normalize=scale,format=signed,paint=Q.z,delta}={}){
  const axesList=dimensions;
  const series=[[random,C.cyan,labels[0]],[ranked,C.gold,labels[1]]].filter(([d])=>axesList.some(([k])=>Number.isFinite(d?.[k])));
  if(!series.length)return;
  card.section(title,aside);
  const y=card.y,cx=layout.pad+276,cy=y+222;
  card.box(layout.pad,y,layout.width-2*layout.pad,430);
  const xy=(i,r)=>[cx+r*Math.sin(i*Math.PI*.4),cy-r*Math.cos(i*Math.PI*.4)];
  function polygon(radius,style){
    const points=axesList.map(([k],i)=>xy(i,radius(k)).join(',')).join(' ');
    card.parts.push(`<polygon points="${points}" ${style} stroke-linejoin="round"/>`);
  }
  for(const r of [38,76,114,152])polygon(()=>r,`fill="none" stroke="${r===76?C.dim2:C.line}" stroke-width="2" ${r===76?'stroke-dasharray="5 6"':''}`);
  axesList.forEach(([,name],i)=>{
    const [x,t]=xy(i,152),[lx,ly]=xy(i,191);
    card.parts.push(`<path d="M${cx} ${cy}L${x} ${t}" stroke="${C.line}" stroke-width="2"/>`);
    card.text(lx,ly+10,name,'label',C.text,'middle');
  });
  card.box(595,y+36,2,358,C.line);
  const dual=series.length>1;
  if(dual&&delta){
    card.text(1188,y+56,'A − B','label',C.dim,true);
    axesList.forEach(([key],i)=>{
      const a=random[key],b=ranked[key];
      const v=Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
      card.text(1188,y+116+i*66,v==null?'—':delta(v),'body',v>0?C.cyan:v<0?C.gold:C.dim,true,154,true);
    });
  }
  series.forEach(([dims,color,label],j)=>{
    const radius=k=>152*normalize(dims[k]);
    const present=k=>Number.isFinite(dims[k]);
    if(!axesList.every(([k])=>present(k))){
      // 不连接缺失轴，避免把未返回的指标画成平均表现。
      axesList.forEach(([key],i)=>{
        const next=axesList[(i+1)%5][0];
        if(present(key)&&present(next))card.parts.push(`<path d="M${xy(i,radius(key))} L${xy(i+1,radius(next))}" fill="none" stroke="${color}" stroke-width="4"/>`);
      });
    }else polygon(radius,`stroke="${color}" stroke-width="4" fill="${color}" fill-opacity=".16"`);
    const right=dual?(delta?884+j*145:1024+j*165):1188;
    card.box(right-(label.length===1?58:86),y+37,18,18,color,9);
    card.text(right,y+56,label,'label',color,true);
    card.lines.push(label+'  '+axesList.map(([k,n])=>n+' '+format(dims[k])).join('  '));
    axesList.forEach(([key,name],i)=>{
      const [x,t]=xy(i,radius(key)),v=dims[key],ty=y+116+i*66;
      if(present(key))card.parts.push(`<circle cx="${x}" cy="${t}" r="6" fill="${color}" stroke="${C.bg2}" stroke-width="2"/>`);
      if(!j){
        card.text(646,ty,name);
        if(i<4)card.box(646,ty+20,544,1,C.line);
      }
      if(!dual&&present(key)){
        card.box(746,ty-15,286,8,C.line,4);
        const dx=286*(normalize(v)-.5);
        card.box(889+Math.min(0,dx),ty-15,Math.abs(dx),8,paint(v),4);
        card.box(888,ty-22,2,22,C.dim,1);
      }
      card.text(right,ty,format(v),'subtitle',present(key)?paint(v):C.dim,true);
    });
  });
  card.y+=430;
}
module.exports={radar,axes};
