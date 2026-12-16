import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseWws, helpWws, commands, guide } from '../app/wws.mjs';

test('详细指南与速查卡同宽，文字回退完整且不含隐藏指令', async () => {
  const { helpCardSvg } = await import('../app/helpcard.js');
  const { renderPng } = await import('../app/card.js');
  assert.deepEqual(parseWws('wws HELP info'),{cmd:'help',rest:'info'});
  assert.equal(parseWws('wws help info extra'),null);
  const heights=[];
  for (const detail of [null,guide]) {
    const svg=helpCardSvg(commands,detail);
    const text=helpWws('',!!detail);
    assert.ok(text.length<=1200);
    assert.doesNotMatch(svg+text,/keep/i);
    assert.match(svg,/wws help info/);
    if (detail) assert.match(text,/20261201-20261207/);
    const png=await renderPng(svg);
    assert.equal(png.readUInt32BE(16),1280);
    heights.push(png.readUInt32BE(20));
  }
  assert.ok(heights[1]>heights[0]);
});

test('recent 仅接受英文指令和指定的参数顺序', () => {
  assert.deepEqual(parseWws('wws recent keep on'),{cmd:'keep',rest:'on'});
  assert.doesNotMatch(helpWws()+JSON.stringify(commands),/keep/);
  for (const [text, rest] of [
    ['recent on','on'], ['recent off','off'], ['recent','me pvp 1'],
    ['me recent','me pvp 1'], ['me pvp recent 7','me pvp 7'],
    ['asia Alpha rank recent 20261201-20261207','Alpha rank 20261201-20261207']
  ]) assert.deepEqual(parseWws('wws '+text), {cmd:'recent',rest});
  for (const text of ['recent on','wws 近期','wws me recent on','wws me recent 0','wws asia Alpha recent -1'])
    assert.equal(parseWws(text),null);
});

test('近期记录开关、跨日差值、排位、PNG 和异常保护', async t => {
  const dir = fs.mkdtempSync(path.resolve('recent-test-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  process.env.BIND_FILE = path.join(dir,'bindings.json');
  const { setBinding } = await import('../app/bind.mjs');
  const { createRecent,windowFor,snapshot,difference } = await import('../app/recent.mjs');
  const player = setBinding('1',{id:12345,name:'Alpha'});
  let now = Date.parse('2026-12-02T04:00:00+08:00');
  const stats = n => ({battles:n,wins:n,frags:n,xp:100*n,damage_dealt:500*n,survived_battles:n});
  const ship = n => ({ship_id:1,pvp:stats(n*3),pvp_solo:stats(n),pvp_div2:stats(n),pvp_div3:stats(n),rank_solo:stats(n)});
  let n=1;
  const extraShips=[];
  const api = async () => ({12345:[ship(n),...extraShips]});
  const service = createRecent(api,{1:{zh:'大和'}},()=>now);
  const query = params => service.query({player,userId:'1',mode:'pvp',period:'7',...params});
  assert.match((await query({})).text,/尚未开启/);
  await query({action:'on'});
  now+=60000;
  assert.match((await query({})).text,/没有新增/);
  n=2;
  now+=86400000-60000;
  await service.tick();
  n=3;
  now+=60000;
  assert.match((await query({period:'1'})).text,/总体  3/);
  assert.match((await query({period:'2'})).text,/总体  6/);
  const r=await query({});
  assert.match(r.text,/总体  6  100.00%/);
  assert.match(r.text,/三排  2/);
  assert.match(r.text,/大和  6/);
  assert.equal(r.image.toString('ascii',1,4),'PNG');
  assert.match((await query({mode:'rank'})).text,/排位  2/);
  for(let id=2;id<=81;id++) extraShips.push({...ship(1),ship_id:id});
  const full=await query({});
  assert.match(full.text,/单船随机数据  81 艘/);
  assert.match(full.text,/单船排位数据  81 艘/);
  assert.match(full.text,/^81  3  /m);
  assert.equal(full.image.readUInt32BE(20),r.image.readUInt32BE(20)+2*80*64);
  assert.match((await query({mode:'rank'})).text,/^81  1  /m);
  extraShips.length=0;
  const { handleOneBot } = await import('../app/onebot.mjs');
  const sent = Promise.withResolvers();
  t.mock.method(globalThis,'fetch',async (_,options) => {
    sent.resolve(JSON.parse(options.body).message[0]);
    return Response.json({retcode:0});
  });
  await handleOneBot({post_type:'message',message_type:'private',user_id:1,raw_message:'wws me recent 7'},
    {},{recent:service.query});
  assert.equal((await sent.promise).type,'image');
  const replies=[];
  const done=Promise.withResolvers();
  const ready=Promise.withResolvers();
  globalThis.fetch.mock.mockImplementation(async (_,options)=>{
    replies.push(JSON.parse(options.body).message[0].data.text);
    if (replies.length===1) ready.resolve({text:'已开启'});
    else done.resolve();
    return Response.json({retcode:0});
  });
  await handleOneBot({post_type:'message',message_type:'group',group_id:878,user_id:1,raw_message:'wws recent on'},
    {},{recent:()=>ready.promise});
  await done.promise;
  assert.deepEqual(replies,['正在启动recent功能，稍等','已开启']);
  assert.match((await query({period:'20261202-20261202'})).text,/总体  3/);
  assert.throws(()=>windowFor('401',now));
  assert.throws(()=>windowFor('20260230-20260301',now));
  assert.throws(()=>snapshot([{...ship(1),pvp:null}],now));
  assert.throws(()=>difference(snapshot([ship(2)],1),snapshot([ship(1)],2),false));
  await query({action:'off'});
  assert.match((await query({})).text,/尚未开启/);
  const old = process.env.RECENT_KEEP_QQS;
  t.after(()=>{ if(old===undefined) delete process.env.RECENT_KEEP_QQS; else process.env.RECENT_KEEP_QQS=old; });
  process.env.RECENT_KEEP_QQS='11,2';
  const result = await handleOneBot({post_type:'message',message_type:'private',user_id:1,raw_message:'wws recent keep on'}, {}, {});
  assert.equal(result.skipped,'not-for-me');
  await assert.rejects(query({action:'keep-on'}));
  process.env.RECENT_KEEP_QQS='1,2';
  assert.match((await query({action:'keep-on'})).text,/长期保留已开启/);
  await query({action:'off'});
  now+=1000*86400000;
  const restarted = createRecent(api,{},()=>now);
  await restarted.tick();
  const first = path.join(dir,'recent','12345','20261202.json.gz');
  assert.ok(fs.existsSync(first));
  await query({action:'on'});
  assert.ok(fs.existsSync(first));
  await assert.rejects(query({userId:'3',period:'1001'}),/360/);
  assert.match((await query({period:'1001'})).text,/总体  3/);
  assert.match((await query({period:'1002'})).text,/总体  6/);
  assert.doesNotThrow(()=>windowFor('360',now));
  assert.throws(()=>windowFor('361',now));
  await query({action:'keep-off'});
  await query({action:'off'});
  now+=86400000;
  await restarted.tick();
  assert.ok(!fs.existsSync(first));
});

test('北京时间 04:00 切换游戏日，跨年与日期范围一致', async () => {
  const {windowFor,untilReset}=await import('../app/recent.mjs');
  const at=time=>Date.parse('2027-01-01T'+time+'+08:00');
  for (const time of ['01:00:00','03:59:59']) {
    assert.deepEqual(windowFor('1',at(time)),['20261231',null]);
    assert.deepEqual(windowFor('2',at(time)),['20261230',null]);
    assert.deepEqual(windowFor('20261231-20261231',at(time)),['20261231',null]);
  }
  for (const time of ['04:00:00','15:00:00']) {
    assert.deepEqual(windowFor('1',at(time)),['20270101',null]);
    assert.deepEqual(windowFor('2',at(time)),['20261231',null]);
    assert.deepEqual(windowFor('20261231-20261231',at(time)),['20261231','20270101']);
  }
  assert.equal(untilReset(at('03:59:59')),1000);
  assert.equal(untilReset(at('04:00:00')),86400000);
  assert.deepEqual(parseWws('wws me recent'),parseWws('wws me recent 1'));
});

test('四模式独立计分，排位专属舰船不进入随机战，缺失控场不补零', async()=>{
  const {report,snapshot}=await import('../app/recent.mjs');
  const {modeRows}=await import('../app/cards/modes.js');
  const sid=4276041424,meta={[sid]:{type:'Battleship',tier:10,zh:'大和'}};
  const stats=n=>({battles:n,wins:n,frags:n,xp:1300*n,damage_dealt:80000*n,survived_battles:n,
    damage_scouting:25000*n,art_agro:500000*n,torpedo_agro:400000*n,battles_since_510:n});
  const ship=(n,r)=>({ship_id:sid,pvp:stats(n),pvp_solo:stats(n),pvp_div2:stats(0),pvp_div3:stats(0),rank_solo:stats(r)});
  const rows=modeRows([ship(0,5)],meta);
  assert.equal(rows[0].T,undefined);
  assert.equal(rows[3].battles,5);
  assert.ok(Number.isFinite(rows[3].T));
  const start=snapshot([ship(1,1)],1);
  const run=(n,r)=>report('Alpha',false,start,snapshot([ship(n,r)],2),meta);
  const dual=run(3,5);
  assert.match(dual.text,/单排  2 /);
  assert.match(dual.text,/排位  4 /);
  assert.match(dual.text,/排位  取胜 .*控场 —/);
  assert.match(dual.text,/单船随机数据  1 艘  ·  计分 2 场/);
  assert.match(dual.text,/单船排位数据  1 艘  ·  计分 4 场/);
  assert.doesNotMatch(dual.svg,/NaN|undefined|Infinity|存活率/);
  assert.equal(dual.text.match(/PR (\d+)/)[1],run(3,1).text.match(/PR (\d+)/)[1]);
  assert.doesNotMatch(run(1,4).text,/单船随机数据/);
  assert.doesNotMatch(run(3,1).text,/单船排位数据/);
});
