'use strict';
/**
 * 港口估值 PK 卡片（发给 QQ 的图）
 *
 * 与网页 /vpk 同一口径：两张圆形资产图按「圆面积 ∝ 港区总价值」缩放，
 * 所以半径比 = √(总值比)、面积比 = 总值比。
 */

const { C, esc, cut, num, nameSizeOf, F, CARD_WIDTH } = require('./card');
const { chartSvg } = require('./portchart');

const W = CARD_WIDTH;
const PAD = 44;
const INNER = W - PAD * 2;

const HC = {
  a: '#4cc9f0',
  b: '#f2c14e',
  onA: '#07202b',
  onB: '#2a1f04',
};

/** 带符号的千分位：+1,833,220 / -326,900 */
function sgnNum(v) {
  const n = Number(v) || 0;
  if (Math.round(n) === 0) return '0';
  return (n > 0 ? '+' : '-') + num(Math.abs(Math.round(n)));
}

/** 金额缩写：1.83 亿 / 489.5 万 */
function big(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e8) return (n / 1e8).toFixed(2) + ' 亿';
  if (Math.abs(n) >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
  return num(Math.round(n));
}

function fmtDate(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 小节标题 + 右端说明 */
function section(y, label, note) {
  const out = [];
  out.push(`<rect x="${PAD}" y="${y - 12}" width="3" height="16" rx="1.5" fill="#4cc9f0"/>`);
  out.push(`<text x="${PAD + 12}" y="${y}" fill="${C.text}" font-size="${F.section}" font-weight="700" letter-spacing="1">${esc(label)}</text>`);
  if (note) out.push(`<text x="${W - PAD}" y="${y}" fill="${C.dim2}" font-size="${F.label}" text-anchor="end">${esc(note)}</text>`);
  return out.join('');
}

/** 表头：名称 | A | B | 差值 */
function barHead(y, aName, bName) {
  return (
    `<text x="${PAD}" y="${y}" fill="${C.dim2}" font-size="${F.label}">项目</text>` +
    `<text x="340" y="${y}" fill="${HC.a}" font-size="${F.label}">${esc(cut(aName, 18))}</text>` +
    `<text x="1040" y="${y}" fill="${HC.b}" font-size="${F.label}" text-anchor="end">${esc(cut(bName, 18))}</text>` +
    `<text x="${W - PAD}" y="${y}" fill="${C.dim2}" font-size="${F.label}" text-anchor="end">差值</text>`
  );
}

/** 一条对比条：按 va:vb 比例左右分色，段内写数值，右侧写差值 */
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
  out.push(`<clipPath id="vpbar${Math.round(yb)}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/></clipPath>`);
  out.push(`<g clip-path="url(#vpbar${Math.round(yb)})">`);
  if (!hideA && sA > 0) out.push(`<rect x="${bx}" y="${by}" width="${wA.toFixed(2)}" height="${bh}" fill="${HC.a}"/>`);
  if (!hideB && sB > 0) out.push(`<rect x="${(bx + (hideA ? 0 : wA)).toFixed(2)}" y="${by}" width="${(bw - (hideA ? 0 : wA)).toFixed(2)}" height="${bh}" fill="${HC.b}"/>`);
  out.push('</g>');

  const baseY = by + bh / 2 + 4.8;
  if (!hideA) {
    const inside = wA > 130;
    out.push(`<text x="${(inside ? bx + wA / 2 : bx - 12).toFixed(1)}" y="${baseY}" fill="${inside ? HC.onA : C.text}" font-size="12.5" font-weight="700" text-anchor="${inside ? 'middle' : 'end'}">${esc(dispA)}</text>`);
  }
  if (!hideB) {
    const wB = bw - wA;
    const inside = wB > 130;
    out.push(`<text x="${(inside ? bx + wA + wB / 2 : bx + bw + 12).toFixed(1)}" y="${baseY}" fill="${inside ? HC.onB : C.text}" font-size="12.5" font-weight="700" text-anchor="${inside ? 'middle' : 'start'}">${esc(dispB)}</text>`);
  }
  out.push(`<text x="${W - PAD}" y="${yb}" fill="${diff.startsWith('-') ? C.dim : '#7ee0ff'}" font-size="${F.row}" font-weight="700" text-anchor="end">${esc(diff)}</text>`);
  return out.join('');
}

function valPkCardSvg(a, b, opt = {}) {
  const pa = a.player || {};
  const pb = b.player || {};
  const sa = a.summary || {};
  const sb = b.summary || {};
  const ta = Number(sa.total) || 0;
  const tb = Number(sb.total) || 0;
  const tMax = Math.max(ta, tb) || 1;
  const nameA = pa.name || '玩家 A';
  const nameB = pb.name || '玩家 B';
  const lead = ta >= tb ? 'a' : 'b';
  const full = v => ['official-port', 'official-snapshot'].includes(v.source);
  const mixed = full(a) !== full(b);
  const source = v => v.source === 'official-port' ? '实时港口' :
    v.source === 'official-snapshot' ? '港口快照' : '仅出战船只';
  const times = ta > 0 && tb > 0 ? Math.max(ta, tb) / Math.min(ta, tb) : null;

  const body = [];
  const defs = [];

  body.push(`<rect x="0" y="0" width="${W}" height="6" fill="url(#vrail)"/>`);
  defs.push('<linearGradient id="vrail" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0%" stop-color="#ff6b6b"/><stop offset="22%" stop-color="#ffa94d"/>' +
    '<stop offset="42%" stop-color="#ffd43b"/><stop offset="60%" stop-color="#51cf66"/>' +
    '<stop offset="80%" stop-color="#4cc9f0"/><stop offset="100%" stop-color="#8b7cf6"/>' +
    '</linearGradient>');

  /* 顶栏 */
  body.push(`<text x="${PAD}" y="50" fill="${C.dim}" font-size="${F.time}" letter-spacing="0.6">查询时间 ${fmtDate(opt.queriedAt)}</text>`);

  /* 双方名字 */
  const pkName = Math.min(nameSizeOf(nameA), nameSizeOf(nameB));
  body.push(`<text x="${PAD}" y="112" fill="${C.text}" font-size="${pkName}" font-weight="700">${esc(nameA)}</text>`);
  body.push(`<text x="${PAD}" y="138" fill="${HC.a}" font-size="${F.meta}" letter-spacing="0.8">ASIA — ${esc(String(pa.id || '—'))}</text>`);
  body.push(`<text x="${W - PAD}" y="112" fill="${C.text}" font-size="${pkName}" font-weight="700" text-anchor="end">${esc(nameB)}</text>`);
  body.push(`<text x="${W - PAD}" y="138" fill="${HC.b}" font-size="${F.meta}" letter-spacing="0.8" text-anchor="end">ASIA — ${esc(String(pb.id || '—'))}</text>`);

  /* 中间 VS 章 */
  const vx = W / 2;
  body.push(`<circle cx="${vx}" cy="96" r="24" fill="rgba(255,255,255,0.05)" stroke="${C.line}"/>`);
  body.push(`<text x="${vx}" y="102" fill="${C.dim}" font-size="15" font-weight="700" text-anchor="middle">VS</text>`);

  /* 总值面板 */
  const py = 162;
  const ph = 116;
  body.push(`<rect x="${PAD}" y="${py}" width="${INNER}" height="${ph}" rx="16" fill="rgba(255,255,255,0.03)" stroke="${C.line}"/>`);
  body.push(`<rect x="${PAD}" y="${py}" width="4" height="${ph}" rx="2" fill="${lead === 'a' ? HC.a : HC.b}"/>`);

  body.push(`<text x="${PAD + 28}" y="${py + 34}" fill="${C.dim2}" font-size="${F.label}" letter-spacing="1">港区总价值 · ${source(a)}</text>`);
  body.push(`<text x="${PAD + 28}" y="${py + 82}" fill="${HC.a}" font-size="50" font-weight="700" letter-spacing="-1">${num(ta)}<tspan dx="10" font-size="${F.label}" font-weight="400" fill="${C.dim2}" letter-spacing="0">达布隆</tspan></text>`);

  body.push(`<text x="${W - PAD - 28}" y="${py + 34}" fill="${C.dim2}" font-size="${F.label}" letter-spacing="1" text-anchor="end">港区总价值 · ${source(b)}</text>`);
  body.push(`<text x="${W - PAD - 28}" y="${py + 82}" fill="${HC.b}" font-size="50" font-weight="700" letter-spacing="-1" text-anchor="end">${num(tb)}<tspan dx="10" font-size="${F.label}" font-weight="400" fill="${C.dim2}" letter-spacing="0">达布隆</tspan></text>`);

  body.push(`<text x="${vx}" y="${py + 44}" fill="${C.dim}" font-size="22" font-weight="700" text-anchor="middle">${mixed ? '来源不同' : times ? '×' + times.toFixed(2) : '—'}</text>`);
  body.push(`<text x="${vx}" y="${py + 70}" fill="${C.dim2}" font-size="${F.label}" text-anchor="middle">${mixed ? '不比较高低' : ta === tb ? '估值相同' : esc(lead === 'a' ? nameA : nameB) + ' 领先'}</text>`);
  body.push(`<text x="${vx}" y="${py + 92}" fill="${C.dim2}" font-size="${F.label}" text-anchor="middle">${mixed ? '' : '差 ' + num(Math.abs(ta - tb))}</text>`);

  /* 资产圆：面积 ∝ 总值 */
  let y = py + ph + 52;
  body.push(section(y, '资产圆', mixed || !times ? '面积按各自估值绘制' : '半径比 ' + Math.sqrt(times).toFixed(2) + ' · 面积比 ' + times.toFixed(2)));
  y += 30;

  const DMAX = 440;
  const cy = y + DMAX + 8;              // 两圆底边对齐
  const dA = DMAX * Math.sqrt(ta / tMax);
  const dB = DMAX * Math.sqrt(tb / tMax);

  function circleAt(account, d, cx) {
    const out = [];
    const k = d / 440;
    // 圆太小时块内文字会糊成一团，干脆只留色块，数字交给下面的表
    const res = chartSvg((account.ships || []).filter((s) => s.dv > 0), 'kind', {
      minFont: Math.round(30 * k), minPct: Math.round(20 * k), maxFont: Math.round(54 * k),
      labels: d >= 260,
    });
    if (res.svg) {
      out.push(`<g transform="translate(${(cx - d / 2).toFixed(1)},${(cy - d).toFixed(1)}) scale(${(d / 1000).toFixed(4)})">` +
        res.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') + '</g>');
    }
    return out.join('');
  }

  const CGAP = 108;
  const groupW = dA + CGAP + dB;
  const startX = (W - groupW) / 2;
  const cxA = startX + dA / 2;
  const cxB = startX + dA + CGAP + dB / 2;
  body.push(circleAt(a, dA, cxA));
  body.push(circleAt(b, dB, cxB));

  /* 圆下方：名字 + 总值 */
  const capY = cy + 32;
  body.push(`<text x="${cxA}" y="${capY}" fill="${HC.a}" font-size="${F.row}" font-weight="700" text-anchor="middle">${esc(cut(nameA, 18))}</text>`);
  body.push(`<text x="${cxA}" y="${capY + 22}" fill="${C.dim2}" font-size="${F.rowDim}" text-anchor="middle">${num(ta)} 达布隆 · ${sa.pricedCount || 0} 艘</text>`);
  body.push(`<text x="${cxB}" y="${capY}" fill="${HC.b}" font-size="${F.row}" font-weight="700" text-anchor="middle">${esc(cut(nameB, 18))}</text>`);
  body.push(`<text x="${cxB}" y="${capY + 22}" fill="${C.dim2}" font-size="${F.rowDim}" text-anchor="middle">${num(tb)} 达布隆 · ${sb.pricedCount || 0} 艘</text>`);

  y = capY + 56;

  /* 货币构成 */
  body.push(section(y, '货币构成', '统一折算成达布隆'));
  y += 26;
  body.push(barHead(y, nameA, nameB));
  y += 32;

  const moneyRows = [
    ['达布隆', sa.goldDub, sb.goldDub, sa.gold, sb.gold],
    ['银币', sa.creditDub, sb.creditDub, sa.credit, sb.credit],
    ['煤炭', sa.coalDub, sb.coalDub, sa.coal, sb.coal],
    ['钢铁', sa.steelDub, sb.steelDub, sa.steel, sb.steel],
    ['研发点', sa.researchDub, sb.researchDub, sa.research, sb.research],
  ];
  moneyRows.forEach((r) => {
    y += 36;
    body.push(barRow(y, r[0], Number(r[1]) || 0, Number(r[2]) || 0,
      num(Math.round(Number(r[1]) || 0)), num(Math.round(Number(r[2]) || 0)),
      sgnNum((Number(r[1]) || 0) - (Number(r[2]) || 0))));
  });

  /* 船池 */
  y += 52;
  body.push(section(y, '船池'));
  y += 26;
  body.push(barHead(y, nameA, nameB));
  y += 32;

  const topOf = (acct) => (acct.ships || []).reduce((m, s) => (s.dv > m.dv ? s : m), { dv: 0, name: '' });
  const ta1 = topOf(a);
  const tb1 = topOf(b);
  const poolRows = [
    ['舰船数', sa.pricedCount || 0, sb.pricedCount || 0, String(sa.pricedCount || 0), String(sb.pricedCount || 0)],
    ['平均每艘', Math.round(ta / Math.max(1, sa.pricedCount || 1)), Math.round(tb / Math.max(1, sb.pricedCount || 1)), num(Math.round(ta / Math.max(1, sa.pricedCount || 1))), num(Math.round(tb / Math.max(1, sb.pricedCount || 1)))],
    ['最贵单船', ta1.dv || 0, tb1.dv || 0, num(ta1.dv || 0), num(tb1.dv || 0)],
  ];
  poolRows.forEach((r) => {
    y += 36;
    const diff = (Number(r[1]) || 0) - (Number(r[2]) || 0);
    body.push(barRow(y, r[0], Number(r[1]) || 0, Number(r[2]) || 0, r[3], r[4], mixed ? '—' : sgnNum(diff)));
  });

  /* 页脚 */
  y += 44;
  const common = Number((a.ships || []).filter((s) => (b.ships || []).some((t) => t.sid === s.sid)).length) || 0;
  body.push(`<text x="${PAD}" y="${y}" fill="${C.dim2}" font-size="${F.tiny}">口径：官方战绩船池 · 按 1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭 = 1500 银币 折算</text>`);
  body.push(`<text x="${W - PAD}" y="${y}" fill="${C.dim2}" font-size="${F.tiny}" text-anchor="end">共同持有 ${common} 艘</text>`);

  const H = Math.round(y + 26);

  return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H +
    '" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
    '<defs>' + defs.join('') + '</defs>' +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="${C.bg1}"/>` +
    body.join('') +
    '</svg>';
}

module.exports = { valPkCardSvg, VPK_CARD_WIDTH: W };
