'use strict';

function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

function parseWeights(raw) {
  if (!raw) return null;
  let w;
  try { w = JSON.parse(raw); } catch (e) { throw badRequest('权重格式错误'); }
  if (!w || typeof w !== 'object' || Array.isArray(w)) throw badRequest('权重格式错误');
  const classes = ['Battleship', 'Cruiser', 'Destroyer', 'AirCarrier', 'Submarine'];
  const dims = ['dmg', 'frags', 'scout', 'pot', 'cap', 'surv', 'wr'];
  const out = {};
  for (const c of classes) {
    const row = w[c];
    if (!row) throw badRequest(`缺少舰种 ${c}`);
    let sum = 0;
    out[c] = {};
    for (const d of dims) {
      const v = Number(row[d]);
      if (!Number.isFinite(v) || v < 0 || v > 100) throw badRequest(`${c}.${d} 权重非法`);
      out[c][d] = v;
      sum += v;
    }
    if (Math.abs(sum - 100) > 0.51) throw badRequest(`${c} 权重合计应为 100（当前 ${sum}）`);
  }
  return out;
}

module.exports = { parseWeights };
