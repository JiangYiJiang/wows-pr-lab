/**
 * QQ 机器人 Webhook 入口
 *  - op=13：回调地址校验，返回 Ed25519 签名
 *  - op=0 ：事件回调，验签后异步处理（5 秒内必须先 ACK）
 *
 * 部署时在 QQ 开放平台把回调地址填成 https://<你的域>/api/qq/webhook
 * 需要三个 secret： QQ_APP_ID / QQ_CLIENT_SECRET /（可选）QQ_SKIP_SIGN=1 用于本地联调
 */
import { verifyEvent, signValidation } from './sign.js';
import { sendGroup, sendC2C, MSG_TEXT } from './api.js';
import { valuationPkText, helpText, playerText, valuationText, pkText, errorText, helpHint } from './format.js';

const JSON_HEAD = { 'content-type': 'application/json; charset=utf-8' };
const MAX_LEN = 800;
const DEFAULT_ORIGIN = 'https://pr.wows-tool.top';

const ALIAS = {
  pr: 'player',
  查询: 'player',
  评级: 'player',
  rating: 'player',
  ps: 'player',
  估值: 'valuation',
  估价: 'valuation',
  资产: 'valuation',
  zd: 'valuation',
  valuation: 'valuation',
  value: 'valuation',
  估值pk: 'vpk',
  估值PK: 'vpk',
  vpk: 'vpk',
  pk: 'pk',
  vs: 'pk',
  对比: 'pk',
  compare: 'pk',
  bind: 'bind',
  绑定: 'bind',
  me: 'me',
  解绑: 'unbind',
  unbind: 'unbind',
  帮助: 'help',
  help: 'help',
  指令: 'help',
  菜单: 'help',
  '?': 'help',
  '？': 'help',
};

function ack() {
  return new Response('{"op":12}', { status: 200, headers: JSON_HEAD });
}

/** Cloudflare Worker 入口调用；deps 注入上层的查询函数，避免自己 fetch 自己 */
export async function handleQQ(request, env, ctx, deps) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });

  if (!env.QQ_CLIENT_SECRET) {
    // 没配密钥时明确报错，别让平台看到一个神秘的 500
    return new Response(JSON.stringify({ ok: false, error: 'QQ 机器人未配置 QQ_CLIENT_SECRET' }), {
      status: 503,
      headers: JSON_HEAD,
    });
  }

  const raw = await request.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response('bad json', { status: 400 });
  }

  /* ---------- 回调地址校验 ---------- */
  if (payload && payload.op === 13) {
    const d = payload.d || {};
    if (!d.plain_token || !d.event_ts) return new Response('bad payload', { status: 400 });
    const signature = await signValidation(env.QQ_CLIENT_SECRET, d.event_ts, d.plain_token);
    return new Response(JSON.stringify({ plain_token: d.plain_token, signature }), { status: 200, headers: JSON_HEAD });
  }

  /* ---------- 普通事件验签 ---------- */
  if (env.QQ_SKIP_SIGN !== '1') {
    const ok = await verifyEvent(
      env.QQ_CLIENT_SECRET,
      request.headers.get('x-signature-timestamp'),
      raw,
      request.headers.get('x-signature-ed25519'),
    );
    if (!ok) return new Response('invalid signature', { status: 401 });
  }

  const type = payload && payload.t;
  const d = (payload && payload.d) || {};
  if (type === 'GROUP_AT_MESSAGE_CREATE' || type === 'C2C_MESSAGE_CREATE') {
    const job = handleMessage(type, d, env, deps).catch((e) => console.error('[qq] handle failed:', e && e.message));
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
    else await job;
  }

  return ack();
}

async function handleMessage(type, d, env, deps) {
  const isGroup = type === 'GROUP_AT_MESSAGE_CREATE';
  const target = isGroup ? d.group_openid : (d.author && (d.author.user_openid || d.author.id));
  const msgId = d.id;
  if (!target || !msgId) return;

  const origin = String(env.QQ_SITE_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const rawText = String(d.content || '').replace(/[\u3000\u00a0]/g, ' ').trim();
  // 限流按「群」而不是按机器人整体算，避免一个群刷屏拖垮所有群
  const ip = 'qq:' + (isGroup ? target : target);

  let text;
  try {
    text = await run(rawText, env, deps, ip, origin);
  } catch (e) {
    text = errorText({ error: (e && e.message) || '内部错误' });
  }

  return deliver(isGroup, target, msgId, text, env);
}

async function deliver(isGroup, target, msgId, text, env) {
  const fn = isGroup ? sendGroup : sendC2C;
  const pack = (content, seq) => ({ msg_type: MSG_TEXT, content: clip(content), msg_id: msgId, msg_seq: seq });

  let r = await fn(target, pack(text, 1), env);
  // 40054010：平台不允许消息里带 URL，去掉链接重发一次
  if (!r.ok && (r.code === 40054010 || r.code === 304061 || r.code === 40034006)) {
    const stripped = stripLinks(text);
    if (stripped !== text) r = await fn(target, pack(stripped, 2), env);
  }
  if (!r.ok) {
    console.error('[qq] send failed:', r.status, r.code, JSON.stringify(r.data || {}).slice(0, 300));
  }
  return r;
}

async function run(text, env, deps, ip, origin) {
  const { cmd, rest } = parse(text);

  if (!cmd || cmd === 'help') return helpText(origin);

  if (cmd === 'player') {
    if (!rest) return '用法：/pr 昵称（@我 直接喊昵称也可以）';
    return playerText(await deps.queryPlayer(rest, null, env, ip, origin), origin);
  }

  if (cmd === 'valuation') {
    if (!rest) return '用法：wws 估值 昵称';
    return valuationText(await deps.queryValuation(rest, env, ip, origin, null, null), origin);
  }

  if (cmd === 'vpk') {
    const pair = splitPair(rest);
    if (pair.length < 2) return '用法：wws vpk 玩家A 玩家B';
    const [a, b] = await Promise.all(pair.slice(0, 2).map(q =>
      deps.queryValuation(q, env, ip, origin, null, null)));
    return valuationPkText(a, b, origin);
  }

  if (cmd === 'pk') {
    const parts = splitPair(rest);
    if (parts.length < 2) return '用法：wws pk 玩家A 玩家B';
    return pkText(await deps.queryPk(parts[0], parts[1], null, env, ip, origin), parts[0], parts[1], origin);
  }

  if (cmd === 'bind' || cmd === 'me' || cmd === 'unbind') {
    // 绑定依赖本机文件存储，Cloudflare Worker 上是无状态的，只能走自建的 OneBot 通道
    return '绑定功能只在自建 OneBot 通道（腾讯云那台）可用，官方机器人通道暂不支持。\n那边发：wws bind asia 你的昵称';
  }

  return helpHint(origin);
}

/** "/pr 张三" → { cmd:'player', rest:'张三' }；认不出指令时整条当昵称 */
export function parse(input) {
  let s = String(input || '').replace(/[\u3000\u00a0]/g, ' ').trim();
  s = s.replace(/^[/／、。．.]+/, '').trim();
  if (!s) return { cmd: '', rest: '' };

  const sp = s.search(/\s/);
  const head = (sp < 0 ? s : s.slice(0, sp)).toLowerCase();
  const rest = sp < 0 ? '' : s.slice(sp + 1).trim();

  // 主触发词：wws <昵称>，与 kokomi / yuyuko 的习惯保持一致
  if (head === 'wws' || head === 'wwsbot') {
    if (!rest) return { cmd: 'help', rest: '' };
    const sp2 = rest.search(/\s/);
    const sub = (sp2 < 0 ? rest : rest.slice(0, sp2)).toLowerCase();
    if (ALIAS[sub]) return { cmd: ALIAS[sub], rest: sp2 < 0 ? '' : rest.slice(sp2 + 1).trim() };
    return { cmd: 'player', rest };
  }

  if (ALIAS[head]) return { cmd: ALIAS[head], rest };
  return { cmd: 'player', rest: s };
}

/** 支持 "A B"、"A vs B"、"A VS B"、"A、B" */
export function splitPair(rest) {
  const s = String(rest || '').trim();
  if (!s) return [];
  const byVs = s.split(/\s*(?:vs|VS|Vs|对比|和|与)\s*/).filter(Boolean);
  if (byVs.length >= 2) return byVs.slice(0, 2);
  const bySp = s.split(/[\s,，、]+/).filter(Boolean);
  return bySp.slice(0, 2);
}

function stripLinks(text) {
  return String(text)
    .split('\n')
    .filter((line) => !/^\s*网页[:：]/.test(line))
    .join('\n')
    .trim();
}

function clip(text) {
  const s = String(text || '').trim();
  return s.length <= MAX_LEN ? s : s.slice(0, MAX_LEN - 1) + '…';
}
