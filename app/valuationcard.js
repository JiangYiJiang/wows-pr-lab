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

const ROUND = 640;              // 每张圆的绘制边长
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

/** 一行图例：色点 + 名称 + 占比 + 艘数，超出内宽自动换行 */
function legendRows(items, y) {
  const out = [];
  const gap = 30;
  const ROW = 34;
  const NAME_FS = 16.5;
  let x = 0;
  let row = 0;
  for (const it of items) {
    const nameW = it.name.length * NAME_FS * 0.95;
    const pctTxt = it.pct.toFixed(1) + '%';
    const pctW = pctTxt.length * 9.2;
    const cntTxt = it.count + ' 艘';
    const cntW = cntTxt.length * 8.6;
    const w = 16 + 8 + nameW + 14 + pctW + 14 + cntW + gap;
    if (x > 0 && x + w > INNER + PAD) { x = 0; row += 1; }
    const left = PAD + x;
    const yy = y + row * ROW;
    out.push('<circle cx="' + (left + 6).toFixed(1) + '" cy="' + (yy - 5.5).toFixed(1) + '" r="6" fill="' + it.color + '"/>');
    out.push('<text x="' + (left + 20).toFixed(1) + '" y="' + yy.toFixed(1) + '" fill="' + C.dim +
      '" font-size="' + NAME_FS + '">' + esc(it.name) + '</text>');
    out.push('<text x="' + (left + 20 + nameW + 14).toFixed(1) + '" y="' + yy.toFixed(1) + '" fill="' + C.text +
      '" font-size="' + NAME_FS + '" font-weight="700">' + pctTxt + '</text>');
    out.push('<text x="' + (left + 20 + nameW + 14 + pctW + 14).toFixed(1) + '" y="' + yy.toFixed(1) +
      '" fill="' + C.dim2 + '" font-size="13.5">' + cntTxt + '</text>');
    x += w;
  }
  return { svg: out.join(''), height: ROW * (row + 1) };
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
  const authX = cx + 600;
  body.push('<text x="' + authX + '" y="' + cy + '" fill="' + C.dim2 + '" font-size="' + F.note + '">授权状态</text>');
  body.push('<text x="' + (authX + 78) + '" y="' + cy + '" fill="' + (auth.authorized ? '#51cf66' : C.gold) +
    '" font-size="' + F.note + '" font-weight="700">' + (auth.authorized ? '已授权' : '未授权') + '</text>');

  /* 右上角扫码授权 */
  const authUrl = AUTH_BASE + encodeURIComponent('/valuation?q=' + encodeURIComponent(name));
  const qr = qrSvg(authUrl, { x: QR_X, y: QR_Y, size: QR_SIZE });
  body.push(qr.svg);
  body.push('<text x="' + (QR_X + qr.size / 2) + '" y="' + (QR_Y + qr.size + 22) +
    '" fill="' + C.dim2 + '" font-size="12.5" text-anchor="middle" letter-spacing="0.5">扫码授权 WG 账号</text>');

  /* 四张圆，从上到下一字排开 */
  let y = 336;
  for (const cfg of CHARTS) {
    const res = chartSvg(ships, cfg.key, { minFont: 26, minPct: 17, maxFont: 46 });

    body.push('<text x="' + PAD + '" y="' + (y + 14) + '" fill="' + C.dim + '" font-size="' + F.section +
      '" font-weight="700" letter-spacing="1">' + esc(cfg.label) + '</text>');
    body.push('<line x1="' + (PAD + 84) + '" y1="' + (y + 9) + '" x2="' + (W - PAD) + '" y2="' + (y + 9) +
      '" stroke="' + C.line + '" stroke-width="1"/>');

    const rx = (W - ROUND) / 2;
    const ry = y + TITLE_H;
    if (res.svg) {
      body.push('<g transform="translate(' + rx + ',' + ry + ') scale(' + (ROUND / 1000).toFixed(4) + ')">' +
        res.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') + '</g>');
    }

    const lg = legendRows(res.legend, ry + ROUND + 34);
    body.push(lg.svg);

    y = ry + ROUND + 34 + lg.height + ROUND_GAP;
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
