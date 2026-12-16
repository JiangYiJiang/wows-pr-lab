'use strict';
/**
 * 战绩卡片渲染：SVG -> PNG（sharp/librsvg，不需要 Chromium）
 *
 * 为什么不用 puppeteer：服务器只有 4G，QQ 客户端 + 转换层已经吃掉 ~2G，
 * 再跑一个 Chromium 容易 OOM；librsvg 渲染 900px 卡片只要几十毫秒、几十 MB。
 *
 * 代价：没有浏览器排版能力，布局全部手写坐标，字体依赖系统里装中文字体
 * （Ubuntu: sudo apt install -y fonts-noto-cjk）。
 */

const { scoreOf } = require('./scorer');

const ui=require('./cardui');
const W = ui.layout.width; // 所有卡片统一宽度

const {C,F}=ui;

/** 名字越长字号越小，三张卡片同一套 */
function nameSizeOf(name) {
  const n = String(name || '').length;
  return n <= 14 ? 40 : n <= 20 ? 34 : 27;
}

const CLASS_ZH = {
  AirCarrier: '航母', Battleship: '战列', Cruiser: '巡洋', Destroyer: '驱逐', Submarine: '潜艇',
};
const CLASS_EN = {
  AirCarrier: 'CV', Battleship: 'BB', Cruiser: 'CA', Destroyer: 'DD', Submarine: 'SS',
};
const CLASS_ORDER = ['AirCarrier', 'Battleship', 'Cruiser', 'Destroyer', 'Submarine'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cut(s, n) {
  const t = String(s == null ? '' : s);
  return t.length <= n ? t : t.slice(0, n - 1) + '…';
}

function num(v, d = 0) {
  const n = Number(v || 0);
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

const TIERS = [
  { min: 2800, zh: '战舰仙人', color: ui.palette[8], rainbow: true },
  { min: 2400, zh: '顶尖', color: ui.palette[7] },
  { min: 2100, zh: '卓越', color: ui.palette[6] },
  { min: 1850, zh: '优秀', color: ui.palette[5] },
  { min: 1600, zh: '良好', color: ui.palette[4] },
  { min: 1200, zh: '平均水平', color: ui.palette[3] },
  { min: 900, zh: '普通', color: ui.palette[2] },
  { min: 600, zh: '低于平均', color: ui.palette[1] },
  { min: 0, zh: '还需努力', color: ui.palette[0] },
];

/** 档位色：最高档是炫彩（走 #rb 渐变），其余用本色 */
function tierPaint(t) {
  return t && t.rainbow ? 'url(#rb)' : (t ? t.color : C.text);
}

function tierOf(T) {
  const v = Number(T || 0);
  return TIERS.find((t) => v >= t.min) || TIERS[TIERS.length - 1];
}

/** 距离下一评级：返回 {text, next} */
function nextTier(T) {
  const v = Number(T || 0);
  const up = [600, 900, 1200, 1600, 1850, 2100, 2400, 2800].find((x) => x > v);
  if (!up) return { text: `超过最高评级 +${Math.round(v - 2800)}`, gap: 0 };
  return { text: `距离下一评级 +${Math.round(up - v)}`, gap: up - v };
}

function fmtDate(unix) {
  if (!unix) return '—';
  const d = new Date(unix * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 普通指标最高深紫，保留原有分档边界 */
function rainbow(t) {
  return Number.isFinite(t) ? ui.palette[Math.min(7, Math.round(8*clamp01(t)))] : C.dim;
}

/** 绝对标尺：每个指标固定「差→好」区间，跨玩家可比 */
const Q = {
  // 场数：10 场以下偏红，4000 场以上到紫（对数刻度）
  battles: (b) => rainbow((Math.log10(Math.max(1, Number(b) || 1) + 1) - 1.0) / 2.6),
  // 评分：直接取档位色，和评级条同一套尺度
  score: T => tierPaint(tierOf(T)),
  // 五维 z：-0.9σ 红 → +0.6σ 紫
  z: (z) => rainbow((Number(z || 0) + 0.9) / 1.5),
  // 胜率：42% 红 → 62% 紫
  wr: (w) => rainbow((Number(w) - 42) / 20),
  // 经验：800 红 → 2300 紫
  xp: (v) => rainbow((Number(v) - 800) / 1500),
};

/** 段标题：左侧竖条 + 文本（对齐参考卡的「总体数据」样式） */
function sectionTitle(x, y, text) {
  return `<rect x="${x}" y="${y - 13}" width="3" height="16" rx="1.5" fill="${C.cyan}"/>` +
    `<text x="${x + 12}" y="${y}" fill="${C.text}" font-size="16" font-weight="700" letter-spacing="1">${esc(text)}</text>`;
}

const INNER_W = W - 88;
// 列位置按内宽比例算，改卡宽时自动铺开
const COLS = [
  { key: 'battles', label: '场数', f: 0.27, align: 'end' },
  { key: 'T', label: '评分(PR)', f: 0.41, align: 'end' },
  { key: 'winrate', label: '胜率', f: 0.55, align: 'end' },
  { key: 'avgDamage', label: '伤害', f: 0.68, align: 'end' },
  { key: 'avgFrags', label: '击杀', f: 0.80, align: 'end' },
  { key: 'avgXp', label: '经验', f: 1.0, align: 'end' },
].map((c) => ({ ...c, x: 44 + INNER_W * c.f }));

function tableHead(y) {
  const out = [];
  out.push(`<text x="44" y="${y}" fill="${C.dim2}" font-size="12.5">名称</text>`);
  for (const c of COLS) {
    out.push(`<text x="${c.x}" y="${y}" fill="${C.dim2}" font-size="12.5" text-anchor="end">${c.label}</text>`);
  }
  out.push(`<line x1="44" y1="${y + 10}" x2="${W - 44}" y2="${y + 10}" stroke="${C.line}"/>`);
  return out.join('');
}

function tableRow(y, name, en, row, idx) {
  const t = row.T == null ? null : tierOf(row.T);
  const z = row.z || {};
  const out = [];
  if (idx % 2 === 1) {
    out.push(`<rect x="36" y="${y - 18}" width="${W - 72}" height="30" rx="6" fill="rgba(255,255,255,0.022)"/>`);
  }
  out.push(`<text x="44" y="${y}" fill="${C.text}" font-size="15">${esc(name)}</text>`);
  if (en) out.push(`<text x="${44 + name.length * 15 + 8}" y="${y}" fill="${C.dim2}" font-size="11.5">${esc(en)}</text>`);

  out.push(`<text x="${COLS[0].x}" y="${y}" fill="${Q.battles(row.battles)}" font-size="15" font-weight="700" text-anchor="end">${num(row.battles)}</text>`);
  if (t) {
    out.push(`<text x="${COLS[1].x}" y="${y}" fill="${Q.score(row.T)}" font-size="15" font-weight="700" text-anchor="end">${Math.round(row.T)}</text>`);
  } else {
    out.push(`<text x="${COLS[1].x}" y="${y}" fill="${C.dim2}" font-size="15" text-anchor="end">—</text>`);
  }
  const wrColor = z.wr != null ? Q.z(z.wr) : Q.wr(row.winrate);
  out.push(`<text x="${COLS[2].x}" y="${y}" fill="${wrColor}" font-size="15" font-weight="700" text-anchor="end">${Number(row.winrate || 0).toFixed(2)}%</text>`);
  const dmgColor = z.dmg != null ? Q.z(z.dmg) : C.text;
  out.push(`<text x="${COLS[3].x}" y="${y}" fill="${dmgColor}" font-size="15" font-weight="700" text-anchor="end">${num(Math.round(row.avgDamage || 0))}</text>`);
  const frColor = z.frags != null ? Q.z(z.frags) : C.text;
  out.push(`<text x="${COLS[4].x}" y="${y}" fill="${frColor}" font-size="15" font-weight="700" text-anchor="end">${Number(row.avgFrags || 0).toFixed(2)}</text>`);
  out.push(`<text x="${COLS[5].x}" y="${y}" fill="${Q.xp(row.avgXp)}" font-size="15" font-weight="700" text-anchor="end">${num(Math.round(row.avgXp || 0))}</text>`);
  return out.join('');
}

/** 等级聚合（无 tiers 字段时的兜底，按等级从高到低） */
function byTier(ships) {
  const agg = {};
  for (const s of ships || []) {
    const k = Number(s.tier || 0);
    if (!k) continue;
    const a = agg[k] || (agg[k] = { tier: k, battles: 0, wins: 0, dmg: 0, frags: 0, xp: 0, zs: 0 });
    a.battles += Number(s.battles || 0);
    a.wins += Number(s.wins || 0);
    a.dmg += Number(s.dmg || 0);
    a.frags += Number(s.frags || 0);
    a.xp += Number(s.xp || 0);
    a.zs += Number(s.zs || 0) * Number(s.battles || 0);
  }
  return Object.values(agg)
    .filter((a) => a.battles > 0)
    .map((a) => ({
      tier: a.tier,
      battles: a.battles,
      T: a.battles ? scoreOf(a.zs / a.battles) : null,
      winrate: (a.wins / a.battles) * 100,
      avgDamage: a.dmg / a.battles,
      avgFrags: a.frags / a.battles,
      avgXp: a.xp / a.battles,
    }))
    .sort((a, b) => b.tier - a.tier);
}

/** 分数分布曲线（经验人群分布），标出玩家位置 */
function distChart(dist, T, x0, y0, w, h) {
  const ts = dist && dist.t;
  const fs = dist && dist.f;
  if (!Array.isArray(ts) || !Array.isArray(fs) || ts.length < 2) return { svg: '', height: 0 };

  const maxF = Math.max(...fs) || 1;
  const hi=Math.max(5000,Math.ceil(T/500)*500);
  const X = (v) => x0 + (Math.max(0, Math.min(hi, v)) / hi) * w;
  const Y = (v) => y0 + h - (v / maxF) * h * 0.9;
  const base = y0 + h;

  let line = `M ${X(ts[0]).toFixed(1)} ${Y(fs[0]).toFixed(1)}`;
  for (let i = 1; i < ts.length; i++) line += ` L ${X(ts[i]).toFixed(1)} ${Y(fs[i]).toFixed(1)}`;
  const area = `${line} L ${X(ts[ts.length - 1]).toFixed(1)} ${base} L ${X(ts[0]).toFixed(1)} ${base} Z`;

  // 玩家位置在曲线上的高度
  let fy = fs[fs.length - 1];
  for (let i = 1; i < ts.length; i++) {
    if (ts[i] >= T) {
      const span = ts[i] - ts[i - 1] || 1;
      fy = fs[i - 1] + (fs[i] - fs[i - 1]) * ((T - ts[i - 1]) / span);
      break;
    }
  }
  const px = X(T);
  const py = Y(fy);
  const tt = tierOf(T);
  const tc = tierPaint(tt);

  const out = [];
  out.push(`<defs><clipPath id="tail"><rect x="${px.toFixed(1)}" y="${y0 - 6}" width="${Math.max(0, x0 + w - px).toFixed(1)}" height="${h + 12}"/></clipPath></defs>`);
  // 网格
  for (let v = 0; v <= hi; v += 500) {
    out.push(`<line x1="${X(v).toFixed(1)}" y1="${base}" x2="${X(v).toFixed(1)}" y2="${base + 5}" stroke="${C.line}"/>`);
    out.push(`<text x="${X(v).toFixed(1)}" y="${base + 21}" fill="${C.dim2}" font-size="11.5" text-anchor="middle">${v}</text>`);
  }
  out.push(`<line x1="${x0}" y1="${base}" x2="${x0 + w}" y2="${base}" stroke="${C.line}"/>`);
  // 中位线
  out.push(`<line x1="${X(1400).toFixed(1)}" y1="${y0 - 2}" x2="${X(1400).toFixed(1)}" y2="${base}" stroke="rgba(255,255,255,0.16)" stroke-dasharray="3 4"/>`);
  out.push(`<text x="${X(1400).toFixed(1)}" y="${y0 - 10}" fill="${C.dim2}" font-size="11.5" text-anchor="middle">1400 中位</text>`);
  out.push(`<text x="${x0}" y="${y0 - 10}" fill="${C.dim2}" font-size="11.5">玩家人数</text>`);

  out.push(`<g opacity="0.16"><path d="${area}" fill="url(#rb)"/></g>`);
  out.push(`<g opacity="0.42" clip-path="url(#tail)"><path d="${area}" fill="url(#rb)"/></g>`);
  out.push(`<path d="${line}" fill="none" stroke="url(#rb)" stroke-width="2.8" stroke-linejoin="round"/>`);

  // 玩家标记：竖线 + 曲线上的点 + 跟着点走的标签（避免和中位标签打架）
  out.push(`<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${px.toFixed(1)}" y2="${base}" stroke="${tc}" stroke-width="1.6"/>`);
  out.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${tc}"/>`);
  const badgeY = Math.max(y0 + 16, Math.min(base - 44, py - 38));
  out.push(`<line x1="${px.toFixed(1)}" y1="${(badgeY + 21).toFixed(1)}" x2="${px.toFixed(1)}" y2="${(py - 6).toFixed(1)}" stroke="${tc}" stroke-opacity="0.55" stroke-width="1.2"/>`);
  out.push(`<rect x="${(px - 34).toFixed(1)}" y="${badgeY.toFixed(1)}" width="68" height="21" rx="10.5" fill="#101a2b" stroke="${tc}" stroke-opacity="0.8"/>`);
  out.push(`<text x="${px.toFixed(1)}" y="${(badgeY + 15).toFixed(1)}" fill="${tc}" font-size="12.5" font-weight="700" text-anchor="middle">你 ${Math.round(T)}</text>`);

  return { svg: out.join(''), height: h + 30 };
}

/**
 * @param {object} p  /api/player 返回的 payload
 * @param {object} opt { origin, dist }
 * @returns {string} SVG
 */
function playerCardSvg(p, opt = {}) {
  const s = p.score || {};
  const info = p.player || {};
  const pvp = info.pvp || {};
  const name = info.name || info.nickname || '未知玩家';
  const T = Math.round(s.T || 0);
  const pct = Number(s.percentile || 0);
  const t = tierOf(T);
  const nt = nextTier(T);
  const battles = Number(pvp.battles || s.battles || 0);
  const ships = Number(s.shipsCount || 0);

  const body = [];
  const padX = 44;

  // ── 顶部：只保留最后一次查询时间 ──────────────────────────
  const qAt = opt.queriedAt ? new Date(opt.queriedAt) : new Date();
  const zz = (n) => String(n).padStart(2, '0');
  const qTxt = `${qAt.getFullYear()}-${zz(qAt.getMonth() + 1)}-${zz(qAt.getDate())} ${zz(qAt.getHours())}:${zz(qAt.getMinutes())}`;
  body.push(`<text x="${padX}" y="50" fill="${C.dim2}" font-size="12.5" letter-spacing="0.6">查询时间 ${qTxt}</text>`);
  if (p.metaWarning) body.push(`<text x="320" y="50" fill="${C.gold}" font-size="18" font-weight="700">${esc(p.metaWarning)}</text>`);

  // ── 头部：名字 / 区服 / 公会 / 注册时间 + 徽章 ────────────
  const nameY = 106;
  const nameLen = String(name).length;
  const nameSize = nameSizeOf(name);
  body.push(`<text x="${padX}" y="${nameY}" fill="${C.text}" font-size="${nameSize}" font-weight="700">${esc(cut(name, 24))}</text>`);
  body.push(`<text x="${padX}" y="${nameY + 26}" fill="${C.dim}" font-size="14.5">${esc(p.realm || 'ASIA')} — ${esc(info.id || '')}</text>`);
  const clanTxt = info.clan ? `[${info.clan}]` : '无';
  body.push(`<text x="${padX}" y="${nameY + 52}" fill="${C.dim2}" font-size="13.5">所属工会：<tspan fill="${C.text}">${esc(clanTxt)}</tspan></text>`);
  body.push(`<text x="${padX}" y="${nameY + 76}" fill="${C.dim2}" font-size="13.5">注册时间：<tspan fill="${C.text}">${fmtDate(info.created)}</tspan></text>`);

  body.push(ui.logo('player'));

  // ── 评级条：底色 = 该玩家 PR 档位对应的颜色（红 → 紫 → 炫彩）──
  let y = nameY + 98;
  const bandH = 62;
  const bandW = W - padX * 2;
  const tPaint = tierPaint(t);
  body.push(`<rect x="${padX}" y="${y}" width="${bandW}" height="${bandH}" rx="14" fill="${tPaint}" opacity="${t.rainbow ? 1 : 0.15}"/>`);
  body.push(`<rect x="${padX}" y="${y}" width="5" height="${bandH}" rx="2.5" fill="${tPaint}"/>`);
  body.push(`<text x="${padX + 22}" y="${y + 40}" fill="${t.rainbow ? C.bg1 : tPaint}" font-size="26" font-weight="700">「${t.zh}」</text>`);
  const bandInk=t.rainbow ? C.bg1 : tPaint;
  const tagW = 92 + t.zh.length * 26;
  body.push(`<text x="${padX + tagW}" y="${y + 38}" fill="${t.rainbow ? C.bg1 : C.dim}" font-size="13.5">${esc(nt.text)}</text>`);
  body.push(`<text x="${W - padX - 150}" y="${y + 38}" fill="${t.rainbow ? C.bg1 : C.dim}" font-size="13">PR 3.0</text>`);
  body.push(`<text x="${W - padX - 16}" y="${y + 42}" fill="${bandInk}" font-size="30" font-weight="700" text-anchor="end">${num(T)}</text>`);

  // ── KPI ──────────────────────────────────────────────────
  y += bandH + 30;
  const dims = s.dims || {};
  const kpis = [
    ['战斗场数', num(battles), Q.battles(battles)],
    ['平均胜率', `${Number(pvp.winrate || 0).toFixed(2)}%`, dims.wr != null ? Q.z(dims.wr) : Q.wr(pvp.winrate)],
    ['场均伤害', num(Math.round(pvp.avgDamage || 0)), dims.dmg != null ? Q.z(dims.dmg) : C.text],
    ['场均击杀', Number(pvp.avgFrags || 0).toFixed(2), dims.frags != null ? Q.z(dims.frags) : C.text],
    ['场均经验', num(Math.round(pvp.avgXp || 0)), Q.xp(pvp.avgXp)],
  ];
  const colW = (W - padX * 2) / kpis.length;
  kpis.forEach(([k, v, col], i) => {
    const x = padX + i * colW;
    if (i > 0) body.push(`<line x1="${x}" y1="${y - 6}" x2="${x}" y2="${y + 58}" stroke="${C.line2}"/>`);
    body.push(`<text x="${x + 18}" y="${y + 12}" fill="${C.dim2}" font-size="12.5">${k}</text>`);
    body.push(`<text x="${x + 18}" y="${y + 46}" fill="${col}" font-size="26" font-weight="700">${v}</text>`);
  });
  y += 74;
  if (s.dims) {
    const abilities={wr:'取胜',output:'输出',scout:'情报',pressure:'承压',control:'控场'};
    Object.entries(abilities).forEach(([key,label],i)=>{
      const value=s.dims[key];
      if (!Number.isFinite(value)) return;
      const x=padX+i*(W-2*padX)/5;
      body.push(`<text x="${x+12}" y="${y+25}" fill="${C.dim}" font-size="19">${label}</text>
        <text x="${x+78}" y="${y+25}" fill="${Q.z(value)}" font-size="22" font-weight="700">${value>=0?'+':''}${value.toFixed(2)}</text>`);
    });
    y+=48;
  }

  // ── 船只数据（按舰种）──────────────────────────────────────
  y += 34;
  body.push(sectionTitle(padX, y, '船只数据'));
  y += 26;
  body.push(tableHead(y));
  y += 30;
  const classes = (s.classes || []).slice().sort(
    (a, b) => CLASS_ORDER.indexOf(a.type) - CLASS_ORDER.indexOf(b.type)
  );
  classes.forEach((c, i) => {
    body.push(tableRow(y, CLASS_ZH[c.type] || c.type, CLASS_EN[c.type] || '', c, i));
    y += 32;
  });

  // ── 等级数据 ──────────────────────────────────────────────
  y += 26;
  body.push(sectionTitle(padX, y, '等级数据'));
  y += 26;
  body.push(tableHead(y));
  y += 30;
  const tiers = Array.isArray(s.tiers) && s.tiers.length
    ? s.tiers
    : byTier(s.ships);
  tiers.forEach((row, i) => {
    body.push(tableRow(y, `${ROMAN[row.tier] || row.tier} 级`, '', row, i));
    y += 32;
  });

  // ── 分数分布 ──────────────────────────────────────────────
  y += 26;
  body.push(sectionTitle(padX, y, '分数分布'));
  y += 24;
  const chartTop = y + 34;
  const ch = distChart(opt.dist, T, padX + 8, chartTop, W - padX * 2 - 16, 210);
  if (ch.svg) {
    body.push(ch.svg);
    y = chartTop + ch.height + 16;
    body.push(`<text x="${W / 2}" y="${y + 4}" fill="${C.dim}" font-size="13" text-anchor="middle">超过 <tspan fill="${C.cyan}" font-weight="700">${pct.toFixed(2)}%</tspan> 的玩家</text>`);
    y += 16;
  }

  const H = y + 26;

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg2}"/>
    </linearGradient>
    ${ui.defs}
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect x="0" y="0" width="${W}" height="6" fill="url(#uiRail)"/>
  <g>
  ${body.join('\n  ')}
  </g>
</svg>`;
}

let sharpMod;
function getSharp() {
  if (sharpMod === undefined) {
    try { sharpMod = require('sharp'); } catch { sharpMod = null; }
  }
  return sharpMod;
}

async function renderPng(svg, scale=2) {
  const sharp = getSharp();
  if (!sharp) throw new Error('sharp 未安装（npm i sharp）');
  const height=Number(svg.match(/<svg[^>]*height="([\d.]+)"/)?.[1]);
  // 限制超长卡片的中间像素数，最终宽度始终为 1280。
  const factor=height ? Math.max(1,Math.min(scale,Math.floor(Math.sqrt(24000000/(W*height))))) : 1;
  let image=sharp(Buffer.from(svg),{density:72*factor});
  if (factor>1) {
    // 分两步生成像素，避免 SVG 加载器直接按最终宽度栅格化。
    const {data,info}=await image.raw().toBuffer({resolveWithObject:true});
    image=sharp(data,{raw:info}).resize({width:W,kernel:'lanczos3'});
  }
  return image.png({compressionLevel:6}).toBuffer();
}

module.exports = {
  playerCardSvg, renderPng, CARD_WIDTH: W,
  // PK 卡片复用这些样式与工具
  C, F, Q, rainbow, esc, cut, num, tierOf, tierPaint, sectionTitle, nameSizeOf,
};
