'use strict';

const { CARD_WIDTH: W, C, F, esc } = require('./card');

function helpCardSvg(commands) {
  const groups = [
    ['账号管理', C.cyan, ['bind', 'binding', 'unbind']],
    ['战绩与估值', '#b4a6ff', ['me', 'player', 'valuation']],
    ['近期战绩', C.cyan, ['recent', 'history', 'rankHistory']],
    ['双人对比', C.gold, ['pk', 'vpk']],
  ];
  const rows = new Map(commands.map(([id, syntax, label]) => [id, {
    example: 'wws ' + syntax.replace('<ID>', 'Maoyu').replace('<A>', 'me').replace('<B>', 'Maoyu'),
    label,
  }]));
  const body = [];
  const text = (x, y, value, size, fill = C.text, weight = 400, anchor = 'start') =>
    body.push(`<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${esc(value)}</text>`);
  text(54, 76, 'WOWS   /   ASIA', 26, C.cyan, 700);
  text(50, 160, '机器人指令', F.hero + 20, C.text, 700);
  text(450, 156, rows.get('help').example, 44, C.cyan, 700);
  text(54, 222, '把 Maoyu 换成游戏 ID，绑定后用 me 代表自己。', 32, C.dim);

  // 罗盘沿用战绩卡片的渐变描边。
  body.push('<g transform="translate(1128 140)" fill="none" stroke="url(#iris)">',
    '<circle r="84" stroke-width="3"/><circle r="59" opacity=".45"/>');
  for (let i = 0; i < 36; i++) {
    body.push(`<path transform="rotate(${i * 10})" stroke="${C.dim}" stroke-width="2" d="M0 -78V${i % 3 ? -72 : -65}"/>`);
  }
  body.push(`<g transform="rotate(32)" stroke="none"><path d="M0 -58L17 0L0 -8L-17 0Z" fill="${C.cyan}"/>
    <path d="M0 58L17 0L0 8L-17 0Z" fill="${C.violet}"/></g></g>`);

  let y = 284;
  for (const [title, color, ids] of groups) {
    body.push(`<rect x="52" y="${y}" width="6" height="32" rx="3" fill="${color}"/>`);
    text(78, y + 29, title, 34, color, 700);
    y += 58;
    const height = ids.length * 100;
    body.push(`<rect x="48" y="${y}" width="${W - 96}" height="${height}" rx="24" fill="${C.card}" stroke="${C.line}" stroke-width="2"/>`);
    for (const [i, id] of ids.entries()) {
      const row = rows.get(id);
      if (i) body.push(`<path d="M84 ${y}H${W - 84}" stroke="${C.line}" stroke-width="2"/>`);
      text(86, y + 64, row.example, 42, C.text, 700);
      text(W - 86, y + 62, row.label, 34, '#b5c3d8', 400, 'end');
      y += 100;
    }
    y += 54;
  }
  text(54, y + 12, '群友已绑定时，可直接在 QQ 里 @ 对方', 31, C.dim);
  text(54, y + 78, 'wws @群友', 36, C.cyan, 700);
  text(590, y + 78, 'wws pk me @群友', 36, C.gold, 700);
  const h = y + 140;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}">
    <defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg2}"/></linearGradient>
    <linearGradient id="iris"><stop stop-color="#ff6b6b"/><stop offset=".28" stop-color="${C.gold}"/><stop offset=".52" stop-color="#51cf66"/><stop offset=".76" stop-color="${C.cyan}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#bg)"/><rect width="100%" height="6" fill="url(#iris)"/>
    ${body.join('')}
  </svg>`;
}

module.exports = { helpCardSvg };
