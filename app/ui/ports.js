'use strict';
const {stamp,fmt,C,layout}=require('./components');
const {CHARTS}=require('../portchart');
const rates='1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭 = 1,500 银币';
function port(data){
  const ships=(data.ships||[]).filter(s=>s.dv>0).sort((a,b)=>b.dv-a.dv);
  const total=data.summary?.total||0;
  const snap=data.snapshotAt||data.auth?.snapshotAt;
  const source=data.source==='official-port'?'实时港口':data.source==='official-snapshot'?
    '港口快照'+(snap?' '+stamp(snap*1000):''):'仅出战船只';
  const groups=CHARTS.map(({label,keyFn,key})=>{
    const map=new Map();
    for(const ship of ships){
      const name=keyFn(ship);
      const item=map.get(name)||{name,count:0,value:0};
      item.count++;
      item.value+=ship.dv;
      map.set(name,item);
    }
    return {key,label,rows:[...map.values()].sort((a,b)=>b.value-a.value)};
  });
  return {...data.player,source,full:source!=='仅出战船只',ships,value:total,unit:'达布隆',groups,
    count:ships.length,average:ships.length?Math.round(total/ships.length):null};
}
function breakdown(card,groups,total){
  const colors=[C.gold,C.cyan,'#c1a5ff','#65e1bd'];
  for(let k=0;k<groups.length;k+=2){
    const pair=groups.slice(k,k+2);
    const h=96+Math.min(6,Math.max(1,...pair.map(g=>g.rows.length)))*76;
    card.panels(2,h,(i,x,y,width)=>{
      const {label,rows}=pair[i],accent=colors[k+i];
      card.text(x,y+48,label,'subtitle',accent);
      card.text(x+width,y+46,'达布隆  /  占比','caption',undefined,true);
      if(!rows.length)card.text(x,y+118,'暂无计价数据');
      const shown=rows.slice();
      if(shown.length>6){
        const rest=shown.splice(5);
        shown.push({name:'其余合计',count:rest.reduce((n,r)=>n+r.count,0),value:rest.reduce((n,r)=>n+r.value,0)});
      }
      shown.forEach(({name,value,count},j)=>{
        const t=y+106+j*76,ratio=total?value/total:0;
        card.text(x,t,name,'label');
        card.text(x+205,t,count+' 艘','caption',C.dim,true);
        card.text(x+392,t,fmt(value),'body',undefined,true,182,true);
        card.text(x+width,t,(ratio*100).toFixed(1)+'%','label',accent,true);
        card.box(x,t+16,width,8,C.line,4);
        card.box(x,t+16,width*Math.min(1,ratio),8,accent,4);
      });
    });
    if(k+2<groups.length)card.y+=layout.gap;
  }
}
module.exports={port,breakdown,rates};
