'use strict';
/**
 * PR 查询站点 · 本地服务
 *   GET /                 前端页面
 *   GET /api/player?q=... 查询（昵称或 account_id）
 *   GET /api/meta         评分体系信息
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { scoreAccount, DIMS, findBaseline } = require('./scorer');
const { buildShipDetail } = require('./shipdetail');
const { buildPk } = require('./pkcompare');
const { computeFleet } = require('./valuation');
const { getPortShipIds, isTokenError } = require('./fleet');
const portAuth = require('./portauth');
const snapshot = require('./snapshot');
const { playerCardSvg, renderPng: renderCardPng } = require('./card');
const { helpCardSvg } = require('./helpcard');
const helpPng = {};
function renderHelp(commands, guide) {
  const key = guide ? 'info' : 'quick';
  // 指令表在进程内固定，多群同时查询时共用同一次渲染。
  return helpPng[key] ??= renderCardPng(helpCardSvg(commands,guide)).catch(error => {
    delete helpPng[key];
    throw error;
  });
}
const { pkCardSvg } = require('./pkcard');
const { valuationCardSvg } = require('./valuationcard');
const { valPkCardSvg } = require('./valpkcard');

/** 卡片渲染：结果按玩家名缓存 5 分钟，避免群里刷屏时反复渲染 */
const cardCache = new Map();

/**
 * 玩家头像：官方 API 不提供头像，只能由站长把图放到 app/public/avatar/<account_id>.<ext>。
 * 这里读磁盘转成 data URI 交给 SVG（librsvg 不能自己拉网络图）。
 */
const AVATAR_DIR = path.join(__dirname, 'public', 'avatar');
const avatarCache = new Map();
function avatarDataUri(id) {
  if (!id) return null;
  const key = String(id);
  const hit = avatarCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.uri;
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const file = path.join(AVATAR_DIR, key + '.' + ext);
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) continue;
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const uri = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
      avatarCache.set(key, { uri, at: Date.now() });
      return uri;
    } catch { /* 没这个文件就试下一种后缀 */ }
  }
  avatarCache.set(key, { uri: null, at: Date.now() });
  return null;
}

/** PK 卡片：按两边玩家名与总分缓存 5 分钟 */
const pkCardCache = new Map();
async function renderPkCardPng(payload) {
  const key = [payload.a && payload.a.name, payload.b && payload.b.name, payload.a && Math.round(payload.a.T), payload.b && Math.round(payload.b.T)].join('|');
  const hit = !payload.metaWarning && pkCardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.png;
  const svg = pkCardSvg(payload, { queriedAt: Date.now() });
  const png = await renderCardPng(svg);
  if (!payload.metaWarning) pkCardCache.set(key, { png, at: Date.now() });
  if (pkCardCache.size > 60) pkCardCache.delete(pkCardCache.keys().next().value);
  return png;
}

/** 港口估值卡：按玩家名 + 总价值缓存 5 分钟 */
const valCardCache = new Map();
async function renderValCardPng(payload) {
  const key = [payload.player && payload.player.name, payload.summary && payload.summary.total].join('|');
  const hit = valCardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.png;
  const svg = valuationCardSvg(payload, { queriedAt: Date.now() });
  const png = await renderCardPng(svg);
  valCardCache.set(key, { png, at: Date.now() });
  if (valCardCache.size > 60) valCardCache.delete(valCardCache.keys().next().value);
  return png;
}

const vpkCardCache = new Map();
async function renderVpkCardPng(va, vb) {
  const key = [va.player && va.player.name, va.summary && va.summary.total, vb.player && vb.player.name, vb.summary && vb.summary.total].join('|');
  const hit = vpkCardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.png;
  const svg = valPkCardSvg(va, vb, { queriedAt: Date.now() });
  const png = await renderCardPng(svg);
  vpkCardCache.set(key, { png, at: Date.now() });
  if (vpkCardCache.size > 60) vpkCardCache.delete(vpkCardCache.keys().next().value);
  return png;
}

async function renderPlayerCardPng(payload, origin) {
  const key = String((payload.player && payload.player.name) || '') + '|' + (payload.score ? Math.round(payload.score.T) : 0);
  const hit = !payload.metaWarning && cardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.png;
  const svg = playerCardSvg(payload, {
    origin,
    dist: calibration.dist || null,
    avatar: avatarDataUri(payload.player && payload.player.id),
    queriedAt: payload.queriedAt || Date.now(),
  });
  const png = await renderCardPng(svg);
  if (!payload.metaWarning) cardCache.set(key, { png, at: Date.now() });
  if (cardCache.size > 60) cardCache.delete(cardCache.keys().next().value);
  return png;
}

const PORT = Number(process.env.PORT || 5173);
// Render 等托管平台要求监听 0.0.0.0；本地仍然可以从 http://127.0.0.1 访问
const HOST = process.env.HOST || '0.0.0.0';
const APP_ID = process.env.WG_APP_ID;
const BASE = 'https://api.worldofwarships.asia/wows';

const DATA = path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');

const baseline = JSON.parse(fs.readFileSync(path.join(DATA, 'baselines.json'), 'utf8'));
const calibration = JSON.parse(fs.readFileSync(path.join(DATA, 'calibration.json'), 'utf8'));
const sigma = calibration.sigma;
const shipMetaPath = path.join(DATA, 'shipmeta.json');
const shipMeta = fs.existsSync(shipMetaPath) ? JSON.parse(fs.readFileSync(shipMetaPath, 'utf8')) : {};
// 随版本发布的资料优先，WG 动态补齐的船只只写入运行目录。
const metaCachePath = path.join(__dirname, '..', 'data', 'shipmeta-cache.json');
let extraMeta = {};
try {
  extraMeta = JSON.parse(fs.readFileSync(metaCachePath, 'utf8'));
  for (const [id, info] of Object.entries(extraMeta)) {
    if (!shipMeta[id]) shipMeta[id] = info;
  }
} catch (e) {
  if (e.code !== 'ENOENT') console.warn('[shipmeta] cache unavailable:', e.message);
  extraMeta = {};
}
const valuationData = JSON.parse(fs.readFileSync(path.join(DATA, 'valuation.json'), 'utf8'));

// 变音转写表（slugify）与基准兜底查找（findBaseline）统一收敛到 app/scorer.js，
// 避免 server / worker / build_calibration 各自一份拷贝、彼此漂移。

const zhNames = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'names_zh_sg.json'), 'utf8')); } catch (e) { return {}; }
})();

const cache = new Map(); // q -> {t, payload}
const rawCache = new Map(); // account_id -> {t, info, rows}
const idCache = new Map(); // 昵称小写 -> {found, t}，省掉重复查询的一次 account/list 往返

/**
 * 港口船池快照：本地没有 KV，用 data/snapshots.json 落盘。
 * 进程内 Map 会在每次部署重启时丢光，用户「明明点了公开却没有快照」正是这么来的。
 * 接口与 snapshot.makeStore 一致（get/put/del 都返回 {v, exp} 包装）。
 */
function makeFileStore(file) {
  let data = null;
  const load = () => {
    if (data) return data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { data = {}; }
    return data;
  };
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
      fs.renameSync(tmp, file);
    } catch (e) { console.error('[snap] save failed', e.message); }
  };
  return {
    async get(k) {
      const d = load();
      const e = d[k];
      if (!e) return null;
      if (e.exp && e.exp < Date.now()) { delete d[k]; save(); return null; }
      return e.v;
    },
    async put(k, v, ttl) {
      const d = load();
      d[k] = { v, exp: ttl ? Date.now() + ttl * 1000 : 0 };
      if (Object.keys(d).length > 5000) data = { [k]: d[k] };
      save();
    },
    async del(k) {
      const d = load();
      delete d[k];
      save();
    },
  };
}

// 放在仓库根的 data/（与 bindings.json 同目录）：rsync 排除了它，部署不会抹掉
const SNAP_FILE = process.env.SNAP_FILE || path.join(__dirname, '..', 'data', 'snapshots.json');

/**
 * 远端快照：网页与授权都跑在 Cloudflare 那套上，KV 里才有「港内船池」；
 * 自建 OneBot 这台没有 KV，只能用 /api/snap 去取。取不到就当没有。
 */
const SNAP_BASE = (process.env.SNAP_BASE || 'https://pr.wows-tool.top').replace(/\/+$/, '');
const SNAP_KEY = process.env.SNAP_KEY || '';
const remoteSnap = new Map(); // accountId -> {t, snap}

async function readRemoteSnapshot(accountId) {
  if (!SNAP_KEY) return null;
  const id = Number(accountId);
  if (!id) return null;
  const hit = remoteSnap.get(id);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.snap;
  try {
    const res = await fetch(SNAP_BASE + '/api/snap?id=' + id, {
      headers: { 'x-snap-key': SNAP_KEY },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) { remoteSnap.set(id, { t: Date.now(), snap: null }); return null; }
    const j = await res.json();
    const snap = j && j.ok && Array.isArray(j.ids) && j.ids.length ? { ids: j.ids, at: Number(j.at) || 0 } : null;
    remoteSnap.set(id, { t: Date.now(), snap });
    if (snap) console.log('[snap] remote', id, snap.ids.length, 'at', snap.at);
    return snap;
  } catch (e) {
    console.log('[snap] remote-failed', id, e && e.message);
    remoteSnap.set(id, { t: Date.now(), snap: null });
    return null;
  }
}
const snapStore = makeFileStore(SNAP_FILE);

/** 这些授权态属于临时失败，估值结果不进缓存，好让重新授权后立刻生效 */
const RETRYABLE_REASON = ['token', 'expired', 'api', 'empty'];

/* 轻量限流：只统计真正调用 WG API 的请求（缓存命中不计） */
const RATE_LIMIT = 60;               // 每 IP 每分钟最多 60 次真实查询
const hits = new Map();
function rateInfo(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (arr.length >= RATE_LIMIT) {
    const wait = Math.ceil((60000 - (now - arr[0])) / 1000);
    hits.set(ip, arr);
    return { blocked: true, wait };
  }
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return { blocked: false, wait: 0 };
}

/** WG 的数字错误码 → 名字（部分接口只回数字） */
const WG_ERR_BY_NUM = {
  407: 'NOT_ENOUGH_SEARCH_LENGTH',
  404: 'ACCOUNT_NOT_FOUND',
  402: 'INVALID_APPLICATION_ID',
  405: 'REQUEST_LIMIT_EXCEEDED',
  406: 'METHOD_NOT_FOUND',
};

/** WG 错误码 → 给玩家看的话术 */
const FRIENDLY_WG_ERR = {
  NOT_ENOUGH_SEARCH_LENGTH: '昵称至少要 3 个字（WG 的搜索接口不接受更短的关键词）',
  ACCOUNT_NOT_FOUND: '官方那边查不到这个昵称，检查拼写（要和游戏内完全一致）',
  INVALID_APPLICATION_ID: '服务端的 WG_APP_ID 配置无效',
  REQUEST_LIMIT_EXCEEDED: '查得太快了，缓一会儿再试',
  METHOD_NOT_FOUND: 'Wargaming 接口暂时不可用，稍后再试',
};

async function api(pathName, params, retries = 2) {
  const qs = new URLSearchParams({ application_id: APP_ID, ...params });
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(`${BASE}/${pathName}/?${qs}`);
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 1200)); continue; }
    const j = await res.json();
    if (j.status !== 'ok') {
      const code = (j.error && j.error.code) || '';
      const msg = (j.error && j.error.message) || '';
      // WG 的错误有两种形状：{code:'NAME',message:...} 与 {code:407,message:'NAME'}，两种都试
      const friendly = FRIENDLY_WG_ERR[code] || FRIENDLY_WG_ERR[msg] || FRIENDLY_WG_ERR[WG_ERR_BY_NUM[code]];
      if (friendly) {
        const e = new Error(friendly);
        e.code = code;
        e.status = 400;
        throw e;
      }
      const err = new Error(`${pathName}: ${msg}`);
      err.code = code;
      throw err;
    }
    return j.data;
  }
  throw new Error('rate limited');
}

const ensureMeta = require('./shipmeta').createMetaLoader({
  meta: shipMeta, names: zhNames, base: BASE,
  save(added) {
    Object.assign(extraMeta, added);
    try {
      fs.mkdirSync(path.dirname(metaCachePath), { recursive: true });
      fs.writeFileSync(metaCachePath + '.tmp', JSON.stringify(extraMeta));
      fs.renameSync(metaCachePath + '.tmp', metaCachePath);
    } catch (e) {
      console.warn('[shipmeta] cache write failed:', e.message);
    }
  }
});

/**
 * 把用户输入解析成 account_id。
 *
 * 顺序：昵称优先，纯数字兜底当 ID。
 *   纯数字输入有个坑 —— 昵称本身可能就是纯数字（如 "1234567890"），
 *   若先按 account_id 解析，就会去查一个「碰巧同号」的账号、或者直接查不到人。
 *   所以纯数字也先做一次「完全同名」昵称匹配，命中了按昵称走，没命中才当 account_id。
 */
async function lookupRaw(q) {
  const numeric = /^\d{5,}$/.test(q);
  // 非 ASCII 昵称（国服常见）WG 的 account/list 会直接报 INVALID_SEARCH，先跳过这步
  if (/^[\x21-\x7E]+$/.test(q)) {
    if (numeric) {
      // 纯数字只认完全同名的昵称：不做 startswith 兜底，避免把 ID 误配成别的玩家
      let exact = null;
      try {
        const list = await api('account/list', { search: q, type: 'exact', limit: 20 });
        exact = list && list.find((x) => x.nickname === q);
      } catch (e) { exact = null; }
      if (exact) return { id: exact.account_id, name: exact.nickname, by: 'nickname' };
    } else {
      // 一次 startswith 就够：完全同名的一定在这一批里，优先取它（省掉一次 exact 往返）
      const list = await api('account/list', { search: q, type: 'startswith', limit: 20 });
      if (list && list.length) {
        const exact = list.find((x) => x.nickname.toLowerCase() === q.toLowerCase());
        const pick = exact || list[0];
        return {
          id: pick.account_id,
          name: pick.nickname,
          candidates: list.length > 1 ? list.map((x) => x.nickname) : undefined,
          by: 'nickname',
        };
      }
    }
  }
  // 纯数字兜底当 account_id（真正的 ID 查询走这里）
  if (numeric) return { id: Number(q), name: null, by: 'id' };
  return null;
}

/** lookupRaw 外面套一层 24 小时的昵称→账号缓存：老玩家重复查询连 account/list 都不用打 */
async function lookup(q) {
  const key = String(q).toLowerCase();
  const hit = idCache.get(key);
  if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.found;
  const found = await lookupRaw(q);
  if (found) {
    idCache.set(key, { found, t: Date.now() });
    if (idCache.size > 2000) idCache.clear();
  }
  return found;
}

const { parseWeights } = require('./weights');

/**
 * 给单个 WG 请求加「软超时 + 吞错」：腾讯云到 api.worldofwarships.asia 的链路时不时
 * 单个接口卡到 10 秒以上甚至直接 fetch failed，不能让一个接口拖垮整张卡片。
 * 超时或失败一律返回 null，由调用方决定降级还是报错。
 */
function capped(promise, ms) {
  let timer;
  const guard = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise, guard])
    .catch(() => null)
    .finally(() => clearTimeout(timer));
}

/** 账号接口没回来时，用单船战绩拼一个够用的 info，卡片先能出总数 */
function synthInfo(id, rows) {
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const pvp = {
    battles: sum('b'), wins: sum('wins'), damage_dealt: sum('dmg'), frags: sum('frags'),
    xp: sum('xp'), survived_battles: sum('surv'),
    capture_points: sum('cap'), damage_scouting: sum('scout'),
  };
  return {
    account_id: id,
    created_at: 0,
    last_battle_time: rows.reduce((a, r) => Math.max(a, r.lastBattle || 0), 0),
    statistics: { battles: pvp.battles, pvp },
    partial: true,
  };
}

/** 原始战绩（与权重无关，缓存 10 分钟），单船详情页复用 */
async function fetchRaw(id) {
  const hit = rawCache.get(id);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit;

  // 这两个接口互不依赖，并发发出去；串行时多花一整轮往返（线上约 2 秒）。
  // 各自独立限时：腾讯云到 WG 的链路时不时把单船战绩拖到 15 秒以上，
  // 但宁可慢一点也绝不能拿「空战绩」算出一个假的 PR。
  const [infoMap, st] = await Promise.all([
    capped(api('account/info', { account_id: id }, 0), 12000),
    capped(api('ships/stats', { account_id: id }, 0), 20000),
  ]);
  // st 为 null 说明接口超时/失败（不是「这号没船」），此时必须报错而不是降级成空数据
  if (st == null) {
    const err = new Error('战绩接口响应超时，请稍后再试');
    err.status = 504;
    throw err;
  }
  const info = (infoMap && infoMap[id]) || null;
  // 总表只请求默认 pvp，近期战绩另用 extra 拉取组队明细。
  const rows = (((st && st[id]) || [])).map((s) => {
    const p = s.pvp || {};
    return {
      sid: s.ship_id, b: p.battles || 0, dmg: p.damage_dealt || 0, frags: p.frags || 0,
      scout: p.damage_scouting || 0, pot: (p.art_agro || 0) + (p.torpedo_agro || 0),
      cap: p.capture_points || 0, surv: p.survived_battles || 0, wins: p.wins || 0,
      xp: p.xp || 0,
      lastBattle: s.last_battle_time || 0,
      pvp: p,
    };
  }).filter((s) => s.b > 0);

  // 账号接口也没回、同时一条船都解析不出来：账号不存在或不可见
  if (!info && rows.length === 0) return null;
  const raw = { t: Date.now(), info: info || synthInfo(id, rows), rows };
  rawCache.set(id, raw);
  if (rawCache.size > 50) rawCache.clear();
  return raw;
}

/** 公会标签（缓存 24 小时，取不到就返回空） */
const clanCache = new Map();
async function clanTag(id) {
  const hit = clanCache.get(id);
  if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.tag;
  let tag = '';
  try {
    // extra=clan 会直接把公会对象（含 tag）带回来，省掉一次 clans/info 往返
    const ac = await api('clans/accountinfo', { account_id: id, extra: 'clan' });
    const info = (ac && ac[id]) || {};
    tag = (info.clan && info.clan.tag) || '';
    if (!tag) {
      const clanId = info.clan_id || (info.clan && info.clan.clan_id);
      if (clanId) {
        const ci = await api('clans/info', { clan_id: clanId });
        const c = ci && ci[clanId];
        if (c && c.tag) tag = c.tag;
      }
    }
  } catch (e) { tag = ''; }
  clanCache.set(id, { tag, t: Date.now() });
  return tag;
}

/**
 * 真正干活的一趟：昵称解析 →（账号资料 ∥ 船只战绩 ∥ 公会标签）→ 评分。
 * 三件事互不依赖，全部并发，把线上的往返次数从 5 次压到 2 次。
 */
async function computePlayer(q, weights) {
  const found = await lookup(q);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家，请检查拼写（需与游戏内完全一致）` };

  const [raw, clan] = await Promise.all([
    fetchRaw(found.id),
    clanTag(found.id).catch(() => ''),
  ]);
  if (!raw) return { ok: false, error: '账号不存在或不可见' };
  const info = raw.info;
  const rows = raw.rows;

  const missing = await ensureMeta(rows.filter(s => s.b > 0).map(s => s.sid), APP_ID);
  const metaWarning = missing ? `舰船资料不全，${missing} 艘未计入评分` : '';

  const score = scoreAccount({ ships: rows, meta: shipMeta }, { baseline, sigma, calibration, weights: weights || undefined });
  if (missing && !score.shipsCount) return { ok: false, error: '舰船资料暂不完整，无法计算评分，请稍后重试' };
  // 有的号把战绩设成隐藏，WG 会直接返回 statistics: null，这里必须兜住（以前会 500）
  const stats = info.statistics || {};
  const pvp = stats.pvp || {};

  return {
    ok: true, metaWarning,
    player: {
      // info 可能是 synthInfo 兜底的（账号接口超时），那时候没有 nickname，用解析出来的名字顶上
      id: info.account_id || found.id, name: info.nickname || found.name || String(q),
      hidden: !!info.hidden_profile,
      battles: stats.battles || 0, created: info.created_at, lastBattle: info.last_battle_time,
      clan,
      pvp: {
        battles: pvp.battles || 0, winrate: pvp.battles ? (pvp.wins / pvp.battles) * 100 : 0,
        avgDamage: pvp.battles ? pvp.damage_dealt / pvp.battles : 0,
        avgFrags: pvp.battles ? pvp.frags / pvp.battles : 0,
        avgXp: pvp.battles ? (pvp.xp || 0) / pvp.battles : 0,
        survivedRate: pvp.battles ? ((pvp.survived_battles || 0) / pvp.battles) * 100 : 0,
      },
    },
    score: {
      T: score.T, percentile: score.percentile, ci: score.ci,
      battles: score.battles, shipsCount: score.shipsCount,
      zAcc: score.zAcc, dims: score.dims, classes: score.classes, tiers: score.tiers,
      ships: score.ships,
      weights: weights || null,
    },
    params: {
      sigma, sampleSize: calibration.sampleSize, generatedAt: calibration.generatedAt,
      calibrationStats: calibration.stats, version: calibration.version,
    },
    candidates: found.candidates,
  };
}

const FRESH_MS = Number(process.env.WOWS_FRESH_MS || 10 * 60 * 1000);   // 10 分钟内直接命中
const STALE_MS = Number(process.env.WOWS_STALE_MS || 6 * 3600 * 1000);  // 10 分钟~6 小时：网页先给旧数据、后台刷新
const inflight = new Map();       // cacheKey -> Promise，同一玩家并发只打一次 WG

async function queryPlayer(q, weights, ip) {
  const cacheKey = 'v2|' + q.toLowerCase() + '|' + (weights ? JSON.stringify(weights) : 'default');
  const hit = cache.get(cacheKey);
  if (hit) {
    const age = Date.now() - hit.t;
    if (age < FRESH_MS) return hit.payload;
    if (age < STALE_MS) {
      // 起一次后台刷新（同一个 key 只跑一份）
      if (!hit.pending) {
        hit.refreshing = true;
        hit.pending = computePlayer(q, weights)
          .then((p) => { if (p && p.ok && !p.metaWarning) cache.set(cacheKey, { t: Date.now(), payload: p }); return p; })
          .catch(() => null)
          .finally(() => { hit.refreshing = false; hit.pending = null; });
      }
      // 机器人（ip 为 null）不能把两小时前的旧数据当最新发出去：宁可等这一趟刷新，
      // 前面已经回过「正在查询，稍等…」了。网页端仍先给旧数据，保证秒开。
      if (ip == null) {
        const fresh = await hit.pending;
        if (fresh && fresh.ok) return fresh;
      }
      return { ...hit.payload, stale: true, ageMs: age };
    }
  }

  // ip 为空表示集群内部调用（QQ 机器人），不做每 IP 限流
  if (ip != null) {
    const rl = rateInfo(ip);
    if (rl.blocked) {
      const err = new Error("查询太频繁，请 " + rl.wait + " 秒后再试");
      err.status = 429;
      throw err;
    }
  }

  let task = inflight.get(cacheKey);
  if (!task) {
    task = computePlayer(q, weights).finally(() => inflight.delete(cacheKey));
    inflight.set(cacheKey, task);
  }
  const payload = await task;
  if (payload && payload.ok && !payload.metaWarning) cache.set(cacheKey, { t: Date.now(), payload });
  return payload;
}

async function queryShip(q, sid, weights, ip) {
  const key = 'ship|v3|' + q.toLowerCase() + '|' + sid + '|' + (weights ? JSON.stringify(weights) : 'default');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.payload;

  const rl = rateInfo(ip);
  if (rl.blocked) {
    const err = new Error('查询太频繁，请 ' + rl.wait + ' 秒后再试');
    err.status = 429;
    throw err;
  }

  const found = await lookup(q);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家` };

  const raw = await fetchRaw(found.id);
  if (!raw) return { ok: false, error: '账号不存在或不可见' };

  await ensureMeta([sid], APP_ID);

  const row = raw.rows.find((r) => r.sid === sid);
  if (!row) return { ok: false, error: '该玩家没有这艘船的战绩记录' };

  const meta = shipMeta[sid];
  if (!meta) return { ok: false, error: '该舰船资料暂不可用，请稍后重试' };

  const base = findBaseline(baseline, meta);
  if (!base) return { ok: false, error: `该舰船暂无全服基准数据（${meta.zh || meta.name}），无法计算评分` };

  const detail = buildShipDetail({
    row, rows: raw.rows, meta, base,
    allMeta: shipMeta, baselines: baseline, sigma, weights: weights || undefined,
  });

  const payload = {
    ok: true,
    player: { id: raw.info.account_id, name: raw.info.nickname },
    ...detail,
    params: { sigma, version: calibration.version },
  };
  cache.set(key, { t: Date.now(), payload });
  return payload;
}

async function queryPk(qa, qb, weights, ip) {
  const key = 'pk|' + qa.toLowerCase() + '|' + qb.toLowerCase() + '|' + (weights ? JSON.stringify(weights) : 'default');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.payload;

  const [pa, pb] = await Promise.all([
    queryPlayer(qa, weights, ip),
    queryPlayer(qb, weights, ip),
  ]);
  if (!pa.ok) return pa;
  if (!pb.ok) return pb;

  const payload = buildPk(pa, pb);
  if (payload.ok) {
    if (pa.metaWarning || pb.metaWarning) payload.metaWarning = '部分舰船资料缺失，对比仅基于已计分舰船';
    payload.params = {
      ...payload.params,
      sampleSize: calibration.sampleSize,
      version: calibration.version,
    };
    if (!payload.metaWarning) cache.set(key, { t: Date.now(), payload });
  }
  return payload;
}

/**
 * 港口估值：三种口径，按可信度从高到低回退
 *   1. official-port     本人授权有效 → 实时读 private.port（含港内 0 场次新船）
 *   2. official-snapshot 有人授权过并把快照留在平台上 → 用那批船 ID
 *   3. official-played   ships/stats 里 battles > 0 的船（不含未出击、含已卖出）
 *
 * @param {string} q 昵称或 account_id
 * @param {string} ip 限流用
 * @param {object|null} tok openToken() 解出的授权态
 * @param {boolean} shareOn 本人是否同意把船池快照留给 PK 使用
 */
async function queryValuation(q, ip, tok, shareOn) {
  const found = await lookup(q);
  if (!found) return { ok: false, error: `找不到昵称「${q}」的玩家，请检查拼写（需与游戏内完全一致）` };

  const sameAccount = !!(tok && Number(tok.accountId) === Number(found.id));
  const live = sameAccount && !tok.expired;
  // 本人能实时读港口时，快照不参与结果，也就没必要读
  let snap = live ? null : await snapshot.read(snapStore, found.id);
  if (!live && !snap) snap = await readRemoteSnapshot(found.id);

  // 快照时间进缓存键：快照一旦刷新，旧结果自动失效，不会被 10 分钟的缓存挡住
  const key = 'val3|' + q.toLowerCase() + '|' + (live ? 'live' : 'o' + (snap ? snap.at : 0));
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.payload;

  const rl = rateInfo(ip);
  if (rl.blocked) {
    const err = new Error('查询太频繁，请 ' + rl.wait + ' 秒后再试');
    err.status = 429;
    throw err;
  }

  let shipIds = [];
  let source = 'official-played';
  let snapshotAt = null;
  let note = '';

  const auth = {
    authorized: false,
    accountId: null,
    nickname: '',
    expiresAt: 0,
    reason: '',
    share: null,
    snapshotAt: 0,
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
      shipIds = await getPortShipIds(found.id, tok.token, (p, params) => api(p, params));
      if (shipIds.length) {
        source = 'official-port';
        snapshotAt = Math.floor(Date.now() / 1000);
        auth.authorized = true;
        // 本人同意共享时顺手刷新快照；未同意则一个字都不落库
        if (shareOn === true) {
          await snapshot.write(snapStore, found.id, shipIds);
          console.log('[snap] write', found.id, shipIds.length, 'at', snapshotAt);
        } else {
          console.log('[snap] skip-write (share not agreed)', found.id);
        }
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
    console.log('[snap] read', found.id, snap.ids.length, 'at', snap.at);
    shipIds = snap.ids;
    source = 'official-snapshot';
    snapshotAt = snap.at;
    auth.snapshotAt = snap.at;
    // 借道快照时说清来源；token / api 这类临时失败保留原标记，便于前端引导重授权
    if (!auth.reason || auth.reason === 'none' || auth.reason === 'mismatch') auth.reason = 'snapshot';
    note = '';
  }

  if (!shipIds.length) {
    const raw = await fetchRaw(found.id);
    shipIds = raw ? raw.rows.map((r) => r.sid) : [];
  }

  if (!shipIds.length) return { ok: false, error: '该账号在官方数据里没有任何舰船记录（可能需要先在游戏内出击过，或授权读取港口）' };

  const result = computeFleet(shipIds, valuationData.ships);

  let playerName = found.name;
  if (!playerName) {
    const info = (await api('account/info', { account_id: found.id }))[found.id];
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
  // 令牌失效 / 读港口失败属于「本次可用性」问题，不写缓存：
  // 否则用户重新授权后同一个 key 仍会命中旧的失败结果，10 分钟内看不到变化
  if (RETRYABLE_REASON.indexOf(auth.reason) < 0) {
    cache.set(key, { t: Date.now(), payload });
  }
  return payload;
}

/* ---------- QQ 机器人 webhook：与 Cloudflare Worker 共用 worker/qq/handler.js ---------- */
let qqHandlerPromise = null;
let oneBotPromise = null;
let recentService;
function loadRecent() {
  return recentService ??= import('./recent.mjs').then(m => m.createRecent(api, shipMeta));
}
function loadQQHandler() {
  if (!qqHandlerPromise) {
    const { pathToFileURL } = require('url');
    const file = pathToFileURL(path.join(__dirname, '..', 'worker', 'qq', 'handler.js')).href;
    qqHandlerPromise = import(file);
  }
  return qqHandlerPromise;
}

function loadOneBot() {
  if (!oneBotPromise) {
    const { pathToFileURL } = require('url');
    const file = pathToFileURL(path.join(__dirname, 'onebot.mjs')).href;
    oneBotPromise = import(file);
  }
  return oneBotPromise;
}

// OneBot v11 的 HTTP POST 鉴权：Bearer / X-Signature(sha1=HMAC-SHA1) / ?access_token=
// 不同实现端各选一种，这里全都认，任一命中即放行。
function verifyOneBotAuth(req, raw, token, url) {
  const crypto = require('crypto');
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (bearer && bearer === token) return { ok: true, how: 'bearer' };

  const sig = String(req.headers['x-signature'] || '').trim();
  if (sig) {
    const want = crypto.createHmac('sha1', token).update(raw).digest('hex');
    if (sig === 'sha1=' + want || sig === 'sha256=' + crypto.createHmac('sha256', token).update(raw).digest('hex')) {
      return { ok: true, how: 'hmac' };
    }
  }

  const q = url && url.searchParams ? url.searchParams.get('access_token') : '';
  if (q && q === token) return { ok: true, how: 'query' };

  return {
    ok: false,
    seen: {
      auth: bearer ? bearer.slice(0, 6) + '…' : '(none)',
      sig: sig ? sig.slice(0, 12) + '…' : '(none)',
      query: q ? q.slice(0, 6) + '…' : '(none)',
      ua: String(req.headers['user-agent'] || '').slice(0, 40),
    },
  };
}

function readRawBody(req, limit = 1 << 20) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  // 与 Cloudflare Assets 的 html_handling 对齐：/pk → /pk.html
  if (!path.extname(p)) p += '.html';
  const file = path.join(PUBLIC, p);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found'); return; }
    const ext = path.extname(file);
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const proto = (req.headers['x-forwarded-proto'] || 'http').toString().split(',')[0].trim();
  const secure = proto === 'https';
  const origin = proto + '://' + req.headers.host;
  try {
    // 走官方 Wargaming.net ID 登录，拿 access_token 读 private.port
    if (url.pathname === '/api/port/login') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const to = url.searchParams.get('to') || '/valuation';
      res.writeHead(302, {
        Location: portAuth.loginUrl(APP_ID, origin + '/api/port/callback'),
        'Set-Cookie': portAuth.redirectCookie(to, secure),
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname === '/api/port/callback') {
      const cb = portAuth.parseCallback(url.searchParams);
      const to = portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_TO) || '/valuation';
      if (!cb.ok) {
        res.writeHead(302, {
          Location: '/valuation?auth=err&code=' + encodeURIComponent(cb.code || ''),
          'Set-Cookie': portAuth.redirectCookie('', secure),
        });
        res.end();
        return;
      }
      const cookie = portAuth.sealToken(cb.token, cb.accountId, cb.expiresAt, cb.nickname);
      const maxAge = cb.expiresAt ? cb.expiresAt - Math.floor(Date.now() / 1000) : portAuth.MAX_TTL;
      // 授权完直接查一次自己：既给出完整港口，也让服务端有机会刷新船池快照
      let dest = to + (to.indexOf('?') >= 0 ? '&' : '?') + 'auth=ok';
      // 用 account_id 回跳：昵称可能是中文，WG 的 account/list 搜不了中文
      if (cb.accountId && to.indexOf('q=') < 0) dest += '&q=' + cb.accountId;
      // 授权即默认同意平台保存港口快照：机器人没有浏览器会话，只能靠快照拿到港内船池；
      // 已经显式选过「不公开」的尊重原选择
      const curShare = portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_SHARE);
      // 不依赖前端：授权一结束就自己读一次港口并落快照（分享默认开启）
      if (curShare !== '0' && cb.accountId) {
        const sid = Number(cb.accountId);
        const stk = cb.token;
        setImmediate(async () => {
          try {
            const ids = await getPortShipIds(sid, stk, (pp, params) => api(pp, params));
            if (ids && ids.length) {
              await snapshot.write(snapStore, sid, ids);
              console.log('[snap] write-on-auth', sid, ids.length);
            } else {
              console.log('[snap] auth-empty', sid);
            }
          } catch (e) {
            console.log('[snap] auth-read-failed', sid, e && e.message);
          }
        });
      }
      const cookies = [portAuth.cookieHeader(cookie, maxAge, secure), portAuth.redirectCookie('', secure)];
      if (curShare !== '0') cookies.push(portAuth.shareCookie(true, maxAge, secure));
      res.writeHead(302, {
        Location: dest,
        'Set-Cookie': cookies,
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname === '/api/port/share') {
      const tok = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
      const on = url.searchParams.get('on') === '1';
      if (on && (!tok || tok.expired)) {
        res.writeHead(302, { Location: '/valuation?auth=need' }).end();
        return;
      }
      if (!on && tok) {
        // 撤回同意 = 真的删掉，不能只改个标记
        await snapshot.remove(snapStore, tok.accountId);
      }
      const maxAge = tok && tok.expiresAt ? tok.expiresAt - Math.floor(Date.now() / 1000) : portAuth.MAX_TTL;
      const dest = tok ? '/valuation?q=' + encodeURIComponent(tok.nickname || tok.accountId) : '/valuation';
      if (on && tok) {
        const sid = Number(tok.accountId);
        const stk = tok.token;
        setImmediate(async () => {
          try {
            const ids = await getPortShipIds(sid, stk, (pp, params) => api(pp, params));
            if (ids && ids.length) {
              await snapshot.write(snapStore, sid, ids);
              console.log('[snap] write-on-share', sid, ids.length);
            } else {
              console.log('[snap] share-empty', sid);
            }
          } catch (e) {
            console.log('[snap] share-read-failed', sid, e && e.message);
          }
        });
      }
      res.writeHead(302, {
        Location: dest,
        'Set-Cookie': portAuth.shareCookie(on, maxAge, secure),
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname === '/api/port/logout') {
      // 退出授权 = 连带撤回共享：快照一起删，不留残余
      const tok = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
      if (tok) await snapshot.remove(snapStore, tok.accountId);
      res.writeHead(302, {
        Location: '/valuation',
        'Set-Cookie': [portAuth.clearCookie(secure), portAuth.shareCookie(false, 0, secure)],
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname === '/api/port/push') {
      const tk = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
      if (!tk || tk.expired) { res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '授权已失效，请重新授权' })); return; }
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch (e) { body = null; }
      const ids = Array.isArray(body && body.ids) ? body.ids.map(Number).filter((x) => Number.isFinite(x) && x > 0) : [];
      if (!ids.length) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 ids' })); return; }
      await snapshot.write(snapStore, tk.accountId, ids);
      console.log('[snap] push', tk.accountId, ids.length);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, count: ids.length }));
      return;
    }

    if (url.pathname === '/api/port/sync') {
      const tk = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
      if (!tk || tk.expired) { res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '授权已失效，请重新授权' })); return; }
      try {
        const ids = await getPortShipIds(tk.accountId, tk.token, (p, params) => api(p, params));
        if (!ids.length) throw new Error('官方返回的港口列表为空');
        await snapshot.write(snapStore, tk.accountId, ids);
        console.log('[snap] sync-ok', tk.accountId, ids.length);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, count: ids.length, accountId: tk.accountId }));
      } catch (e) {
        console.log('[snap] sync-failed', tk.accountId, e && e.message);
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message || '读取失败' }));
      }
      return;
    }

    if (url.pathname === '/api/port/status') {
      const tok = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
      const shareRaw = portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_SHARE);
      let snapAt = 0;
      if (tok && shareRaw === '1') {
        const snap = await snapshot.read(snapStore, tok.accountId);
        if (snap) snapAt = snap.at;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        ok: true,
        authorized: !!tok && !tok.expired,
        accountId: tok ? tok.accountId : null,
        nickname: tok ? tok.nickname : '',
        expiresAt: tok ? tok.expiresAt : 0,
        expired: !!(tok && tok.expired),
        share: shareRaw === '1' ? 'on' : (shareRaw === '0' ? 'off' : null),
        snapshotAt: snapAt,
      }));
      return;
    }
    if (url.pathname === '/api/onebot/event') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
      const token = process.env.ONEBOT_TOKEN || '';
      const raw = await readRawBody(req);
      // 鉴权：兼容 OneBot v11 的三种做法（Bearer / HMAC 签名 / 查询参数 access_token）
      if (token) {
        const verdict = verifyOneBotAuth(req, raw, token, url);
        if (!verdict.ok) {
          console.log('[onebot] reject:', JSON.stringify(verdict.seen));
          res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"ok":false,"error":"unauthorized"}');
          return;
        }
        if (verdict.how !== 'bearer') console.log('[onebot] auth via', verdict.how);
      }
      let event;
      try { event = JSON.parse(raw); } catch { res.writeHead(400).end('{"ok":false,"error":"bad json"}'); return; }
      // OneBot 实现端只要求 200/204，不必等算完
      res.writeHead(204).end();
      const { handleOneBot } = await loadOneBot();
      const envShim = {
        WG_APP_ID: APP_ID,
        ONEBOT_API_BASE: process.env.ONEBOT_API_BASE,
        ONEBOT_TOKEN: process.env.ONEBOT_TOKEN,
        ONEBOT_SITE_ORIGIN: process.env.ONEBOT_SITE_ORIGIN || process.env.QQ_SITE_ORIGIN || url.origin,
      };
      const deps = {
        queryPlayer: (q, weights) => queryPlayer(q, weights, null),
        queryShip: (q, sid, weights) => queryShip(q, sid, weights, null),
        queryPk: (qa, qb, weights) => queryPk(qa, qb, weights, null),
        queryValuation: (q) => queryValuation(q, null),
        renderHelp,
        recent: async args => (await loadRecent()).query(args),
        renderCard: (payload, origin) => renderPlayerCardPng(payload, origin || url.origin),
        renderPk: (payload) => renderPkCardPng(payload),
        renderVal: (payload) => renderValCardPng(payload),
        renderVpk: (va, vb) => renderVpkCardPng(va, vb),
        // 绑定用：昵称 → { id, name }
        resolve: (q) => lookup(q),
      };
      // 绑定需要知道是谁发的消息（群里的发送者，不是群号）
      const sender = { userId: String(event.user_id || event.sender?.user_id || ''), groupId: String(event.group_id || '') };
      handleOneBot(event, envShim, deps, sender)
        .then((r) => { if (r && r.skipped && r.skipped !== 'not-for-me') console.log('[onebot] skipped:', r.skipped); })
        .catch((e) => console.error('[onebot] handle error:', e && e.message));
      return;
    }
    if (url.pathname === '/api/qq/webhook') {
      const { handleQQ } = await loadQQHandler();
      const raw = await readRawBody(req);
      const headers = {};
      for (const k of ['content-type', 'x-signature-timestamp', 'x-signature-ed25519']) {
        if (req.headers[k]) headers[k] = req.headers[k];
      }
      const webReq = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : raw,
      });
      const envShim = {
        WG_APP_ID: APP_ID,
        QQ_APP_ID: process.env.QQ_APP_ID,
        QQ_CLIENT_SECRET: process.env.QQ_CLIENT_SECRET,
        QQ_SKIP_SIGN: process.env.QQ_SKIP_SIGN,
        QQ_SITE_ORIGIN: process.env.QQ_SITE_ORIGIN || url.origin,
      };
      const deps = {
        queryPlayer: (q, weights) => queryPlayer(q, weights, null),
        queryShip: (q, sid, weights) => queryShip(q, sid, weights, null),
        queryPk: (qa, qb, weights) => queryPk(qa, qb, weights, null),
        queryValuation: (q, env, ip, origin, tok, shareOn) => queryValuation(q, null, tok, shareOn),
      };
      // handler 需要 waitUntil 才能在 5 秒内先 ACK、再后台算分
      const ctxShim = { waitUntil: (p) => { Promise.resolve(p).catch(() => {}); } };
      const out = await handleQQ(webReq, envShim, ctxShim, deps);
      const outHeaders = {};
      out.headers.forEach((v, k) => { outHeaders[k] = v; });
      res.writeHead(out.status, outHeaders).end(await out.text());
      return;
    }
    if (url.pathname === '/card/player' || url.pathname === '/card/player.png') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 q 参数' })); return; }
      const payload = await queryPlayer(q, parseWeights(null), ip);
      if (!payload || !payload.ok) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: (payload && payload.error) || '查询失败' }));
        return;
      }
      try {
        const png = await renderPlayerCardPng(payload, url.origin);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(png);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '卡片渲染失败：' + ((e && e.message) || e) }));
      }
      return;
    }
    if (url.pathname === '/card/pk' || url.pathname === '/card/pk.png') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const qa = (url.searchParams.get('a') || '').trim();
      const qb = (url.searchParams.get('b') || '').trim();
      if (!qa || !qb) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 a / b 参数' })); return; }
      const payload = await queryPk(qa, qb, parseWeights(null), null);
      if (!payload || !payload.ok) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: (payload && payload.error) || '查询失败' }));
        return;
      }
      try {
        const png = await renderPkCardPng(payload);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(png);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '卡片渲染失败：' + ((e && e.message) || e) }));
      }
      return;
    }
    if (url.pathname === '/card/vpk' || url.pathname === '/card/vpk.png') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const qa = (url.searchParams.get('a') || '').trim();
      const qb = (url.searchParams.get('b') || '').trim();
      if (!qa || !qb) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 a / b 参数' })); return; }
      const va = await queryValuation(qa);
      if (!va || !va.ok) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'A 查询失败：' + ((va && va.error) || '未知错误') }));
        return;
      }
      const vb = await queryValuation(qb);
      if (!vb || !vb.ok) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'B 查询失败：' + ((vb && vb.error) || '未知错误') }));
        return;
      }
      if (String(va.player && va.player.id) === String(vb.player && vb.player.id)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '两边的玩家是同一个人，换一个再来' }));
        return;
      }
      try {
        const png = await renderVpkCardPng(va, vb);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(png);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '卡片渲染失败：' + ((e && e.message) || e) }));
      }
      return;
    }

    if (url.pathname === '/card/val' || url.pathname === '/card/val.png') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 q 参数' })); return; }
      const payload = await queryValuation(q);
      if (!payload || !payload.ok) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: (payload && payload.error) || '查询失败' }));
        return;
      }
      try {
        const png = await renderValCardPng(payload);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(png);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '卡片渲染失败：' + ((e && e.message) || e) }));
      }
      return;
    }
    if (url.pathname === '/api/player') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) { res.writeHead(400).end(JSON.stringify({ ok: false, error: '缺少 q 参数' })); return; }
      const weights = parseWeights(url.searchParams.get('w'));
      const payload = await queryPlayer(q, weights, ip);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
      return;
    }
    if (url.pathname === '/api/ship') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const q = (url.searchParams.get('q') || '').trim();
      const sid = Number(url.searchParams.get('sid'));
      if (!q) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 q 参数' })); return; }
      if (!Number.isFinite(sid) || sid <= 0) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少或非法的 sid 参数' })); return; }
      const weights = parseWeights(url.searchParams.get('w'));
      const payload = await queryShip(q, sid, weights, ip);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
      return;
    }
    if (url.pathname === '/api/pk') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const qa = (url.searchParams.get('a') || '').trim();
      const qb = (url.searchParams.get('b') || '').trim();
      if (!qa || !qb) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 a / b 参数' })); return; }
      try {
        const weights = parseWeights(url.searchParams.get('w'));
        const payload = await queryPk(qa, qb, weights, ip);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      } catch (e) {
        res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }
    if (url.pathname === '/api/valuation') {
      if (!APP_ID) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '服务端未配置 WG_APP_ID' })); return; }
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: '缺少 q 参数' })); return; }
      try {
        const tok = portAuth.openToken(portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_NAME));
        const shareRaw = portAuth.readCookie(req.headers.cookie, portAuth.COOKIE_SHARE);
        const shareOn = shareRaw === '1' ? true : (shareRaw === '0' ? false : null);
        const payload = await queryValuation(q, ip, tok, shareOn);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      } catch (e) {
        res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }
    if (url.pathname === '/api/meta') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        dims: DIMS,
        weights: require('./scorer').WEIGHTS,
        sigma,
        calibration: { n: calibration.sampleSize, mode: calibration.mode || 'empirical', scaleZ: calibration.scaleZ || null, generatedAt: calibration.generatedAt, stats: calibration.stats, version: calibration.version, anchors: calibration.anchors || null },
        dist: calibration.dist || null,
      }));
      return;
    }
    serveStatic(req, res);
  } catch (e) {
    const code = e.status || 500;
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message }));
  }
});

module.exports = server;
if (require.main === module) server.listen(PORT, HOST, () => {
  if (APP_ID) {
    const collect = () => loadRecent().then(async r => {
      const tasks = [r.tick()];
      if (process.env.WWS_DAILY_GROUPS) {
        tasks.push(import('./daily.mjs').then(m => m.runDaily(r.dailySnapshot,shipMeta,{refs:{baseline,sigma,calibration}})));
      }
      const results = await Promise.allSettled(tasks);
      results.forEach((v,i) => {
        if (v.status==='rejected') console.warn(i ? '[daily] collection failed' : '[recent] collection failed');
      });
    }).catch(() => console.warn('[recent] collection failed'));
    collect();
    setInterval(collect, 15 * 60 * 1000).unref();
    // 独立对齐北京时间 04:00，保留上面的漏采重试。
    import('./recent.mjs').then(({ untilReset }) => {
      function schedule() {
        setTimeout(() => { collect(); schedule(); }, untilReset(Date.now())).unref();
      }
      schedule();
    });
  }
  console.log(`PR site running at http://${HOST}:${PORT}`);
  console.log(`calibration sample: ${calibration.sampleSize} accounts`);
});
