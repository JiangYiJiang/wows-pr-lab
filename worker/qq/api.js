/**
 * QQ 机器人服务端接口封装
 *  - access_token：POST https://api.bot.qq.com/app/getAppAccessToken
 *  - 发送消息：https://api.sgroup.qq.com/v2/{groups|users}/{openid}/messages
 * 文档：https://bot.q.qq.com/wiki/develop/api-v2/
 */

const TOKEN_URL = 'https://api.bot.qq.com/app/getAppAccessToken';
const API_BASE = 'https://api.sgroup.qq.com';

/** token 在 Worker 实例内复用；失效提前 60 秒刷新 */
let cached = { token: '', exp: 0 };

export async function getToken(env, force) {
  const now = Date.now();
  if (!force && cached.token && cached.exp > now + 60_000) return cached.token;

  if (!env.QQ_APP_ID || !env.QQ_CLIENT_SECRET) {
    throw new Error('未配置 QQ_APP_ID / QQ_CLIENT_SECRET');
  }

  const r = await fetch(TOKEN_URL, {
    signal: AbortSignal.timeout(10_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appId: String(env.QQ_APP_ID), clientSecret: String(env.QQ_CLIENT_SECRET) }),
  });
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!data || !data.access_token) {
    cached = { token: '', exp: 0 };
    throw new Error(`获取 access_token 失败：${text.slice(0, 200)}`);
  }
  const ttl = Number(data.expires_in) > 0 ? Number(data.expires_in) : 7200;
  cached = { token: data.access_token, exp: now + ttl * 1000 };
  return cached.token;
}

async function post(url, body, env, retry) {
  const token = await getToken(env, retry);
  const r = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    method: 'POST',
    headers: { Authorization: `QQBot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  const code = data && (data.code || data.err_code);
  // 401/403 或 token 失效码：刷一次 token 重试
  if (!retry && (r.status === 401 || code === 11244 || code === 11242)) {
    return post(url, body, env, true);
  }
  return { ok: r.ok, status: r.status, code, data };
}

/** 群聊消息；body 里带 msg_id + msg_seq 即为被动回复 */
export function sendGroup(groupOpenid, body, env) {
  const id = encodeURIComponent(String(groupOpenid));
  return post(`${API_BASE}/v2/groups/${id}/messages`, body, env, false);
}

/** 单聊消息 */
export function sendC2C(userOpenid, body, env) {
  const id = encodeURIComponent(String(userOpenid));
  return post(`${API_BASE}/v2/users/${id}/messages`, body, env, false);
}

export const MSG_TEXT = 0;
