/**
 * QQ 开放平台回调签名（Ed25519）
 * 文档：
 *   验签 https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/interface-framework/sign.html
 *   回调 https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/event-emit/webhook.html
 *
 * 密钥不是直接给的：把 Bot Secret 按字节 repeat 到 ≥32 字节，再截断成 32 字节 seed，
 * 用 Ed25519 从 seed 派生密钥对。官方 Go 示例就是这么做的。
 */
import * as ed from './vendor/ed25519.mjs';

const te = new TextEncoder();

/** Bot Secret → 32 字节 seed */
export function seedOf(secret) {
  const s = String(secret || '');
  if (!s) throw new Error('未配置 QQ_CLIENT_SECRET');
  let b = te.encode(s);
  if (!b.length) throw new Error('QQ_CLIENT_SECRET 为空');
  while (b.length < 32) {
    const next = new Uint8Array(b.length * 2);
    next.set(b, 0);
    next.set(b, b.length);
    b = next;
  }
  return b.slice(0, 32);
}

function hexToBytes(hex) {
  const s = String(hex || '').trim().toLowerCase();
  if (!s || s.length % 2 || /[^0-9a-f]/.test(s)) throw new Error('签名不是合法的 hex');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

/**
 * 普通事件验签：签名体 = X-Signature-Timestamp + 原始 body
 * @returns {Promise<boolean>}
 */
export async function verifyEvent(secret, timestamp, bodyText, sigHex) {
  if (!timestamp || !sigHex) return false;
  let sig;
  try {
    sig = hexToBytes(sigHex);
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  const ts = te.encode(String(timestamp));
  const body = te.encode(String(bodyText || ''));
  const msg = new Uint8Array(ts.length + body.length);
  msg.set(ts, 0);
  msg.set(body, ts.length);
  const pub = await ed.getPublicKeyAsync(seedOf(secret));
  return ed.verifyAsync(sig, msg, pub);
}

/** op=13 回调地址校验：签名体 = event_ts + plain_token，返回 hex 签名 */
export async function signValidation(secret, eventTs, plainToken) {
  const msg = te.encode(`${eventTs}${plainToken}`);
  const sig = await ed.signAsync(msg, seedOf(secret));
  return bytesToHex(sig);
}
