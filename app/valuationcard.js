'use strict';
/**
 * 港口估值卡片（发给 QQ 的图）
 *
 * 用户口径：只放网页上的四张资产圆，从上到下一字排开，其它区块一律不要。
 * 圆心由 app/portchart.js 在服务端用同一套 d3 布局现算，视觉与网页一致。
 */

const { C, esc, cut, num, nameSizeOf, F, CARD_WIDTH } = require('./card');
const { chartSvg, CHARTS } = require('./portchart');
const { qrSvg, qrDefs } = require('./qrcode');

const W = CARD_WIDTH;
const PAD = 44;
const INNER = W - PAD * 2;

const ROUND = 660;              // 每张圆的绘制边长
const LEGEND_W = 300;           // 右侧图例列宽
const GROUP_GAP = 60;           // 圆与图例之间的空隙
// 整组（圆 + 图例）居中，圆在视觉上更重，左侧留白比右侧多 20px
const GROUP_W = ROUND + GROUP_GAP + LEGEND_W;
const ROUND_X = Math.round((W - GROUP_W) / 2) + 10;
const LEGEND_X = ROUND_X + ROUND + GROUP_GAP;
const RIGHT_EDGE = LEGEND_X + LEGEND_W;
const ROUND_GAP = 34;           // 圆与圆之间的留白
const TITLE_H = 40;             // 圆上方的标题行高

const QR_SIZE = 228;
const QR_X = W - PAD - QR_SIZE;
const QR_Y = 44;

const AUTH_BASE = 'https://pr.wows-tool.top/api/port/login?to=';

function fmtDate(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 右侧竖排图例：色点 + 名称 + 占比 + 艘数，整体相对圆垂直居中 */
function legendColumn(items, x, yStart, roundH) {
  const ROW = 44;
  const NAME_FS = 22;
  const PCT_FS = 22;
  const CNT_FS = 17;
  const h = items.length * ROW;
  const y0 = yStart + Math.max(0, (roundH - h) / 2);
  const out = [];
  items.forEach((it, i) => {
    const yy = y0 + i * ROW + 6;
    out.push('<circle cx="' + (x + 8) + '" cy="' + (yy - 7.5).toFixed(1) + '" r="7.5" fill="' + it.color + '"/>');
    out.push('<text x="' + (x + 28) + '" y="' + yy.toFixed(1) + '" fill="' + C.dim + '" font-size="' + NAME_FS + '">' + esc(it.name) + '</text>');
    const pctTxt = it.pct.toFixed(1) + '%';
    out.push('<text x="' + (x + 150) + '" y="' + yy.toFixed(1) + '" fill="' + C.text +
      '" font-size="' + PCT_FS + '" font-weight="700">' + pctTxt + '</text>');
    out.push('<text x="' + (x + 244) + '" y="' + yy.toFixed(1) + '" fill="' + C.dim2 +
      '" font-size="' + CNT_FS + '">' + it.count + ' 艘</text>');
  });
  return { svg: out.join(''), height: h };
}

function valuationCardSvg(d, opt = {}) {
  const p = d.player || {};
  const s = d.summary || {};
  const auth = d.auth || {};
  const ships = (d.ships || []).filter((x) => x.dv > 0);
  const total = s.total || 0;

  const body = [];
  const defs = [];

  body.push('<rect x="0" y="0" width="' + W + '" height="6" fill="url(#rail)"/>');
  defs.push('<linearGradient id="rail" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0%" stop-color="#ff6b6b"/><stop offset="22%" stop-color="#ffa94d"/>' +
    '<stop offset="42%" stop-color="#ffd43b"/><stop offset="60%" stop-color="#51cf66"/>' +
    '<stop offset="80%" stop-color="#4cc9f0"/><stop offset="100%" stop-color="#8b7cf6"/>' +
    '</linearGradient>');
  defs.push(qrDefs());

  /* 顶栏：查询时间 */
  body.push('<text x="' + PAD + '" y="50" fill="' + C.dim + '" font-size="' + F.time + '" letter-spacing="0.6">' +
    '查询时间 ' + fmtDate(opt.queriedAt) + '</text>');

  /* 玩家 */
  const name = p.name || '未知玩家';
  body.push('<text x="' + PAD + '" y="112" fill="' + C.text + '" font-size="' + nameSizeOf(name) + '" font-weight="700">' +
    esc(name) + '</text>');
  body.push('<text x="' + PAD + '" y="140" fill="' + C.dim + '" font-size="' + F.meta + '">' +
    'ASIA — ' + esc(String(p.id || '—')) + '</text>');

  /* 总价值 + 折算口径 + 授权状态 */
  body.push('<text x="' + PAD + '" y="184" fill="' + C.dim + '" font-size="' + F.note + '">港区总价值 ' +
    '<tspan fill="' + C.gold + '" font-size="30" font-weight="700">' + num(total) + '</tspan>' +
    ' <tspan fill="' + C.dim + '">达布隆</tspan></text>');

  const cx = PAD;
  const cy = 214;
  body.push('<text x="' + cx + '" y="' + cy + '" fill="' + C.dim2 + '" font-size="' + F.note + '">' +
    '按 1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭 = 1500 银币 折算</text>');
  const src = String(d.source || '');
  const snapAt = Number(d.snapshotAt || auth.snapshotAt || 0);
  const authorized = src === 'official-port' || src === 'official-snapshot' || auth.authorized === true;
  const isPort = src === 'official-port';
  const authTxt = !authorized
    ? '未授权 · 仅出击过的船'
    : (isPort
      ? '已授权 · 港口实时数据'
      : '已授权 · 港口快照' + (snapAt ? ' ' + fmtDate(snapAt * 1000).slice(5, 10) : ''));
  const authX = cx + 600;
  body.push('<text x="' + authX + '" y="' + cy + '" fill="' + C.dim2 + '" font-size="' + F.note + '">授权状态</text>');
  body.push('<text x="' + (authX + 78) + '" y="' + cy + '" fill="' + (authorized ? '#51cf66' : C.gold) +
    '" font-size="' + F.note + '" font-weight="700">' + authTxt + '</text>');

  /* 右上角扫码授权 */
  const authUrl = AUTH_BASE + encodeURIComponent('/valuation?q=' + encodeURIComponent(name));
  const qr = qrSvg(authUrl, { x: QR_X, y: QR_Y, size: QR_SIZE });
  body.push(qr.svg);
  body.push('<text x="' + (QR_X + qr.size / 2) + '" y="' + (QR_Y + qr.size + 22) +
    '" fill="' + C.dim2 + '" font-size="12.5" text-anchor="middle" letter-spacing="0.5">扫码授权 WG 账号</text>');

  /* 四张圆，从上到下一字排开 */
  let y = 336;
  for (const cfg of CHARTS) {
    const res = chartSvg(ships, cfg.key, { minFont: 30, minPct: 20, maxFont: 54 });

    body.push('<text x="' + ROUND_X + '" y="' + (y + 14) + '" fill="' + C.dim + '" font-size="' + F.section +
      '" font-weight="700" letter-spacing="1">' + esc(cfg.label) + '</text>');
    body.push('<line x1="' + (ROUND_X + 84) + '" y1="' + (y + 9) + '" x2="' + RIGHT_EDGE + '" y2="' + (y + 9) +
      '" stroke="' + C.line + '" stroke-width="1"/>');

    const rx = ROUND_X;
    const ry = y + TITLE_H;
    if (res.svg) {
      body.push('<g transform="translate(' + rx + ',' + ry + ') scale(' + (ROUND / 1000).toFixed(4) + ')">' +
        res.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') + '</g>');
    }

    const lg = legendColumn(res.legend, LEGEND_X, ry, ROUND);
    body.push(lg.svg);

    y = ry + ROUND + ROUND_GAP;
  }

  const H = Math.round(y + 6);

  return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H +
    '" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
    '<defs>' + defs.join('') + '</defs>' +
    '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + C.bg1 + '"/>' +
    body.join('') +
    '</svg>';
}

module.exports = { valuationCardSvg };
