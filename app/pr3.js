'use strict';
const model=require('./data/pr3.json');
const keys=['wr','dmg','frags','scout','pot','surv','capture','defense'];
const modes=['pvp_solo','pvp_div2','pvp_div3'];
const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);
const smooth=x=>x*x*(3-2*x);
const clamp=x=>Math.min(1,Math.max(0,x));
const lerp=(a,b,t)=>a+(b-a)*t;
function interpolate(x,xs,ys){
  let i=1;
  while(i<xs.length-1 && x>xs[i]) i++;
  return lerp(ys[i-1],ys[i],(x-xs[i-1])/(xs[i]-xs[i-1]));
}
const scoreOf=(x,k=model.score)=>Math.max(0,interpolate(x,k,model.pr));
function curve(n,table,field){
  const a=table.anchors;
  let i=1;
  while(i<a.length-1 && n>a[i]) i++;
  const t=clamp(Math.log(n/a[i-1])/Math.log(a[i]/a[i-1]));
  return table[field][i-1].map((v,j)=>lerp(v,table[field][i][j],t));
}
function entries(row,m){
  const ref=model.base[row.sid],params=model.weights[m?.type]?.[0];
  if(!ref||!params||!(m.tier>0)) return [];
  const [weights,sd]=params;
  return modes.flatMap((mode,i)=>{
    const p=row.split?.[mode]??(!row.split&&!i?row:null);
    const n=p?.battles??p?.b;
    if(!(n>0)||!(p.wins>=0&&p.wins<=n)) return [];
    const cover=p.battles_since_510??n;
    const amounts=[p.wins,p.damage_dealt??p.dmg,p.frags,p.damage_scouting??p.scout,
      p.pot??(p.art_agro+p.torpedo_agro),p.survived_battles??p.surv,p.capture_points,p.dropped_capture_points];
    const z=ref.map((mu,j)=>{
      const h=j===3||j===4?cover:n;
      const v=amounts[j];
      return mu>0&&h>0&&h<=n&&Number.isFinite(v)&&v>=0?(v-h*mu)/mu/sd[j]/n:0;
    });
    const other=sum(z.slice(1).map((v,j)=>v*weights[j+1]),v=>v);
    return [{i,n,z,weights,other,w:p.wins,e:n*ref[0],C:other+z[0]*weights[0],
      f:Math.min(1,.2+.1*m.tier),tier:+m.tier,type:m.type}];
  });
}
function aggregate(list,ship=false){
  if(!list.length)return null;
  const N=modes.map((_,i)=>sum(list,e=>e.i===i?e.n:0));
  const battles=sum(N,v=>v),sat=N.map((n,i)=>[.6,.25,.15][i]*n/(100+n));
  const t=ship?smooth(clamp((battles-1)/79)):1;
  const mix=sat.map((v,i)=>lerp(N[i]/battles,v/sum(sat,x=>x),t));
  const mass=e=>e.n*(ship?1:e.f);
  const den=modes.map((_,i)=>sum(list,e=>e.i===i?mass(e):0));
  const w=e=>mix[e.i]*mass(e)/den[e.i];
  const weights=keys.map((_,j)=>sum(list,e=>w(e)*e.weights[j]));
  const z=Object.fromEntries(keys.map((key,j)=>[key,sum(list,e=>w(e)*e.z[j])]));
  const dims={};
  for(const [key,js] of Object.entries({wr:[0],output:[1,2],scout:[3],pressure:[4,5],control:[6,7]})){
    dims[key]=sum(list,e=>w(e)*sum(js,j=>e.z[j]*e.weights[j]))/(sum(js,j=>weights[j])||1);
  }
  return {C:sum(list,e=>w(e)*e.C),z,weights,dims,mix,battles,t};
}
function adjust(C,list,end){
  const n=sum(list,e=>e.n);
  const low=sum(list,e=>e.tier<=5?e.n:0)/n;
  return C<=0?C:C*(1-Math.max(0,low-.15)**2)*(1-.5*clamp((end-n)/(end-1))**2);
}
function shipResults(rows,meta){
  const groups=new Map(),results=new Map();
  for(const row of rows){
    const m=meta[row.sid],list=entries(row,m),a=aggregate(list,true);
    if(!a)continue;
    if(!groups.has(m.type))groups.set(m.type,{n:0,s:0});
    const group=groups.get(m.type),s=sum(list,e=>e.C*e.n);
    group.n+=a.battles;group.s+=s;
    results.set(String(row.sid),{...a,list,row,m,s,group});
  }
  for(const a of results.values()){
    const prior=(a.group.s-a.s)/(20+a.group.n-a.battles);
    a.C=lerp(a.C,prior,.25*(1-a.t));
    a.pr=scoreOf(a.C,curve(a.battles,model.dynamic,'knots'));
    a.T=Math.round(a.pr);
  }
  return results;
}
function single(row,meta){return shipResults([row],{[row.sid]:meta}).get(String(row.sid))??null;}
function scoreAccount({ships:rows,meta}){
  const items=[...shipResults(rows,meta).values()],all=items.flatMap(a=>a.list);
  const acc=aggregate(all);
  if(!acc)return {T:null,shipsCount:0,battles:0,ships:[],classes:[],tiers:[],dims:{}};
  const C=adjust(acc.C,all,500);
  function summarize(key){
    const type=key==='type';
    return [...new Set(items.map(a=>a.m[key]))].map(id=>{
      const g=items.filter(a=>a.m[key]===id),list=g.flatMap(a=>a.list),a=aggregate(list);
      const n=a.battles,weight=x=>x.battles*(type?x.list[0].f:1);
      const mean=sum(g,x=>x.C*weight(x))/sum(g,weight);
      const zs=type?adjust(mean,list,150):mean;
      let pr=scoreOf(zs,type?model.knots.class:curve(n,model.dynamic,'tier'));
      if(!type){
        const main=g.reduce((a,b)=>a.battles>b.battles?a:b);
        pr=lerp(pr,main.pr,smooth(clamp(2*main.battles/n-1)));
      }
      const avg=k=>sum(g,x=>x.row[k]||0)/n;
      return {[key]:id,zs,T:Math.round(pr),battles:n,winrate:100*avg('wins'),avgDamage:avg('dmg'),
        avgFrags:avg('frags'),avgXp:avg('xp'),z:{...a.z,...a.dims}};
    });
  }
  const ships=items.map(({row,m,C,T,battles})=>({sid:row.sid,name:m.zh||m.name,nameEn:m.name,type:m.type,tier:m.tier,
    battles,wins:row.wins,dmg:row.dmg,frags:row.frags,xp:row.xp||0,C,zs:C,tShip:T}));
  return {zAcc:C,T:Math.round(scoreOf(C)),percentile:+(100*clamp(interpolate(C,model.score,model.pct)/100)).toFixed(2),
    ci:null,battles:acc.battles,shipsCount:ships.length,dims:{...acc.z,...acc.dims},mix:acc.mix,
    classes:summarize('type').sort((a,b)=>b.battles-a.battles),tiers:summarize('tier').sort((a,b)=>b.tier-a.tier),
    ships:ships.sort((a,b)=>b.battles-a.battles)};
}
// Add raw contributions once, then calibrate at the window's total battle count.
function periodScore(ships,meta,recent=false){
  const list=ships.flatMap(row=>entries(row,meta[row.sid]));
  const n=sum(list,e=>e.n);
  if(!n)return null;
  const [b,k]=curve(n,model.short,'coefficients');
  const short=Math.max(0,b+sum(list,e=>k*e.other*e.n-500*e.e)/n)+500*sum(list,e=>e.w)/n;
  const longWeight=recent?smooth(clamp((n-200)/200)):0;
  const value=longWeight?lerp(short,scoreOf(adjust(aggregate(list).C,list,500)),longWeight):short;
  return {value,T:Math.round(value),battles:n,longWeight};
}
// 展示时独立评价一个模式。排位使用同船随机基准，仅作对照。
function displayScore(rows,meta,scope){
  const list=rows.flatMap(r=>entries(r,meta[r.sid]));
  const a=aggregate(list,scope==='ship');
  if(!a)return null;
  const {dims,battles}=a;
  if(scope==='recent')return {...periodScore(rows,meta,true),dims};
  const T=scope==='ship'?single(rows[0],meta[rows[0].sid]).T:Math.round(scoreOf(adjust(a.C,list,500)));
  return {T,dims,battles};
}
module.exports={displayScore,model,scoreOf,scoreAccount,single,shipResults,periodScore,keys};
