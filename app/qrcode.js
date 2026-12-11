'use strict';
/**
 * 卡片上的个性化二维码
 *
 * 用 vendor/qrcode.js（MIT，kazuhikoarase 的实现）算矩阵，再自己排 SVG：
 * 浅色底板 + 深色圆角模块 + 定制的三个定位角，既保留机器可扫的对比度，
 * 又不至于是一张传统黑白格子。
 *
 * 可扫性的几条硬约束（都试过，破了就扫不出来）：
 *   1. 模块之间不能留缝，整格铺满（留 6% 的缝立刻就解不出来）
 *   2. 圆角半径不超过模块边长的 25%
 *   3. 静默区至少 4 个模块
 *   4. 每格像素取整，模块边界不落在半像素上（168/196 这类整数倍最稳）
 */

const qrcode = require('./vendor/qrcode.js');

/**
 * @param {string} text 要编码的内容（英文/数字最省模块）
 * @param {object} o { x, y, size, level, plate }
 * @returns {{svg: string, size: number}} 绝对坐标的 SVG 片段与实际边长
 */
function qrSvg(text, o = {}) {
  const x = o.x || 0;
  const y = o.y || 0;
  const want = o.size || 196;
  const level = o.level || 'H';
  const plate = o.plate || '#e9eefa';

  const q = qrcode(0, level);
  q.addData(text);
  q.make();

  const n = q.getModuleCount();
  const quiet = 4;
  const cells = n + quiet * 2;
  const cell = Math.max(2, Math.floor(want / cells));
  const size = cell * cells;

  const inFinder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const out = [];

  // 底板
  out.push('<rect x="' + x + '" y="' + y + '" width="' + size + '" height="' + size +
    '" rx="' + (size * 0.11).toFixed(1) + '" fill="' + plate + '"/>');
  out.push('<rect x="' + (x + 0.9).toFixed(1) + '" y="' + (y + 0.9).toFixed(1) +
    '" width="' + (size - 1.8).toFixed(1) + '" height="' + (size - 1.8).toFixed(1) +
    '" rx="' + (size * 0.11 - 0.9).toFixed(1) + '" fill="none" stroke="url(#qrRail)" stroke-width="1.8"/>');

  const rx = (cell * 0.25).toFixed(2);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c) || inFinder(r, c)) continue;
      out.push('<rect x="' + (x + (c + quiet) * cell) + '" y="' + (y + (r + quiet) * cell) +
        '" width="' + cell + '" height="' + cell + '" rx="' + rx + '" fill="url(#qrInk)"/>');
    }
  }

  // 三个定位角：外框圆角 + 内芯，与模块同色系
  const eyes = [[0, 0], [0, n - 7], [n - 7, 0]];
  for (const [er, ec] of eyes) {
    const ex = x + (ec + quiet) * cell;
    const ey = y + (er + quiet) * cell;
    out.push('<rect x="' + (ex + cell / 2) + '" y="' + (ey + cell / 2) +
      '" width="' + cell * 6 + '" height="' + cell * 6 + '" rx="' + (cell * 1.9).toFixed(1) +
      '" fill="none" stroke="url(#qrInk)" stroke-width="' + cell + '"/>');
    out.push('<rect x="' + (ex + cell * 2) + '" y="' + (ey + cell * 2) +
      '" width="' + cell * 3 + '" height="' + cell * 3 + '" rx="' + (cell * 0.95).toFixed(1) +
      '" fill="url(#qrInk)"/>');
  }

  return { svg: out.join(''), size };
}

/** 二维码用到的渐变，放进卡片 <defs> 一次即可 */
function qrDefs() {
  return '<linearGradient id="qrInk" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0%" stop-color="#11203a"/><stop offset="55%" stop-color="#1e3355"/>' +
    '<stop offset="100%" stop-color="#2b4772"/></linearGradient>' +
    '<linearGradient id="qrRail" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0%" stop-color="#4cc9f0"/><stop offset="50%" stop-color="#8b7cf6"/>' +
    '<stop offset="100%" stop-color="#e8b455"/></linearGradient>';
}

module.exports = { qrSvg, qrDefs };
