import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {parseWws} from '../app/wws.mjs';
import {snapshot,report} from '../app/recent.mjs';
import {handleOneBot} from '../app/onebot.mjs';
import {filters,ranked,fleet} from '../app/battleviews.js';
import {build,online,renderReport} from '../app/reports.js';
import {renderPng} from '../app/card.js';
import {Card} from '../app/ui/components.js';
import {classPie} from '../app/ui/charts.js';
const require=createRequire(import.meta.url);
const meta=require('../app/data/shipmeta.json');
const player={id:10,name:'Alpha'};
test('舰种饼图支持空数据、单舰种整圆和超过半圆的扇区',()=>{
  for(const [values,expected] of [[[0,0],/暂无数据/],[[0,10],/100.00%/],[[8,2],/A165 165 0 1 1/]]){
    const card=new Card('info');
    classPie(card,values.map((battles,i)=>({name:String(i),battles})));
    const {svg}=card.finish();
    assert.match(svg,expected);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
  }
});
const sid=4276041424;
const p={battles:2,wins:2,damage_dealt:298000,frags:4,xp:3200,survived_battles:1};
const season={1032:{0:{rank_solo:p}},1020:{'-1':{rank_solo:p}}};
const account={seasons:season,rank_info:{1020:{1:{1:{rank_best:10,battles:0,max_stars_total:44},2:{rank_best:1,battles:40}}}}};
const fleetData=[{ship_id:sid,seasons:season}];
const s={ship_id:sid,pvp:p,pvp_solo:p,clan:p,oper_solo:p};
const deps={meta,fetchRaw:async()=>({allShips:[s]}),api:async route=>({10:{
  'seasons/shipstats':fleetData,'seasons/accountinfo':account,'ships/stats':[s],
  'clans/seasonstats':{seasons:[{...p,season_id:24}]}
}[route]})};
test('新指令兼容旧近期语法，不吞掉非法赛季和错误日期',()=>{
  for(const cmd of ['rank','ships','info','oper','cw','clan']){
    assert.equal(parseWws('wws me '+cmd).cmd,cmd);
    assert.equal(parseWws('wws asia Alpha '+cmd).target,'Alpha');
  }
  assert.equal(parseWws('wws me rank recent 30').cmd,'recent');
  assert.equal(parseWws('wws asia Alpha ship North Carolina recent 20261201-20261207').period,'20261201-20261207');
  for(const x of ['me rank s0','me rank -1','me ship 大和 recent 0','me info abc','me cw s14 other','online arg'])
    assert.equal(parseWws('wws '+x),null);
});
test('排位按累计值汇总，区分新旧赛季，晋级后未打仍显示最高段位',()=>{
  const view=ranked(account,fleetData,meta);
  assert.equal(view.total.battles,4);
  assert.equal(view.history[1].name,'S20 · 黄金 10');
  assert.equal(view.rating.dims.control,null);
  assert.equal(ranked(account,fleetData,meta,32).total.battles,2);
  assert.equal(ranked(account,[],meta,32).rating,null);
  assert.equal(ranked(account,fleetData,meta,31).total.battles,0);
});
test('组合筛选、分模式取数、零场和无基准舰船',()=>{
  const options=filters('9 10 战列 japan 单排 2+ pr');
  assert.ok(options.match(meta[sid]));
  assert.ok(!filters('10 dd usa').match(meta[sid]));
  assert.throws(()=>filters('whatever'));
  assert.equal(fleet([s],meta,options).summary.battles,2);
  assert.equal(fleet([s],meta,filters('3+')).rows.length,0);
  const r=fleet([{...s,ship_id:3}],meta,filters('')).rows[0];
  assert.equal(r.unrated,true);
  assert.equal(r.T,undefined);
});
test('单船近期只汇总目标船，缺失与无新增战斗可回退',()=>{
  const zero=Object.fromEntries(Object.keys(p).map(k=>[k,0]));
  const ship={...s,rank_solo:zero,pvp_div2:zero,pvp_div3:zero};
  const end=snapshot([ship,{...ship,ship_id:4282333168}],1000);
  const start={time:1,rows:{},scoring:{},modeStats:{}};
  const card=report('名称',false,start,end,meta,String(sid));
  assert.match(card.text,/总体  2  100.00%/);
  assert.doesNotMatch(card.text,/北卡罗来纳/);
  assert.match(report('名称',false,end,end,meta,String(sid)).text,/没有新增/);
});
test('真实渲染各类战绩表、零战斗与长名单分页',async()=>{
  for(const [cmd,rest] of [['rank',''],['rank','s32'],['oper',''],['cw','s24'],['cw',''],['ships','10 bb'],['search','10 bb japan']]){
    const out=await renderReport({cmd,rest,player},deps);
    assert.equal(out.image.readUInt32BE(16),1280);
    assert.doesNotMatch(out.text,/NaN|undefined|Infinity/);
  }
  const list=await build({cmd:'search',rest:''},deps);
  assert.ok(list.length>2);
  for(const page of list)assert.doesNotMatch(page.svg,/NaN|undefined/);
  assert.match(list.at(-1).text,new RegExp('第 '+list.length+' / '+list.length+' 页'));
  const empty=await renderReport({cmd:'rank',rest:'s31',player},deps);
  assert.match(empty.text,/没有符合/);
  const [long]=await build({cmd:'rank',rest:'',player:{...player,name:'W'.repeat(80)}},deps);
  assert.match(long.svg,/…/);
  assert.ok(long.text.includes('W'.repeat(80)));
  assert.equal((await renderPng(long.svg)).readUInt32BE(16),1280);
});
test('军团按公开玩家场次加权，不将隐藏战绩算作零胜率',async()=>{
  const api=async route=>({
    'clans/list':[{tag:'ABC',clan_id:1}],
    'clans/info':{1:{tag:'ABC',name:'A&B',members_count:2,members:[{account_id:3,account_name:'Player'},{account_id:4,account_name:'Hidden'}]}},
    'account/info':{3:{statistics:{pvp:p}},4:null}
  }[route]);
  const [card]=await build({cmd:'clan',tag:'abc'},{api});
  assert.match(card.text,/综合胜率 100.00%/);
  assert.match(card.text,/Hidden  —/);
  assert.match(card.svg,/A&amp;B/);
});
test('详细总表复用原战绩，百万级命中统计不截断，纪录显示舰船',async()=>{
  const detail={...p,main_battery:{shots:1487479,hits:601347},max_frags_ship_id:sid};
  const [card]=await build({cmd:'info',rest:'',player},{...deps,
    queryPlayer:async()=>({ok:true,player,score:{T:3100,tiers:[],ships:[]}}),
    fetchRaw:async()=>({info:{statistics:{pvp:detail}}})});
  assert.match(card.svg,/601347\/1487479/);
  assert.match(card.svg,/大和/);
  assert.match(card.svg,/3,100/);
  const png=await renderPng(card.svg);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[3840,2160]);
  assert.match(card.svg,/等级出场分布/);
  assert.match(card.svg,/舰种出场占比/);
  assert.doesNotMatch(card.svg,/VIII…/);
  assert.doesNotMatch(card.svg,/NaN|Infinity|undefined/);
});
test('在线人数拒绝跨服返回，单服超时不影响其他区',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.host.endsWith('.eu'))throw Error('timeout');
    return {ok:true,json:async()=>({status:'ok',data:{wows:[{server:'NA',players_online:2345}]}})};
  });
  const data=await online('test');
  assert.deepEqual(data.map(([,n])=>n),[null,null,2345]);
  const out=await renderReport({cmd:'online'},{getOnline:async()=>data});
  assert.match(out.text,/美服 2,345/);
});
test('OneBot 选船后保留近期区间与查询对象，指定军团不按昵称查找',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({retcode:0})}));
  const call=async raw_message=>{
    await handleOneBot({self_id:99,post_type:'message',message_type:'group',raw_message,user_id:99,group_id:11},{},{
      shipMeta:meta,renderNames:async()=>Buffer.from('png'),resolve:async nick=>nick===player.name?player:null,
      recent:q=>{calls.push(q);return {text:'ok'};},report:q=>{calls.push(q);return {text:'ok'};}
    });
    await new Promise(resolve=>setImmediate(resolve));
  };
  await call('wws asia Alpha ship 晴风 recent 7');
  await call('1');
  assert.equal(calls[0].period,'7');
  assert.equal(calls[0].player.id,10);
  assert.ok(calls[0].sid);
  await call('wws asia ABC clan');
  assert.equal(calls[1].tag,'ABC');
});
