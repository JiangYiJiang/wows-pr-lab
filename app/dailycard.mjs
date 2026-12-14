import { C,esc } from './card.js';

const colors=[C.cyan,C.violet,C.pink,C.gold];
const format=n=>n.toLocaleString('en-US');
const pct=(w,n)=>n?(100*w/n).toFixed(1)+'%':'—';
const time=t=>new Date(t+28800000).toISOString().slice(5,16).replace('T',' ');
const short=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;

export function dailyCard(key,{rows,idle,missing},meta) {
  const date=key.slice(0,4)+' / '+key.slice(4,6)+' / '+key.slice(6);
  const sum=i=>rows.reduce((n,p)=>n+p.total[i],0);
  const battles=sum(0),wins=sum(1);
  const body=[];
  const rect=(x,y,w,h,fill,r=16)=>body.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  const text=(x,y,s,size=30,color=C.text,anchor='start',weight=400)=>
    body.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${esc(String(s))}</text>`);
  const title=(y,s)=>{rect(52,y-30,7,34,C.cyan,3);text(80,y,s,36,C.text,'start',700);};
  rect(0,0,1280,245,'url(#sky)',0);
  rect(0,0,1280,6,'url(#line)',0);
  body.push('<svg width="1280" height="245" overflow="hidden">');
  for (const r of [55,108,162,216]) body.push(`<circle cx="1060" cy="120" r="${r}" stroke="#24435a" fill="none"/>`);
  body.push('<path d="M860 120H1260M1060 6V245" stroke="#32526a"/><path d="M1060 120L1185 16A162 162 0 0 1 1222 120Z" fill="url(#sweep)"/><circle cx="1172" cy="87" r="7" fill="#77ebfa"/><circle cx="1172" cy="87" r="15" stroke="#77ebfa" fill="none"/>');
  body.push('</svg>');
  text(54,59,'WOWS    /    ASIA      +      '+date,26,C.cyan,'start',700);
  text(48,147,'舰队日报',72,C.text,'start',700);
  text(54,208,rows.length+' 人出击    ·    '+idle+' 人休整    ·    '+missing+' 人数据不足',31,'#bad1df');
  const summary=[['出击人次',format(battles)],['胜利人次',format(wins)],['综合胜率',pct(wins,battles)],['合计击沉',format(sum(3))]];
  summary.forEach(([label,value],i)=>{
    const x=48+i*298;
    rect(x,274,288,145,C.card);
    text(x+24,319,label,28,'#b5c3d8');
    text(x+24,392,value,48,colors[i],'start',700);
  });
  let y=495;
  if (rows.length) {
    title(y,'出击分布');
    text(1224,y,'总伤害   '+format(sum(2)),30,C.gold,'end');
    let x=52;
    ['单野','双排','三排','排位'].forEach((label,i)=>{
      const count=rows.reduce((n,p)=>n+p.modes[i][0],0);
      const width=count/battles*1176;
      if (count) rect(x,y+35,width,24,colors[i],2);
      x+=width;
      rect(54+i*298,y+93,14,14,colors[i],4);
      text(82+i*298,y+111,label+'  '+count+' 场',29);
    });
    y+=200;
    title(y,'今日高光');
    const ships=new Map();
    for(const p of rows) for(const [id,v] of p.ships) ships.set(id,(ships.get(id)||0)+v[0]);
    const [sid,count]=[...ships].sort((a,b)=>b[1]-a[1])[0];
    const awards=[['胜场最多',1,' 胜'],['击沉最多',3,' 艘']].map(([label,k,unit])=>{
      const top=Math.max(...rows.map(p=>p.total[k]));
      const best=rows.filter(p=>p.total[k]===top);
      return [label,top?best[0].name+(best.length>1?' 等'+best.length+'人':''):'待解锁',format(top)+unit];
    });
    awards.push(['热门舰船',meta[sid]?.zh||meta[sid]?.name||sid,count+' 场']);
    awards.forEach(([label,name,value],i)=>{
      const left=48+398*i;
      rect(left,y+30,388,175,C.card);
      text(left+20,y+76,label,28,colors[i]);
      text(left+20,y+132,short(name,17),name.length>12?25:32,C.text,'start',700);
      text(left+20,y+178,value,28,'#bad1df');
    });
    y+=290;
    title(y,'出击名单');
    text(1224,y,'随机战 + 单人排位    /    按胜场排序',27,C.dim,'end');
    y+=35;
    const cols=[74,560,718,916,1036,1206];
    const line=(values,header)=>values.forEach((s,i)=>text(cols[i],y+49,s,i===0 && s.length>17?24:29,
      header?C.dim:i===2?C.cyan:C.text,i?'end':'start',header?400:700));
    line(['游戏昵称','胜 / 场','胜率','场均伤害','击沉','场均经验'],true);
    y+=74;
    for (const p of rows) {
      const [n,w,d,k,xp]=p.total;
      rect(48,y,1184,110,C.card);
      line([short(p.name,23),w+' / '+n,pct(w,n),format(Math.round(d/n)),k,format(Math.round(xp/n))],false);
      rect(76,y+76,360,8,C.line);
      if(w) rect(76,y+76,360*w/n,8,C.cyan);
      text(1206,y+90,time(p.start)+' — '+time(p.end),23,C.dim,'end');
      y+=122;
    }
  } else {
    title(y,missing?'战绩还在积累中':'今天港口里很安静');
    text(54,y+64,missing?'缺少完整快照的账号暂不计入统计。':'本期没有新增战斗，下一场胜利等你拿下。',31,C.dim);
    y+=120;
  }
  const challenge=['今晚谁来组个双排？约一位群友，一起拿下首胜。','换艘平时少开的船，赛后分享一次精彩发挥。','今天试试三排，看看能不能打出一波连胜。'][Number(key)%3];
  rect(48,y+24,1184,175,'#11283a');
  text(76,y+77,'今日邀约',32,C.cyan,'start',700);
  text(76,y+128,challenge,33);
  text(76,y+172,'加入日报    wws bind asia 昵称       ·       查看指令    wws help',26,'#b5c3d8');
  text(52,y+260,'北京时间 04:00 换日   ·   按个人快照差值统计，组队同局按出击人数累计。',27,C.dim);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="${y+306}">
    <defs><linearGradient id="sky"><stop stop-color="#121e36"/><stop offset="1" stop-color="#0b2635"/></linearGradient>
    <linearGradient id="line"><stop stop-color="${C.cyan}"/><stop offset=".5" stop-color="${C.violet}"/><stop offset="1" stop-color="${C.gold}"/></linearGradient>
    <linearGradient id="sweep" x2="0" y2="1"><stop stop-color="#4cc9f0" stop-opacity="0"/><stop offset="1" stop-color="#4cc9f0" stop-opacity=".5"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="${C.bg2}"/>${body.join('')}</svg>`;
  const textOut=[date+' 舰队日报',summary.map(x=>x.join(' ')).join(' · '),...rows.map(p=>p.name+' '+p.total[1]+'胜 / '+p.total[0]+'场'),idle+' 人休整，'+missing+' 人数据不足',challenge].join('\n');
  return {svg,text:textOut};
}
