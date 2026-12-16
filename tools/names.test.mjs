import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {catalog,findShips} from '../app/shipnames.js';
import {directory,nameCard} from '../app/cards/names.js';
import {nameAction,remember,takeChoice} from '../app/names.mjs';
import {handleOneBot} from '../app/onebot.mjs';
import {renderPng} from '../app/card.js';

fs.mkdirSync('data',{recursive:true});
const dir=fs.mkdtempSync('data/names-test-');
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const list=catalog(undefined,dir+'/empty.json');
const deps={aliasFile:dir+'/aliases.json',renderNames:async svg=>Buffer.from(svg)};
test('三种舰名、简称、联动、数字与预设俗名',()=>{
  assert.ok(list.length>=1037&&list.every(s=>s.zh&&s.cn&&s.name));
  for(const [q,zh] of Object.entries({'鲸':'大和',Yamato:'大和','[Yamato]':'[大和]',莱戈洛:'阿蒂略·莱戈洛',巴赞:'阿尔瓦罗·德·巴赞',阿连德:'伊格纳西奥·阿连德',
    7234:'奇尔沙治',2234:'阿尔萨斯',麻省:'马萨诸塞',黎姐:'黎塞留',雪风:'AL雪风',蒙彼利埃:'AL蒙彼利埃',希佩尔:'希佩尔上将','希佩尔海军上将':'希佩尔上将'}))
    assert.deepEqual(findShips(list,q).map(s=>s.zh),[zh],q);
  for(const q of ['海因里希','晴风'])assert.equal(findShips(list,q).length,2);
});
test('权限、跨调用持久化、仅全名可维护、同俗名冲突与预设删除',async()=>{
  process.env.RECENT_KEEP_QQS='90001';
  const run=(rest,cmd='name',user='90001')=>nameAction(cmd,rest,deps,user);
  assert.match((await run('鲸 大船','name','90002')).text,/授权/);
  assert.equal((await run('North Carolina')).copy,'北卡罗来纳');
  for(const target of ['黎姐','7234','巴赞','PJSB018','4276041424'])assert.match((await run(target+' 小测试')).text,/全名/);
  assert.ok(!fs.existsSync(deps.aliasFile));
  assert.match((await run('North Carolina 小测试')).text,/已添加/);
  assert.equal((await run('小测试','name','90002')).copy,'北卡罗来纳');
  assert.match((await run('鲸 小测试')).text,/已添加/);
  assert.equal((await run('小测试')).selection.ids.length,2);
  assert.match((await run('大和 小测试','dename','90002')).text,/授权/);
  assert.match((await run('大和 小测试','dename')).text,/已删除/);
  assert.match((await run('黎塞留 黎姐','dename')).text,/已删除/);
  assert.match((await run('黎姐')).text,/找不到/);
  const same=await run('施里芬 测试别名');
  assert.match(same.text,/PGSB920/);
  assert.match(same.text,/PGSB210/);
  assert.equal(same.selection.ids.length,2);
});
test('完整目录分页无丢行，长别名和缺失值可渲染',async()=>{
  const pages=directory(list,'info');
  assert.equal(pages.length,Math.ceil(list.length/48));
  assert.equal(pages.reduce((sum,p)=>sum+p.text.split('\n').length-4,0),list.length);
  const long=nameCard({...list[0],cn:null,aliases:['W'.repeat(24),'测'.repeat(24),'长名称末尾']});
  assert.match(long.svg,/长名称末尾/);
  for(const card of [long,pages[0],pages.at(-1)]){
    assert.doesNotMatch(card.svg,/undefined|NaN|…/);
    assert.equal((await renderPng(card.svg)).readUInt32BE(16),1280);
  }
});
test('仅在 30 秒内接收纯数字且只能选一次',t=>{
  let now=0;
  t.mock.method(Date,'now',()=>now);
  remember('k',{ids:[1]});
  now=29999;
  assert.equal(takeChoice('k','1',{message:[{type:'image'}]}),undefined);
  assert.equal(takeChoice('k','1',{}).rest,'1');
  assert.equal(takeChoice('k','1',{}),undefined);
  remember('k',{ids:[1]});
  now+=30000;
  assert.equal(takeChoice('k','1',{}),undefined);
});
test('OneBot 选船隔离、复制消息、保留战绩查询目标及合并转发',async t=>{
  const sent=[];
  let rejectForward=false;
  t.mock.method(globalThis,'fetch',async (url,r)=>{
    sent.push({url,...JSON.parse(r.body)});
    return {ok:true,json:async()=>({retcode:rejectForward&&url.endsWith('forward_msg')?1:0})};
  });
  const call=async(raw_message,user_id=42,group_id=12)=>{
    const result=await handleOneBot({self_id:99,post_type:'message',message_type:'group',raw_message,user_id,group_id},{},
      {...deps,shipReport:(p,sid)=>({text:p.nick+' '+sid})});
    await new Promise(resolve=>setImmediate(resolve));
    return result;
  };
  await call('wws name 晴风');
  assert.equal(sent[0].message[0].type,'image');
  assert.equal(sent[1].message[0].data.qq,'42');
  assert.match(sent[1].message[1].data.text,/30/);
  for(const args of [['1',43],['1',42,13],['3'],['1 好'],['[CQ:at,qq=99]1']])assert.ok((await call(...args)).skipped);
  await call('2');
  assert.equal(sent[2].message[0].type,'image');
  assert.equal(sent[3].message[0].data.text,'HSF晴风II');
  await call('wws asia Nick ship 晴风');
  await call('1');
  assert.equal(sent.at(-1).message[0].data.text,'Nick '+findShips(list,'晴风')[0].sid);
  await call('wws name info');
  assert.match(sent.at(-1).url,/send_group_forward_msg/);
  assert.equal(sent.at(-1).messages.length,Math.ceil(list.length/48));
  rejectForward=true;
  await call('wws name info');
  assert.match(sent.at(-1).message[0].data.text,/wws name info 2/);
  await call('wws name info 2');
  const file=sent.at(-1).message[0].data.file;
  assert.match(Buffer.from(file.slice(9),'base64').toString(),/第 2 \/ /);
});
