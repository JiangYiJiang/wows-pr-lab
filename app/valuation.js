'use strict';
/**
 * 港口估值核心（Node 与 Worker 共用）
 *
 * 取价优先级（单船只取其一，绝不重复计入）：
 *   ① 煤炭 / 钢铁 / 研发点价格折算  →  ② 达布隆价 price_gold  →  ③ 银币白板价 ÷ 1500
 *
 * 总价值(达布隆) = 银币÷1500 + 煤炭÷10 + 钢铁÷1 + 研发点÷2 + 达布隆
 */

const RATES = {
  creditPerDub: 1500,   // 1500 银币 = 1 达布隆
  steelPerDub: 1,       // 1 钢铁 = 1 达布隆
  researchPerDub: 2,    // 2 研发点 = 1 达布隆
  coalPerDub: 10,       // 10 煤炭 = 1 达布隆
};

const RATES_TEXT = '1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭；1500 银币 = 1 达布隆';

const TYPE_CN = {
  AirCarrier: '航空母舰', Battleship: '战列舰', Cruiser: '巡洋舰',
  Destroyer: '驱逐舰', Submarine: '潜艇',
};

const NATION_CN = {
  usa: '美国', japan: '日本', germany: '德国', britain: '英国', uk: '英国',
  france: '法国', italy: '意大利', ussr: '苏联', china: '中国',
  poland: '波兰', netherlands: '荷兰', spain: '西班牙', pan_asia: '泛亚',
  pan_america: '泛美', commonwealth: '英联邦', europe: '欧洲', baltics: '波罗的海',
};

// 2022 年潜艇重做前的旧 shipId → 现行 shipId（yuyuko 快照里仍可能出现）
const OLD_SHIP_MAP = {
  4183209968: 4078352368, // Cachalot 抹香鲸
  4181112816: 4076255216, // Salmon 鲑鱼
  4179015664: 4074158064, // Balao 巴劳鱵
  4181112624: 4076255024, // U-190
  4183209776: 4078352176, // U-69
};

const RES_LABEL = { coal: '煤炭', steel: '钢铁', research: '研发点' };

/**
 * 计算一组舰船的港口价值
 * @param {Array<number|string>} shipIds 舰船 id 列表（可重复，内部去重）
 * @param {Object} table valuation.json 的 ships 表
 * @returns {Object} { summary, ships, missing }
 */
function computeFleet(shipIds, table) {
  const seen = new Set();
  const rows = [];
  const missing = [];

  for (const rawId of shipIds || []) {
    let sid = Number(rawId);
    if (!Number.isFinite(sid)) continue;
    if (OLD_SHIP_MAP[sid]) sid = OLD_SHIP_MAP[sid];
    if (seen.has(sid)) continue;
    seen.add(sid);

    const rec = table && table[String(sid)];
    if (!rec) { missing.push(sid); continue; }

    const dv = Number(rec.v) || 0;
    rows.push({
      sid,
      name: rec.n,
      tier: rec.t,
      type: rec.y,
      typeCn: TYPE_CN[rec.y] || rec.y,
      nation: rec.na,
      nationCn: NATION_CN[rec.na] || rec.na,
      credit: rec.c || 0,
      gold: rec.g || 0,
      resource: rec.r || null,
      resourceLabel: rec.r ? RES_LABEL[rec.r[0]] || rec.r[0] : '',
      resourcePrice: rec.r ? rec.r[1] : 0,
      dv,
      rarity: rec.x || '',
      kind: rec.r ? 'resource' : (rec.g > 0 ? 'gold' : (rec.c > 1 ? 'credit' : 'none')),
    });
  }

  let credit = 0, coal = 0, steel = 0, research = 0, gold = 0;
  let creditDub = 0;

  for (const r of rows) {
    if (r.kind === 'resource') {
      if (r.resource[0] === 'coal') coal += r.resourcePrice;
      else if (r.resource[0] === 'steel') steel += r.resourcePrice;
      else if (r.resource[0] === 'research') research += r.resourcePrice;
    } else if (r.kind === 'gold') {
      gold += r.gold;
    } else if (r.kind === 'credit') {
      credit += r.credit;
      creditDub += r.dv;   // 各船已四舍五入到十位，累加取整值
    }
  }

  const coalDub = coal / RATES.coalPerDub;
  const steelDub = steel / RATES.steelPerDub;
  const researchDub = research / RATES.researchPerDub;
  const goldDub = gold;
  const total = creditDub + coalDub + steelDub + researchDub + goldDub;

  rows.sort((a, b) => b.dv - a.dv || a.tier - b.tier || String(a.name).localeCompare(String(b.name)));

  return {
    summary: {
      credit, coal, steel, research, gold,
      creditDub: round2(creditDub),
      coalDub: round2(coalDub),
      steelDub: round2(steelDub),
      researchDub: round2(researchDub),
      goldDub: round2(goldDub),
      total: round2(total),
      shipsCount: rows.length,
      pricedCount: rows.filter((r) => r.dv > 0).length,
      unpricedCount: rows.filter((r) => r.dv === 0).length,
      missingCount: missing.length,
      byKind: {
        credit: rows.filter((r) => r.kind === 'credit').length,
        resource: rows.filter((r) => r.kind === 'resource').length,
        gold: rows.filter((r) => r.kind === 'gold').length,
        none: rows.filter((r) => r.kind === 'none').length,
      },
    },
    ships: rows,
    missing,
    rates: RATES,
    ratesText: RATES_TEXT,
  };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

module.exports = { computeFleet, RATES, RATES_TEXT, TYPE_CN, NATION_CN, RES_LABEL, OLD_SHIP_MAP, round2 };
