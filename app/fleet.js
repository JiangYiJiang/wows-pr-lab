'use strict';
/**
 * 玩家港口船池获取（Node 与 Worker 共用）
 *
 * 数据来源：官方 `wows/account/info` 的私有字段 `extra=private.port`
 *   private.port —— 「Ships in Port」，港口中的战舰 ID 列表
 *
 * 这是官方 API 中唯一能读到「一场都没打过的新船」的入口，
 * 但它属于私有数据，必须携带玩家本人的 access_token
 * （通过 /api/port/login 走 Wargaming.net ID 登录拿到）。
 *
 * 没有授权时由调用方降级为 `ships/stats` 战绩船池（只含出击过的船）。
 */

/** 判断错误是否属于「令牌不可用」，用于引导重新授权 */
function isTokenError(e) {
  // 官方错误码 407 = INVALID_ACCESS_TOKEN，但服务端 api() 会把 code 单独挂在 e.code 上，
  // 所以必须把 code 和 message 拼起来一起判断，否则只看 e.code 会漏掉。
  const s = String((e && e.code) || '') + ' ' + String((e && e.message) || e || '');
  return /407|INVALID_ACCESS_TOKEN|ACCESS_TOKEN/i.test(s);
}

/**
 * 读港口舰船 ID 列表
 * @param {number} accountId
 * @param {string} accessToken 玩家自己的 access_token
 * @param {(path:string, params:object)=>Promise<any>} api 运行时提供的官方接口调用器
 * @returns {Promise<number[]>}
 */
async function getPortShipIds(accountId, accessToken, api) {
  // WG 的 account/info + extra=private.port 偶尔整体返回 504 SOURCE_NOT_AVAILABLE
  // （社区里常见，过几分钟自己恢复），这里退避重试几次，避免一次抖动就把快照丢掉
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let data;
  for (let i = 0; ; i++) {
    try {
      data = await api('account/info', {
        account_id: accountId,
        access_token: accessToken,
        extra: 'private.port',
      });
      break;
    } catch (e) {
      const msg = String((e && e.message) || '');
      const code = Number(e && e.status) || 0;
      const retryable = /SOURCE_NOT_AVAILABLE/i.test(msg) || code >= 500;
      if (!retryable || i >= 2) throw e;
      await wait(600 * (i + 1) + Math.floor(Math.random() * 300));
    }
  }
  const entry = data && (data[accountId] || data[String(accountId)]);
  if (!entry) throw new Error('ACCOUNT_NOT_FOUND');

  const pot = entry.private && entry.private.port;
  if (!Array.isArray(pot)) throw new Error('PORT_FIELD_UNAVAILABLE');

  const out = [];
  const seen = new Set();
  for (const v of pot) {
    const id = Number(v);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

module.exports = { getPortShipIds, isTokenError };
