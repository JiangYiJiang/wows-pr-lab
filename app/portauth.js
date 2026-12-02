'use strict';
/**
 * 官方 Wargaming.net ID 授权（OpenID 登录接口）+ 授权态 Cookie
 *
 * 用途：读取 `wows/account/info` 的私有字段 `extra=private.port`，
 * 也就是「港口中的战舰 ID 列表」——这是官方 API 里唯一能拿到
 * 「一场未打过的新船」的入口，必须带用户自己的 access_token。
 *
 * 流程：
 *   1. GET /api/port/login  → 302 到 {authHost}/wot/auth/login/
 *   2. 玩家在官网登录 → 302 回 redirect_uri?status=ok&access_token=...&account_id=...&expires_at=...&nickname=...
 *   3. 服务端把 token 封进 HttpOnly Cookie，不落库、不下发前端
 *   4. 查询估值时若 Cookie 里的 account_id 与查询目标一致，就用它读 private.port
 *
 * 有效期：官方上限两周（expires_at 不得超过当前时间 + 2 周），这里留一天余量。
 * 到期后接口会返回 INVALID_ACCESS_TOKEN，前端引导重新授权即可。
 */

const AUTH_HOST = {
  asia: 'api.worldoftanks.asia',
  eu: 'api.worldoftanks.eu',
  na: 'api.worldoftanks.na',
  ru: 'api.worldoftanks.ru',
};

const COOKIE_NAME = 'wgport';
const COOKIE_TO = 'wgport_to';
const COOKIE_SHARE = 'wgshare';   // '1' 同意把港口船池快照给 PK 用，'0' 拒绝，空=还没选
const MAX_TTL = 14 * 24 * 3600 - 86400; // 13 天，规避官方两周上限

function authHost(cluster) {
  return AUTH_HOST[cluster] || AUTH_HOST.asia;
}

/** 拼官方登录地址；nofollow=0 表示直接让浏览器跳转 */
function loginUrl(appId, redirectUri, opts) {
  const o = opts || {};
  const ttl = Math.min(Number(o.ttl) || MAX_TTL, MAX_TTL);
  const expiresAt = Math.floor(Date.now() / 1000) + ttl;
  const qs = new URLSearchParams({
    application_id: appId,
    redirect_uri: redirectUri,
    expires_at: String(expiresAt),
  });
  return 'https://' + authHost(o.cluster) + '/wot/auth/login/?' + qs.toString();
}

/* ---------- base64url（Node 与 Worker 都能跑） ---------- */
function b64encode(s) {
  const b = typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
  return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64decode(s) {
  const p = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return typeof atob === 'function' ? atob(p) : Buffer.from(p, 'base64').toString('binary');
}

/**
 * 封存授权态。只放最小必要信息：
 *   t = access_token  a = account_id  e = expires_at  n = 昵称（URL 编码，避免非 ASCII）
 */
function sealToken(token, accountId, expiresAt, nickname) {
  return b64encode(JSON.stringify({
    t: token,
    a: Number(accountId) || 0,
    e: Number(expiresAt) || 0,
    n: encodeURIComponent(nickname || ''),
  }));
}

/** 解封；结构损坏返回 null，过期返回带 expired=true 的对象（交给上层决定是否提示重授权） */
function openToken(raw) {
  if (!raw) return null;
  let o;
  try { o = JSON.parse(b64decode(raw)); } catch (e) { return null; }
  if (!o || !o.t || !o.a) return null;
  const expiresAt = Number(o.e) || 0;
  return {
    token: o.t,
    accountId: Number(o.a),
    expiresAt,
    nickname: decodeURIComponent(o.n || ''),
    expired: expiresAt > 0 ? expiresAt * 1000 < Date.now() : false,
  };
}

function readCookie(header, name) {
  if (!header) return null;
  const parts = String(header).split(';');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const eq = p.indexOf('=');
    if (eq < 0) continue;
    if (p.slice(0, eq).trim() !== (name || COOKIE_NAME)) continue;
    try { return decodeURIComponent(p.slice(eq + 1).trim()); } catch (e) { return p.slice(eq + 1).trim(); }
  }
  return null;
}

function cookieHeader(value, maxAge, secure) {
  const bits = [
    COOKIE_NAME + '=' + value,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.max(0, Math.floor(maxAge)),
  ];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

function clearCookie(secure) {
  return cookieHeader('', 0, secure);
}

function redirectCookie(target, secure) {
  const bits = [
    COOKIE_TO + '=' + encodeURIComponent(target || '/valuation'),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=600',
  ];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

/** 共享意愿：'1' / '0'，与授权同寿命；清空即回到「尚未选择」 */
function shareCookie(on, maxAge, secure) {
  const bits = [
    COOKIE_SHARE + '=' + (on ? '1' : '0'),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.max(0, Math.floor(maxAge)),
  ];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

/** 解析回调参数；失败时带上官方错误码，便于页面提示 */
function parseCallback(params) {
  const status = params.get('status');
  if (status !== 'ok') {
    return {
      ok: false,
      code: params.get('code') || '',
      message: params.get('message') || '授权未完成',
    };
  }
  const token = params.get('access_token');
  const accountId = Number(params.get('account_id'));
  if (!token || !accountId) {
    return { ok: false, code: 'BAD_CALLBACK', message: '回调缺少 access_token 或 account_id' };
  }
  return {
    ok: true,
    token,
    accountId,
    expiresAt: Number(params.get('expires_at')) || 0,
    nickname: params.get('nickname') || '',
  };
}

module.exports = {
  COOKIE_NAME,
  COOKIE_TO,
  COOKIE_SHARE,
  MAX_TTL,
  loginUrl,
  sealToken,
  openToken,
  readCookie,
  cookieHeader,
  clearCookie,
  redirectCookie,
  shareCookie,
  parseCallback,
};
