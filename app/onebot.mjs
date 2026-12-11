/**
 * OneBot 11（NeroNet / NapCat / go-cqhttp 兼容）适配层
 *
 * 与 worker/qq/handler.js 的区别：
 *   - 官方机器人是「腾讯把事件推给我」，必须验签（Ed25519）
 *   - 实现端是「我主动收事件 + 主动调发送接口」，鉴权靠 Bearer Token
 *
 * 复用：
 *   - worker/qq/format.js  消息排版（纯字符串函数）
 *   - app/server.js 的 queryPlayer / queryPk / queryValuation
 *
 * 不做的事：全量监听群消息（会刷屏）。只响应两种：
 *   1) 消息里 @ 了机器人自己
 *   2) 消息以已知指令开头（/pr、查询、估值、pk ...）
 */

import { helpText, playerText, valuationText, pkText, errorText, helpHint } from '../worker/qq/format.js';
import { parse, splitPair } from '../worker/qq/handler.js';
import { REGION_KEYS, regionName, getBinding, setBinding, delBinding } from './bind.mjs';

const MAX_LEN = 1200;
const DEFAULT_API = 'http://127.0.0.1:3000';

const COMMANDS = new Set([
  'wws', 'wwsbot',
  'pr', '查询', '评级', 'rating', 'ps',
  '估值', '估价', '资产', 'zd', 'valuation',
  'pk', 'vs', '对比', 'compare',
  '帮助', 'help', '指令', '菜单', '?', '？',
]);

const seen = new Set(); // message_id 去重

/* ---- 查询队列 ----
 * 同一个群/会话严格按到达顺序串行处理；不同会话最多同时跑 GLOBAL_MAX 个，
 * 免得一次涌进来把 WG 接口打到限流。
 */
const QUEUE_MAX = 8;
const GLOBAL_MAX = 2;
/** 超过这个时间还没出结果就先回一句「正在查询」，避免长时间静默 */
const ACK = Symbol('ack');
const queues = new Map(); // key -> { items: [], busy: boolean }
let running = 0;

function enqueue(key, job) {
  let q = queues.get(key);
  if (!q) { q = { items: [], busy: false }; queues.set(key, q); }
  if (q.items.length >= QUEUE_MAX) return { ok: false, count: q.items.length };
  q.items.push(job);
  // 前面还有几个：正在跑的那个 + 已排队的
  return { ok: true, pos: q.items.length - 1 + (q.busy ? 1 : 0) };
}

async function drain(key) {
  const q = queues.get(key);
  if (!q || q.busy) return;
  q.busy = true;
  try {
    while (q.items.length) {
      while (running >= GLOBAL_MAX) await new Promise((r) => setTimeout(r, 100));
      const job = q.items.shift();
      running++;
      try { await job(); }
      catch (e) { console.error('[onebot] job failed:', (e && e.message) || e); }
      finally { running--; }
    }
  } finally {
    q.busy = false;
    if (!q.items.length) queues.delete(key);
  }
}

/** 收到事件后调用；不返回消息，直接调实现端的发送接口 */
export async function handleOneBot(event, env, deps, sender = {}) {
  if (!event || event.post_type !== 'message') return { skipped: 'not-message' };
  if (event.message_type !== 'group' && event.message_type !== 'private') return { skipped: 'unsupported-type' };

  const selfId = String(event.self_id || '');
  const msgId = event.message_id;
  if (msgId != null) {
    const key = String(msgId);
    if (seen.has(key)) return { skipped: 'duplicate' };
    seen.add(key);
    if (seen.size > 2000) seen.clear();
  }

  const raw = String(event.raw_message || '');
  const text = stripCq(raw).replace(/[\u3000\u00a0]/g, ' ').trim();
  const mentioned = selfId && new RegExp(`\\[CQ:at,qq=${selfId}\\]`).test(raw);
  // 去掉前导的 / 、！ 等符号再判断指令，否则 "/pr 张三" 会被当成闲聊忽略
  const head = text.replace(/^[/／、。．.！!]+/, '').split(/\s/)[0].toLowerCase();

  if (!text) return { skipped: 'empty' };
  if (!mentioned && !COMMANDS.has(head)) return { skipped: 'not-for-me' };

  const isGroup = event.message_type === 'group';
  const target = isGroup ? event.group_id : event.user_id;
  if (target == null) return { skipped: 'no-target' };

  // 绑定要的是「发消息的人」，不是群号；sender 没传就从事件里取
  const userId = String(sender.userId || event.user_id || (event.sender && event.sender.user_id) || '');

  const ck = String(target);
  const origin = String(env.ONEBOT_SITE_ORIGIN || env.QQ_SITE_ORIGIN || '').replace(/\/+$/, '');

  let allowAck = true;
  // 绑定时换个说法，别让人以为是在查战绩
  const ackText = peekCmd(text) === 'bind' ? '正在绑定，稍等…' : '正在查询，稍等…';
  const job = async () => {
    let out;
    const work = (async () => {
      try { return await run(text, env, deps, origin, { userId }); }
      catch (e) { return { text: errorText({ error: (e && e.message) || '内部错误' }) }; }
    })();
    if (!allowAck) {
      // 排在后面的已经回过「排在第 N 位」了，不用再叠一句「正在查询」
      out = await work;
    } else {
      // WG 的 ships/stats 对大号要 7–11 秒（实测直连与经 Cloudflare 中转都一样，是 WG 侧算得慢），
      // 1.5 秒还没出结果就先回一句，别让玩家对着屏幕干等
      let timer;
      const ack = new Promise((resolve) => { timer = setTimeout(() => resolve(ACK), 1500); });
      const first = await Promise.race([work, ack]);
      clearTimeout(timer);
      if (first === ACK) {
        await send(isGroup, target, { text: ackText }, env).catch(() => {});
        out = await work;
      } else {
        out = first;
      }
    }
    await send(isGroup, target, out, env);
  };

  const slot = enqueue(ck, job);
  if (!slot.ok) {
    await send(isGroup, target, { text: `排队的查询太多了（已经 ${slot.count} 个），等这一波跑完再发吧` }, env).catch(() => {});
    return { skipped: 'queue-full' };
  }
  allowAck = slot.pos === 0;
  if (slot.pos > 0) {
    await send(isGroup, target, { text: `收到，现在排在第 ${slot.pos + 1} 位，请耐心等待` }, env).catch(() => {});
  }
  drain(ck).catch((e) => console.error('[onebot] drain failed:', (e && e.message) || e));
  return { queued: true, pos: slot.pos };
}
/** 提前看一眼这条消息会被解析成哪个指令（给「正在xx，稍等…」挑措辞用） */
function peekCmd(text) {
  const head = String(text).split(/\s/)[0].replace(/^[/／、。．.]+/, '').toLowerCase();
  try {
    return parse(COMMANDS.has(head) ? text : '/pr ' + text).cmd;
  } catch {
    return '';
  }
}

/** 有渲染器就发图片，失败/没装就退回文字 */
async function withCard(payload, text, deps, origin) {
  if (payload && payload.ok && deps.renderCard) {
    try {
      const png = await deps.renderCard(payload, origin);
      if (png && png.length) return { text, image: png };
    } catch (e) {
      console.error('[onebot] render card failed:', e && e.message);
    }
  }
  return { text };
}

/** `wws bind asia 昵称` 的参数解析：第一个词是区服就吃掉，剩下的整段当昵称 */
function splitBind(rest) {
  const s = String(rest || '').trim();
  if (!s) return { region: 'asia', nick: '' };
  const cut = s.search(/\s/);
  const first = (cut < 0 ? s : s.slice(0, cut)).toLowerCase();
  if (!REGION_KEYS.has(first)) return { region: 'asia', nick: s };
  return { region: first, nick: cut < 0 ? '' : s.slice(cut + 1).trim() };
}

/** "/pr 张三" 或 "@我 张三" → 交给 handler 的 parse 逻辑 */
async function run(text, env, deps, origin, ctx = {}) {
  let body = text;
  // 以指令开头才走 parse；否则是纯昵称（被 @ 时）
  const head = body.split(/\s/)[0].replace(/^[/／、。．.]+/, '').toLowerCase();
  if (!COMMANDS.has(head)) {
    body = '/pr ' + body;
  }

  const { cmd, rest } = parse(body);

  if (!cmd || cmd === 'help') return { text: helpText(origin) };

  if (cmd === 'bind') {
    const { region, nick } = splitBind(rest);
    if (!nick) return { text: '用法：wws bind asia 你的游戏昵称\n例：wws bind asia JiangYi_HuaiXi' };
    if (!ctx.userId) return { text: '从这个渠道拿不到你的 QQ 号，绑定功能用不了（私聊我用一次再试）' };
    if (!REGION_KEYS.has(region)) return { text: `没有叫「${region}」的服务器。可选：asia / eu / com / ru` };
    if (region !== 'asia') {
      return { text: `${regionName(region)}暂时不支持：PR 的评分基准目前只做了亚服（asia），别的区服算出来的百分位会失真，所以先不给绑。` };
    }
    if (!deps.resolve) return { text: '服务端没配昵称解析，绑定功能暂时不可用' };
    const found = await deps.resolve(nick);
    if (!found) {
      // 「wws bind moba 某人」这种：区服写错了会被当成昵称的一部分，多给一句提示
      const firstTok = String(rest || '').trim().split(/\s+/)[0] || '';
      const looksLikeRegion = /^[a-z]{2,4}$/i.test(firstTok) && String(rest || '').trim().split(/\s+/).length > 1;
      const hint = looksLikeRegion ? '\n如果第一个词是区服，可选：asia / eu / com / ru' : '';
      return { text: `找不到昵称「${nick}」的玩家，请检查拼写（需与游戏内完全一致）${hint}` };
    }
    const old = getBinding(ctx.userId);
    const rec = setBinding(ctx.userId, { id: found.id, name: found.name || nick, region });
    if (!rec) return { text: '绑定没存下来（服务端写文件失败），稍后再试' };
    const tail = old ? `\n（原来绑的是 ${old.name}，已经换掉了）` : '';
    return { text: `绑定成功：${rec.name}（${rec.id}）· ${regionName(region)}${tail}` };
  }

  if (cmd === 'unbind') {
    if (!ctx.userId) return { text: '这个渠道拿不到你的 QQ 号，没法解绑' };
    const b = getBinding(ctx.userId);
    if (!b) return { text: '你还没有绑定过账号。' };
    delBinding(ctx.userId);
    return { text: `已解除绑定：${b.name}（${b.id}）` };
  }

  if (cmd === 'me') {
    if (!ctx.userId) return { text: '这个渠道拿不到你的 QQ 号，查不了绑定账号' };
    const b = getBinding(ctx.userId);
    if (!b) return { text: '你还没绑定账号。先发：wws bind asia 你的游戏昵称' };
    const payload = await deps.queryPlayer(String(b.id), null);
    return withCard(payload, playerText(payload, origin), deps, origin);
  }

  if (cmd === 'player') {
    if (!rest) return { text: '用法：wws 昵称（也可以 @我 直接喊昵称）' };
    const payload = await deps.queryPlayer(rest, null);
    return withCard(payload, playerText(payload, origin), deps, origin);
  }

  if (cmd === 'valuation') {
    if (!rest) return { text: '用法：wws 估值 昵称' };
    return { text: valuationText(await deps.queryValuation(rest), origin) };
  }

  if (cmd === 'pk') {
    const parts = splitPair(rest);
    if (parts.length < 2) return { text: '用法：wws pk 玩家A 玩家B' };
    return { text: pkText(await deps.queryPk(parts[0], parts[1], null), parts[0], parts[1], origin) };
  }

  return { text: helpHint(origin) };
}

async function send(isGroup, target, out, env) {
  const api = String(env.ONEBOT_API_BASE || DEFAULT_API).replace(/\/+$/, '');
  const action = isGroup ? 'send_group_msg' : 'send_private_msg';

  let message;
  if (out && out.image && out.image.length) {
    message = [{ type: 'image', data: { file: 'base64://' + Buffer.from(out.image).toString('base64') } }];
  } else {
    message = [{ type: 'text', data: { text: clip((out && out.text) || '') } }];
  }

  const payload = isGroup
    ? { group_id: target, message }
    : { user_id: target, message };

  const headers = { 'content-type': 'application/json' };
  if (env.ONEBOT_TOKEN) headers.authorization = `Bearer ${env.ONEBOT_TOKEN}`;

  try {
    const r = await fetch(`${api}/${action}`, { method: 'POST', headers, body: JSON.stringify(payload) });
    const data = await r.json().catch(() => null);
    if (!r.ok || (data && data.retcode && data.retcode !== 0)) {
      console.error('[onebot] send failed:', r.status, data && data.retcode, JSON.stringify(data).slice(0, 200));
      // 图片发不出去时退回文字，别让用户什么都没有
      if (message[0] && message[0].type === 'image' && out.text) {
        return send(isGroup, target, { text: out.text }, env);
      }
      return false;
    }
    return true;
  } catch (e) {
    console.error('[onebot] send error:', e && e.message);
    if (message[0] && message[0].type === 'image' && out.text) {
      return send(isGroup, target, { text: out.text }, env);
    }
    return false;
  }
}

/** 去掉 [CQ:at,qq=123] / [CQ:image,...] 之类的段，只留文字 */
export function stripCq(s) {
  return String(s || '').replace(/\[CQ:[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
}

function clip(text) {
  const s = String(text || '').trim();
  return s.length <= MAX_LEN ? s : s.slice(0, MAX_LEN - 1) + '…';
}
