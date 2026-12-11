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
export async function handleOneBot(event, env, deps) {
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

  const ck = String(target);
  const origin = String(env.ONEBOT_SITE_ORIGIN || env.QQ_SITE_ORIGIN || '').replace(/\/+$/, '');

  let allowAck = true;
  const job = async () => {
    let out;
    const work = (async () => {
      try { return await run(text, env, deps, origin); }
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
        await send(isGroup, target, { text: '正在查询，稍等…' }, env).catch(() => {});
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
/** "/pr 张三" 或 "@我 张三" → 交给 handler 的 parse 逻辑 */
async function run(text, env, deps, origin) {
  let body = text;
  // 以指令开头才走 parse；否则是纯昵称（被 @ 时）
  const head = body.split(/\s/)[0].replace(/^[/／、。．.]+/, '').toLowerCase();
  if (!COMMANDS.has(head)) {
    body = '/pr ' + body;
  }

  const { cmd, rest } = parse(body);

  if (!cmd || cmd === 'help') return { text: helpText(origin) };

  if (cmd === 'player') {
    if (!rest) return { text: '用法：wws 昵称（也可以 @我 直接喊昵称）' };
    const payload = await deps.queryPlayer(rest, null);
    const text = playerText(payload, origin);
    // 有渲染器就发图片，失败/没装就退回文字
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
