import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { BIND_FILE, trackedPlayers, toggleRecent, canKeep, getBinding } from './bind.mjs';
import {windowRows} from './period.mjs';
import {displayScore} from './pr3.js';
import {names,row} from './cards/modes.js';
import {recentCard} from './cards/combat.js';
import { renderPng } from './card.js';

const day = 86400000;
const local = t => new Date(t + 8 * 3600000).toISOString();
const stamp = t => local(t).slice(0,16).replace('T',' ');
// 快照键按北京时间 04:00 换日，卡片仍显示实际北京时间。
export const date = t => local(t - 4 * 3600000).slice(0,10).replaceAll('-','');
export const untilReset = now => day - ((now + 4 * 3600000) % day);
const modes = ['pvp','pvp_solo','pvp_div2','pvp_div3','rank_solo'];
const fields = ['battles','wins','damage_dealt','frags','xp','survived_battles'];
const invalid = 'WG 战绩暂不完整或发生回退，请稍后重试。';
const zero = () => fields.map(() => 0);

export function snapshot(ships, time) {
  if (!Array.isArray(ships) || !ships.length) throw Error('未找到公开战绩，请检查账号可见性。');
  const rows = {}, scoring={}, modeStats={};
  for (const ship of ships) {
    if (!Number.isInteger(ship.ship_id) || rows[ship.ship_id]) throw Error(invalid);
    rows[ship.ship_id] = modes.map(m => {
      const v = fields.map(k => ship[m]?.[k]);
      if (v.some(x => !Number.isSafeInteger(x) || x < 0) || v[1] > v[0] || v[5] > v[0]) throw Error(invalid);
      return v;
    });
    modeStats[ship.ship_id]=modes.slice(1).map(key=>{
      const v=ship[key];
      return [v.damage_scouting,v.art_agro+v.torpedo_agro,v.capture_points,
        v.team_capture_points,v.dropped_capture_points,v.team_dropped_capture_points,
        v.battles_since_510].map(x=>Number.isSafeInteger(x)?x:null);
    });
    const [all,a,b,c] = rows[ship.ship_id];
    scoring[ship.ship_id]=[ship.pvp,ship.rank_solo].map(v=>[
      v.damage_scouting ?? null,
      Number.isFinite(v.art_agro+v.torpedo_agro) ? v.art_agro+v.torpedo_agro : null,
      v.capture_points ?? null, v.dropped_capture_points ?? null,
    ]);
    // WG 部分历史击杀数与分组之和不同，只核对场次、胜场与伤害。
    if ([0,1,2].some(i => all[i] !== a[i]+b[i]+c[i])) throw Error(invalid);
  }
  return { time, rows, scoring, modeStats };
}

export function difference(start, end, rank) {
  const totals = modes.map(zero);
  const ships = [];
  for (const id of Object.keys(start.rows)) if (!end.rows[id]) throw Error(invalid);
  for (const [id, row] of Object.entries(end.rows)) {
    const delta = row.map((values,m) => {
      const v = values.map((x,i) => x - (start.rows[id]?.[m][i] ?? 0));
      if (v.some(x => x < 0) || v[1] > v[0] || v[5] > v[0] || (!v[0] && v.some(Boolean))) throw Error(invalid);
      v.forEach((x,i) => totals[m][i] += x);
      return v;
    });
    const stats = delta[rank ? 4 : 0];
    if (stats[0]) ships.push([id,stats]);
  }
  return { totals, ships: ships.sort((a,b) => b[1][0]-a[1][0]) };
}

const retention = 360;
export function windowFor(period, now, extended=false) {
  if (/^\d+$/.test(period)) {
    if (+period < 1 || (!extended && +period > retention)) throw Error('天数范围为 1～360。');
    return [date(now - (Number(period)-1)*day), null];
  }
  const [a,b] = period.split('-');
  const parse = s => Date.parse(s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6)+'T04:00:00+08:00');
  const x = parse(a), y = parse(b);
  if (!Number.isFinite(x+y) || date(x)!==a || date(y)!==b || x>y || b>date(now) || (!extended && a<date(now-(retention-1)*day)))
    throw Error(extended ? '请检查日期区间。' : '请使用最近 360 天内的有效日期。');
  return [a, b === date(now) ? null : date(y+day)];
}

// 历史快照只留有随机总体和排位的部分累计字段，不能拆回各组队模式。
function cumulativeRow(start,end,id,stats,rank){
  const [b,wins,dmg,frags,xp,surv]=stats;
  const i=Number(rank),before=start.rows[id]?.[rank?4:0]?.[0];
  const delta=(a,v)=>Number.isFinite(v)&&Number.isFinite(a)&&v>=a?v-a:null;
  const extras=(end.scoring[id]?.[i]||[]).map((v,j)=>delta(before?start.scoring[id]?.[i]?.[j]:0,v));
  const [scout,pot,capture_points,dropped_capture_points]=extras;
  const cover=rank?delta(before?start.modeStats?.[id]?.[3]?.[6]:0,end.modeStats?.[id]?.[3]?.[6]):null;
  return {sid:id,b,wins,dmg,frags,xp,surv,scout,pot,capture_points,dropped_capture_points,battles_since_510:cover};
}
export function report(name, rank, start, end, meta, sid) {
  if(sid){
    const select=s=>({...s,rows:s.rows[sid]?{[sid]:s.rows[sid]}:{}});
    start=select(start);end=select(end);
    name+=' · '+(meta[sid]?.zh||meta[sid]?.name||sid);
  }
  const {totals,ships}=difference(start,end,false);
  const ranked=difference(start,end,true).ships;
  const title=name+'  /  '+(rank?'排位':'随机')+'近期战绩';
  const range=stamp(start.time)+' 至 '+stamp(end.time)+'  UTC+8';
  if (!ranked.length && (rank||!ships.length)) return {text:[title,range,'该时段没有新增战斗。'].join('\n')};
  const random=windowRows(start,end,ships)||[];
  const score=rows=>displayScore(rows,meta,'recent');
  const rating=score(random);
  const ranks=start.scoring&&end.scoring?ranked.map(([id,v])=>cumulativeRow(start,end,id,v,true)):[];
  const rankedRating=score(ranks);
  // 部分 WG 排位记录只有全队点数，缺失个人数据时不展示该轴。
  if(rankedRating){
    if(ranks.some(r=>!Number.isFinite(r.capture_points)&&!Number.isFinite(r.dropped_capture_points)))rankedRating.dims.control=null;
    if(ranks.some(r=>!Number.isFinite(r.scout)))rankedRating.dims.scout=null;
  }
  const modeRows=names.map((label,i)=>{
    const value=i===3?rankedRating:score(random.map(r=>({sid:r.sid,split:{[modes[i+1]]:r.split?.[modes[i+1]]}})));
    return row(label,totals[i+1],value);
  });
  const byShip=(list,rows)=>{
    const scores=new Map(rows.map(r=>[String(r.sid),score([r])]));
    return list.map(([id,v])=>row(meta[id]?.zh||meta[id]?.name||id,v,scores.get(id)));
  };
  const legacy=rating&&(!start.modeStats||!end.modeStats);
  const radar=legacy?score(ships.map(([id,v])=>cumulativeRow(start,end,id,v,false))):rating;
  return recentCard(name,rank||!ships.length,range,{
    totals,modeRows,rating,rankedRating,radar,random:byShip(ships,random),ranked:byShip(ranked,ranks)
  });
}

export function createRecent(api, meta, clock = Date.now, root = path.join(path.dirname(BIND_FILE),'recent')) {
  const pending = new Map();
  const active = id => trackedPlayers().some(p => String(p.id) === id);
  async function capture(id) {
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const data = await api('ships/stats',{ account_id:id, extra:modes.slice(1).join(',') },0);
      return snapshot(data?.[id],clock());
    })();
    pending.set(id,job);
    try { return await job; } finally { pending.delete(id); }
  }
  function file(id,d) { return path.join(root,id,d+'.json.gz'); }
  const marker = (id,qq) => path.join(root,id,'keep-'+qq);
  const kept = id => fs.existsSync(path.join(root,id)) &&
    fs.readdirSync(path.join(root,id)).some(f => /^keep-\d+$/.test(f));
  function prune(id,now) {
    if (kept(id)) return;
    const cutoff = date(now-(retention-1)*day);
    for (const f of fs.readdirSync(path.join(root,id))) {
      if (/^\d{8}\.json\.gz$/.test(f) && f.slice(0,8)<cutoff) fs.unlinkSync(path.join(root,id,f));
    }
  }
  function read(id,d) { return JSON.parse(gunzipSync(fs.readFileSync(file(id,d))).toString()); }
  function save(id,s,reset=false) {
    const dest = file(id,date(s.time));
    if (!reset && fs.existsSync(dest)) return;
    const dir = path.dirname(dest);
    fs.mkdirSync(dir,{ recursive:true });
    if (!reset) {
      const previous = fs.readdirSync(dir).filter(f => /^\d{8}\.json\.gz$/.test(f)).sort().at(-1);
      if (previous) difference(read(id,previous.slice(0,8)),s,false);
    }
    fs.writeFileSync(dest+'.tmp',gzipSync(JSON.stringify(s)));
    fs.renameSync(dest+'.tmp',dest);
    if (reset) {
      for (const f of fs.readdirSync(dir)) {
        if (/^\d{8}\.json\.gz$/.test(f) && f.slice(0,8)<date(s.time)) fs.unlinkSync(path.join(dir,f));
      }
    } else prune(id,s.time);
  }
  async function query({ player,userId,mode,period,action,sid }) {
    const id = String(player.id);
    if (!/^\d+$/.test(id)) throw Error('账号 ID 无效');
    if (action?.startsWith('keep-')) {
      if (!canKeep(userId) || getBinding(userId)!==player) throw Error('操作不可用');
      const flag = marker(id,userId);
      if (action==='keep-on') {
        const s = await capture(id);
        if (getBinding(userId)!==player) throw Error('绑定已变化，请重试');
        save(id,s);
        if (!toggleRecent(userId,player,true)) throw Error('开启记录失败');
        fs.writeFileSync(flag,'1');
      } else if (action==='keep-off') {
        fs.rmSync(flag,{force:true});
      }
      return {text:player.name+' · 长期保留'+(kept(id)?'已开启':'已关闭，按 360 天滚动清理')+' · 采集'+(active(id)?'中':'已暂停')};
    }
    if (action === 'off') {
      if (!toggleRecent(userId,player,false)) throw Error('关闭记录失败');
      return { text:'已关闭当前绑定的近期记录。' };
    }
    if (action === 'on') {
      const s = await capture(id);
      save(id,s,!active(id) && !kept(id));
      if (!toggleRecent(userId,player,true)) throw Error('开启记录失败');
      return { text:player.name+' 已开启近期记录。发送 wws me recent 或 wws me recent 7 查询，首次记录前的战绩无法追溯。' };
    }
    if (!active(id)) return { text:'该账号尚未开启近期记录。绑定后发送 wws recent on。' };
    const extended = canKeep(userId) && String(getBinding(userId)?.id)===id && fs.existsSync(marker(id,userId));
    const [from,to] = windowFor(period,clock(),extended);
    const end = to ? (fs.existsSync(file(id,to)) && read(id,to)) : await capture(id);
    if (!end) return { text:'缺少结束日期次日的快照，无法准确统计。' };
    if (!active(id)) return { text:'记录已关闭。' };
    if (!to) save(id,end);
    const dates = fs.readdirSync(path.join(root,id)).filter(f => /^\d{8}\.json\.gz$/.test(f)).map(f=>f.slice(0,8)).sort();
    const first = dates.find(d => d>=from && d<=date(end.time));
    if (!first || (period.includes('-') && first!==from)) return { text:'缺少起始快照，最早记录日期为 '+dates[0] };
    const start = read(id,first);
    if (start.time>=end.time) return { text:'已建立基准快照，请在战斗后再查。' };
    const { text,svg } = report(player.name || id,mode==='rank',start,end,meta,sid);
    if (svg) try { return { text,image:await renderPng(svg) }; } catch { /* 文字兜底 */ }
    return { text };
  }
  let busy = false;
  let swept;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const now = clock();
      if (swept !== date(now) && fs.existsSync(root)) {
        for (const dir of fs.readdirSync(root,{withFileTypes:true})) {
          if (dir.isDirectory() && /^\d+$/.test(dir.name)) prune(dir.name,now);
        }
        swept = date(now);
      }
      for (const id of new Set(trackedPlayers().map(p=>String(p.id)))) {
        if (!/^\d+$/.test(id) || fs.existsSync(file(id,date(clock())))) continue;
        try {
          const s = await capture(id);
          if (active(id)) save(id,s);
        } catch { console.warn('[recent] daily snapshot failed, retry next tick'); }
      }
    } finally { busy=false; }
  }
  async function dailySnapshot(id, key) {
    if (active(id) && fs.existsSync(file(id,key))) {
      const s=read(id,key);
      if (s.scoring) return s;
    }
    return capture(id);
  }
  return { query,tick,dailySnapshot };
}
