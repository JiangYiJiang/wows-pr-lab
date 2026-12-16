'use strict';
const ui=require('../cardui');
const {C}=ui;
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

module.exports={Q,rainbow,tierPaint,tierOf,nextTier};
