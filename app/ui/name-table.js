'use strict';
const {layout,fit,C,inner}=require('./components');
const {type}=require('../cardui');

function wrap(value,width){
  const lines=[];
  let part='';
  for(const token of String(value||'—').match(/[A-Za-z0-9_]+|./gu)){
    if(part&&fit(part+token,type.body,width)!==part+token){
      lines.push(part.trim());
      part='';
    }
    part+=token;
    while(fit(part,type.body,width)!==part){
      const first=fit(part,type.body,width).slice(0,-1);
      lines.push(first);
      part=part.slice(first.length);
    }
  }
  if(part.trim())lines.push(part.trim());
  return lines;
}
function nameTable(card,labels,widths,rows,accent){
  function row(values,header=false){
    const lines=values.map((v,i)=>wrap(v,widths[i]-32));
    const h=header?60:28+Math.max(...lines.map(ls=>ls.length))*38;
    if(header)card.box(layout.pad,card.y,inner,h,C.line,12);
    else card.box(layout.pad,card.y+h-1,inner,1,C.line,0);
    let x=layout.pad+16;
    lines.forEach((parts,i)=>{
      const color=header?C.dim:accent.includes(i)?C.cyan:C.text;
      parts.forEach((line,j)=>card.text(x,card.y+h/2+10+38*(j-(parts.length-1)/2),
        line,header?'label':'body',color,false,widths[i]-32,!header&&accent.includes(i)));
      x+=widths[i];
    });
    card.y+=h;
    card.lines.push(values.join('   '));
  }
  row(labels,true);
  rows.forEach(values=>row(values));
}
module.exports={nameTable};
