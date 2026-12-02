'use strict';
/**
 * 玩家港口船池获取（Node 与 Worker 共用）
 *
 * 船池唯一真值来源：yuyuko 港口接口
 *   GET /public/wows/account/ships?server=asia&accountId=
 *
 * 仅当港口接口不可用时，退回单船战绩列表（只是备用，不与前者合并）：
 *   GET /public/wows/account/ship/info/list?server=asia&accountId=
 * 该列表会残留“已卖出但战绩仍保留”的船，因此不能当作港口真值。
 *
 * 两者都不可用：由调用方降级为官方 ships/stats 战绩船池（只含出击过的船）。
 *
 * 注意：yuyuko 为第三方服务，数据为快照，可能滞后或不可用；不可用时自动降级。
 */

const YUYUKO_BASE = 'https://v3-api.wows.shinoaki.com';
const YUYUKO_HEADERS = {
  'Yuyuko-Client-Type': 'BOT;0.1.2',
  Accept: 'application/json',
};

async function getJson(url, timeout) {
  const res = await fetch(url, {
    headers: YUYUKO_HEADERS,
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

/** 港口接口：data 直接是舰船数组 */
function pickPortShips(body) {
  const list = body && body.data;
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && s.shipId);
}

/** 战舰列表接口：data.shipInfo 才是舰船数组，外层还套了一层战绩 */
function pickListShips(body) {
  const list = body && body.data && body.data.shipInfo;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const s = item && item.shipInfo;
    if (s && s.shipId) out.push(s);
  }
  return out;
}

function readSnapshotAt(ships) {
  for (const s of ships) {
    const t = s && (s.updateTime || s.updatedAt);
    if (t) return t;
  }
  return null;
}

/**
 * 拉取 yuyuko 港口船池
 * @param {number} accountId
 * @param {{server?:string, timeout?:number}} [opts]
 * @returns {Promise<{ships:Array, snapshotAt:number|null, source:string, note:string}>}
 */
async function getYuyukoFleet(accountId, opts) {
  const server = (opts && opts.server) || 'asia';
  const timeout = (opts && opts.timeout) || 8000;
  const qs = `server=${encodeURIComponent(server)}&accountId=${encodeURIComponent(accountId)}`;
  const errors = [];

  try {
    const body = await getJson(`${YUYUKO_BASE}/public/wows/account/ships?${qs}`, timeout);
    const ships = pickPortShips(body);
    if (ships.length) {
      return { ships, snapshotAt: readSnapshotAt(ships), source: 'yuyuko', note: '' };
    }
    errors.push(new Error('港口接口无数据'));
  } catch (e) {
    errors.push(e);
  }

  try {
    const body = await getJson(`${YUYUKO_BASE}/public/wows/account/ship/info/list?${qs}`, timeout);
    const ships = pickListShips(body);
    if (ships.length) {
      return {
        ships,
        snapshotAt: readSnapshotAt(ships),
        source: 'yuyuko-list',
        note: '港口接口暂不可用，已退回战舰列表（可能包含已卖出的船，估值偏高）',
      };
    }
    errors.push(new Error('战舰列表无数据'));
  } catch (e) {
    errors.push(e);
  }

  throw new Error('yuyuko 无数据：' + errors.map((e) => e.message || String(e)).join('；'));
}

module.exports = { getYuyukoFleet, YUYUKO_BASE };
