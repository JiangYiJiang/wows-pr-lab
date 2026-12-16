import {Card,C,Q,fmt,splitName,metric} from './ui/components.js';
import {rainbow} from './ui/ratings.js';
import {weeklyTrend} from './ui/trend.js';

function highlights(card,rows,weekly){
  card.section(weekly?'本周高光':'今日高光');
  const awards=[
    ['最高胜率','winrate',p=>100*p.total[1]/p.total[0]],
    ['最高 PR','T',p=>p.pr],
    ['最高场均伤害','avgDamage',p=>p.total[2]/p.total[0]]
  ];
  if(weekly)awards.push(['最多场次','battles',p=>p.total[0]]);
  const winners=awards.map(([,key,get])=>{
    const best=rows.filter(p=>Number.isFinite(get(p))).sort((a,b)=>get(b)-get(a)||b.total[0]-a.total[0])[0];
    const v=best?get(best):null;
    const [text,ink]=metric(key,{[key]:v});
    return {name:best?.name||'—',text,ink:key==='battles'?rainbow(v/105):ink};
  });
  card.panels(awards.length,206,(i,x,y,w)=>{
    const {name,text,ink}=winners[i];
    card.text(x,y+42,awards[i][0],'label',C.dim);
    const [first,last]=splitName(name,w);
    if(!last)card.text(x,y+103,name,'body',C.text,false,w,true);
    else{
      card.text(x,y+84,first,'body',C.text,false,w,true);
      card.text(x,y+118,last,'body',C.text,false,w,true);
    }
    card.text(x,y+178,text,'section',ink);
  });
}

export function dailyCard(key,{rows,missing,trend}){
  const card=new Card(trend?'weekly':'daily');
  const md=d=>d.slice(4,6)+'/'+d.slice(6);
  const date=trend?trend[0].key.slice(0,4)+'/'+md(trend[0].key)+' — '+key.slice(0,4)+'/'+md(key):key.slice(0,4)+'/'+md(key);
  const sum=i=>rows.reduce((n,p)=>n+p.total[i],0);
  const n=sum(0),wr=100*sum(1)/n;
  const rated=rows.filter(p=>Number.isFinite(p.pr));
  const avg=rated.length?Math.round(rated.reduce((s,p)=>s+p.pr,0)/rated.length):null;
  card.header(trend?'WWS周报':'WWS日报','群战报',date+'    ·    '+rows.length+' 人出击    ·    北京时间 04:00 换日');
  card.grid([
    ['总场次',fmt(n),rainbow(n/(trend?350:50))],
    ['平均胜率',n?wr.toFixed(2)+'%':'—',n?Q.wr(wr):C.dim],
    ['场均伤害',...metric('avgDamage',{avgDamage:sum(2)/n})],
    ['平均 PR',fmt(avg),avg==null?C.dim:Q.score(avg)]
  ],4,true);
  if(rows.length){
    highlights(card,rows,!!trend);
    card.section('出击名单');
    card.table(['游戏昵称','胜 / 场','胜率','场均伤害','击沉','场均经验','PR'],[330,150,155,174,95,150,130],
      rows.map(({name,total:[b,w,d,k,xp],pr})=>[name,[w+' / '+b,rainbow(b/(trend?105:15))],
        metric('winrate',{winrate:100*w/b}),metric('avgDamage',{avgDamage:d/b}),[fmt(k),rainbow(k/(trend?105:15))],
        metric('avgXp',{avgXp:xp/b}),metric('T',{T:pr})]));
  }else card.note(missing?'暂无完整战绩':'没有新增战斗');
  if(trend){
    weeklyTrend(card,trend);
    card.lines.push(...trend.map(p=>md(p.key)+'  PR '+fmt(p.pr)+'  胜率 '+(p.wr==null?'—':p.wr.toFixed(1)+'%')));
  }
  return card.finish();
}
