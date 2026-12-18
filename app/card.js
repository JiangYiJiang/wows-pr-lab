'use strict';
/**
 * 战绩卡片渲染：SVG -> PNG（sharp/librsvg，不需要 Chromium）
 *
 * 为什么不用 puppeteer：服务器只有 4G，QQ 客户端 + 转换层已经吃掉 ~2G，
 * 再跑一个 Chromium 容易 OOM；librsvg 渲染 1280px 卡片只要几十毫秒、几十 MB。
 *
 * 代价：没有浏览器排版能力，布局全部手写坐标，字体依赖系统里装中文字体
 * （Ubuntu: sudo apt install -y fonts-noto-cjk）。
 */
const ui=require('./cardui');
const W = ui.layout.width; // 所有卡片统一宽度

const {Q,rainbow,tierOf,tierPaint}=require('./ui/ratings');
const {playerCardSvg}=require('./cards/combat');

let sharpMod;
function getSharp() {
  if (sharpMod === undefined) {
    try { sharpMod = require('sharp'); } catch { sharpMod = null; }
  }
  return sharpMod;
}

async function renderPng(svg, scale=2, pngOptions={}) {
  const sharp = getSharp();
  if (!sharp) throw new Error('sharp 未安装（npm i sharp）');
  const height=Number(svg.match(/<svg[^>]*height="([\d.]+)"/)?.[1]);
  // 按 SVG 画布采样。4K 详情原生栅格化，不产生 8K 中间图。
  const width=Number(svg.match(/<svg[^>]*width="([\d.]+)"/)?.[1])||W;
  const factor=height ? Math.max(1,Math.min(scale,Math.floor(Math.sqrt(24000000/(width*height))))) : 1;
  let image=sharp(Buffer.from(svg),{density:72*factor});
  if (factor>1) {
    // 分两步生成像素，避免 SVG 加载器直接按最终宽度栅格化。
    const {data,info}=await image.raw().toBuffer({resolveWithObject:true});
    image=sharp(data,{raw:info}).resize({width,kernel:'lanczos3'});
  }
  return image.png({compressionLevel:6,...pngOptions}).toBuffer();
}

module.exports = {
  playerCardSvg, renderPng, CARD_WIDTH: W,
  Q, rainbow, tierOf, tierPaint,
};
