import test from 'node:test';
import assert from 'node:assert/strict';
import { handleOneBot } from '../app/onebot.mjs';
import { valuationText, valuationPkText } from '../worker/qq/format.js';
import { valPkCardSvg } from '../app/valpkcard.js';
import { valuationCardSvg } from '../app/valuationcard.js';
import { palette } from '../app/cardui.js';
import { Q, rainbow, playerCardSvg } from '../app/card.js';

test('仅 PR 可用炫彩，静态估值显示单船和占比，最高档使用实底渐变',()=>{
  assert.deepEqual([0,600,900,1200,1600,1850,2100,2400,2800].map(Q.score),palette);
  assert.deepEqual(palette.map((_,i)=>rainbow(i/8)),[...palette.slice(0,8),palette[7]]);
  for(const color of [Q.wr(100),Q.xp(5000),Q.z(4),Q.battles(50000),rainbow(2)]) assert.equal(color,palette[7]);
  const svg=playerCardSvg({player:{name:'Example'},score:{T:2800}});
  assert.match(svg,/fill="url\(#rb\)" opacity="1"/);
  assert.doesNotMatch(svg,/fill="undefined"/);
  const port=valuationCardSvg({summary:{total:100},ships:[
    {name:'Test & A',dv:75,kind:'gold'},{name:'Test B',dv:25,kind:'credit'}]});
  assert.match(port,/75\.0%/);
  assert.match(port,/Test &amp; A/);
  assert.doesNotMatch(port,/扫码授权|qrInk|qrRail|port\/login/);
  assert.match(port,/估值占比/);
  assert.doesNotMatch(port,/NaN|Infinity|资产圆/);
});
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

  await t.test('百科不可用时保留已有评分，全部缺失时不生成分数', async t => {
    const localFetch = globalThis.fetch;
    const account = { account_id: 12345, nickname: 'MetaTest', statistics: { pvp: {} } };
    const row = ship_id => ({ ship_id, pvp_solo:{battles:50,wins:25}, pvp: { battles: 50, wins: 25 } });
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async url => {
      const path = new URL(url).pathname;
      if (path.endsWith('/encyclopedia/ships/')) {
        attempts++;
        return Response.json({ status: 'error', error: { code: 504, message: 'SOURCE_NOT_AVAILABLE' } });
      }
      const data = path.endsWith('/account/list/') ? [account]
        : path.endsWith('/account/info/') ? { [account.account_id]: account }
        : path.endsWith('/ships/stats/') ? { [account.account_id]: account.account_id === 12345
          ? [row(4276041424), row(99999999999)] : [row(99999999999)] } : {};
      return Response.json({ status: 'ok', data });
    });
    const query = async () => (await localFetch(origin + '/api/player?q=' + account.nickname)).json();
    const result = await query();
    assert.equal(result.ok, true);
    assert.equal(result.score.shipsCount, 1);
    assert.match(result.metaWarning, /1 艘未计入/);
    const { playerCardSvg } = await import('../app/card.js');
    assert.match(playerCardSvg(result), /1 艘未计入/);
    account.account_id = 12346;
    account.nickname = 'MissingTest';
    const missing = await query();
    assert.equal(missing.ok, false);
    assert.match(missing.error, /无法计算评分/);
    assert.equal(attempts, 3);
  });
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

test('群聊和私聊拒绝旧前缀、中文触发、裸 @ 和无效组合', async () => {
  for (const message_type of ['group', 'private']) {
    for (const raw_message of ['?', '？', 'help', 'pr Alpha', '查询', 'wwsbot help', '/wws me',
      '!wws me', 'wws 查询 Alpha', 'wws 我', 'wws 帮助', 'wws pk 我 Beta', 'wws value 自己',
      'wws me recents', 'wws pr off', 'wws unbind Alpha', '[CQ:at,qq=5] Alpha']) {
      const r = await handleOneBot({ ...event, message_type, user_id: 77, self_id: 5, raw_message }, {}, {});
      assert.equal(r.skipped, 'not-for-me', raw_message);
    }
  }
});

test('Kokomi 绑定、账号查询与本项目估值指令', async () => {
  const { parseWws, helpWws } = await import('../app/wws.mjs');
  for (const [text, cmd, rest] of [
    ['wws', 'help', ''], ['wws bind asia Alpha', 'bind', 'asia Alpha'],
    ['wws me bind', 'binding', ''], ['wws mebind', 'binding', ''],
    ['wws me', 'me', ''], ['WWS  ASIA Alpha_2', 'player', 'Alpha_2'],
    ['wws value me', 'valuation', 'me'], ['wws pk Alpha vs Beta', 'pk', 'Alpha Beta'],
    ['wws vpk Alpha Beta', 'vpk', 'Alpha Beta'], ['wws unbind', 'unbind', ''],
  ]) assert.deepEqual(parseWws(text), { cmd, rest });
  assert.match(helpWws(), /wws me bind/);
});

test('单船支持中英文、多词、编号和亚服补充舰名，不误选方括号同名船', async () => {
  const {parseWws}=await import('../app/wws.mjs');
  const {matchShip,shipReport}=await import('../app/shipbot.js');
  const {createRequire}=await import('node:module');
  const require=createRequire(import.meta.url);
  const shipMeta=require('../app/data/shipmeta.json');
  for (const name of ['大和','Yamato','YAMATO','PJSB018','4276041424'])
    assert.equal(matchShip(name,shipMeta).sid,4276041424);
  assert.equal(matchShip('国土',shipMeta).sid,3248404240);
  assert.equal(matchShip('North Carolina',shipMeta).sid,4282333168);
  assert.match(matchShip('Carolina',shipMeta).error,/完整舰名/);
  assert.equal(parseWws('wws me ship 大和').cmd,'ship');
  assert.equal(parseWws('wws asia Alpha ship North Carolina').cmd,'ship');
  assert.equal(parseWws('wws me ship 大和 recent 7').period,'7');
  const pvp={battles:10,wins:6,damage_dealt:900000,frags:11,damage_scouting:100000,
    art_agro:10000000,torpedo_agro:1000000,capture_points:0,survived_battles:4,xp:15000};
  const deps={shipMeta,baseline:require('../app/data/baselines.json'),sigma:require('../app/data/calibration.json').sigma,
    fetchShips:async(id,sid)=>({[id]:[{ship_id:sid,pvp,pvp_solo:pvp}]})};
  const player={id:123,name:'Alpha'};
  const r=await shipReport(player,'大和',deps);
  assert.match(r.text,/五维表现/);
  assert.match(r.text,/详细数据/);
  assert.doesNotMatch(r.text,/八项对比/);
  assert.equal(r.image.readUInt32BE(16),1280);
  assert.match((await shipReport(player,'大和',{...deps,fetchShips:async id=>({[id]:[{ship_id:4276041424,pvp}]})})).text,/暂不评分/);
  assert.match((await shipReport(player,'大和',{...deps,fetchShips:async()=>({123:[]})})).text,/没有可见/);
});

test('带 wws 的 QQ 提及保留为目标', async t => {
  const sent = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    sent.resolve(JSON.parse(init.body));
    return Response.json({ retcode: 0 });
  });
  const result = await handleOneBot({ ...event, group_id: 19, user_id: 77, self_id: 5,
    raw_message: 'wws pk Alpha [CQ:at,qq=999999999999999]' }, {}, {});
  assert.equal(result.queued, true);
  assert.match((await sent.promise).message[0].data.text, /TA 还没绑定/);
});

test('wws help 发送 PNG，图片被拒后补发文字帮助', { timeout: 5000 }, async t => {
  const { helpCardSvg } = await import('../app/helpcard.js');
  const { renderPng } = await import('../app/card.js');
  const sent = Promise.withResolvers();
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const msg = JSON.parse(init.body).message[0];
    messages.push(msg);
    if (msg.type === 'image') return Response.json({ retcode: 1 });
    sent.resolve();
    return Response.json({ retcode: 0 });
  });
  const result = await handleOneBot({ ...event, group_id: 20, raw_message: 'wws help' }, {}, {
    renderHelp: commands => renderPng(helpCardSvg(commands)),
  });
  assert.equal(result.queued, true);
  await sent.promise;
  assert.match(messages[0].data.file, /^base64:\/\/iVBOR/);
  assert.match(messages[1].data.text, /wws me bind/);
});

test('WG 百科 504 退避，保留已有资料，冷却后恢复并保存', async () => {
  const { createMetaLoader } = await import('../app/shipmeta.js');
  let time = 0, calls = 0;
  const saved = [], waits = [], logs = [];
  const meta = { 1: { name: 'Existing' } };
  const ensure = createMetaLoader({
    meta, names: {}, base: 'https://example.org', now: () => time,
    save: data => saved.push(data), sleep: ms => waits.push(ms), warn: s => logs.push(s),
    request: async (url, options) => {
      calls++;
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(new URL(url).searchParams.get('ship_id'), '2');
      return calls <= 3
        ? Response.json({ status: 'error', error: { code: 504, message: 'SOURCE_NOT_AVAILABLE' } })
        : Response.json({ status: 'ok', data: { 2: { name: 'New', type: 'Cruiser', tier: 8 } } });
    },
  });
  assert.equal(await ensure([1, 2, 2], 'test-id'), 1);
  assert.equal(meta[1].name, 'Existing');
  assert.deepEqual(waits, [300, 600]);
  assert.match(logs[2], /SOURCE_NOT_AVAILABLE.*attempt=3/);
  assert.equal(saved.length, 0);
  assert.equal(await ensure([2]), 1);
  assert.equal(calls, 3);
  time += 61000;
  assert.equal(await ensure([2]), 0);
  assert.equal(saved[0][2].name, 'New');
  assert.equal(await ensure([1, 2]), 0);
  assert.equal(calls, 4);
});

test('百科批次部分返回、空条目、超时和后续恢复', async () => {
  const { createMetaLoader } = await import('../app/shipmeta.js');
  let calls = 0;
  const meta = {};
  const ensure = createMetaLoader({
    meta, names: {}, base: '', sleep: async () => {}, warn: () => {},
    request: async () => {
      if (++calls === 1) throw new DOMException('timeout', 'TimeoutError');
      return Response.json({ status: 'ok', data: { 1: null, 2: { name: 'New', type: 'Cruiser', tier: 8 } } });
    },
  });
  assert.equal(await ensure([1, 2]), 1);
  assert.equal(await ensure([1, 2]), 1);
  assert.equal(calls, 2);
  assert.equal(meta[2].name, 'New');
});

test('PR 3.0 anchors, 25% win rate, mode isolation and unbounded tail',async()=>{
  const {default:pr}=await import('../app/pr3.js');
  const {model,scoreOf,scoreAccount}=pr;
  model.score.forEach((s,i)=>assert.ok(Math.abs(scoreOf(s)-model.pr[i])<1e-6));
  assert.ok(scoreOf(model.score.at(-1)+1)>3200);
  assert.equal(scoreOf(-100),0);
  for(const modes of Object.values(model.weights)) for(const [beta] of Object.values(modes)){
    assert.ok(Math.abs(beta[0]-.25)<1e-6);
    assert.ok(Math.abs(beta.reduce((a,b)=>a+b)-1)<1e-6);
  }
  const sid=4276041424;
  const meta={[sid]:{type:'Battleship',tier:10}};
  const stat={battles:100,wins:60,damage_dealt:1e7,frags:100,damage_scouting:0,
    art_agro:0,torpedo_agro:0,survived_battles:45,battles_since_510:0};
  const run=split=>scoreAccount({ships:[{sid,b:100,wins:60,dmg:1e7,frags:100,split}],meta});
  assert.equal(run({rank_solo:stat}).T,null);
  const solo=run({pvp_solo:stat});
  assert.equal(solo.tiers[0].T,solo.ships[0].tShip);
  assert.deepEqual(solo.mix,[1,0,0]);
  assert.equal(solo.dims.scout,0);
  const svg=playerCardSvg({score:solo});
  for(const [key,label] of [['dmg','100,000'],['frags','1.00']]){
    for(const row of [solo.classes[0],solo.tiers[0]]) assert.equal(row.z[key],solo.dims[key]);
    const cells=svg.split('<text ').filter(t=>t.includes('>'+label+'</text>') && t.startsWith('x=') && t.split('>')[0].includes('fill="'+Q.z(solo.dims[key])+'"'));
    assert.equal(cells.length,2);
  }
  const result=run({pvp_solo:stat,pvp_div2:stat,pvp_div3:stat});
  result.mix.forEach((v,i)=>assert.ok(Math.abs(v-[.6,.25,.15][i])<1e-8));
  assert.ok(Number.isFinite(result.T));
});
test('V3 uses combined ship battles and the same prior in account and ship detail',async()=>{
  const {default:pr}=await import('../app/pr3.js');
  const {buildShipDetail}=await import('../app/shipdetail.js');
  const sid=4276041424, other=Number(Object.keys(pr.model.base).find(k=>+k!==sid));
  const meta={[sid]:{type:'Battleship',tier:10},[other]:{type:'Battleship',tier:9}};
  for(const n of [1,79,80,100]){
    const split={};
    for(const [j,b] of [Math.ceil(n/2),Math.floor(n/4),n-Math.ceil(n/2)-Math.floor(n/4)].entries()){
      split[['pvp_solo','pvp_div2','pvp_div3'][j]]={b,wins:0,dmg:70000*b,frags:b};
    }
    const row={sid,b:n,wins:0,dmg:70000*n,frags:n,split};
    const rows=[row,{sid:other,b:100,wins:70,dmg:1e7,frags:150}];
    const detail=buildShipDetail({row,rows,meta:meta[sid],allMeta:meta});
    const result=pr.scoreAccount({ships:rows,meta});
    assert.equal(detail.score.tShip,result.ships.find(s=>s.sid===sid).tShip);
    assert.equal(detail.score.tShip,result.tiers[0].T);
    if(n===1) assert.equal(detail.score.shrink,.75);
    if(n>=80) assert.equal(detail.score.shrink,1);
  }
});

test('战绩卡共用顶部基线、列位置和指标口径', async()=>{
  const {shipCard,recentCard}=await import('../app/cards/combat.js');
  const name='A&B<长昵称>'+ 'W'.repeat(30);
  const stats=[1,1,123456,2,3000,1];
  const ship=shipCard(name,{tier:10,zh:'大和',type:'Battleship'},
    {pvp:{battles:1,wins:1,damage_dealt:123456,frags:2,xp:3000}},null);
  const recent=recentCard(name,true,'UTC+8',{totals:[,,,,stats],modeRows:[{name:'排位'}],
    random:[],ranked:[{name:'彼得罗巴甫洛夫斯克'}]});
  const player=playerCardSvg({player:{name},score:{T:3000,classes:[{type:'Cruiser'}]}});
  const cards=[player,ship.svg,recent.svg];
  for(const svg of cards){
    assert.match(svg,/width="1280"/);
    assert.match(svg,/x="48" y="132" font-size="60"/);
    assert.match(svg,/x="48" y="212" width="1184"/);
    assert.match(svg,/x="48" y="324" width="1184"/);
    assert.match(svg,/A&amp;B&lt;长昵称&gt;/);
    assert.doesNotMatch(svg,/undefined|NaN|估算/);
  }
  const x=svg=>svg.match(/<text x="([^"]+)" [^>]*>场均击沉<\/text>/g).map(v=>v.split('"')[1]);
  assert.deepEqual(x(player),x(ship.svg));
  assert.deepEqual(x(player),x(recent.svg).slice(0,2));
  assert.match(recent.svg,/100.00%/);
  assert.match(recent.svg,/123,456/);
  assert.match(recent.text,/彼得罗巴甫洛夫斯克/);
  assert.doesNotMatch(recent.svg,/PR 3.0/);
});

test('四张对比与帮助卡统一版心，隐藏玩家不泄漏分数和差值',async()=>{
  const {pkCardSvg}=await import('../app/pkcard.js');
  const {helpCardSvg}=await import('../app/helpcard.js');
  const {commands,guide}=await import('../app/wws.mjs');
  const pk=pkCardSvg({a:{name:'Alpha',T:2020,dims:{wr:0.5}},
    b:{name:'Hidden',hidden:true,T:3987,dims:{wr:9.99},classes:[{type:'Cruiser',T:3999}]}});
  assert.doesNotMatch(pk,/3,987|3,999|9\.99|A − B|领先/);
  assert.match(pk,/战绩隐藏/);
  const full=helpCardSvg(commands,guide);
  assert.doesNotMatch(full,/最多列出 30 艘|keep/);
  for(const svg of [pk,valPkCardSvg(a,b),valuationCardSvg(a),helpCardSvg(commands),full]){
    assert.match(svg,/width="1280"/);
    assert.match(svg,/x="48" y="132" font-size="60"/);
    assert.match(svg,/translate\(1124 32\) scale\(0.9\)/);
    assert.doesNotMatch(svg,/undefined|Infinity|NaN|（估）/);
  }
});
