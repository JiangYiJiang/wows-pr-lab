/**
 * Cloudflare Worker 版本
 * - 静态资源由 Workers Assets 提供（app/public）
 * - /api/player、/api/meta 由本脚本处理
 * - 三层缓存：账号解析 1h / 原始战绩 10min / 最终结果 5min
 */
import baselines from '../app/data/baselines.json';
import calibration from '../app/data/calibration.json';
import bundledShipMeta from '../app/data/shipmeta.json';
import namesZh from '../app/data/names_zh_sg.json';
import valuationData from '../app/data/valuation.json';
import scorer from '../app/scorer.js';
import shipdetail from '../app/shipdetail.js';
import pkcompare from '../app/pkcompare.js';
import valuation from '../app/valuation.js';
import fleet from '../app/fleet.js';
import portAuth from '../app/portauth.js';
import snapshot from '../app/snapshot.js';
import { handleQQ } from './qq/handler.js';

const { scoreAccount, DIMS, WEIGHTS, slugify, findBaseline } = scorer;
const { buildShipDetail } = shipdetail;
const { buildPk } = pkcompare;
const { computeFleet } = valuation;
const { getPortShipIds, isTokenError } = fleet;
const BASE = 'https://api.worldofwarships.asia/wows';

const shipMeta = { ...bundledShipMeta };
const mem = new Map();

const RATE_LIMIT = 60;
const TTL_ACCOUNT = 3600;
const TTL_RAW = 600;
const TTL_PAYLOAD = 300;

/** 这些授权态属于临时失败，估值结果不进缓存，好让重新授权后立刻生效 */
const RETRYABLE_REASON = ['token', 'expired', 'api', 'empty'];

// slugify（变音转写表）与 findBaseline（基准兜底查找）统一收敛到 app/scorer.js，
// Node 服务端与 Worker 共用同一份实现，避免两套规则漂移。

/* ---------- 缓存 ---------- */
async function cacheGet(origin, key) {
  if (mem.has(key)) return mem.get(key);
  try {
    const res = await caches.default.match(new Request(`${origin}/__cache/${encodeURIComponent(key)}`));
    if (res) {
      const data = await res.json();
      mem.set(key, data);
      if (mem.size > 300) mem.clear();
      return data;
    }
  } catch (e) { /* ignore */ }
  return null;
}

async function cachePut(origin, key, data, ttl) {
  mem.set(key, data);
  if (mem.size > 300) mem.clear();
  try {
    await caches.default.put(
      new Request(`${origin}/__cache/${encodeURIComponent(key)}`),
      new Response(JSON.stringify(data), { headers: { 'Cache-Control': `max-age=${ttl}`, 'Content-Type': 'application/json' } }),
    );
  } catch (e) { /* ignore */ }
}

/* ---------- WG API ---------- */
/** WG 错误码 → 给玩家看的话术（与 app/server.js 保持一致） */
const WG_ERR_TEXT = {
  NOT_ENOUGH_SEARCH_LENGTH: '昵称至少要 3 个字（WG 的搜索接口不接受更短的关键词）',
  ACCOUNT_NOT_FOUND: '官方那边查不到这个昵称，检查拼写（要和游戏内完全一致）',
  INVALID_APPLICATION_ID: '服务端的 WG_APP_ID 配置无效',
  REQUEST_LIMIT_EXCEEDED: '查得太快了，缓一会儿再试',
  METHOD_NOT_FOUND: 'Wargaming 接口暂时不可用，稍后再试',
};
const WG_ERR_NUM = { 407: 'NOT_ENOUGH_SEARCH_LENGTH', 404: 'ACCOUNT_NOT_FOUND', 402: 'INVALID_APPLICATION_ID', 405: 'REQUEST_LIMIT_EXCEEDED', 406: 'METHOD_NOT_FOUND' };

async function api(pathName, params, env, retries = 2) {
  const qs = new URLSearchParams({ application_id: env.WG_APP_ID, ...params });
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(`${BASE}/${pathName}/?${qs}`, { signal: AbortSignal.timeout(9000) });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 800)); continue; }
      const j = await res.json();
      if (j.status !== 'ok') {
        const code = (j.error && j.error.code) || '';
        const msg = (j.error && j.error.message) || '';
        const friendly = WG_ERR_TEXT[code] || WG_ERR_TEXT[msg] || WG_ERR_TEXT[WG_ERR_NUM[code]];
        if (friendly) {
          const e = new Error(friendly);
          e.code = code;
          e.fatal = true;
          throw e;
        }
        const err = new Error(`${pathName}: ${msg}`);
        err.code = code;
        err.fatal = true; // 业务错误（含令牌失效）不重试
        throw err;
      }
      return j.data;
    } catch (e) {
      if (e.fatal || i === retries) {
        if (/INVALID_SEARCH/.test(e.message)) throw new Error('昵称包含不支持的字符（游戏昵称只含英文、数字和符号）');
        throw e;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw new Error('rate limited by WG API');
}

async function ensureMeta(ids, env) {
  const missing = ids.filter((id) => !shipMeta[id]);
  for (let i = 0; i < missing.length; i += 80) {
    const chunk = missing.slice(i, i + 80);
    const part = await api('encyclopedia/ships', { ship_id: chunk.join(','), language: 'en' }, env);
    for (const [sid, e] of Object.entries(part)) {
      if (!e) continue;
      shipMeta[sid] = {
        name: e.name, zh: namesZh[e.ship_id_str] || e.name, type: e.type,
        tier: e.tier, nation: e.nation, slug: slugify(e.name), idStr: e.ship_id_str,
      };
    }
  }
}

/**
 * 按昵称解析（exact 优先，其次 startswith）；非 ASCII 昵称 WG 搜不了，直接跳过
 * @param {boolean} exactOnly 只接受完全同名（纯数字输入用，避免把 account_id 误配成同号昵称）
 */
async function resolveName(q, env, origin, exactOnly) {
  if (!/^[\x21-\x7E]+$/.test(q)) return null;
  const key = `name:${q.toLowerCase()}${exactOnly ? '|x' : ''}`;
  const cached = await cacheGet(origin, key);
  if (cached !== null) return cached === false ? null : cached;

  let found = null;
  for (const type of exactOnly ? ['exact'] : ['exact', 'startswith']) {
    const list = await api('account/list', { search: q, type, limit: 20 }, env);
    if (list && list.length) {
      const exact = list.find((x) => x.nickname.toLowerCase() === q.toLowerCase());
      if (exactOnly && !exact) break;
      const pick = exact || list[0];
      found = {
        id: pick.account_id,
        name: pick.nickname,
        candidates: list.length > 1 ? list.map((x) => x.nickname) : undefined,
      };
      break;
    }
  }
  await cachePut(origin, key, found || false, TTL_ACCOUNT);
  return found;
}

/**
 * 解析账号：昵称优先，纯数字兜底当 account_id
 * 纯数字昵称（如 "1234567890"）必须先做完全同名匹配，否则会被误当成 ID 而查不到人
 */
async function resolveAccount(q, env, origin) {
  const numeric = /^\d{5,}$/.test(q);
  const byName = await resolveName(q, env, origin, numeric);
  if (byName) return byName;
  if (numeric) return { id: Number(q), name: null, numeric: true };
  return null;
}

/** 拉取原始战绩（与权重无关，可长期缓存） */
async function fetchRaw(id, env, origin) {
  const key = `raw:${id}`;
  const cached = await cacheGet(origin, key);
  if (cached) return cached;

  const [info, st] = await Promise.all([
    api('account/info', { account_id: id }, env),
    api('ships/stats', { account_id: id }, env),
  ]);

  const account = info[id];
  if (!account) return null;

  const rows = (st[id] || []).map((s) => {
    const p = s.pvp || {};
    return {
      sid: s.ship_id, b: p.battles || 0, dmg: p.damage_dealt || 0, frags: p.frags || 0,
      scout: p.damage_scouting || 0, pot: (p.art_agro || 0) + (p.torpedo_agro || 0),
      cap: p.capture_points || 0, surv: p.survived_battles || 0, wins: p.wins || 0,
      lastBattle: s.last_battle_time || 0,
      pvp: p,   // 单船详情页用（原始字段），只在服务端流转
    };
  }).filter((s) => s.b > 0);

  const raw = { info: account, rows };
  await cachePut(origin, key, raw, TTL_RAW);
  return raw;
}

/* ---------- 参数校验 ---------- */
function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

function parseWeights(raw) {
  if (!raw) return null;
  let w;
  try { w = JSON.parse(raw); } catch (e) { throw badRequest('权重格式错误'); }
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

/* ---------- 限流（每 isolate 近似） ---------- */
const hits = new Map();
function rateInfo(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (arr.length >= RATE_LIMIT) {
    const wait = Math.ceil((60000 - (now - arr[0])) / 1000);
    hits.set(ip, arr);
    const e = new Error(`查询太频繁，请 ${wait} 秒后再试`);
    e.status = 429;
    throw e;
  }
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 3000) hits.clear();
}

/* ---------- 主逻辑 ---------- */
async function queryPlayer(q, weights, env, ip, origin) {
  if (!/^[\x21-\x7E]+$/.test(q)) {
    return { ok: false, error: '昵称只包含英文、数字和符号，不支持中文或空格' };
  }
  const pKey = `pl:v2:${q.toLowerCase()}|${weights ? JSON.stringify(weights) : 'default'}`;
  const hitPayload = await cacheGet(origin, pKey);
  if (hitPayload) return hitPayload;

  rateInfo(ip);

  const found = await resolveAccount(q, env, origin);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家，请检查拼写（需与游戏内完全一致）` };

  const raw = await fetchRaw(found.id, env, origin);
  if (!raw) return { ok: false, error: '账号不存在或不可见' };

  await ensureMeta(raw.rows.map((s) => s.sid), env);

  const score = scoreAccount(
    { ships: raw.rows, meta: shipMeta },
    { baseline: baselines, sigma: calibration.sigma, calibration, weights: weights || undefined },
  );

  const info = raw.info;
  const pvp = info.statistics.pvp || {};
  const payload = {
    ok: true,
    player: {
      id: info.account_id, name: info.nickname, hidden: !!info.hidden_profile,
      battles: info.statistics.battles, created: info.created_at, lastBattle: info.last_battle_time,
      pvp: {
        battles: pvp.battles || 0, winrate: pvp.battles ? (pvp.wins / pvp.battles) * 100 : 0,
        avgDamage: pvp.battles ? pvp.damage_dealt / pvp.battles : 0,
        avgFrags: pvp.battles ? pvp.frags / pvp.battles : 0,
      },
    },
    score: {
      T: score.T, percentile: score.percentile, ci: score.ci,
      battles: score.battles, shipsCount: score.shipsCount,
      zAcc: score.zAcc, dims: score.dims, classes: score.classes,
      ships: score.ships, weights: weights || null,
    },
    params: {
      sigma: calibration.sigma, sampleSize: calibration.sampleSize,
      generatedAt: calibration.generatedAt, version: calibration.version,
    },
    candidates: found.candidates,
  };

  await cachePut(origin, pKey, payload, TTL_PAYLOAD);
  return payload;
}

/** 单船详情：不额外调 WG（复用 raw 缓存），只是把这条船的数据摊开 */
async function queryShip(q, sid, weights, env, ip, origin) {
  const key = `ship:v3:${q.toLowerCase()}|${sid}|${weights ? JSON.stringify(weights) : 'default'}`;
  const hitShip = await cacheGet(origin, key);
  if (hitShip) return hitShip;

  rateInfo(ip);

  const found = await resolveAccount(q, env, origin);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家` };

  const raw = await fetchRaw(found.id, env, origin);
  if (!raw) return { ok: false, error: '账号不存在或不可见' };

  await ensureMeta([sid], env);

  const row = raw.rows.find((r) => r.sid === sid);
  if (!row) return { ok: false, error: '该玩家没有这艘船的战绩记录' };

  const meta = shipMeta[sid];
  if (!meta) return { ok: false, error: '未找到该舰船的版本数据' };

  const base = findBaseline(baselines, meta);
  if (!base) {
    return {
      ok: false,
      error: `该舰船暂无全服基准数据（${meta.zh || meta.name}），无法计算评分`,
      ship: { sid, name: meta.name, zh: meta.zh, tier: meta.tier },
    };
  }

  const detail = buildShipDetail({
    row, rows: raw.rows, meta, base,
    allMeta: shipMeta, baselines, sigma: calibration.sigma, weights: weights || undefined,
  });

  const payload = {
    ok: true,
    player: { id: raw.info.account_id, name: raw.info.nickname },
    ...detail,
    params: { sigma: calibration.sigma, version: calibration.version },
  };

  await cachePut(origin, key, payload, TTL_PAYLOAD);
  return payload;
}

/** PK：并行拉两人（复用 player 缓存），再交给 pkcompare 做对比 */
async function queryPk(qa, qb, weights, env, ip, origin) {
  const key = `pk:v1:${qa.toLowerCase()}|${qb.toLowerCase()}|${weights ? JSON.stringify(weights) : 'default'}`;
  const hitPk = await cacheGet(origin, key);
  if (hitPk) return hitPk;

  const [pa, pb] = await Promise.all([
    queryPlayer(qa, weights, env, ip, origin),
    queryPlayer(qb, weights, env, ip, origin),
  ]);
  if (!pa.ok) return pa;
  if (!pb.ok) return pb;

  const payload = buildPk(pa, pb);
  if (payload.ok) {
    payload.params = { ...payload.params, sampleSize: calibration.sampleSize, version: calibration.version };
    await cachePut(origin, key, payload, TTL_PAYLOAD);
  }
  return payload;
}

/** 港口估值：优先官方 private.port（需本人授权），其次是平台上留下的船池快照，最后降级战绩船池 */
async function queryValuation(q, env, ip, origin, tok, shareOn) {
  const store = snapshot.makeStore(env.PORT_SNAP);
  const found = await resolveAccount(q, env, origin);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家，请检查拼写（需与游戏内完全一致）` };

  const sameAccount = !!(tok && Number(tok.accountId) === Number(found.id));
  const live = sameAccount && !tok.expired;
  // 本人能实时读港口时，快照不参与结果，也就没必要读
  const snap = live ? null : await snapshot.read(store, found.id);

  // 快照时间进缓存键：快照一旦刷新，旧结果自动失效，不会被缓存挡住
  const key = `val:v3:${q.toLowerCase()}|${live ? 'live' : 'o' + (snap ? snap.at : 0)}`;
  const cached = await cacheGet(origin, key);
  if (cached) return cached;

  rateInfo(ip);

  let shipIds = [];
  let source = 'official-played';
  let snapshotAt = null;
  let note = '';

  const auth = {
    authorized: false, accountId: null, nickname: '', expiresAt: 0,
    reason: '', share: null, snapshotAt: 0,
  };

  if (sameAccount) {
    auth.accountId = tok.accountId;
    auth.nickname = tok.nickname || '';
    auth.expiresAt = tok.expiresAt || 0;
  }
  if (shareOn === true) auth.share = 'on';
  else if (shareOn === false) auth.share = 'off';

  if (live) {
    try {
      shipIds = await getPortShipIds(found.id, tok.token, (p, params) => api(p, params, env));
      if (shipIds.length) {
        source = 'official-port';
        snapshotAt = Math.floor(Date.now() / 1000);
        auth.authorized = true;
        // 本人同意共享时顺手刷新快照；未同意则一个字都不落库
        if (shareOn === true) await snapshot.write(store, found.id, shipIds);
      } else {
        auth.reason = 'empty';
        note = '官方返回的港口列表为空，已退回战绩船池';
      }
    } catch (e) {
      if (isTokenError(e)) {
        auth.reason = 'token';
        note = '授权已失效，请重新授权以读取完整港口；当前仅统计出击过的船';
      } else {
        auth.reason = 'api';
        note = '港口数据暂时读取失败，已退回战绩船池（仅含出击过的船）';
      }
    }
  } else if (sameAccount && tok.expired) {
    auth.reason = 'expired';
    note = '授权已过期，请重新授权以读取完整港口；当前仅统计出击过的船';
  } else if (tok && !sameAccount) {
    auth.reason = 'mismatch';
    note = `当前授权的账号是「${tok.nickname || tok.accountId}」，与查询目标不一致；要查看完整港口请授权该账号`;
  } else {
    auth.reason = 'none';
    note = '未授权读取港口，当前仅统计出击过的船；授权后可计入港内尚未出击的舰船';
  }

  // 实时港口拿不到（没授权 / 过期 / 读取失败）时，退到平台上的船池快照
  if (!shipIds.length && snap) {
    shipIds = snap.ids;
    source = 'official-snapshot';
    snapshotAt = snap.at;
    auth.snapshotAt = snap.at;
    // 借道快照时说清来源；token / api 这类临时失败保留原标记，便于前端引导重授权
    if (!auth.reason || auth.reason === 'none' || auth.reason === 'mismatch') auth.reason = 'snapshot';
    note = '';
  }

  if (!shipIds.length) {
    const raw = await fetchRaw(found.id, env, origin);
    shipIds = raw ? raw.rows.map((r) => r.sid) : [];
  }

  if (!shipIds.length) {
    return { ok: false, error: '该账号在官方数据里没有任何舰船记录（可能需要先在游戏内出击过，或授权读取港口）' };
  }

  const result = computeFleet(shipIds, valuationData.ships);

  // 优先用解析出的真实昵称（纯数字昵称也拿得到），拿不到再去问 account/info
  let playerName = found.name || null;
  if (!playerName) {
    const info = (await api('account/info', { account_id: found.id }, env))[found.id];
    if (info) playerName = info.nickname;
  }

  const payload = {
    ok: true,
    player: { id: found.id, name: playerName },
    source,
    snapshotAt,
    note,
    auth,
    summary: result.summary,
    ships: result.ships,
    missing: result.missing,
    params: {
      rates: result.rates,
      ratesText: result.ratesText,
      valuationVersion: valuationData.meta.generatedAt,
      valuationCount: valuationData.meta.count,
    },
  };

  // 令牌失效 / 读港口失败属于临时状态，不写缓存，避免重新授权后仍命中旧的失败结果
  if (RETRYABLE_REASON.indexOf(auth.reason) < 0) {
    await cachePut(origin, key, payload, TTL_RAW * 2);
  }
  return payload;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = url.origin;
    const secure = url.protocol === 'https:';
    const tok = portAuth.openToken(portAuth.readCookie(request.headers.get('cookie'), portAuth.COOKIE_NAME));

    /* ---------- QQ 机器人回调 ---------- */
    if (url.pathname === '/api/qq/webhook') {
      return handleQQ(request, env, ctx, { origin, queryPlayer, queryValuation, queryPk, queryShip });
    }

    /* ---------- 官方授权：读 private.port ---------- */
    if (url.pathname === '/api/port/login') {
      if (!env.WG_APP_ID) return json({ ok: false, error: '服务端未配置 WG_APP_ID' }, 500);
      const to = url.searchParams.get('to') || '/valuation';
      return new Response(null, {
        status: 302,
        headers: {
          Location: portAuth.loginUrl(env.WG_APP_ID, origin + '/api/port/callback'),
          'Set-Cookie': portAuth.redirectCookie(to, secure),
          'Cache-Control': 'no-store',
        },
      });
    }

    if (url.pathname === '/api/port/callback') {
      const cb = portAuth.parseCallback(url.searchParams);
      const to = portAuth.readCookie(request.headers.get('cookie'), portAuth.COOKIE_TO) || '/valuation';
      const h = new Headers({ 'Cache-Control': 'no-store' });
      if (!cb.ok) {
        h.set('Location', '/valuation?auth=err&code=' + encodeURIComponent(cb.code || ''));
        h.append('Set-Cookie', portAuth.redirectCookie('', secure));
        return new Response(null, { status: 302, headers: h });
      }
      const cookie = portAuth.sealToken(cb.token, cb.accountId, cb.expiresAt, cb.nickname);
      const maxAge = cb.expiresAt ? cb.expiresAt - Math.floor(Date.now() / 1000) : portAuth.MAX_TTL;
      // 授权完直接查一次自己：既给出完整港口，也让服务端有机会刷新船池快照
      let dest = to + (to.indexOf('?') >= 0 ? '&' : '?') + 'auth=ok';
      // 用 account_id 回跳：昵称可能是中文，WG 的 account/list 搜不了中文
      if (cb.accountId && to.indexOf('q=') < 0) dest += '&q=' + cb.accountId;
      h.set('Location', dest);
      h.append('Set-Cookie', portAuth.cookieHeader(cookie, maxAge, secure));
      h.append('Set-Cookie', portAuth.redirectCookie('', secure));
      return new Response(null, { status: 302, headers: h });
    }

    if (url.pathname === '/api/port/share') {
      const on = url.searchParams.get('on') === '1';
      const store = snapshot.makeStore(env.PORT_SNAP);
      if (on && (!tok || tok.expired)) {
        return new Response(null, { status: 302, headers: { Location: '/valuation?auth=need' } });
      }
      if (!on && tok) {
        // 撤回同意 = 真的删掉，不能只改个标记
        await snapshot.remove(store, tok.accountId);
      }
      const maxAge = tok && tok.expiresAt ? tok.expiresAt - Math.floor(Date.now() / 1000) : portAuth.MAX_TTL;
      const dest = tok ? '/valuation?q=' + encodeURIComponent(tok.nickname || tok.accountId) : '/valuation';
      if (on && tok) {
        ctx.waitUntil((async () => {
          try {
            const ids = await getPortShipIds(tok.accountId, tok.token, (p, params) => api(p, params, env));
            if (ids && ids.length) await snapshot.write(store, tok.accountId, ids);
            console.log('[snap] write-on-share', tok.accountId, ids && ids.length);
          } catch (e) { console.log('[snap] share-failed', tok.accountId, e && e.message); }
        })());
      }
      return new Response(null, {
        status: 302,
        headers: {
          Location: dest,
          'Set-Cookie': portAuth.shareCookie(on, maxAge, secure),
          'Cache-Control': 'no-store',
        },
      });
    }

    if (url.pathname === '/api/port/logout') {
      // 退出授权 = 连带撤回共享：快照一起删，不留残余
      if (tok) await snapshot.remove(snapshot.makeStore(env.PORT_SNAP), tok.accountId);
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/valuation',
          'Set-Cookie': portAuth.clearCookie(secure),
        },
      });
    }

    if (url.pathname === '/api/port/push') {
      // 前端已经拿到完整港口（浏览器带着本人的 token），直接把 ship id 交上来落快照，
      // 免得服务端再打一次 WG 的 account/info（那个接口时不时 504 SOURCE_NOT_AVAILABLE）
      if (request.method !== 'POST') return json({ ok: false, error: '只接受 POST' }, 405);
      if (!tok || tok.expired) return json({ ok: false, error: '授权已失效，请重新授权' }, 401);
      let body;
      try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是 JSON' }, 400); }
      const ids = Array.isArray(body && body.ids) ? body.ids.map(Number).filter((x) => Number.isFinite(x) && x > 0) : [];
      if (!ids.length) return json({ ok: false, error: '缺少 ids' }, 400);
      await snapshot.write(snapshot.makeStore(env.PORT_SNAP), tok.accountId, ids);
      console.log('[snap] push', tok.accountId, ids.length);
      return json({ ok: true, count: ids.length });
    }

    if (url.pathname === '/api/port/sync') {
      // 授权用户主动触发一次「读港口 + 落快照」，WG 抖动时可以重复点
      if (!tok || tok.expired) return json({ ok: false, error: '授权已失效，请重新授权' }, 401);
      try {
        const ids = await getPortShipIds(tok.accountId, tok.token, (p, params) => api(p, params, env));
        if (!ids.length) return json({ ok: false, error: '官方返回的港口列表为空' }, 502);
        await snapshot.write(snapshot.makeStore(env.PORT_SNAP), tok.accountId, ids);
        console.log('[snap] sync-ok', tok.accountId, ids.length);
        return json({ ok: true, count: ids.length, accountId: tok.accountId });
      } catch (e) {
        console.log('[snap] sync-failed', tok.accountId, e && e.message);
        return json({ ok: false, error: e.message || '读取失败' }, 502);
      }
    }

    if (url.pathname === '/api/snap') {
      // 内部接口：自建 OneBot 那台机器没有 KV，只能来这里取同一份快照
      const key = (request.headers.get('x-snap-key') || '').trim();
      if (!env.SNAP_KEY || key !== env.SNAP_KEY) return json({ ok: false, error: 'forbidden' }, 403);
      const id = Number(url.searchParams.get('id') || 0);
      if (!id) return json({ ok: false, error: '缺少 id 参数' }, 400);
      const snap = await snapshot.read(snapshot.makeStore(env.PORT_SNAP), id);
      return new Response(JSON.stringify({ ok: !!snap, ids: snap ? snap.ids : [], at: snap ? snap.at : 0 }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/api/port/status') {
      const shareRaw = portAuth.readCookie(request.headers.get('cookie'), portAuth.COOKIE_SHARE);
      let snapAt = 0;
      if (tok && shareRaw === '1') {
        const snap = await snapshot.read(snapshot.makeStore(env.PORT_SNAP), tok.accountId);
        if (snap) snapAt = snap.at;
      }
      return new Response(JSON.stringify({
        ok: true,
        authorized: !!tok && !tok.expired,
        accountId: tok ? tok.accountId : null,
        nickname: tok ? tok.nickname : '',
        expiresAt: tok ? tok.expiresAt : 0,
        expired: !!(tok && tok.expired),
        share: shareRaw === '1' ? 'on' : (shareRaw === '0' ? 'off' : null),
        snapshotAt: snapAt,
      }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/api/valuation') {
      if (!env.WG_APP_ID) return json({ ok: false, error: '服务端未配置 WG_APP_ID' }, 500);
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ ok: false, error: '缺少 q 参数' }, 400);
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      try {
        const shareRaw = portAuth.readCookie(request.headers.get('cookie'), portAuth.COOKIE_SHARE);
        const shareOn = shareRaw === '1' ? true : (shareRaw === '0' ? false : null);
        const payload = await queryValuation(q, env, ip, origin, tok, shareOn);
        return json(payload);
      } catch (e) {
        return json({ ok: false, error: e.message }, e.status || 500);
      }
    }

    if (url.pathname === '/api/meta') {
      return json({
        ok: true, dims: DIMS, weights: WEIGHTS, sigma: calibration.sigma,
        calibration: {
          n: calibration.sampleSize, mode: calibration.mode || 'parametric',
          scaleZ: calibration.scaleZ || null, generatedAt: calibration.generatedAt,
          stats: calibration.stats, version: calibration.version,
          anchors: calibration.anchors || null,
        },
        dist: calibration.dist || null,
      });
    }

    if (url.pathname === '/api/player') {
      if (!env.WG_APP_ID) return json({ ok: false, error: '服务端未配置 WG_APP_ID' }, 500);
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ ok: false, error: '缺少 q 参数' }, 400);
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      try {
        const weights = parseWeights(url.searchParams.get('w'));
        const payload = await queryPlayer(q, weights, env, ip, origin);
        return json(payload);
      } catch (e) {
        return json({ ok: false, error: e.message }, e.status || 500);
      }
    }

    if (url.pathname === '/api/ship') {
      if (!env.WG_APP_ID) return json({ ok: false, error: '服务端未配置 WG_APP_ID' }, 500);
      const q = (url.searchParams.get('q') || '').trim();
      const sid = Number(url.searchParams.get('sid'));
      if (!q) return json({ ok: false, error: '缺少 q 参数' }, 400);
      if (!Number.isFinite(sid) || sid <= 0) return json({ ok: false, error: '缺少或非法的 sid 参数' }, 400);
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      try {
        const weights = parseWeights(url.searchParams.get('w'));
        const payload = await queryShip(q, sid, weights, env, ip, origin);
        return json(payload);
      } catch (e) {
        return json({ ok: false, error: e.message }, e.status || 500);
      }
    }

    if (url.pathname === '/api/pk') {
      if (!env.WG_APP_ID) return json({ ok: false, error: '服务端未配置 WG_APP_ID' }, 500);
      const qa = (url.searchParams.get('a') || '').trim();
      const qb = (url.searchParams.get('b') || '').trim();
      if (!qa || !qb) return json({ ok: false, error: '缺少 a / b 参数' }, 400);
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      try {
        const weights = parseWeights(url.searchParams.get('w'));
        const payload = await queryPk(qa, qb, weights, env, ip, origin);
        return json(payload);
      } catch (e) {
        return json({ ok: false, error: e.message }, e.status || 500);
      }
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
