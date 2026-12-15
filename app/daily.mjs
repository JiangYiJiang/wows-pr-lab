import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {getBinding,BIND_FILE} from './bind.mjs';
import {date,difference,untilReset} from './recent.mjs';
import {dailyCard} from './dailycard.mjs';
import {scoreAccount,WEIGHTS} from './scorer.js';
import {renderPng} from './card.js';

const day=86400000;
const busy=new Set();

async function onebot(action,body) {
  const base=(process.env.ONEBOT_API_BASE || 'http://127.0.0.1:3000').replace(/\/+$/,'');
  const headers={'Content-Type':'application/json'};
  if (process.env.ONEBOT_TOKEN) headers.Authorization='Bearer '+process.env.ONEBOT_TOKEN;
  const res=await fetch(base+'/'+action,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  if (!res.ok) throw Error('OneBot unavailable');
  return res.json();
}

export async function roster(group,call=onebot,lookup=getBinding) {
  const result=await call('get_group_member_list',{group_id:Number(group),no_cache:true});
  if (result.retcode!==0 || !Array.isArray(result.data) || !result.data.length) throw Error('No members');
  const players=new Map();
  for (const member of result.data) {
    const b=lookup(String(member.user_id));
    if (b && /^\d+$/.test(b.id) && b.region==='asia') players.set(String(b.id),b.name);
  }
  return players;
}

export function dailyPR(a,b,random,ranked,meta,refs) {
  if (!refs || !a.scoring || !b.scoring) return null;
  const ships=[];
  for (const [sid,stats] of random) {
    const [battles,wins,dmg,frags,xp,surv]=stats;
    const row={sid,b:battles,wins,dmg,frags,xp,surv};
    if (b.rows?.[sid]?.length>=4) {
      row.split={};
      for (const [i,key] of ['pvp_solo','pvp_div2','pvp_div3'].entries()) {
        const prev=a.rows[sid]?.[i+1];
        const [n,w,d,k,,s]=b.rows[sid][i+1].map((v,j)=>v-(prev?.[j]??0));
        if (!n) continue;
        const extra=(b.modeStats?.[sid]?.[i]||[]).map((v,j)=>{
          const old=prev?.[0]?a.modeStats?.[sid]?.[i]?.[j]:0;
          return Number.isFinite(v)&&Number.isFinite(old)&&v>=old?v-old:null;
        });
        const [scout,pot,capture_points,team_capture_points,dropped_capture_points,
          team_dropped_capture_points,battles_since_510]=extra;
        row.split[key]={b:n,wins:w,dmg:d,frags:k,surv:s,scout,pot,capture_points,
          team_capture_points,dropped_capture_points,team_dropped_capture_points,battles_since_510};
      }
    } else {
      const old=a.rows[sid]?.[0]?.[0]?a.scoring[sid]?.[0]:[0,0];
      const current=b.scoring[sid]?.[0];
      if (![0,1].every(i=>Number.isFinite(current?.[i])&&Number.isFinite(old?.[i])&&current[i]>=old[i])) return null;
      row.scout=current[0]-old[0];row.pot=current[1]-old[1];
    }
    ships.push(row);
  }
  const result=scoreAccount({ships,meta},{...refs,weights:WEIGHTS,omitMissingCap:true});
  return result.shipsCount ? result.T : null;
}

export function summarize(players,before,after,meta,refs) {
  const rows=[];
  let missing=0, idle=0;
  for (const [id,name] of players) {
    const a=before[id], b=after[id];
    if (!a || !b) { missing++; continue; }
    try {
      const {totals,ships}=difference(a,b,false);
      const ranked=difference(a,b,true);
      const total=totals[0].map((x,i)=>x+totals[4][i]);
      if (!total[0]) { idle++; continue; }
      let pr=null;
      try { pr=dailyPR(a,b,ships,ranked.ships,meta,refs); }
      catch { console.warn('[daily] PR unavailable'); }
      rows.push({name,total,pr});
    } catch { missing++; }
  }
  rows.sort((a,b)=>b.total[1]-a.total[1] || b.total[0]-a.total[0]);
  return {rows,missing,idle};
}

export function weeklyReport(players,days,meta,refs) {
  const start={};
  const trend=days.slice(0,7).map(({key,data},i)=>{
    for (const [id,s] of Object.entries(data)) start[id] ??= s;
    const {rows}=summarize(players,data,days[i+1].data,meta,refs);
    const rated=rows.filter(p=>Number.isFinite(p.pr));
    const battles=rows.reduce((n,p)=>n+p.total[0],0);
    return {key,pr:rated.length?Math.round(rated.reduce((n,p)=>n+p.pr,0)/rated.length):null,
      wr:battles?100*rows.reduce((n,p)=>n+p.total[1],0)/battles:null};
  });
  return {...summarize(players,start,days[7].data,meta,refs),trend};
}

export async function runDaily(capture,meta,options={}) {
  const groups=new Set((process.env.WWS_DAILY_GROUPS||'').split(/[,\s]+/).filter(s=>/^[1-9]\d{4,11}$/.test(s)));
  for (const group of groups) {
    if (busy.has(group)) continue;
    busy.add(group);
    try { await processGroup(group,capture,meta,options); }
    catch { console.warn('[daily] report failed, check group configuration and API'); }
    finally { busy.delete(group); }
  }
}

async function processGroup(group,capture,meta,{clock=Date.now,call=onebot,lookup=getBinding,refs,
  root=path.join(path.dirname(BIND_FILE),'daily')}={}) {
  const now=clock(), today=date(now), yesterday=date(now-day);
  const dir=path.join(root,group);
  fs.mkdirSync(dir,{recursive:true});
  const file=key=>path.join(dir,key+'.gz');
  const load=key=>fs.existsSync(file(key)) ? JSON.parse(gunzipSync(fs.readFileSync(file(key))).toString()) : null;
  const save=state=>{
    const dest=file(today);
    fs.writeFileSync(dest+'.tmp',gzipSync(JSON.stringify(state)));
    fs.renameSync(dest+'.tmp',dest);
  };
  const state=load(today) || {data:{}};
  const elapsed=day-untilReset(now);
  const upgrade=refs && state.delivery==='baseline' && !state.checkedScoring;
  const monday=new Date(now+4*3600000).getUTCDay()===1;
  const weeklyDue=()=>monday && elapsed<4*3600000 && state.delivery==='sent' && !state.weekly;
  if (state.complete && state.delivery && !upgrade && !weeklyDue()) return;
  const previous=load(yesterday);
  for (const f of fs.readdirSync(dir)) {
    if (/^\d{8}\.gz$/.test(f) && f.slice(0,8)<date(now-7*day)) fs.unlinkSync(path.join(dir,f));
  }
  const players=await roster(group,call,lookup);
  for (const id of players.keys()) {
    const old=state.data[id];
    if (old && (!upgrade || old.scoring)) continue;
    try {
      const s=await capture(id,today);
      if (date(s.time)!==today) continue;
      if (!old) state.data[id]=s;
      else if (difference(old,s,false).totals.every(v=>!v[0])) old.scoring=s.scoring;
    } catch { /* 15 分钟后补采 */ }
  }
  state.complete=[...players.keys()].every(id=>state.data[id]);
  if (refs) state.checkedScoring=true;
  // 首次部署先建基准。超过上午 8 点不补发过期日报。
  if (!previous || elapsed>=4*3600000 || !players.size) state.delivery ||= 'baseline';
  save(state);
  if (!state.delivery && (state.complete || elapsed>=30*60000)) {
    await deliver('delivery',summarize(players,previous.data,state.data,meta,refs));
  }
  if (weeklyDue() && players.size) {
    const days=Array.from({length:8},(_,i)=>{
      const key=date(now-(7-i)*day);
      return {key,data:i===7?state.data:(load(key)?.data || {})};
    });
    await deliver('weekly',weeklyReport(players,days,meta,refs));
  }

  async function deliver(field,report) {
    const {svg,text}=dailyCard(yesterday,report);
    let image;
    try { image=await renderPng(svg); } catch { console.warn('[daily] using text'); }
    const send=segment=>call('send_group_msg',{group_id:Number(group),message:[segment]});
    // 先落盘。网络超时可能已经送达，不重发状态未知的消息。
    state[field]='pending';
    save(state);
    let res=image && await send({type:'image',data:{file:'base64://'+image.toString('base64')}});
    if (!image || res.status==='failed') res=await send({type:'text',data:{text}});
    if (res.retcode===0) state[field]='sent';
    else if (res.status==='failed') state[field]=null;
    save(state);
    console.log('[daily]',yesterday,field,state[field] || 'rejected');
  }
}
