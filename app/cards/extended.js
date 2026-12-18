'use strict';
const {Card,C,fmt,pct,stamp,metric,pages}=require('../ui/components');
const {nameTable}=require('../ui/name-table');
const {seasonTrend}=require('../ui/trend');
const {radar}=require('../ui/radar');
const {details}=require('../ui/details');
const {fromWG}=require('./modes');
const {countries,combine,group}=require('../battleviews');
const {CLASS_NAME}=require('../shipdetail');
const {model}=require('../pr3');

function rankedCards(name,view){
  const {number,best,rating,summary,classes,history,rows,sprints}=view;
  if(!summary.battles)return [];
  const list=number?rows:history;
  return pages(list.length?list:[null],(part,page,i)=>{
    const card=new Card('rank');
    const title=number?'第 '+number+' 赛季'+(best?'    ·    最高 '+best:''):'共 '+history.length+' 个赛季';
    card.header(name,number?'赛季排位战绩':'排位总表',title+'    ·    PR 参照随机战基准'+page);
    card.banner(rating?.T,'缺少完整逐船战绩');
    card.metrics(summary);
    if(!i){
      radar(card,null,rating?.dims,{aside:'赛季未提供的指标留空'});
      if(number&&sprints.length){
        card.section('冲刺阶段');
        card.table(['轮次','联盟','轮内最高段位','总场次','胜场','胜率'],[240,166,240,166,154,218],
          sprints.map(r=>[r.name,r.league,fmt(r.best),metric('battles',r),fmt(r.wins),metric('winrate',r)]));
      }
      if(classes.length){
        card.section('舰种战绩');
        card.battles('舰种',classes,true);
      }
    }
    if(part[0]){
      card.section(number?'单船排位数据':'历史赛季',number?rows.length+' 艘':'按赛季倒序排列');
      card.battles(number?'舰船':'赛季 · 最高段位',part,true);
    }
    if(!number)seasonTrend(card,history);
    return card.finish();
  });
}
function fleetCards(name,filter,{rating,summary,rows,rank}){
  return pages(rows,(part,page)=>{
    const card=new Card('ships');
    card.header(name,rank?'排位舰船筛选':'随机舰船筛选',(filter||'全部出战舰船')+'    ·    '+rows.length+' 艘'+page);
    card.banner(rating?.T,'可评分数据不足');
    card.metrics(summary);
    card.section('单船战绩',rank?'PR 参照随机战基准':'筛选范围内共 '+fmt(summary.battles)+' 场');
    card.battles('舰船',part,true);
    return card.finish();
  });
}
function searchCards(input,list){
  return pages(list,(part,page)=>{
    const card=new Card('search');
    card.header('舰船搜索','舰船资料',(input||'全部舰船')+'    ·    '+list.length+' 艘'+page);
    nameTable(card,['亚服译名','原名','等级','舰种','国家','PR 基准'],[312,304,102,148,172,146],
      part.map(s=>[s.zh||s.name,s.name,String(s.tier),CLASS_NAME[s.type]||s.type,countries[s.nation]||s.nation,model.base[s.sid]?'已有':'—']),[0]);
    return card.finish();
  });
}
function operationCards(name,ships,meta){
  const modes=[['单人','oper_solo'],['组队','oper_div'],['困难组队','oper_div_hard']];
  const byMode=modes.map(([label,key])=>fromWG(label,combine(ships.map(s=>s[key]))));
  const list=ships.map(s=>({sid:s.ship_id,p:combine(modes.map(([,k])=>s[k]))})).filter(s=>s.p.battles);
  const total=fromWG('总体',combine(list.map(s=>s.p)));
  const cols=['battles','winrate','avgXp','survival'];
  function table(card,label,rows){
    card.table([label,'总场次','胜率','场均经验','存活率'],[360,206,206,206,206],
      rows.map(r=>[r.name,...cols.map(k=>metric(k,r))]));
  }
  return pages(list.sort((a,b)=>b.p.battles-a.p.battles),(part,page,i)=>{
    const card=new Card('oper');
    card.header(name,'剧情战绩','累计出战 '+list.length+' 艘'+page);
    card.banner(null,'剧情模式独立统计');
    card.grid(['总场次','胜率','场均经验','存活率'].map((label,j)=>[label,...metric(cols[j],total)]),4,true);
    if(!i){
      card.section('模式战绩');
      table(card,'模式',byMode);
      card.section('舰种战绩');
      table(card,'舰种',group(list,s=>meta[s.sid]?.type).map(([t,ss])=>fromWG(CLASS_NAME[t]||'未知舰种',combine(ss.map(s=>s.p)))));
    }
    card.section('单船剧情数据');
    table(card,'舰船',part.map(({sid,p})=>fromWG(meta[sid]?.zh||meta[sid]?.name||String(sid),p)));
    return card.finish();
  });
}
function cwCards(name,seasons,number,ships,meta){
  const history=Object.values(seasons||{}).filter(s=>s.battles&&(!number||s.season_id===number))
    .sort((a,b)=>b.season_id-a.season_id);
  const list=ships.filter(s=>s.clan?.battles).sort((a,b)=>b.clan.battles-a.clan.battles);
  const total=number?history[0]:list.length?combine(list.map(s=>s.clan)):combine(history);
  if(!total?.battles)return [];
  return pages(list.length?list:[null],(part,page,i)=>{
    const card=new Card('cw');
    card.header(name,'个人军团战',number?'第 '+number+' 赛季':'累计战绩'+page);
    card.banner(null,'军团战独立统计');
    card.metrics(fromWG('总体',total));
    if(number)details(card,total,meta);
    else{
      if(!i&&history.length){
        card.section('历史赛季');
        card.battles('赛季',history.map(s=>fromWG('第 '+s.season_id+' 赛季',s)));
      }
      if(part[0]){
        card.section('单船军团战数据','累计出战 '+list.length+' 艘');
        card.battles('舰船',part.map(s=>fromWG(meta[s.ship_id]?.zh||meta[s.ship_id]?.name||String(s.ship_id),s.clan)));
      }
    }
    return card.finish();
  });
}
function clanCard(clan,accounts){
  const card=new Card('clan');
  const members=Object.values(clan.members||{});
  const list=members.map(m=>({name:m.account_name||String(m.account_id),p:accounts?.[m.account_id]?.statistics?.pvp}));
  const visible=list.filter(s=>s.p?.battles);
  const total=combine(visible.map(s=>s.p));
  const date=clan.created_at?stamp(clan.created_at*1000).slice(0,10):'—';
  card.header('['+clan.tag+'] '+clan.name,'军团资料','军团长 '+(clan.leader_name||'—')+'    ·    创建于 '+date);
  card.grid([['成员人数',fmt(clan.members_count),C.cyan],['公开出战成员',fmt(visible.length),C.cyan],
    ['随机总场次',visible.length?fmt(total.battles):'—',C.cyan],['综合胜率',pct(100*total.wins/total.battles),C.cyan]],4,true);
  if(list.length){
    card.section('成员随机战绩','按公开场次排列');
    card.battles('成员',list.sort((a,b)=>(b.p?.battles||0)-(a.p?.battles||0)).map(s=>fromWG(s.name,s.p)));
  }
  return card.finish();
}
function onlineCard(data,now=Date.now()){
  const card=new Card('online');
  card.header('服务器在线人数','实时在线',stamp(now)+'  UTC+8','WG');
  card.grid(data.map(([name,n])=>[name,fmt(n),Number.isFinite(n)?C.cyan:C.dim]),3,true);
  const total=data.reduce((sum,[,n])=>sum+(n||0),0);
  const complete=data.every(([,n])=>Number.isFinite(n));
  card.section('在线人数占比',(complete?'三区合计 ':'已返回区服合计 ')+fmt(total)+' 人');
  card.shares(data,total);
  return card.finish();
}
module.exports={rankedCards,fleetCards,searchCards,operationCards,cwCards,clanCard,onlineCard};
