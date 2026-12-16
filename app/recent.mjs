import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { BIND_FILE, trackedPlayers, toggleRecent, canKeep, getBinding } from './bind.mjs';
import {windowPR} from './period.mjs';
import ui from './cardui.js';
import { C, Q, rainbow, esc, renderPng } from './card.js';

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
    modeStats[ship.ship_id]=modes.slice(1,4).map(key=>{
      const v=ship[key];
      return [v.damage_scouting,v.art_agro+v.torpedo_agro,v.capture_points,
        v.team_capture_points,v.dropped_capture_points,v.team_dropped_capture_points,
        v.battles_since_510].map(x=>Number.isSafeInteger(x)?x:null);
    });
    const [all,a,b,c] = rows[ship.ship_id];
    scoring[ship.ship_id]=[ship.pvp,ship.rank_solo].map(v=>[
      v.damage_scouting ?? null,
      Number.isFinite(v.art_agro+v.torpedo_agro) ? v.art_agro+v.torpedo_agro : null,
      v.capture_points ?? null,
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

function report(name, rank, start, end, meta) {
  const { totals, ships } = difference(start,end,rank);
  const title = name+'  /  '+(rank ? '排位' : '随机')+'近期战绩';
  const range = stamp(start.time)+' 至 '+stamp(end.time)+'  UTC+8';
  if (!ships.length) return { text: [title,range,'该时段没有新增战斗。'].join('\n') };
  const rows = [['类型','场次','胜率','场伤','击杀/场','经验/场','存活率']];
  function add(label,[n,w,d,f,x,s]) {
    if (n) rows.push([label,n,(100*w/n).toFixed(2)+'%',Math.round(d/n).toLocaleString('en-US'),
      (f/n).toFixed(2),Math.round(x/n),(100*s/n).toFixed(1)+'%']);
  }
  if (rank) add('排位',totals[4]);
  else ['总体','单野','双排','三排'].forEach((label,i) => add(label,totals[i]));
  rows.push(['舰船 · '+ships.length+' 艘',...rows[0].slice(1)]);
  for (const [id,v] of ships) add(meta[id]?.zh || meta[id]?.name || id,v);
  const rating=rank?null:windowPR(start,end,ships,meta,true);
  const note = rating ? 'PR 3.0 · 计分 '+rating.battles+' 场' : '按公开累计战绩差值统计';
  const text = [title,range,...(rating?[`PR ${rating.T}`]:[]),...rows.map(r => r.join('  ')),note].join('\n');
  const h = 270+rows.length*64;
  const body = rows.map((r,i) => {
    const header = r[1] === '场次';
    const color = header ? C.cyan : i===1 ? C.gold : C.text;
    const ink=(v,j)=>{
      if(header||!j) return color;
      const n=parseFloat(String(v).replaceAll(',',''));
      return [null,()=>rainbow(n/30),Q.wr,()=>rainbow((n-20000)/100000),
        ()=>rainbow(n/2),Q.xp,()=>rainbow(n/80)][j](n);
    };
    return '<g transform="translate(0 '+(160+64*i)+')"><rect x="32" width="1216" height="62" rx="8" fill="'+(header ? C.line : C.card)+'"/>'+
      r.map((v,j) => '<text x="'+[52,420,585,755,905,1055,1220][j]+'" y="42" text-anchor="'+(j?'end':'start')+'" font-size="29" fill="'+ink(v,j)+'">'+esc(String(v).length>10 && !j ? String(v).slice(0,9)+'…' : String(v))+'</text>').join('')+'</g>';
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="${h}">
    <defs>${ui.defs}</defs><rect width="100%" height="100%" fill="${C.bg2}"/><rect width="100%" height="6" fill="url(#uiRail)"/>
    ${ui.logo('recent')}<text x="48" y="75" font-size="${title.length>26?34:44}" font-weight="700" fill="${C.text}">${esc(title)}</text>
    <text x="50" y="126" font-size="29" fill="${C.dim}">${range}</text>${body}
    <text x="50" y="${h-43}" font-size="27" fill="${C.dim}">${note}</text>
    ${rating?`<text x="1220" y="${h-43}" text-anchor="end" font-size="32" font-weight="700" fill="${Q.score(rating.T)}">PR ${rating.T}</text>`:""}</svg>`;
  return { text, svg };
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
  async function query({ player,userId,mode,period,action }) {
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
    const { text,svg } = report(player.name || id,mode==='rank',start,end,meta);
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
