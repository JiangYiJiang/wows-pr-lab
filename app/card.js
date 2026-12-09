'use strict';
/**
 * 战绩卡片渲染：SVG -> PNG（sharp/librsvg，不需要 Chromium）
 *
 * 为什么不用 puppeteer：服务器只有 4G，NapCat 已经吃掉 ~2G，
 * 再跑一个 Chromium 容易 OOM；librsvg 渲染 720px 卡片只要几十毫秒、几十 MB。
 *
 * 代价：没有浏览器排版能力，所以布局全部是手写坐标，字体依赖系统里装了中文字体
 * （Ubuntu: sudo apt install -y fonts-noto-cjk）。
 */

const W = 760;

const C = {
  bg1: '#0a0f1a',
  bg2: '#0d1526',
  card: 'rgba(255,255,255,0.035)',
  line: 'rgba(255,255,255,0.09)',
  text: '#e8eef7',
  dim: '#8b9bb4',
  dim2: '#67788f',
  cyan: '#4cc9f0',
  violet: '#8b7cf6',
  gold: '#e8b455',
  pink: '#ff7ab8',
  good: '#4cc9f0',
  bad: '#ff7a59',
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 按字符数截断（CJK 一个字符约 1em，英文窄一些，粗略够用） */
function cut(s, n) {
  const t = String(s == null ? '' : s);
  return t.length <= n ? t : t.slice(0, n - 1) + '…';
}

function tier(ship) {
  const r = Number((ship && (ship.T != null ? ship.T : ship.tShip)) || 0);
  if (r >= 2500) return { zh: '顶尖', color: '#ff7ab8' };
  if (r >= 2000) return { zh: '优秀', color: '#a78bfa' };
  if (r >= 1500) return { zh: '良好', color: '#4cc9f0' };
  if (r >= 1000) return { zh: '平均', color: '#38bdf8' };
  if (r >= 500) return { zh: '偏低', color: '#fbbf24' };
  return { zh: '待提升', color: '#ff7a59' };
}

function dimBars(dims, y0) {
  const rows = [];
  const DIMS = [
    ['wr', '胜率'], ['dmg', '伤害'], ['frags', '击杀'], ['scout', '侦察'],
    ['cap', '占点'], ['pot', '抗伤'], ['surv', '存活'],
  ];
  const bx = 150, bw = 420, cx = bx + bw / 2;
  const step = 38;
  DIMS.forEach(([k, label], i) => {
    const raw = dims[k];
    const z0 = typeof raw === 'number' ? raw : Number(raw && raw.z) || 0;
    const z = Math.max(-1.6, Math.min(1.6, z0));
    const half = (bw / 2) * (Math.abs(z) / 1.6);
    const x = z >= 0 ? cx : cx - half;
    const color = z >= 0 ? C.cyan : C.bad;
    const y = y0 + i * step;
    rows.push(`<text x="40" y="${y + 5}" fill="${C.dim}" font-size="15">${label}</text>`);
    rows.push(`<rect x="${bx}" y="${y - 6}" width="${bw}" height="12" rx="6" fill="rgba(255,255,255,0.05)"/>`);
    rows.push(`<rect x="${bx + bw / 2 - 0.5}" y="${y - 9}" width="1" height="18" fill="rgba(255,255,255,0.18)"/>`);
    if (half > 0.5) {
      rows.push(`<rect x="${x.toFixed(1)}" y="${y - 6}" width="${half.toFixed(1)}" height="12" rx="6" fill="${color}" opacity="0.85"/>`);
    }
    rows.push(`<text x="${bx + bw + 16}" y="${y + 5}" fill="${color}" font-size="14" font-weight="700">${z >= 0 ? '+' : ''}${z.toFixed(2)}</text>`);
  });
  return { svg: rows.join(''), height: DIMS.length * step };
}

function shipRows(ships, y0, n) {
  const rows = [];
  const list = (ships || []).slice(0, n);
  list.forEach((s, i) => {
    const y = y0 + i * 34;
    const t = tier(s);
    rows.push(`<text x="40" y="${y}" fill="${C.dim2}" font-size="13">${esc(s.tier || '')}</text>`);
    rows.push(`<text x="76" y="${y}" fill="${C.text}" font-size="15">${esc(cut(s.name, 12))}</text>`);
    rows.push(`<text x="330" y="${y}" fill="${C.dim}" font-size="14">${Number(s.battles || 0).toLocaleString()} 场</text>`);
    rows.push(`<text x="${W - 150}" y="${y}" fill="${C.dim}" font-size="14" text-anchor="end">C ${Number(s.C || 0).toFixed(2)}</text>`);
    rows.push(`<text x="${W - 40}" y="${y}" fill="${t.color}" font-size="15" font-weight="700" text-anchor="end">${Math.round(s.tShip || 0)}</text>`);
  });
  return { svg: rows.join(''), height: list.length * 34 };
}

/**
 * @param {object} p  /api/player 返回的 payload
 * @param {object} opt { origin, title }
 * @returns {string} SVG
 */
function playerCardSvg(p, opt = {}) {
  const s = p.score || {};
  const info = p.player || p.account || {};
  const pvp = info.pvp || {};
  const name = info.name || info.nickname || p.nickname || '未知玩家';
  const T = Math.round(s.T || 0);
  const pct = Number(s.percentile || 0);
  const t = tier({ T });
  const battles = Number(s.battles || 0);
  const ships = Number(s.shipsCount || 0);
  const wr = Number(pvp.winrate || 0);
  const avgDmg = Number(pvp.avgDamage || 0);
  const avgFrags = Number(pvp.avgFrags || 0);

  const dims = dimBars(s.dims || {}, 0);
  const topShips = shipRows(s.ships || [], 0, 4);

  const padX = 40;
  const body = [];

  // ── 顶部品牌 ──────────────────────────────────────────────
  const brandY = 58;
  body.push(`<text x="${padX}" y="${brandY}" fill="${C.cyan}" font-size="13" font-weight="700" letter-spacing="2">PR LAB</text>`);
  body.push(`<text x="${padX + 74}" y="${brandY}" fill="${C.dim2}" font-size="13" letter-spacing="2">· WORLD OF WARSHIPS</text>`);

  // ── 名字 ──────────────────────────────────────────────────
  // 名字：长了自动缩字号，别把右边信息挤掉
  const nameY = brandY + 62;
  const nameLen = String(name).length;
  const nameSize = nameLen <= 16 ? 34 : nameLen <= 21 ? 29 : 24;
  body.push(`<text x="${padX}" y="${nameY}" fill="${C.text}" font-size="${nameSize}" font-weight="700">${esc(cut(name, 26))}</text>`);
  body.push(`<text x="${W - padX}" y="${nameY - 12}" fill="${C.dim}" font-size="14" text-anchor="end">${esc(p.realm || 'ASIA')}${info.id ? ' · ' + esc(info.id) : ''}</text>`);
  body.push(`<text x="${W - padX}" y="${nameY + 12}" fill="${C.dim2}" font-size="14" text-anchor="end">${battles.toLocaleString()} 场 · ${ships} 艘</text>`);

  // ── 分数卡 ────────────────────────────────────────────────
  const cy = nameY + 28;
  const cardH = 138;
  body.push(`<rect x="${padX}" y="${cy}" width="${W - padX * 2}" height="${cardH}" rx="18" fill="${C.card}" stroke="${C.line}"/>`);
  body.push(`<text x="${padX + 32}" y="${cy + 80}" fill="${t.color}" font-size="62" font-weight="700">${T.toLocaleString()}</text>`);
  body.push(`<text x="${padX + 36}" y="${cy + 110}" fill="${t.color}" font-size="17" font-weight="700">${t.zh}</text>`);
  body.push(`<text x="${padX + 36}" y="${cy + 130}" fill="${C.dim2}" font-size="12">超过 ${pct.toFixed(2)}% 的玩家</text>`);

  const kx = padX + 300;
  const kpis = [
    ['胜率', `${wr.toFixed(2)}%`],
    ['场均伤害', Math.round(avgDmg).toLocaleString()],
    ['场均击杀', avgFrags.toFixed(2)],
  ];
  kpis.forEach(([k, v], i) => {
    const x = kx + i * 118;
    body.push(`<text x="${x}" y="${cy + 52}" fill="${C.dim2}" font-size="12">${k}</text>`);
    body.push(`<text x="${x}" y="${cy + 82}" fill="${C.text}" font-size="22" font-weight="700">${v}</text>`);
  });

  // ── 七维 ──────────────────────────────────────────────────
  let y = cy + cardH + 40;
  body.push(`<text x="${padX}" y="${y}" fill="${C.dim2}" font-size="12" letter-spacing="1">七维 · 相对同船全服基准（标准差）</text>`);
  y += 26;
  body.push(`<g transform="translate(0,${y})">${dims.svg}</g>`);
  y += dims.height;

  // ── 主力舰船 ──────────────────────────────────────────────
  y += 34;
  body.push(`<text x="${padX}" y="${y}" fill="${C.dim2}" font-size="12" letter-spacing="1">主力舰船</text>`);
  y += 24;
  body.push(`<g transform="translate(0,${y})">${topShips.svg}</g>`);
  y += topShips.height;

  // ── 页脚 ──────────────────────────────────────────────────
  y += 26;
  const origin = String(opt.origin || 'https://pr.wows-tool.top').replace(/\/+$/, '');
  body.push(`<line x1="${padX}" y1="${y}" x2="${W - padX}" y2="${y}" stroke="${C.line}"/>`);
  body.push(`<text x="${padX}" y="${y + 24}" fill="${C.dim2}" font-size="12">数据：Wargaming 官方 API · ${origin.replace(/^https?:\/\//, '')}</text>`);
  body.push(`<text x="${W - padX}" y="${y + 24}" fill="${C.dim2}" font-size="12" text-anchor="end">${new Date().toISOString().slice(0, 10)}</text>`);
  const H = y + 48;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg2}"/>
    </linearGradient>
    <linearGradient id="iris" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${C.cyan}"/><stop offset="0.5" stop-color="${C.violet}"/><stop offset="1" stop-color="${C.gold}"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect x="0" y="0" width="${W}" height="4" fill="url(#iris)" opacity="0.9"/>
  <g font-family="Microsoft YaHei, Noto Sans SC, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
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

/**
 * SVG -> PNG buffer；sharp 不可用时抛错，由调用方回退成文字
 */
async function renderPng(svg) {
  const sharp = getSharp();
  if (!sharp) throw new Error('sharp 未安装（npm i sharp）');
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

module.exports = { playerCardSvg, renderPng, CARD_WIDTH: W };
