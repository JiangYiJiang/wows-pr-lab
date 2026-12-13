import test from 'node:test';
import assert from 'node:assert/strict';
import { handleOneBot } from '../app/onebot.mjs';
import { valuationText, valuationPkText } from '../worker/qq/format.js';
import { valPkCardSvg } from '../app/valpkcard.js';
import { valuationCardSvg } from '../app/valuationcard.js';
import { parseWeights } from '../app/weights.js';

test('默认和合法权重保留，非法输入返回 400', () => {
  const row = { dmg: 40, frags: 10, scout: 10, pot: 10, cap: 10, surv: 10, wr: 10 };
  const weights = Object.fromEntries(['Battleship', 'Cruiser', 'Destroyer', 'AirCarrier', 'Submarine'].map(c => [c, row]));
  assert.equal(parseWeights(''), null);
  assert.deepEqual(parseWeights(JSON.stringify(weights)), weights);
  for (const bad of ['null', '{', '{}', '[]', JSON.stringify({ ...weights, Cruiser: { ...row, dmg: 50 } })]) {
    assert.throws(() => parseWeights(bad), { status: 400 });
  }
});

const a = { ok: true, player: { id: 1, name: 'Alpha' }, auth: { authorized: true },
  source: 'official-played', summary: { total: 5000, shipsCount: 2 } };
const b = { ...a, player: { id: 2, name: 'Beta' }, source: 'official-snapshot', snapshotAt: 1700000000 };

test('估值文字与卡片依据实际船池标注来源', () => {
  assert.match(valuationText(a), /仅出战/);
  assert.match(valuationCardSvg(a), /仅出战/);
  assert.match(valuationCardSvg(b), /港口快照 2023/);
  assert.match(valuationPkText(a, b), /快照 2023-11-15 06:13 北京时间/);
  assert.match(valPkCardSvg(a, b), /不比较高低/);
  assert.doesNotMatch(valPkCardSvg(a, { ...a, summary: { total: 0 } }), /Infinity|NaN/);
  assert.match(valuationPkText(a, a), /不同/);
  assert.match(valuationPkText(a, { ok: false, error: '没有找到玩家' }), /没有找到玩家/);
});

const event = { post_type: 'message', message_type: 'group', group_id: 1, raw_message: 'hello' };
test('OneBot 超过容量时仍记住最近消息，群间互不影响', async () => {
  const send = (message_id, group_id = 1) => handleOneBot({ ...event, message_id, group_id }, {}, {});
  for (let i = 0; i <= 2000; i++) await send(i);
  assert.equal((await send(2000)).skipped, 'duplicate');
  assert.equal((await send(2000, 2)).skipped, 'not-for-me');
});

test('OneBot 没有图片时返回估值文字，发送有超时', { timeout: 3000 }, async t => {
  const sent = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    sent.resolve(init);
    return Response.json({ retcode: 0 });
  });
  await handleOneBot({ ...event, group_id: 3, raw_message: 'wws vpk Alpha Beta' }, {},
    { queryValuation: async name => name === 'Alpha' ? a : b });
  const init = await sent.promise;
  assert.ok(init.signal instanceof AbortSignal);
  assert.match(JSON.parse(init.body).message[0].data.text, /船池来源不同/);
});

test('网站页面、元数据及权重错误响应', async t => {
  const oldId = process.env.WG_APP_ID;
  process.env.WG_APP_ID = 'offline-test';
  t.after(() => {
    if (oldId === undefined) delete process.env.WG_APP_ID;
    else process.env.WG_APP_ID = oldId;
  });
  const { default: server } = await import('../app/server.js');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const route of ['/', '/pk', '/ship.html', '/valuation', '/vpk', '/api/meta']) {
    const res = await fetch(origin + route);
    assert.equal(res.status, 200, route);
    assert.ok((await res.text()).length > 0);
  }
  const invalid = await fetch(origin + '/api/player?q=test&w=null');
  assert.equal(invalid.status, 400);
});

test('无效船池不会覆盖上次快照，撤回后无法读取', async () => {
  const { default: snapshots } = await import('../app/snapshot.js');
  const store = snapshots.makeStore();
  await snapshots.write(store, 42, [1, 2, 2]);
  await snapshots.write(store, 42, [0, -1, 'invalid']);
  assert.deepEqual((await snapshots.read(store, 42)).ids, [1, 2]);
  await snapshots.remove(store, 42);
  assert.equal(await snapshots.read(store, 42), null);
});
