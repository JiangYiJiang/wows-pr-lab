'use strict';

const { slugify } = require('./scorer');

// 百科是补充数据，单批失败不能阻断已有资料的评分。
function createMetaLoader({ meta, names, base, save, now = Date.now,
  request = (...args) => fetch(...args), sleep = ms => new Promise(r => setTimeout(r, ms)),
  warn = console.warn }) {
  const cooldown = new Map();

  async function readBatch(ids, appId) {
    const qs = new URLSearchParams({ application_id: appId, ship_id: ids.join(','), language: 'en' });
    for (let attempt = 0; attempt < 3; attempt++) {
      const start = now();
      let code = 'NETWORK', retry = true;
      try {
        const r = await request(base + '/encyclopedia/ships/?' + qs, { signal: AbortSignal.timeout(2500) });
        const j = await r.json();
        if (r.ok && j?.status === 'ok' && j.data && typeof j.data === 'object' && !Array.isArray(j.data)) return j.data;
        const err = j?.error || {};
        code = [r.status, err.code, err.message].filter(Boolean).join('/');
        retry = r.status >= 500 || r.status === 429 || Number(err.code) >= 500 ||
          /SOURCE_NOT_AVAILABLE|REQUEST_LIMIT_EXCEEDED/.test(code);
      } catch (e) {
        code = e.name || code;
      }
      // 不记录带 application_id 的 URL 或账号信息。
      warn(`[shipmeta] encyclopedia/ships code=${code} attempt=${attempt + 1} count=${ids.length} ms=${now() - start}`);
      if (!retry || attempt === 2) break;
      await sleep(300 * 2 ** attempt);
    }
    return null;
  }

  return async function ensureMeta(ids, appId) {
    const time = now();
    for (const [id, expiry] of cooldown) if (expiry <= time) cooldown.delete(id);
    const missing = [...new Set(ids.map(String))].filter(id => !meta[id]);
    const pending = missing.filter(id => !cooldown.has(id));
    const added = {};
    for (let i = 0; i < pending.length; i += 80) {
      const chunk = pending.slice(i, i + 80);
      const part = await readBatch(chunk, appId);
      if (!part) {
        // 上游暂不可用时，不为同一账号剩余批次重复等待。
        for (const id of pending.slice(i)) cooldown.set(id, now() + 60_000);
        break;
      }
      for (const id of chunk) {
        const e = part[id];
        if (!e || typeof e.name !== 'string' || !e.name || !e.type || !e.tier) {
          cooldown.set(id, now() + 30 * 60_000);
          continue;
        }
        added[id] = meta[id] = {
          name: e.name, zh: names[e.ship_id_str] || e.name, type: e.type,
          tier: e.tier, nation: e.nation, slug: slugify(e.name), idStr: e.ship_id_str,
        };
      }
    }
    if (save && Object.keys(added).length) save(added);
    return missing.filter(id => !meta[id]).length;
  };
}

module.exports = { createMetaLoader };
