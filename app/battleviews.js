'use strict';
const {CLASS_NAME}=require('./shipdetail');
const {fromWG,modes,names}=require('./cards/modes');
const {displayScore,shipResults,scoreAccount}=require('./pr3');
const countries={usa:'美国',japan:'日本',uk:'英国',ussr:'苏联',germany:'德国',france:'法国',
  italy:'意大利',netherlands:'荷兰',commonwealth:'英联邦',pan_asia:'泛亚',pan_america:'泛美',europe:'欧洲',spain:'西班牙'};
const classes={bb:'Battleship',ca:'Cruiser',cl:'Cruiser',dd:'Destroyer',ss:'Submarine',cv:'AirCarrier'};
const byName=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[v,k]));
const types={...classes,...byName(CLASS_NAME),战列:'Battleship',巡洋:'Cruiser',驱逐:'Destroyer',航空母舰:'AirCarrier'};
const nations={...byName(countries),美系:'usa',日系:'japan',德系:'germany',苏系:'ussr',英系:'uk',法系:'france'};
const sorts={pr:'T',wr:'winrate',battles:'battles',dmg:'avgDamage'};
function filters(input,search=false){
  const tiers=new Set(),ships=new Set(),flags=new Set();
  let key='pvp',order='battles',min=0;
  for(const token of input.toLowerCase().split(/ +/).filter(Boolean)){
    if(/^(?:[1-9]|1[01])级?$/.test(token))tiers.add(parseInt(token));
    else if(Object.hasOwn(types,token))ships.add(types[token]);
    else if(Object.hasOwn(countries,token))flags.add(token);
    else if(Object.hasOwn(nations,token))flags.add(nations[token]);
    else if(!search&&[...names,'单野','rank'].includes(token))key=token==='单野'?modes[0]:token==='rank'?modes[3]:modes[names.indexOf(token)];
    else if(!search&&Object.hasOwn(sorts,token))order=sorts[token];
    else if(!search&&/^\d{1,6}\+$/.test(token))min=parseInt(token);
    else if(!search&&token==='!0')min=Math.max(min,1);
    else throw Error('无法识别筛选条件「'+token+'」，请查看 wws help info。');
  }
  return {key,order,min,match:m=>(!tiers.size||tiers.has(m?.tier))&&(!ships.size||ships.has(m?.type))&&(!flags.size||flags.has(m?.nation))};
}
// 缺字段不按 0 计。赛季接口缺少的辅助项交由 V3 中性处理。
const totals=['battles','wins','damage_dealt','frags','xp','survived_battles','damage_scouting','art_agro','torpedo_agro','capture_points','dropped_capture_points','battles_since_510'];
function combine(rows){
  const active=rows.filter(p=>p?.battles>0);
  const stats={battles:0};
  if(active.length)for(const key of totals){
    if(active.every(p=>Number.isFinite(p[key])))stats[key]=active.reduce((a,p)=>a+p[key],0);
  }
  return stats;
}
function summarize(list,meta,rank=false){
  const total=combine(list.map(s=>s.p));
  const rating=displayScore(list,meta,'account');
  if(rank&&rating){
    if(!Number.isFinite(total.damage_scouting))rating.dims.scout=null;
    if(!Number.isFinite(total.capture_points)&&!Number.isFinite(total.dropped_capture_points))rating.dims.control=null;
  }
  return {rating,total,summary:{...fromWG('总体',total),T:rating?.T}};
}
function group(list,key){
  const map=new Map();
  for(const item of list){
    const k=key(item);
    if(!map.has(k))map.set(k,[]);
    map.get(k).push(item);
  }
  return [...map];
}
function breakdown(list,meta){
  const types=group(list,s=>meta[s.sid]?.type);
  const {classes}=scoreAccount({ships:list,meta});
  return types.map(([type,rows])=>({
    ...fromWG(CLASS_NAME[type]||'未知舰种',combine(rows.map(s=>s.p))),
    T:classes.find(s=>s.type===type)?.T
  }))
    .sort((a,b)=>b.battles-a.battles);
}
function shipList(list,meta,ratings=shipResults(list,meta)){
  return list.map(({sid,p})=>{
    const score=ratings.get(String(sid));
    return {...fromWG(meta[sid]?.zh||meta[sid]?.name||String(sid),p,!score),T:score?.T,z:score?.z};
  }).sort((a,b)=>b.battles-a.battles);
}
function fleet(ships,meta,filter){
  const all=ships.filter(s=>s[filter.key]?.battles).map(s=>{
    const p=s[filter.key];
    return {sid:s.ship_id,p,...(filter.key==='pvp'?{split:s}:p)};
  });
  const list=all.filter(s=>filter.match(meta[s.sid])&&s.p.battles>=filter.min);
  const rank=filter.key==='rank_solo';
  const rows=shipList(list,meta,shipResults(all,meta));
  const k=filter.order;
  rows.sort((a,b)=>(b[k]??-1)-(a[k]??-1)||b.battles-a.battles);
  return {...summarize(list,meta,rank),rows,rank};
}
const leagues=['','黄金','白银','青铜'];
function bestRank(sprints){
  const records=Object.values(sprints||{}).flatMap(s=>Object.entries(s))
    .filter(([l,p])=>['1','2','3'].includes(l)&&p.rank_best>0&&(p.battles>0||p.max_stars_total>0))
    .sort(([a,x],[b,y])=>a-b||x.rank_best-y.rank_best);
  if(!records.length)return '';
  const [league,p]=records[0];
  return leagues[league]+' '+p.rank_best;
}
function sprintRows(info){
  return Object.entries(info||{}).flatMap(([key,groups])=>Object.entries(groups)
    .filter(([,s])=>s.battles>0)
    .map(([league,s])=>({
      name:'第 '+(+key+1)+' 轮',league:leagues[league]||'—',best:s.best_rank_in_sprint,
      battles:s.battles,wins:s.victories,winrate:100*s.victories/s.battles,
    })));
}
function ranked(account,ships,meta,number,allShips){
  // 新排位从 1001 开始，避免与旧赛季编号冲突。
  const selected=number?1000+number:null;
  const stats=s=>combine(Object.values(s||{}).map(m=>m.rank_solo));
  const seasons=Object.entries(account?.seasons||{}).filter(([id])=>!selected||+id===selected)
    .map(([id,s])=>({id:+id,p:stats(s),best:bestRank(account.rank_info?.[id])}))
    .filter(s=>s.p.battles).sort((a,b)=>b.id-a.id);
  const build=ids=>ships.map(s=>{
    const p=combine(ids.map(id=>stats(s.seasons?.[id])));
    return {sid:s.ship_id,p,...p};
  }).filter(s=>s.battles);
  let list=build(seasons.map(s=>s.id));
  const total=combine(seasons.map(s=>s.p));
  // 累计排位数据提供额外的侦察与潜伤。仅在两种来源的场次和胜场相符时使用。
  if(!number&&allShips){
    const full=allShips.filter(s=>s.rank_solo?.battles).map(s=>({sid:s.ship_id,p:s.rank_solo,...s.rank_solo}));
    const stats=combine(full);
    if(stats.battles===total.battles&&stats.wins===total.wins)list=full;
  }
  function matched(rows,p){
    const x=summarize(rows,meta,true);
    return x.total.battles===p.battles&&x.total.wins===p.wins?x.rating:null;
  }
  const rating=matched(list,total);
  const history=seasons.map(({id,p,best})=>{
    const name=(id>1000?'S'+(id-1000):'旧 S'+id)+(best?' · '+best:'');
    return {...fromWG(name,p),T:matched(build([id]),p)?.T};
  });
  return {total,rating,history,summary:fromWG('总体',total),classes:breakdown(list,meta),
    rows:shipList(list,meta),best:seasons[0]?.best,number,sprints:sprintRows(account?.rank_info?.[selected])};
}
module.exports={countries,filters,combine,ranked,fleet,group};
