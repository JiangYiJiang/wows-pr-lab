/**
 * QQ 机器人本地自测（不需要真的连 QQ）
 *   node tools/qq-selftest.mjs
 *
 * 覆盖：
 *   1. 用官方文档给的样例校验 seed 派生 / 验签
 *   2. op=13 回调地址校验的返回结构
 *   3. 群 @ 事件的完整链路（验签 → 解析指令 → 排版 → 调发送接口）
 *   4. 各指令的输出文本
 */
import { getPublicKeyAsync, verifyAsync, signAsync } from '../worker/qq/vendor/ed25519.mjs';
import { seedOf, verifyEvent, signValidation } from '../worker/qq/sign.js';
import { handleQQ, parse, splitPair } from '../worker/qq/handler.js';

const te = new TextEncoder();
const hex = (b) => Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? '  →  ' + extra : ''}`);
  }
}

/* ---------------- 1. 官方样例向量 ---------------- */
console.log('\n[1] 官方文档样例：seed 派生与验签');
{
  const secret = 'naOC0ocQE3shWLAfffVLB1rhYPG7';
  const seedStr = new TextDecoder().decode(seedOf(secret));
  check('seed = secret repeat 到 32 字节', seedStr === 'naOC0ocQE3shWLAfffVLB1rhYPG7naOC', seedStr);

  const wantPub = 'd7c362fe78aef81ff23287b493628b5db02a3c4fe30b215e4d19609b5d76673a';
  const pub = await getPublicKeyAsync(seedOf(secret));
  check('公钥与文档一致', hex(pub) === wantPub, hex(pub));

  const body = '{ "op": 0,"d": {}, "t": "GATEWAY_EVENT_NAME"}';
  const ts = '1725442341';
  const sig = hex(await signAsync(te.encode(ts + body), seedOf(secret)));
  check('自签自验通过（签名体 = ts + body）', await verifyEvent(secret, ts, body, sig));
  check('篡改 body 后验签失败', (await verifyEvent(secret, ts, body + ' ', sig)) === false);
  check('时间戳不匹配时验签失败', (await verifyEvent(secret, '1725442342', body, sig)) === false);
  check('换 secret 后验签失败', (await verifyEvent('another-Secret-0123456789', ts, body, sig)) === false);
  console.log('  · 说明：文档里那条示例签名与其示例 body 不自洽（空白、字段顺序都试过），因此这里只断言「公钥派生与官方样例一致」+「自签自验」');
}

/* ---------------- 2. op=13 回调校验 ---------------- */
console.log('\n[2] op=13 回调地址校验');
{
  const secret = 'DG5g3B4j9X2KOErG';
  const plain = 'Arq0D5A61EgUu4OxUvOp';
  const eventTs = '1725442341';
  const sig = await signValidation(secret, eventTs, plain);
  check('签名是 128 位 hex', /^[0-9a-f]{128}$/.test(sig), sig);

  // 平台侧会用同一个 seed 的公钥验签
  const pub = await getPublicKeyAsync(seedOf(secret));
  const ok = await verifyAsync(
    new Uint8Array(sig.match(/../g).map((x) => parseInt(x, 16))),
    te.encode(eventTs + plain),
    pub,
  );
  check('自己签的名能被同一公钥验过', ok);

  const calls = [];
  globalThis.fetch = makeFetch(calls);
  const req = new Request('https://example.com/api/qq/webhook', {
    method: 'POST',
    body: JSON.stringify({ op: 13, d: { plain_token: plain, event_ts: eventTs } }),
  });
  const res = await handleQQ(req, { QQ_CLIENT_SECRET: secret }, null, {});
  const json = await res.json();
  check('返回 200', res.status === 200, String(res.status));
  check('回带 plain_token', json.plain_token === plain, JSON.stringify(json));
  check('signature 与本地计算一致', json.signature === sig, json.signature);
}

/* ---------------- 3. 事件链路 ---------------- */
console.log('\n[3] 群 @ 事件：验签 → 解析 → 发送');
const SECRET = 'naOC0ocQE3shWLAfffVLB1rhYPG7';
const env = { QQ_APP_ID: '102012345', QQ_CLIENT_SECRET: SECRET, QQ_SITE_ORIGIN: 'https://pr.wows-tool.top' };

const PLAYER = {
  ok: true,
  player: { id: 2029861378, name: 'JiangYi_HuaiXi' },
  score: {
    T: 1989, percentile: 85.69, battles: 6632, shipsCount: 407,
    dims: { wr: 0.199, dmg: 0.531, frags: 0.294, scout: 0.388, control: -1.023, output: 0.41, pressure: 0.2, pot: 0.556, surv: -0.065 },
  },
};
const VALUATION = {
  ok: true,
  player: { id: 2029861378, name: 'JiangYi_HuaiXi' },
  source: 'official-snapshot',
  auth: { ok: true },
  summary: {
    credit: 2504082000, creditDub: 1669430,
    coal: 4975000, coalDub: 497500,
    steel: 248000, steelDub: 248000,
    research: 310000, researchDub: 155000,
    gold: 2190500, goldDub: 2190500,
    total: 4760430,
    shipsCount: 428, pricedCount: 428, unpricedCount: 0, missingCount: 1,
  },
};
const PK = {
  ok: true,
  a: { id: 1, name: 'JiangYi_HuaiXi', T: 1989, percentile: 85.69 },
  b: { id: 2, name: 'Kaga001', T: 1204, percentile: 42.1 },
  l1: { gap: 785, sdGap: 1.2, dimWinsA: 5, dimWinsB: 2, dims: [] },
  l2: { available: true, commonCount: 162, verdict: { label: '明显更强' }, confidence: { label: '置信度中' } },
};

const seen = [];
function makeFetch(sink) {
  return async (url, init) => {
    const u = String(url);
    const body = init && init.body ? JSON.parse(init.body) : null;
    sink.push({ url: u, body, signal: init?.signal, headers: init && init.headers });
    if (u.includes('getAppAccessToken')) {
      return new Response(JSON.stringify({ access_token: 'FAKE_TOKEN', expires_in: 7200 }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: 'MSG_1', timestamp: '2026-12-04T14:40:00+08:00' }), { status: 200 });
  };
}

async function fire(content, depsOverride) {
  seen.length = 0;
  globalThis.fetch = makeFetch(seen);
  const jobs = [];
  const ctx = { waitUntil: (p) => jobs.push(p) };
  const ts = '1725442341';
  const body = JSON.stringify({
    op: 0,
    t: 'GROUP_AT_MESSAGE_CREATE',
    d: {
      id: 'ROBOT1.0_test_msg',
      content: ` ${content} `,
      group_openid: 'GROUP_OPENID_1',
      author: { member_openid: 'U1', member_role: 'member', username: 'tester' },
      timestamp: '2026-12-04T14:40:00+08:00',
      message_type: 0,
    },
  });
  const sig = hex(await signAsync(te.encode(ts + body), seedOf(SECRET)));
  const req = new Request('https://pr.wows-tool.top/api/qq/webhook', {
    method: 'POST',
    body,
    headers: { 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': ts, 'Content-Type': 'application/json' },
  });
  const deps = {
    origin: 'https://pr.wows-tool.top',
    queryPlayer: async () => PLAYER,
    queryValuation: async () => VALUATION,
    queryPk: async () => PK,
    queryShip: async () => ({ ok: false }),
    ...depsOverride,
  };
  const res = await handleQQ(req, env, ctx, deps);
  await Promise.all(jobs);
  const send = seen.find((s) => s.url.includes('/messages'));
  return { status: res.status, ack: await res.json(), send };
}

{
  const r = await fire('/pr JiangYi_HuaiXi');
  check('事件返回 200 + op:12', r.status === 200 && r.ack.op === 12, JSON.stringify(r.ack));
  check('调用了 access_token 接口', seen.some((s) => s.url.includes('getAppAccessToken')));
  check('发往群消息接口', !!r.send && r.send.url.includes('/v2/groups/GROUP_OPENID_1/messages'), r.send && r.send.url);
  check('带 msg_id 与 msg_seq', r.send.body.msg_id === 'ROBOT1.0_test_msg' && r.send.body.msg_seq === 1);
  check('Authorization 头是 QQBot', String(r.send.headers.Authorization).startsWith('QQBot FAKE_TOKEN'));
  console.log('--- /pr 输出 ---\n' + r.send.body.content + '\n----------------');
  check('/pr 含 T 分与五维', /PR 1989/.test(r.send.body.content) && /控场 -1\.02/.test(r.send.body.content), r.send.body.content);
  check('/pr 带网页链接', r.send.body.content.includes('pr.wows-tool.top/?q=JiangYi_HuaiXi'));
}

{
  const r = await fire('/估值 JiangYi_HuaiXi');
  console.log('--- /估值 输出 ---\n' + r.send.body.content + '\n----------------');
  check('/估值 合计正确', r.send.body.content.includes('4,760,430'));
  check('/估值 分项齐全', ['达布隆 2,190,500', '银币 25.0 亿', '煤炭 497.5 万', '钢铁 24.8 万', '研发点 31.0 万'].every((s) => r.send.body.content.includes(s)), r.send.body.content);
}

{
  const r = await fire('/pk JiangYi_HuaiXi Kaga001');
  console.log('--- /pk 输出 ---\n' + r.send.body.content + '\n----------------');
  check('/pk 含双方与差值', /JiangYi_HuaiXi/.test(r.send.body.content) && /Kaga001/.test(r.send.body.content) && /785/.test(r.send.body.content));
}

{
  const r = await fire('JiangYi_HuaiXi'); // 不带指令，默认查 PR
  check('裸昵称默认走 /pr', r.send.body.content.includes('PR 1989'), r.send.body.content);
}

{
  const r = await fire('wws vpk Alpha Beta', {
    queryValuation: async name => ({
      ok: true, player: { name, id: name },
      summary: { shipsCount: 3, total: name === 'Alpha' ? 5000 : 3000 },
    }),
  });
  check('官方估值 PK 返回差值与链接', r.send.body.content.includes('相差 2,000') &&
    r.send.body.content.includes('/vpk?a=Alpha&b=Beta'));
  check('官方消息发送有超时', seen.every(call => call.signal instanceof AbortSignal));
}
{
  const r = await fire('wws 帮助');
  check('官方帮助隐藏绑定指令', !r.send.body.content.includes('wws bind'));
  console.log('--- wws 帮助 输出 ---\n' + r.send.body.content + '\n----------------');
  check('wws 帮助 列出四条命令', ['wws 昵称', 'wws value', 'wws vpk', 'wws pk'].every((s) => r.send.body.content.includes(s)));
}

{
  // 平台拒绝带 URL 的消息时，应去掉链接重发一次（msg_seq 递增）
  seen.length = 0;
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init && init.body ? JSON.parse(init.body) : null;
    if (u.includes('getAppAccessToken')) {
      return new Response(JSON.stringify({ access_token: 'FAKE_TOKEN', expires_in: 7200 }), { status: 200 });
    }
    bodies.push(body);
    if (body.msg_seq === 1) {
      return new Response(JSON.stringify({ code: 40054010, message: '不允许发送URL' }), { status: 400 });
    }
    return new Response(JSON.stringify({ id: 'MSG_2' }), { status: 200 });
  };
  const jobs = [];
  const req = new Request('https://x/api/qq/webhook', {
    method: 'POST',
    body: JSON.stringify({
      op: 0, t: 'GROUP_AT_MESSAGE_CREATE',
      d: { id: 'M3', content: ' /pr a ', group_openid: 'G3', author: { member_openid: 'U3' } },
    }),
    headers: { 'X-Signature-Timestamp': '1', 'X-Signature-Ed25519': '00'.repeat(64) },
  });
  await handleQQ(req, { ...env, QQ_SKIP_SIGN: '1' }, { waitUntil: (p) => jobs.push(p) }, {
    origin: 'https://pr.wows-tool.top',
    queryPlayer: async () => PLAYER,
    queryValuation: async () => VALUATION,
    queryPk: async () => PK,
  });
  await Promise.all(jobs);
  check('URL 被拒后重发', bodies.length === 2, String(bodies.length));
  check('重发用 msg_seq=2', bodies[1] && bodies[1].msg_seq === 2);
  check('重发内容已去掉网页行', bodies[1] && !bodies[1].content.includes('网页'));
}

{
  // 签名不对必须拒收
  globalThis.fetch = makeFetch([]);
  const req = new Request('https://x/api/qq/webhook', {
    method: 'POST',
    body: JSON.stringify({ op: 0, t: 'GROUP_AT_MESSAGE_CREATE', d: { id: 'M', content: 'hi', group_openid: 'G' } }),
    headers: { 'X-Signature-Timestamp': '1', 'X-Signature-Ed25519': '11'.repeat(64) },
  });
  const res = await handleQQ(req, env, null, {});
  check('错误签名返回 401', res.status === 401, String(res.status));
}

/* ---------------- 4. 纯函数 ---------------- */
console.log('\n[4] 指令解析');
check('/pr 张三', JSON.stringify(parse('/pr 张三')) === JSON.stringify({ cmd: 'player', rest: '张三' }));
check('／估值（全角斜杠）', parse('／估值 张三').cmd === 'valuation');
check('PR 大写', parse('PR 张三').cmd === 'player');
check('裸昵称', parse('SomeName').cmd === 'player' && parse('SomeName').rest === 'SomeName');
check('空串', parse('   ').cmd === '');
check('pk 双人', splitPair('A B').length === 2 && splitPair('A vs B')[1] === 'B');
check('中文分隔', JSON.stringify(splitPair('甲、乙')) === JSON.stringify(['甲', '乙']));
check('wws 昵称', JSON.stringify(parse('wws 张三')) === JSON.stringify({ cmd: 'player', rest: '张三' }));
check('wws 估值 昵称', JSON.stringify(parse('wws 估值 张三')) === JSON.stringify({ cmd: 'valuation', rest: '张三' }));
check('wws pk A B', JSON.stringify(parse('wws pk A B')) === JSON.stringify({ cmd: 'pk', rest: 'A B' }));
check('wws 单独出现 → 帮助', parse('wws').cmd === 'help');
check('wws 带空格前缀', parse('  wws  张三  ').rest === '张三');

console.log(`\n合计：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
