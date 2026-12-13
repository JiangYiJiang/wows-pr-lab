'use strict';
/**
 * 港口船池快照
 *
 * 只记「某个账号在某个时刻港里有哪些船」，**不含 token、不含任何凭证**。
 * 目的：玩家本人授权读取一次 private.port 后，把这批船 ID 留下来，
 * 让别人在 PK 时也能用港口口径算他的港区价值，而不是退回「仅出击过」的战绩口径。
 *
 * 为什么不是存 token：
 *   - WG 不发 refresh token，access_token 最长两周必然失效，存下来也会静默过期；
 *   - token 是账号读写凭证，落库后密钥一旦泄露等于全站玩家港口失守；
 *   - PK 只需要船 ID，快照泄露的最坏结果是「这人某天有这些船」，本就是半公开信息。
 *
 * 存储：Cloudflare KV（binding PORT_SNAP），TTL 14 天；
 *       本地 Node 版退化为进程内 Map，重启即失效，够开发用。
 */

const PREFIX = 'snap:';
const TTL = 14 * 24 * 3600; // 14 天

/** 本地兜底：key -> {v, exp} */
const mem = new Map();

/**
 * 把 KV binding（或 null）包装成统一接口
 * @param {object|null} kv Cloudflare KV namespace，本地传 null
 */
function makeStore(kv) {
  const useKv = !!(kv && typeof kv.get === 'function');

  return {
    async get(key) {
      if (useKv) {
        let raw;
        try { raw = await kv.get(key, 'text'); } catch (e) { return null; }
        if (!raw) return null;
        try { return JSON.parse(raw); } catch (e) { return null; }
      }
      const hit = mem.get(key);
      if (!hit) return null;
      if (hit.exp && hit.exp < Date.now()) { mem.delete(key); return null; }
      return hit.v;
    },

    async put(key, val, ttl) {
      if (useKv) {
        try {
          await kv.put(key, JSON.stringify(val), { expirationTtl: ttl });
        } catch (e) { /* 写失败不影响主流程，本次退化为无快照 */ }
        return;
      }
      mem.set(key, { v: val, exp: Date.now() + ttl * 1000 });
      if (mem.size > 2000) mem.clear();
    },

    async del(key) {
      if (useKv) {
        try { await kv.delete(key); } catch (e) { /* ignore */ }
        return;
      }
      mem.delete(key);
    },
  };
}

/** @returns {{ids:number[], at:number}|null} at 为快照时间（秒） */
async function read(store, accountId) {
  const id = Number(accountId);
  if (!id) return null;
  const o = await store.get(PREFIX + id);
  if (!o || !Array.isArray(o.ids) || !o.ids.length) return null;
  const ids = o.ids.map(Number).filter((x) => Number.isFinite(x) && x > 0);
  if (!ids.length) return null;
  return { ids, at: Number(o.at) || 0 };
}

async function write(store, accountId, ids) {
  const id = Number(accountId);
  if (!id || !ids || !ids.length) return;
  const clean = Array.from(new Set(ids.map(Number).filter((x) => Number.isFinite(x) && x > 0)));
  if (!clean.length) return;
  await store.put(PREFIX + id, { ids: clean, at: Math.floor(Date.now() / 1000), ver: 1 }, TTL);
}

async function remove(store, accountId) {
  const id = Number(accountId);
  if (!id) return;
  await store.del(PREFIX + id);
}

module.exports = { TTL, PREFIX, makeStore, read, write, remove };
