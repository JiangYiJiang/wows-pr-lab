'use strict';
/**
 * 服务端 Voronoi 资产圆（给卡片用）
 *
 * 网页上的四张圆是 d3 在浏览器里现算的（app/public/voronoi-chart.js）。
 * 卡片要发给 QQ，必须由 Node 自己出图，所以这里把同一套布局搬过来：
 * 一样的 d3 UMD 包、一样的配色阶梯、一样的固定随机源，保证两边画出来一致。
 */

const path = require('path');
const Module = require('module');

const VENDOR = path.join(__dirname, 'public', 'vendor');

// vendor 里的 UMD 包按裸模块名互相 require（d3-voronoi-map 要 d3-polygon 等），
// 直接 require 会找不到；把 d3-* 解析重定向到 vendor 目录即可，一次安装常驻。
if (!Module.__dshD3Patch) {
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    if (/^d3-[a-z-]+$/.test(request)) return path.join(VENDOR, request + '.min.js');
    return orig.call(this, request, ...rest);
  };
  Module.__dshD3Patch = true;
}

const { hierarchy } = require('d3-hierarchy');
const { voronoiTreemap } = require('d3-voronoi-treemap');

/* ---------- 常量（与网页保持一致） ---------- */

const VB = 1000;
const CX = VB / 2;
const CY = VB / 2;
const R = 494;
const ITERATIONS = 20;
const MIN_FONT = 20;
const MIN_PCT = 13;
const SEED = 20261201;

const PALETTE = {
  银币: '#3f9c78',
  煤炭: '#8b78c9',
  钢铁: '#4a86c8',
  研发点: '#d4794a',
  达布隆: '#d9a441',
  白: '#93a3ba',
  绿: '#5cb387',
  蓝: '#5599dd',
  红: '#dd6363',
  金: '#d9a441',
  未知: '#6f7a8c',
  潜艇: '#3f9a86',
  驱逐: '#c9a227',
  巡洋: '#4a86c8',
  战列: '#c25b4e',
  航母: '#8b78c9',
  美国: '#4479ae',
  德国: '#8e8f96',
  日本: '#b5534f',
  法国: '#5b68b0',
  苏联: '#a8506e',
  英国: '#3f9784',
  意大利: '#6f9c46',
  泛亚: '#a89140',
  欧洲: '#3d8da8',
  泛美: '#b5703f',
  英联邦: '#7959a8',
  西班牙: '#95569a',
  荷兰: '#a85280',
  其他: '#6f7a8c',
};

const KIND_ORDER = ['银币', '煤炭', '钢铁', '研发点', '达布隆'];
const RARITY_ORDER = ['白', '绿', '蓝', '红', '金', '未知'];
const TYPE_ORDER = ['潜艇', '驱逐', '巡洋', '战列', '航母', '其他'];
const NATION_ORDER = ['美国', '德国', '日本', '法国', '苏联', '英国', '意大利',
  '泛亚', '欧洲', '泛美', '英联邦', '西班牙', '荷兰', '其他'];

const TYPE_SHORT = { 潜艇: '潜艇', 驱逐舰: '驱逐', 巡洋舰: '巡洋', 战列舰: '战列', 航空母舰: '航母' };

function kindOf(s) {
  if (s.kind === 'resource') return s.resourceLabel || '其他';
  if (s.kind === 'gold') return '达布隆';
  if (s.kind === 'credit') return '银币';
  return '无价';
}
function rarityOf(s) {
  return ['白', '绿', '蓝', '红', '金'].indexOf(s.rarity) >= 0 ? s.rarity : '未知';
}
function nationOf(s) {
  return s.nationCn && NATION_ORDER.indexOf(s.nationCn) >= 0 ? s.nationCn : '其他';
}
function typeOf(s) {
  const t = TYPE_SHORT[s.typeCn];
  return t && TYPE_ORDER.indexOf(t) >= 0 ? t : '其他';
}

const CHARTS = [
  { key: 'kind', label: '按计价货币', order: KIND_ORDER, keyFn: kindOf },
  { key: 'type', label: '按舰种', order: TYPE_ORDER, keyFn: typeOf },
  { key: 'rarity', label: '按稀有度', order: RARITY_ORDER, keyFn: rarityOf },
  { key: 'nation', label: '按国家', order: NATION_ORDER, keyFn: nationOf },
];

/* ---------- 几何 ---------- */

function circlePolygon(cx, cy, r, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function toPath(poly) {
  let d = 'M' + poly[0][0].toFixed(1) + ',' + poly[0][1].toFixed(1);
  for (let i = 1; i < poly.length; i++) d += 'L' + poly[i][0].toFixed(1) + ',' + poly[i][1].toFixed(1);
  return d + 'Z';
}

function centroidOf(poly) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    a += f;
    cx += (poly[j][0] + poly[i][0]) * f;
    cy += (poly[j][1] + poly[i][1]) * f;
  }
  if (!a) return poly[0];
  return [cx / (3 * a), cy / (3 * a)];
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToEdges(x, y, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0];
    const ay = poly[j][1];
    const bx = poly[i][0];
    const by = poly[i][1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
    if (d < best) best = d;
  }
  return best;
}

function poleOfInaccessibility(poly) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of poly) {
    if (q[0] < x0) x0 = q[0];
    if (q[0] > x1) x1 = q[0];
    if (q[1] < y0) y0 = q[1];
    if (q[1] > y1) y1 = q[1];
  }
  const N = 24;
  let best = 0;
  let bp = [(x0 + x1) / 2, (y0 + y1) / 2];
  for (let i = 1; i < N; i++) {
    const x = x0 + ((x1 - x0) * i) / N;
    for (let j = 1; j < N; j++) {
      const y = y0 + ((y1 - y0) * j) / N;
      if (!pointInPolygon(x, y, poly)) continue;
      const d = distToEdges(x, y, poly);
      if (d > best) { best = d; bp = [x, y]; }
    }
  }
  return { p: bp, r: best };
}

function pullInsideCircle(p, halfW, halfH) {
  let x = p[0];
  let y = p[1];
  const lim = R - 3;
  for (let it = 0; it < 12; it++) {
    let worst = 0;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        const d = Math.hypot(x + sx * halfW - CX, y + sy * halfH - CY);
        if (d > worst) worst = d;
      }
    }
    const over = worst - lim;
    if (over <= 0.5) break;
    const dx = CX - x;
    const dy = CY - y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) break;
    const step = Math.min(over, len);
    x += (dx / len) * step;
    y += (dy / len) * step;
  }
  return [x, y];
}

/* ---------- 配色阶梯 ---------- */

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l * 100];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (mx === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

const STEPS = [0, 7, -6, 14, -12, 21, -19, 28, -26, 35, -33, 42, -40];

function shade(hex, i) {
  const hsl = hexToHsl(hex);
  const d = STEPS[i % STEPS.length];
  return 'hsl(' + hsl[0].toFixed(0) + ' ' + Math.max(8, hsl[1] * 0.78).toFixed(0) + '% ' +
    Math.max(28, Math.min(58, hsl[2] + d)).toFixed(0) + '%)';
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- 构树 ---------- */

function buildTree(ships, order, keyFn) {
  const buckets = new Map();
  for (const s of ships) {
    if (!(s.dv > 0)) continue;
    const k = keyFn(s);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(s);
  }
  const keys = order.filter((k) => buckets.has(k));
  buckets.forEach((_, k) => { if (keys.indexOf(k) < 0) keys.push(k); });
  return {
    name: 'root',
    children: keys.map((k) => ({
      name: k,
      children: buckets.get(k).slice().sort((a, b) => b.dv - a.dv).map((s) => ({
        name: s.name,
        value: s.dv,
        tier: s.tier,
        dv: s.dv,
        typeCn: s.typeCn || '',
        nationCn: s.nationCn || '',
        rarity: rarityOf(s),
        pay: kindOf(s),
      })),
    })),
  };
}

/* ---------- 出图 ---------- */

/**
 * 画一张资产圆。
 * @param {Array} ships 带 dv / kind / rarity / typeCn / nationCn 的船列表
 * @param {string} key CHARTS 里的 key
 * @returns {{svg:string, legend:Array, total:number}}
 */
function chartSvg(ships, key, opts) {
  const minFont = (opts && opts.minFont) || MIN_FONT;
  const minPct = (opts && opts.minPct) || MIN_PCT;
  const maxFont = (opts && opts.maxFont) || 34;
  const showLabels = !(opts && opts.labels === false);
  const cfg = CHARTS.find((c) => c.key === key);
  if (!cfg) throw new Error('未知的图表类型：' + key);

  const tree = buildTree(ships, cfg.order, cfg.keyFn);
  if (!tree.children.length) return { svg: '', legend: [], total: 0 };

  const root = hierarchy(tree).sum((d) => d.value || 0);
  voronoiTreemap()
    .clip(circlePolygon(CX, CY, R, 96))
    .maxIterationCount(ITERATIONS)
    .convergenceRatio(0.01)
    .prng(mulberry32(SEED))(root);

  const cells = [];
  const borders = [];
  const labels = [];
  const legend = [];
  const total = root.value || 1;

  for (const group of root.children) {
    if (!group.polygon) continue;
    const base = PALETTE[group.data.name] || '#6f7a8c';
    const pct = (group.value / total) * 100;
    const count = group.children ? group.children.length : 0;

    borders.push('<path d="' + toPath(group.polygon) +
      '" fill="none" stroke="#080d16" stroke-width="8" stroke-linejoin="round"/>');

    if (group.children) {
      for (let ci = 0; ci < group.children.length; ci++) {
        const c = group.children[ci];
        if (!c.polygon) continue;
        cells.push('<path d="' + toPath(c.polygon) + '" fill="' + shade(base, ci) +
          '" stroke="#0b1220" stroke-width="1.5" stroke-linejoin="round"/>');
      }
    }

    const pole = showLabels ? poleOfInaccessibility(group.polygon) : { p: [CX, CY], r: 0 };
    const rEq = Math.sqrt((pct / 100) * R * R);
    const gr = Math.max(3, Math.min(pole.r, rEq));
    const gname = String(group.data.name);
    const cen = centroidOf(group.polygon);
    let lp = pointInPolygon(cen[0], cen[1], group.polygon) ? cen : pole.p;
    const aw = Math.max(10, gr * 1.7);
    const fs0 = Math.min(maxFont, Math.max(minFont, Math.min(aw / Math.max(1, gname.length), gr * 1.15)));
    const showPct = gr >= 14;
    const fsP = Math.max(minPct, fs0 * 0.62);
    const hw = Math.max(gname.length * fs0 * 0.52, showPct ? fs0 * 1.9 : 0);
    const hh = showPct ? fs0 * 0.88 : fs0 * 0.62;
    lp = pullInsideCircle(lp, hw / 2, hh / 2);
    const halo = ' stroke="#0a111d" stroke-opacity=".55" paint-order="stroke"';

    if (showLabels) labels.push(
      '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] - (showPct ? fs0 * 0.34 : 0)).toFixed(1) +
      '" text-anchor="middle" dominant-baseline="middle" fill="#ffffff"' +
      ' stroke-width="' + (fs0 * 0.16).toFixed(1) + '"' + halo +
      ' font-size="' + fs0.toFixed(1) + '" font-weight="700">' + esc(gname) + '</text>' +
      (showPct
        ? '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + fs0 * 0.78).toFixed(1) +
          '" text-anchor="middle" dominant-baseline="middle" fill="rgba(255,255,255,.8)"' +
          ' stroke-width="' + (fsP * 0.16).toFixed(1) + '"' + halo +
          ' font-size="' + fsP.toFixed(1) + '">' + pct.toFixed(1) + '%</text>'
        : '')
    );

    legend.push({ name: gname, color: base, pct, count });
  }

  const svg =
    '<svg viewBox="0 0 ' + VB + ' ' + VB + '" xmlns="http://www.w3.org/2000/svg" role="img">' +
    '<defs><radialGradient id="vg' + key + '" cx="50%" cy="42%" r="58%">' +
    '<stop offset="0%" stop-color="#16223a"/><stop offset="100%" stop-color="#0a111d"/>' +
    '</radialGradient></defs>' +
    '<circle cx="' + CX + '" cy="' + CY + '" r="' + R + '" fill="url(#vg' + key + ')"/>' +
    '<g>' + cells.join('') + '</g>' +
    '<g>' + borders.join('') + '</g>' +
    '<g>' + labels.join('') + '</g>' +
    '</svg>';

  return { svg, legend, total: root.value || 0 };
}

module.exports = { chartSvg, CHARTS, PALETTE, VB, R };
