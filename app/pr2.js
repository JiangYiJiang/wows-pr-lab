'use strict';
const model = require('./data/pr2.json');
const modes = ['pvp_solo','pvp_div2','pvp_div3'];
const keys = ['wr','dmg','frags','scout','pot','surv','capture','defense'];
const groups = {wr:[0],output:[1,2],scout:[3],pressure:[4,5],control:[6,7]};
function interpolate(x, values) {
  const xs=model.score;
  let i=1;
  while (i<xs.length-1 && x>xs[i]) i++;
  return values[i-1]+(x-xs[i-1])*(values[i]-values[i-1])/(xs[i]-xs[i-1]);
}
const scoreOf=x=>Math.max(0,interpolate(x,model.pr));
const soft=x=>Math.sign(x)*(Math.min(Math.abs(x),2)+Math.log1p(Math.max(0,Math.abs(x)-2)));
const zeros=()=>keys.map(()=>0);
function entries(row,meta) {
  const list=[];
  const tier=Number(meta?.tier);
  if (!(tier>0)) return list;
  for (let i=0;i<3;i++) {
    const p=row.split?.[modes[i]] ?? (!row.split && !i ? row : null);
    const ref=model.base[row.sid]?.[i], params=model.weights[meta.type]?.[i];
    if (!p || !ref || !params) continue;
    const n=p.battles??p.b;
    if (!(n>0)) continue;
    const coverage=p.battles_since_510??n;
    const amounts=[p.wins,p.damage_dealt??p.dmg,p.frags,p.damage_scouting??p.scout,
      p.pot??(p.art_agro+p.torpedo_agro),p.survived_battles??p.surv,p.capture_points,p.dropped_capture_points];
    const counts=[n,n,n,coverage,coverage,n,p.team_capture_points,p.team_dropped_capture_points];
    const scales=ref.map((mu,j)=>mu>0 && counts[j]>0 && Number.isFinite(amounts[j]) ?
      (j>=6?n:counts[j])*Math.min(1,.2+.1*tier):0);
    const deviations=ref.map((mu,j)=>scales[j]?Math.min(2,amounts[j]/counts[j]/mu-1):0);
    list.push({i,n,type:meta.type,tier,m:n*Math.min(1,.2+.1*tier),params,scales,deviations});
  }
  return list;
}
// Class-specific denominators exclude unavailable metrics, including pre-0.5.10 battles.
function aggregate(list) {
  const pools=[new Map(),new Map(),new Map()];
  for (const e of list) {
    const pool=pools[e.i];
    if (!pool.has(e.type)) pool.set(e.type,{n:0,m:0,sum:zeros(),den:zeros(),params:e.params});
    const a=pool.get(e.type);
    a.n+=e.n; a.m+=e.m;
    e.scales.forEach((v,j)=>{a.den[j]+=v;a.sum[j]+=v*e.deviations[j];});
  }
  const dims={},parts=zeros(),weighted=zeros(),weights=zeros(),mix=[];
  let C=0,total=0,battles=0;
  for (const [i,pool] of pools.entries()) {
    let n=0,m=0;
    for (const a of pool.values()) {n+=a.n;m+=a.m;}
    battles+=n;
    const w=[.6,.25,.15][i]*n/(n+100);
    total+=w;mix.push(w);
    for (const a of pool.values()) {
      const [beta,sd]=a.params;
      a.den.forEach((v,j)=>{
        const z=v && sd[j]>0?soft(a.sum[j]/v*Math.sqrt(v/(v+100))/sd[j]):0;
        const factor=w*a.m/m;
        weighted[j]+=z*factor*beta[j]; parts[j]+=z*factor; weights[j]+=beta[j]*factor; C+=z*factor*beta[j];
      });
    }
  }
  if(!total) return null;
  const z={};
  keys.forEach((key,j)=>{z[key]=parts[j]/total;weights[j]/=total;});
  for(const [key,indices] of Object.entries(groups)) {
    const den=indices.reduce((v,j)=>v+weights[j],0);
    dims[key]=den?indices.reduce((v,j)=>v+weighted[j]/total,0)/den:0;
  }
  C/=total;
  return {C,z,dims,weights,battles,T:Math.round(scoreOf(C)),mix:mix.map(x=>x/total)};
}
function single(row,meta) {return aggregate(entries(row,meta));}
function scoreAccount({ships:rows,meta}) {
  const ships=[],all=[],classes=new Map(),tiers=new Map();
  for(const row of rows) {
    const m=meta[row.sid],list=entries(row,m),score=aggregate(list);
    if(!score) continue;
    const sh={sid:row.sid,name:m.zh||m.name,nameEn:m.name,type:m.type,tier:m.tier,
      battles:row.b,wins:row.wins,dmg:row.dmg,frags:row.frags,xp:row.xp||0,C:score.C,zs:score.C,tShip:score.T};
    ships.push(sh);all.push(...list);
    for(const [map,key] of [[classes,m.type],[tiers,+m.tier]]) {
      if(!map.has(key)) map.set(key,{entries:[],ships:[]});
      map.get(key).entries.push(...list);map.get(key).ships.push(sh);
    }
  }
  function summarize(map,key) {
    return Array.from(map,([id,g])=>{
      const a=aggregate(g.entries);
      const sum=k=>g.ships.reduce((v,r)=>v+r[k],0);
      const n=sum('battles');
      return {[key]:id,zs:a.C,T:a.T,battles:n,winrate:100*sum('wins')/n,avgDamage:sum('dmg')/n,
        avgFrags:sum('frags')/n,avgXp:sum('xp')/n,z:{...a.z,...a.dims}};
    });
  }
  const a=aggregate(all);
  if(!a) return {T:null,shipsCount:0,battles:0,ships,classes:[],tiers:[],dims:{}};
  return {zAcc:a.C,T:a.T,percentile:+Math.max(0,Math.min(100,interpolate(a.C,model.pct))).toFixed(2),
    ci:null,battles:a.battles,shipsCount:ships.length,dims:{...a.z,...a.dims},mix:a.mix,
    classes:summarize(classes,'type').sort((a,b)=>b.battles-a.battles),
    tiers:summarize(tiers,'tier').sort((a,b)=>b.tier-a.tier),ships:ships.sort((a,b)=>b.battles-a.battles)};
}
module.exports={model,scoreOf,scoreAccount,single,keys};
