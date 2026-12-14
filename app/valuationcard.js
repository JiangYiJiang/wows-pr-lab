'use strict';
const {C,esc,cut,num}=require('./card');
const {layout,type,frame}=require('./cardui');
const {CHARTS}=require('./portchart');
const {qrSvg,qrDefs}=require('./qrcode');

function valuationCardSvg(d,opt={}) {
  const {pad,gap,width,radius}=layout;
  const inner=width-2*pad, col=(inner-gap)/2;
  const p=d.player||{}, s=d.summary||{}, name=p.name||'未知玩家';
  const ships=(d.ships||[]).filter(x=>x.dv>0).sort((a,b)=>b.dv-a.dv);
  const total=s.total||0;
  const amt=n=>num(Math.round(n));
  const when=t=>new Date(Number(t)+28800000).toISOString().slice(0,16).replace('T',' ');
  const snap=d.snapshotAt||d.auth?.snapshotAt;
  const source=d.source==='official-port'?'实时港口':d.source==='official-snapshot'?
    '港口快照'+(snap?' '+when(snap*1000):''):'仅出战船只';
  const body=[];
  const rect=(x,y,w,h,fill,r=radius)=>body.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  const text=(x,y,v,size=type.row,color=C.text,end=false,bold=false)=>
    body.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold?700:400}" text-anchor="${end?'end':'start'}" fill="${color}">${esc(String(v))}</text>`);
  text(pad,61,'WOWS  /  ASIA     ·     港口估值',26,C.cyan,false,true);
  text(pad,137,cut(name,26),name.length>18?44:type.title,C.text,false,true);
  text(pad,186,(p.id||'—')+'    /    '+source+'    /    查询于 '+when(opt.queriedAt||Date.now()),type.note,C.dim);
  rect(pad,222,inner,190,'#14263c');
  const kpis=[['总估值 · 达布隆',amt(total),C.gold],['已计价舰船',ships.length+' 艘',C.cyan],['单船均值',ships.length?amt(total/ships.length):'—','#c2acff']];
  kpis.forEach(([label,value,color],i)=>{
    const x=[82,566,914][i];
    text(x,282,label,28,'#bed0e4');
    text(x,360,value,i?type.value:58,color,false,true);
  });
  const groups=CHARTS.map(({keyFn,label})=>{
    const map=new Map();
    for(const ship of ships) {
      const key=keyFn(ship);
      const row=map.get(key)||{name:key,value:0,count:0};
      row.value+=ship.dv;
      row.count++;
      map.set(key,row);
    }
    const rows=[...map.values()].sort((a,b)=>b.value-a.value);
    if(rows.length>6){
      const tail=rows.splice(5);
      rows.push({name:'其余合计',value:tail.reduce((a,r)=>a+r.value,0),count:tail.reduce((a,r)=>a+r.count,0)});
    }
    return {label,rows};
  });
  let y=436;
  for(let k=0;k<4;k+=2){
    const h=98+Math.max(1,groups[k].rows.length,groups[k+1].rows.length)*74;
    for(const i of [k,k+1]){
      const x=pad+(i%2)*(col+gap);
      const {label,rows}=groups[i];
      const accent=[C.gold,C.cyan,'#c1a5ff','#65e1bd'][i];
      rect(x,y,col,h,C.card);
      text(x+24,y+50,label,32,accent,false,true);
      text(x+col-24,y+48,'折合达布隆   /   占比',22,C.dim,true);
      if(!rows.length) text(x+24,y+116,'暂无计价数据',26,C.dim);
      rows.forEach((row,j)=>{
        const top=y+108+74*j;
        const share=total?row.value/total:0;
        text(x+24,top,row.name);
        text(x+220,top,row.count+' 艘',23,C.dim,true);
        text(x+414,top,amt(row.value),28,C.text,true,true);
        text(x+col-24,top,(100*share).toFixed(1)+'%',26,accent,true,true);
        rect(x+24,top+18,col-48,8,C.line,4);
        rect(x+24,top+18,Math.min(1,share)*(col-48),8,accent,4);
      });
    }
    y+=h+gap;
  }
  const bottom=Math.max(360,102+ships.slice(0,5).length*60);
  rect(pad,y,inner,bottom,C.card);
  text(76,y+56,'高价值舰船',type.section,C.text,false,true);
  text(864,y+54,'达布隆',type.note,C.dim,true);
  ships.slice(0,5).forEach((ship,i)=>{
    const yy=y+116+i*60;
    text(76,yy,'0'+(i+1),26,C.cyan);
    text(144,yy,cut(ship.name||String(ship.sid),16),28,C.text,false,true);
    text(642,yy,ship.typeCn||'—',24,C.dim,true);
    text(864,yy,amt(ship.dv),30,C.gold,true,true);
  });
  const qr=qrSvg('https://pr.wows-tool.top/api/port/login?to='+encodeURIComponent('/valuation?q='+encodeURIComponent(name)),{x:946,y:y+40,size:236});
  body.push(qr.svg);
  text(1172,y+322,'扫码授权 WG 账号',25,C.dim,true);
  y+=bottom;
  text(pad,y+52,'1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭 = 1,500 银币',24,C.dim);
  return frame('port',y+90,body.join(''),qrDefs());
}
module.exports={valuationCardSvg};
