'use strict';
/**
 * 玩家 PK 战报（SVG → PNG）
 * ---------------------------------------------------------------
 * 版式（宽度固定 1280，高度随内容增长）：
 *   查询时间
 *   对手栏：左昵称 / 中间 VS 圆章 / 右昵称（下方各一行 区服 — account_id）
 *   比分面板：两侧 PR 大字 + 档位标签 + 场次舰船数，中间给差值 / 维度胜负
 *   雷达对比：七维雷达（z 值）与分舰种雷达（PR 0–3000）并排
 *   七维对比：每维一条按比例分割的长方体条（左蓝右黄），条右侧给 A−B 差值
 *   分舰种对比：同一种条风格，按双方舰种 PR 的比例分割
 * ---------------------------------------------------------------
 * 依赖 app/card.js 的配色与工具，评分口径复用 app/scorer.js 的 scoreOf。
 */

const { C, F, esc, cut, num, tierOf, tierPaint, sectionTitle, nameSizeOf, CARD_WIDTH } = require('./card');
const { scoreOf } = require('./scorer');

const W = CARD_WIDTH; // 1280，所有卡片统一宽度
const PAD = 44;
const INNER = W - PAD * 2;

// A 蓝 / B 黄
const HC = {
  a: '#4cc9f0',
  b: '#f2c14e',
  aDim: 'rgba(76,201,240,0.18)',
  bDim: 'rgba(242,193,78,0.18)',
  onA: '#07202b',
  onB: '#2a1f04',
};

const DIMS = [
  { key: 'wr', label: '胜率' },
  { key: 'dmg', label: '伤害' },
  { key: 'frags', label: '击杀' },
  { key: 'scout', label: '侦察' },
  { key: 'pot', label: '抗伤' },
  { key: 'cap', label: '占点' },
  { key: 'surv', label: '存活' },
];

const CLASS_ROWS = [
  { type: 'AirCarrier', label: '航母', en: ' CV' },
  { type: 'Battleship', label: '战列', en: ' BB' },
  { type: 'Cruiser', label: '巡洋', en: ' CA' },
  { type: 'Destroyer', label: '驱逐', en: ' DD' },
  { type: 'Submarine', label: '潜艇', en: ' SS' },
];

const clamp = (lo, hi, v) => Math.max(lo, Math.min(hi, Number(v) || 0));
const sgn = (v, d = 2) => {
  const raw = Number(v) || 0;
  const n = Math.abs(raw) < 0.5 * 10 ** -d ? 0 : raw;
  const s = Math.abs(n).toFixed(d);
  return (n > 0 ? '+' : n < 0 ? '−' : '') + s;
};
const sgnInt = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
};

// 七维 z → 0..1：z=0 落在半幅，每 1σ 走 36%
const zNorm = (z) => clamp(0.06, 1, 0.5 + (Number(z) || 0) * 0.36);
// 舰种 PR → 0..1：内圈 0、外圈 3000
const prNorm = (t) => clamp(0, 1, (Number(t) || 0) / 3000);

function classT(item) {
  if (!item) return null;
  const b = Number(item.battles || 0);
  if (!b) return null;
  return Math.round(clamp(0, 3000, scoreOf(item.zs)));
}

/** 在 (cx,cy) 画一张雷达图；axes = [{label, va, vb, na, nb}] */
function radar(axes, cx, cy, R, hideA, hideB) {
  const out = [];
  const n = axes.length;
  const ang = (i) => (-90 + (360 / n) * i) * (Math.PI / 180);
  const px = (i, r) => cx + Math.cos(ang(i)) * r;
  const py = (i, r) => cy + Math.sin(ang(i)) * r;

  // 网格圈
  [0.25, 0.5, 0.75, 1].forEach((f) => {
    const pts = [];
    for (let i = 0; i < n; i += 1) pts.push(`${px(i, R * f)},${py(i, R * f)}`);
    out.push(`<polygon points="${pts.join(' ')}" fill="none" stroke="${C.line}" stroke-width="${f === 1 ? 1.2 : 0.8}"/>`);
  });
  // 轴线
  for (let i = 0; i < n; i += 1) {
    out.push(`<line x1="${cx}" y1="${cy}" x2="${px(i, R)}" y2="${py(i, R)}" stroke="${C.line}" stroke-width="0.8"/>`);
  }

  const poly = (vals, hide, fill, stroke, dot) => {
    if (hide) return;
    const pts = [];
    for (let i = 0; i < n; i += 1) {
      const f = vals[i] == null ? 0 : vals[i];
      pts.push(`${px(i, R * f)},${py(i, R * f)}`);
    }
    out.push(`<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
    for (let i = 0; i < n; i += 1) {
      const f = vals[i] == null ? 0 : vals[i];
      out.push(`<circle cx="${px(i, R * f)}" cy="${py(i, R * f)}" r="3" fill="${stroke}"/>`);
    }
  };
  poly(axes.map((x) => (hideA ? null : x.na)), hideA, HC.aDim, HC.a);
  poly(axes.map((x) => (hideB ? null : x.nb)), hideB, HC.bDim, HC.b);

  // 轴标签 + 数值
  for (let i = 0; i < n; i += 1) {
    const c = Math.cos(ang(i));
    const lx = px(i, R + 26);
    const ly = py(i, R + 26) + 4;
    const anchor = c > 0.2 ? 'start' : c < -0.2 ? 'end' : 'middle';
    out.push(`<text x="${lx}" y="${ly}" fill="${C.dim}" font-size="${F.rowDim}" text-anchor="${anchor}">${esc(axes[i].label)}</text>`);
    const va = hideA ? '—' : axes[i].va;
    const vb = hideB ? '—' : axes[i].vb;
    out.push(
      `<text x="${lx}" y="${ly + 17}" font-size="11.5" text-anchor="${anchor}">` +
        `<tspan fill="${HC.a}">${esc(va)}</tspan><tspan fill="${C.dim2}"> / </tspan><tspan fill="${HC.b}">${esc(vb)}</tspan>` +
        `</text>`
    );
  }
  return out.join('');
}

/** 头行：维度名 / A 名 / B 名 / 差值 */
function barHead(y, aName, bName) {
  return (
    `<text x="${PAD}" y="${y}" fill="${C.dim2}" font-size="${F.label}">名称</text>` +
    `<text x="340" y="${y}" fill="${HC.a}" font-size="${F.label}">${esc(cut(aName, 18))}</text>` +
    `<text x="1040" y="${y}" fill="${HC.b}" font-size="${F.label}" text-anchor="end">${esc(cut(bName, 18))}</text>` +
    `<text x="1236" y="${y}" fill="${C.dim2}" font-size="${F.label}" text-anchor="end">差值</text>`
  );
}

/**
 * 一条对比：
 *   va / vb  —— 参与比例计算的非负数值
 *   dispA/dispB —— 条上显示的原始值文本
 *   diff —— 已经格式化好的差值文本
 */
function barRow(yb, name, va, vb, dispA, dispB, diff, hideA, hideB) {
  const bx = 340;
  const bw = 700;
  const bh = 28;
  const by = yb - 21;
  const out = [];
  const sA = hideA ? 0 : Math.max(0, Number(va) || 0);
  const sB = hideB ? 0 : Math.max(0, Number(vb) || 0);
  const total = sA + sB;
  const share = total > 0 ? sA / total : 0.5;
  const wA = bw * share;

  out.push(`<text x="${PAD}" y="${yb}" fill="${C.text}" font-size="14">${esc(name)}</text>`);
  out.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7" fill="rgba(255,255,255,0.05)"/>`);
  out.push(`<clipPath id="barc${Math.round(yb)}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/></clipPath>`);
  out.push(`<g clip-path="url(#barc${Math.round(yb)})">`);
  out.push(`<rect x="${bx}" y="${by}" width="${wA.toFixed(2)}" height="${bh}" fill="${HC.a}"/>`);
  out.push(`<rect x="${(bx + wA).toFixed(2)}" y="${by}" width="${(bw - wA).toFixed(2)}" height="${bh}" fill="${HC.b}"/>`);
  out.push('</g>');

  const baseY = by + bh / 2 + 4.8;
  // A 的数值：段够宽就放里面，太窄挪到条左侧
  if (!hideA) {
    if (wA >= 54) out.push(`<text x="${(bx + wA / 2).toFixed(1)}" y="${baseY}" fill="${HC.onA}" font-size="${F.label}" font-weight="700" text-anchor="middle">${esc(dispA)}</text>`);
    else out.push(`<text x="${bx - 10}" y="${baseY}" fill="${HC.a}" font-size="${F.label}" font-weight="700" text-anchor="end">${esc(dispA)}</text>`);
  }
  if (!hideB) {
    const wB = bw - wA;
    if (wB >= 54) out.push(`<text x="${(bx + wA + wB / 2).toFixed(1)}" y="${baseY}" fill="${HC.onB}" font-size="${F.label}" font-weight="700" text-anchor="middle">${esc(dispB)}</text>`);
    else out.push(`<text x="${bx + bw + 10}" y="${baseY}" fill="${HC.b}" font-size="${F.label}" font-weight="700">${esc(dispB)}</text>`);
  }
  // 差值：以 B 为基准
  const dv = diff || '—';
  const dCol = dv.startsWith('+') ? HC.a : dv.startsWith('−') ? HC.b : C.dim;
  out.push(`<text x="1236" y="${yb}" fill="${dCol}" font-size="${F.row}" font-weight="700" text-anchor="end">${esc(dv)}</text>`);
  return out.join('');
}

function pkCardSvg(pk, opt = {}) {
  const a = (pk && pk.a) || {};
  const b = (pk && pk.b) || {};
  const l1 = (pk && pk.l1) || { dims: [] };
  const l2 = (pk && pk.l2) || {};
  const hidden = { a: !!a.hidden, b: !!b.hidden };
  const PK_NAME = Math.min(nameSizeOf(a.name), nameSizeOf(b.name));
  const body = [];

  const qAt = opt.queriedAt ? new Date(opt.queriedAt) : new Date();
  const zz = (n) => String(n).padStart(2, '0');
  const qTxt = `${qAt.getFullYear()}-${zz(qAt.getMonth() + 1)}-${zz(qAt.getDate())} ${zz(qAt.getHours())}:${zz(qAt.getMinutes())}`;

  body.push(`<defs>
    <linearGradient id="pkg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b1220"/><stop offset="1" stop-color="#0f1a2e"/>
    </linearGradient>
  </defs>`);
  body.push(`<rect x="0" y="0" width="${W}" height="100%" fill="url(#pkg)"/>`);
  body.push(`<rect x="0" y="0" width="${W}" height="3" fill="url(#rb)" opacity="0.85"/>`);

  // ── 查询时间 ──────────────────────────────────────────────
  body.push(`<text x="${PAD}" y="50" fill="${C.dim2}" font-size="${F.time}" letter-spacing="0.6">查询时间 ${qTxt}</text>`);
  if (pk.metaWarning) body.push(`<text x="320" y="50" fill="${C.gold}" font-size="18" font-weight="700">${esc(pk.metaWarning)}</text>`);

  // ── 对手栏 ────────────────────────────────────────────────
  const nameA = esc(cut(a.name || '玩家 A', 20));
  const nameB = esc(cut(b.name || '玩家 B', 20));
  body.push(`<text x="${PAD}" y="112" fill="${C.text}" font-size="${PK_NAME}" font-weight="700">${nameA}</text>`);
  body.push(`<text x="${W - PAD}" y="112" fill="${C.text}" font-size="34" font-weight="800" text-anchor="end">${nameB}</text>`);
  body.push(`<text x="${PAD}" y="138" fill="${HC.a}" font-size="${F.meta}" letter-spacing="0.8">ASIA — ${esc(String(a.id || '—'))}${hidden.a ? ' · 隐藏战绩' : ''}</text>`);
  body.push(`<text x="${W - PAD}" y="138" fill="${HC.b}" font-size="12.5" letter-spacing="0.8" text-anchor="end">ASIA — ${esc(String(b.id || '—'))}${hidden.b ? ' · 隐藏战绩' : ''}</text>`);

  // VS 圆章
  const vx = W / 2;
  body.push(`<circle cx="${vx}" cy="98" r="23" fill="rgba(255,255,255,0.05)" stroke="${C.line}"/>`);
  body.push(`<text x="${vx}" y="104" fill="${C.dim}" font-size="14" font-weight="700" text-anchor="middle" letter-spacing="1">VS</text>`);

  // ── 比分面板 ──────────────────────────────────────────────
  const py0 = 162;
  const ph = 116;
  const tA = tierOf(a.T);
  const tB = tierOf(b.T);
  body.push(`<rect x="${PAD}" y="${py0}" width="${INNER}" height="${ph}" rx="16" fill="rgba(255,255,255,0.035)" stroke="${C.line}"/>`);
  body.push(`<rect x="${PAD}" y="${py0}" width="5" height="${ph}" rx="2.5" fill="${tierPaint(tA)}"/>`);

  body.push(`<text x="${PAD + 26}" y="${py0 + 44}" fill="${HC.a}" font-size="13" letter-spacing="1">PR</text>`);
  body.push(`<text x="${PAD + 26}" y="${py0 + 88}" fill="${tierPaint(tA)}" font-size="46" font-weight="800">${num(a.T)}</text>`);
  body.push(`<text x="${PAD + 26}" y="${py0 + 108}" fill="${HC.a}" font-size="12.5">${esc(tA.label)} · 前 ${esc(String(Number(a.percentile || 0).toFixed(2)))}%</text>`);

  body.push(`<text x="${W - PAD - 26}" y="${py0 + 44}" fill="${HC.b}" font-size="13" text-anchor="end" letter-spacing="1">PR</text>`);
  body.push(`<text x="${W - PAD - 26}" y="${py0 + 88}" fill="${tierPaint(tB)}" font-size="46" font-weight="800" text-anchor="end">${num(b.T)}</text>`);
  body.push(`<text x="${W - PAD - 26}" y="${py0 + 108}" fill="${HC.b}" font-size="12.5" text-anchor="end">${esc(tB.label)} · 前 ${esc(String(Number(b.percentile || 0).toFixed(2)))}%</text>`);

  const gap = Number(l1.gap || 0);
  body.push(`<text x="${vx}" y="${py0 + 46}" fill="${C.dim2}" font-size="12.5" text-anchor="middle">差值</text>`);
  body.push(`<text x="${vx}" y="${py0 + 76}" fill="${gap >= 0 ? HC.a : HC.b}" font-size="28" font-weight="800" text-anchor="middle">${gap > 0 ? '+' : gap < 0 ? '−' : ''}${num(Math.abs(gap))}</text>`);

  const winsA = Number(l1.dimWinsA || 0);
  const winsB = Number(l1.dimWinsB || 0);
  body.push(`<text x="${vx}" y="${py0 + 103}" fill="${C.dim}" font-size="12.5" text-anchor="middle">维度 ${winsA} : ${winsB}</text>`);

  // ── 雷达对比 ──────────────────────────────────────────────
  let y = 322;
  body.push(sectionTitle(PAD, y, '雷达对比'));
  body.push(`<circle cx="${W - PAD - 268}" cy="${y - 5}" r="4" fill="${HC.a}"/>`);
  body.push(`<text x="${W - PAD - 258}" y="${y}" fill="${C.dim}" font-size="12">${esc(cut(a.name || 'A', 14))}</text>`);
  body.push(`<circle cx="${W - PAD - 108}" cy="${y - 5}" r="4" fill="${HC.b}"/>`);
  body.push(`<text x="${W - PAD - 98}" y="${y}" fill="${C.dim}" font-size="12">${esc(cut(b.name || 'B', 14))}</text>`);

  const R = 170;
  const subY = 352;
  const rcy = subY + 60 + R;

  // 七维
  const dimSrc = {};
  (l1.dims || []).forEach((d) => { dimSrc[d.key] = { a: Number(d.a || 0), b: Number(d.b || 0) }; });
  const zaOf = (k) => (dimSrc[k] ? dimSrc[k].a : Number((a.dims && a.dims[k]) || 0));
  const zbOf = (k) => (dimSrc[k] ? dimSrc[k].b : Number((b.dims && b.dims[k]) || 0));
  const dimAxes = DIMS.map((d) => {
    const za = zaOf(d.key);
    const zb = zbOf(d.key);
    return { label: d.label, va: sgn(za), vb: sgn(zb), na: zNorm(za), nb: zNorm(zb) };
  });
  const cxL = PAD + INNER / 4;
  body.push(`<text x="${cxL}" y="${subY}" fill="${C.dim}" font-size="12.5" text-anchor="middle" letter-spacing="1">七维</text>`);
  body.push(radar(dimAxes, cxL, rcy, R, false, hidden.b));

  // 分舰种
  const cA = {};
  (a.classes || []).forEach((c) => { cA[c.type] = c; });
  const cB = {};
  (b.classes || []).forEach((c) => { cB[c.type] = c; });
  const classAxes = CLASS_ROWS.map((r) => {
    const ta = classT(cA[r.type]);
    const tb = classT(cB[r.type]);
    return {
      label: r.label,
      va: ta == null ? '—' : num(ta),
      vb: tb == null ? '—' : num(tb),
      na: ta == null ? 0 : prNorm(ta),
      nb: tb == null ? 0 : prNorm(tb),
    };
  });
  const cxR = PAD + (INNER / 4) * 3;
  body.push(`<text x="${cxR}" y="${subY}" fill="${C.dim}" font-size="12.5" text-anchor="middle" letter-spacing="1">分舰种</text>`);
  body.push(radar(classAxes, cxR, rcy, R, false, hidden.b));

  y = rcy + R + 26 + 17 + 52;

  // ── 七维对比 ──────────────────────────────────────────────
  body.push(sectionTitle(PAD, y, '七维对比'));
  y += 34;
  body.push(barHead(y, a.name || 'A', b.name || 'B'));
  y += 14;
  y += 20;
  DIMS.forEach((d) => {
    const za = zaOf(d.key);
    const zb = zbOf(d.key);
    const va = clamp(0, 1, 0.5 + za * 0.36);
    const vb = hidden.b ? 0 : clamp(0, 1, 0.5 + zb * 0.36);
    const diff = hidden.b ? '—' : sgn(za - zb);
    body.push(barRow(y, d.label, va, vb, sgn(za), hidden.b ? '—' : sgn(zb), diff, false, hidden.b));
    y += 46;
  });

  // ── 分舰种对比 ────────────────────────────────────────────
  y += 34;
  body.push(sectionTitle(PAD, y, '分舰种对比'));
  y += 34;
  body.push(barHead(y, a.name || 'A', b.name || 'B'));
  y += 34;
  CLASS_ROWS.forEach((r) => {
    const ta = classT(cA[r.type]);
    const tb = classT(cB[r.type]);
    const va = ta == null ? 0 : prNorm(ta);
    const vb = tb == null ? 0 : prNorm(tb);
    const diff = ta == null || tb == null ? '—' : sgnInt(ta - tb);
    body.push(barRow(
      y,
      r.label + r.en,
      va,
      vb,
      ta == null ? '—' : num(ta),
      tb == null ? '—' : num(tb),
      diff,
      ta == null,
      tb == null
    ));
    y += 46;
  });

  const H = y + 6;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.round(H)}" viewBox="0 0 ${W} ${Math.round(H)}">
  <defs>
    <linearGradient id="rb" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ff6b6b"/><stop offset="0.2" stop-color="#ffa94d"/>
      <stop offset="0.4" stop-color="#ffd43b"/><stop offset="0.6" stop-color="#51cf66"/>
      <stop offset="0.8" stop-color="#4cc9f0"/><stop offset="1" stop-color="#8b7cf6"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" fill="#0a0f1a"/>
  ${body.join('\n  ')}
</svg>`;
}

module.exports = { pkCardSvg, PK_CARD_WIDTH: W };
