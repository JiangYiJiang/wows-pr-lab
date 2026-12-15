'use strict';
const {scoreOf,scoreAccount,model,keys:DIMS}=require('./pr2');
const WEIGHTS=Object.fromEntries(Object.entries(model.weights).map(([type,modes])=>[
  type,Object.fromEntries(DIMS.map((key,i)=>[key,100*modes[0][0][i]]))
]));
// Pairwise comparison parameters, separate from PR.
const SHRINK_K=30, SCORE_SD=500;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Acklam 逆正态近似 */
function probit(p) {
  if (p <= 0) return -6;
  if (p >= 1) return 6;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
    1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
    6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
    -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
    3.754408661907416e+00];
  const plow = 0.02425, phigh = 1 - plow;
  let q, r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** 单船综合比值 C（未收缩） */
const DIA = {
  // 原有条目（保持不变）
  'ü': 'u', 'ä': 'a', 'ö': 'o', 'é': 'e', 'è': 'e', 'ê': 'e', 'á': 'a', 'à': 'a',
  'í': 'i', 'ó': 'o', 'ú': 'u', 'ñ': 'n', 'ç': 'c', 'å': 'a', 'ø': 'o', 'æ': 'ae',
  'ß': 'ss', 'ō': 'o', 'ū': 'u',
  // 本次补齐：拉丁扩展（â/ë/ń/ì/ò/ù/ć/š/ž/ï/ĉ/ĝ/ĥ/ĵ/ŝ/ŭ/ŵ/ẑ/ď/ľ/ő/ű/ā/ē/ī 等）
  'â': 'a', 'ë': 'e', 'ń': 'n', 'ì': 'i', 'ò': 'o', 'ù': 'u', 'ć': 'c', 'š': 's',
  'ž': 'z', 'ï': 'i', 'ĉ': 'c', 'ĝ': 'g', 'ĥ': 'h', 'ĵ': 'j', 'ŝ': 's', 'ŭ': 'u',
  'ŵ': 'w', 'ẑ': 'z', 'ď': 'd', 'ľ': 'l', 'ő': 'o', 'ū': 'u', 'ā': 'a', 'ē': 'e',
  'ī': 'i', 'ą': 'a', 'ă': 'a', 'č': 'c', 'ċ': 'c', 'ę': 'e', 'ě': 'e', 'ğ': 'g',
  'ġ': 'g', 'ģ': 'g', 'ħ': 'h', 'ĩ': 'i', 'ĭ': 'i', 'į': 'i', 'ı': 'i', 'ķ': 'k',
  'ĺ': 'l', 'ļ': 'l', 'ł': 'l', 'ņ': 'n', 'ň': 'n', 'ŋ': 'n', 'ŕ': 'r', 'ŗ': 'r',
  'ř': 'r', 'ś': 's', 'ş': 's', 'ţ': 't', 'ť': 't', 'ŧ': 't', 'ũ': 'u', 'ů': 'u',
  'ű': 'u', 'ų': 'u', 'ź': 'z', 'ż': 'z', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'œ': 'oe',
  'ſ': 's', 'ƒ': 'f', 'ĸ': 'k', '’': '', '‘': '', '·': '-',
};

/** 转写：先按手写表替换，再把 NFD 拆出来的组合记号去掉 */
function transliterate(s) {
  let out = '';
  const lower = String(s || '').toLowerCase();
  for (const ch of lower) {
    const rep = DIA[ch];
    out += rep === undefined ? ch : rep;
  }
  return out.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** 英文船名 → slug（与 wowsdb 的 slug 规则对齐：变音字母全部转写成 ASCII） */
const slugify = (s) => transliterate(s)
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

/** 宽松比较键：两侧都去变音、去非字母数字后剩下的纯字母数字串 */
const looseKey = (s) => transliterate(s).replace(/[^a-z0-9]+/g, '');

/* 宽松索引按基准表缓存（WeakMap：基准表换了就自动重建，纯内存、无 IO） */
const looseIndexCache = new WeakMap();

function looseIndex(baselines) {
  let idx = looseIndexCache.get(baselines);
  if (idx) return idx;
  idx = new Map();
  for (const key of Object.keys(baselines)) {
    const lk = looseKey(key);
    if (!lk) continue;
    const arr = idx.get(lk);
    if (arr) arr.push(key); else idx.set(lk, [key]);
  }
  looseIndexCache.set(baselines, idx);
  return idx;
}

/**
 * 找这艘船的全服基准。
 * 三层查找，全部是纯查表（无 IO、无网络）：
 *   ① 精确匹配 baseline[meta.slug]；
 *   ② 船名（英文/中文）完整转写后再 slug 化 —— 修掉「转写表漏字导致 slug 错配」；
 *   ③ 宽松索引：两侧都去变音 + 去非字母数字后比较，且只在唯一命中时才认。
 * 全部 miss 时返回 null —— 真的没有基准的船不会被硬凑出基准。
 */
function findBaseline(baselines, meta) {
  if (!baselines || !meta) return null;
  const slug = meta.slug;
  if (slug && baselines[slug]) return baselines[slug];

  const names = [meta.name, meta.zh].filter(Boolean);
  for (const n of names) {
    const s = slugify(n);
    if (s && s !== slug && baselines[s]) return baselines[s];
  }

  const idx = looseIndex(baselines);
  for (const cand of [slug, ...names].filter(Boolean)) {
    const lk = looseKey(cand);
    if (!lk || lk.length < 5) continue;   // 太短的键容易撞车，宁可放过也不硬凑
    const hits = idx.get(lk);
    if (hits && hits.length === 1) return baselines[hits[0]];
  }
  return null;
}

/**
 * 账号评分
 * @param {object} input { ships:[{sid,b,dmg,frags,scout,pot,cap,surv,wins}], meta:{sid:{name,type,tier,nation,idStr}}, }
 * @param {object} refs { baseline, sigma, calibration:{sortedZ,n} }
 */
module.exports={DIMS,WEIGHTS,SHRINK_K,SCORE_SD,probit,scoreAccount,scoreOf,DIA,transliterate,slugify,looseKey,findBaseline};
