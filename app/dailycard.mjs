import { C,esc,Q,rainbow } from './card.js';

const format=n=>n.toLocaleString('en-US');
const pct=(w,n)=>n?(100*w/n).toFixed(1)+'%':'—';
const short=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;

export function dailyCard(key,{rows,missing,trend}) {
  const heading=trend?'WWS周报':'WWS日报';
  const md=d=>d.slice(4,6)+'/'+d.slice(6);
  const date=trend?trend[0].key.slice(0,4)+'  '+md(trend[0].key)+' — '+md(key):key.slice(0,4)+' / '+key.slice(4,6)+' / '+key.slice(6);
  const sum=i=>rows.reduce((n,p)=>n+p.total[i],0);
  const battles=sum(0),wins=sum(1);
  const body=[];
  const rect=(x,y,w,h,fill,r=16)=>body.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  const text=(x,y,s,size=30,color=C.text,anchor='start',weight=400)=>
    body.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${esc(String(s))}</text>`);
  const title=(y,s)=>{rect(52,y-30,7,34,C.cyan,3);text(80,y,s,36,C.text,'start',700);};
  rect(0,0,1280,204,'url(#sky)',0);
  rect(0,0,1280,6,'url(#line)',0);
  body.push('<svg width="1280" height="204" overflow="hidden">');
  for (const r of [55,108,162,216]) body.push(`<circle cx="1060" cy="120" r="${r}" stroke="#24435a" fill="none"/>`);
  body.push('<path d="M860 120H1260M1060 6V245" stroke="#32526a"/><path d="M1060 120L1185 16A162 162 0 0 1 1222 120Z" fill="url(#sweep)"/><circle cx="1172" cy="87" r="7" fill="#77ebfa"/><circle cx="1172" cy="87" r="15" stroke="#77ebfa" fill="none"/>');
  body.push('</svg>');
  text(54,59,'WOWS    /    ASIA      +      '+date,26,C.cyan,'start',700);
  text(48,147,heading,72,C.text,'start',700);
  const rated=rows.filter(p=>Number.isFinite(p.pr));
  const avgPR=rated.length?Math.round(rated.reduce((n,p)=>n+p.pr,0)/rated.length):null;
  const damage=battles?Math.round(sum(2)/battles):0;
  const dmgColor=d=>rainbow((d-20000)/100000);
  const prColor=v=>v==null?C.dim:Q.score(v);
  const prText=v=>v==null?'—':String(v);
  const summary=[
    ['总场次',format(battles),rainbow(battles/50)],
    ['平均胜率',pct(wins,battles),battles?Q.wr(wins/battles*100):C.dim],
    ['平均场均',battles?format(damage):'—',battles?dmgColor(damage):C.dim],
    ['平均PR',prText(avgPR),prColor(avgPR)],
  ];
  summary.forEach(([label,value,color],i)=>{
    const x=48+i*298;
    rect(x,230,288,145,C.card);
    text(x+24,275,label,28,'#b5c3d8');
    text(x+24,349,value,48,color,'start',700);
  });
  let y=448;
  if (rows.length) {
    title(y,trend?'本周高光':'今日高光');
    const awards=[
      ['最高胜率',p=>p.total[1]/p.total[0],v=>pct(v,1),v=>Q.wr(v*100)],
      ['最高PR',p=>p.pr,prText,prColor],
      ['最高场均',p=>p.total[2]/p.total[0],v=>format(Math.round(v)),dmgColor],
    ];
    if (trend) awards.push(['最多场次',p=>p.total[0],format,n=>rainbow(n/105)]);
    awards.forEach(([label,value,print,paint],i)=>{
      const best=rows.filter(p=>Number.isFinite(value(p))).sort((a,b)=>value(b)-value(a)||b.total[0]-a.total[0])[0];
      const left=48+(trend?298:398)*i;
      rect(left,y+30,trend?288:388,187,C.card);
      text(left+22,y+76,label,28,'#b5c3d8');
      text(left+22,y+128,best?short(best.name,trend?14:17):'—',best?.name.length>(trend?9:12)?25:32,C.text,'start',700);
      text(left+22,y+186,best?print(value(best)):'—',40,best?paint(value(best)):C.dim,'start',700);
    });
    y+=295;
    title(y,'出击名单');
    y+=34;
    const cols=[70,482,631,792,966,1060,1208];
    const line=(values,colors)=>values.forEach((s,i)=>text(cols[i],y+49,s,
      i===0 && String(s).length>15?23:28,colors?.[i]||C.dim,i?'end':'start',colors?700:400));
    line(['游戏昵称','胜 / 场','PR','胜率','场均伤害','击沉','场均经验']);
    y+=74;
    for (const {name,total:[n,w,d,k,xp],pr} of rows) {
      rect(48,y,1184,84,C.card);
      const wr=Q.wr(100*w/n);
      line([short(name,18),w+' / '+n,prText(pr),pct(w,n),format(Math.round(d/n)),k,format(Math.round(xp/n))],
        [C.text,rainbow(n/15),prColor(pr),wr,dmgColor(d/n),rainbow(k/15),Q.xp(xp/n)]);
      rect(76,y+65,260,5,C.line);
      if(w) rect(76,y+65,260*w/n,5,wr);
      y+=96;
    }
  } else {
    title(y,missing?'暂无完整战绩':'没有新增战斗');
  }
  if (trend) {
    y+=70;
    title(y,'七日走势');
    const series=[['pr','每日平均 PR',C.cyan,3000],['wr','每日平均胜率',C.gold,100]];
    const x=i=>192+i*150;
    const top=y+80;
    rect(48,y+32,1184,490,C.card);
    for(let i=0;i<=5;i++) {
      const level=top+i*54;
      body.push(`<path d="M170 ${level}H1112" stroke="${C.line}" stroke-width="2"/>`);
      text(148,level+9,3000-i*600,24,C.cyan,'end');
      text(1132,level+9,(100-i*20)+'%',24,C.gold);
    }
    trend.forEach(({key},i)=>{
      text(x(i),top+320,md(key),26,C.text,'middle');
    });
    series.forEach(([field,label,color,max],j)=>{
      const lx=712+j*246;
      rect(lx,y-18,36,6,color,3);
      text(lx+48,y-5,label,26,color);
      const line=[],dots=[];
      let connected=false;
      trend.forEach((point,i)=>{
        const v=point[field];
        const ok=Number.isFinite(v);
        text(x(i),top+368+j*44,ok?(j?v.toFixed(1)+'%':v):'—',26,ok?color:C.dim,'middle',700);
        if (!ok) { connected=false; return; }
        const cy=top+270*(1-v/max);
        line.push((connected?'L':'M')+x(i)+' '+cy);
        connected=true;
        dots.push(`<circle cx="${x(i)}" cy="${cy}" r="${j?6:10}" fill="${color}" stroke="${C.bg2}" stroke-width="2"/>`);
      });
      if (line.length) body.push(`<path d="${line.join(' ')}" stroke="${color}" stroke-width="5" stroke-linejoin="round" fill="none"/>`,...dots);
    });
    y+=522;
  }
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="${y+56}">
    <defs><linearGradient id="sky"><stop stop-color="#121e36"/><stop offset="1" stop-color="#0b2635"/></linearGradient>
    <linearGradient id="line"><stop stop-color="${C.cyan}"/><stop offset=".5" stop-color="${C.violet}"/><stop offset="1" stop-color="${C.gold}"/></linearGradient>
    <linearGradient id="sweep" x2="0" y2="1"><stop stop-color="#4cc9f0" stop-opacity="0"/><stop offset="1" stop-color="#4cc9f0" stop-opacity=".5"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="${C.bg2}"/>${body.join('')}</svg>`;
  const textOut=[date+' '+heading,summary.map(([k,v])=>k+' '+v).join(' · '),
    ...(trend?trend.map(p=>md(p.key)+'  PR '+prText(p.pr)+'  胜率 '+(p.wr==null?'—':pct(p.wr,100))):[]),
    ...rows.map(p=>p.name+' '+p.total[1]+'胜 / '+p.total[0]+'场  PR '+prText(p.pr))].join('\n');
  return {svg,text:textOut};
}
