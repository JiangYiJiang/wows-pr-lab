'use strict';
const {ranked,fleet,filters}=require('./battleviews');
const {catalog}=require('./shipnames');
const {infoCard}=require('./cards/info');
const {rankedCards,fleetCards,searchCards,cwCards,operationCards,clanCard,onlineCard}=require('./cards/extended');
const {renderPng}=require('./card');

async function online(appId){
  const regions=[['亚服','asia','ASIA'],['欧服','eu','EU'],['美服','com','NA']];
  return Promise.all(regions.map(async ([label,host,server])=>{
    try{
      // 带 game=wows 参数时亚服可能返回 wowsus，读取全量并核对区服。
      const url=new URL('https://api.worldoftanks.'+host+'/wgn/servers/info/');
      url.searchParams.set('application_id',appId);
      const res=await fetch(url,{signal:AbortSignal.timeout(10000)});
      const body=await res.json();
      const count=body.data?.wows?.find(r=>r.server===server)?.players_online;
      if(res.ok&&body.status==='ok'&&Number.isSafeInteger(count)&&count>=0)return [label,count];
    }catch{ /* 单区故障保留其余服务器 */ }
    return [label,null];
  }));
}
async function clanReport(id,tag,api){
  let clanId;
  if(tag){
    const matches=await api('clans/list',{search:tag,limit:100});
    clanId=matches?.find(c=>c.tag.toLowerCase()===tag.toLowerCase())?.clan_id;
  }else{
    const members=await api('clans/accountinfo',{account_id:id});
    clanId=members?.[id]?.clan_id;
  }
  if(!clanId)return {text:tag?'未找到该军团，请输入完整军团标签。':'未找到所属军团。'};
  const clan=(await api('clans/info',{clan_id:clanId,extra:'members'}))?.[clanId];
  if(!clan||clan.is_clan_disbanded)return {text:'军团资料不可用。'};
  const ids=clan.members_ids||Object.values(clan.members||{}).map(m=>m.account_id);
  const accounts=ids.length?await api('account/info',{account_id:ids.join(','),fields:'statistics.pvp.battles,statistics.pvp.wins,statistics.pvp.damage_dealt,statistics.pvp.frags,statistics.pvp.xp'}):{};
  return [clanCard(clan,accounts)];
}

async function build({cmd,rest,player,tag},{api,meta,fetchRaw,queryPlayer,getOnline}){
  if(cmd==='search'){
    const f=filters(rest,true);
    return searchCards(rest,catalog(meta).filter(f.match));
  }
  if(cmd==='online'){
    const data=await getOnline();
    return data.some(([,n])=>Number.isFinite(n))?[onlineCard(data)]:{text:'暂时无法获取服务器在线人数。'};
  }
  if(cmd==='clan')return clanReport(player?.id,tag,api);
  const {id,name}=player;
  const params={account_id:id};
  const number=rest&&['cw','rank'].includes(cmd)?Number(rest.slice(1)):null;
  if(cmd==='rank'){
    const [account,ships,raw]=await Promise.all([api('seasons/accountinfo',params),
      api('seasons/shipstats',params),number?null:fetchRaw(id).catch(()=>null)]);
    const result=ranked(account?.[id],ships?.[id]||[],meta,number,raw?.allShips);
    return rankedCards(name,result);
  }
  if(cmd==='cw'){
    const [account,ships]=await Promise.all([api('clans/seasonstats',params),
      number?null:api('ships/stats',{...params,extra:'clan'})]);
    return cwCards(name,account?.[id]?.seasons,number,ships?.[id]||[],meta);
  }
  if(cmd==='oper'){
    const ships=await api('ships/stats',{...params,extra:'oper_solo,oper_div,oper_div_hard'});
    return operationCards(name,ships?.[id]||[],meta);
  }
  if(cmd==='ships'){
    const f=filters(rest);
    const raw=await fetchRaw(id);
    return fleetCards(name,rest,fleet(raw?.allShips||[],meta,f));
  }
  if(cmd==='info'){
    const result=await queryPlayer(player);
    if(!result?.ok)return {text:result?.error||'无法获取账号资料。'};
    if(String(result.player.id)!==String(id))return {text:'昵称已变更，请重新核对绑定。'};
    const raw=await fetchRaw(id);
    const detail=raw?.info?.statistics?.pvp;
    if(!detail?.battles)return {text:'无法获取详细战绩，请稍后重试。'};
    return [infoCard(result,{detail,meta,dist:require('./pr3').model.dist})];
  }
  throw Error('未知查询类型');
}
async function renderReport(request,deps){
  const pages=await build(request,deps);
  if(!Array.isArray(pages))return pages;
  if(!pages.length)return {text:'没有符合条件的公开记录，请检查筛选范围、赛季或账号可见性。'};
  const cards=[];
  for(const {text,svg} of pages){
    try{
      const image=await renderPng(svg,2,pages.length>1?{palette:true,colours:128,dither:0,effort:1}:{});
      cards.push({text,image});
    }catch{cards.push({text});}
  }
  return cards.length===1?cards[0]:{cards,mode:'report'};
}
module.exports={renderReport,online,build};
