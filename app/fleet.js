'use strict';
/**
 * 玩家船池获取（Node 与 Worker 共用）
 *
 * 首选：yuyuko 公开接口（缓存快照，覆盖“从未出击”的船）
 *   GET /public/wows/account/ships?server=asia&accountId=
 *   GET /public/wows/account/ship/info/list?server=asia&accountId=
 * 降级：调用方传入官方 ships/stats 的战绩船池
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

/**
 * 拉取 yuyuko 完整船池
 * @param {number} accountId
 * @param {{server?:string, timeout?:number}} [opts]
 * @returns {Promise<{ships:Array, snapshotAt:number|null, source:string}>}
 */
async function getYuyukoFleet(accountId, opts) {
  const server = (opts && opts.server) || 'asia';
  const timeout = (opts && opts.timeout) || 8000;
  const qs = `server=${encodeURIComponent(server)}&accountId=${encodeURIComponent(accountId)}`;

  const [basic, detail] = await Promise.allSettled([
    getJson(`${YUYUKO_BASE}/public/wows/account/ships?${qs}`, timeout),
    getJson(`${YUYUKO_BASE}/public/wows/account/ship/info/list?${qs}`, timeout),
  ]);

  const map = new Map();
  let snapshotAt = null;

  if (basic.status === 'fulfilled' && basic.value && Array.isArray(basic.value.data)) {
    for (const s of basic.value.data) {
      if (s && s.shipId) map.set(Number(s.shipId), s);
      if (!snapshotAt && s && (s.updateTime || s.updatedAt)) snapshotAt = s.updateTime || s.updatedAt;
    }
  }

  if (detail.status === 'fulfilled') {
    const list = detail.value && detail.value.data && detail.value.data.shipInfo;
    if (Array.isArray(list)) {
      for (const item of list) {
        const s = item && item.shipInfo;
        if (s && s.shipId && !map.has(Number(s.shipId))) map.set(Number(s.shipId), s);
      }
    }
  }

  if (!map.size) {
    const reason = basic.status === 'rejected' ? basic.reason : (detail.status === 'rejected' ? detail.reason : null);
    throw new Error('yuyuko 无数据' + (reason ? '：' + (reason.message || reason) : ''));
  }

  return {
    ships: [...map.values()],
    snapshotAt,
    source: 'yuyuko',
  };
}

module.exports = { getYuyukoFleet, YUYUKO_BASE };
