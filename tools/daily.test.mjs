import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runDaily,dailyPR} from '../app/daily.mjs';
import {scoreAccount} from '../app/scorer.js';
import {dailyCard} from '../app/dailycard.mjs';
import {renderPng} from '../app/card.js';

test('日报按单船累计差值复用旧评分，旧快照缺字段时不打分',()=>{
  const meta={1:{type:'Cruiser',slug:'test',tier:10}};
  const refs={sigma:{},calibration:{sortedZ:[-1,0,1]},baseline:{test:{
    dmg:70000,wr:50,scout:5000,pot:1000000,cap:2,frags:1,surv:40}}};
  const a={rows:{1:[[4]]},scoring:{1:[[20000,3000000,5]]}};
  const b={scoring:{1:[[32000,5000000,9]]}};
  const list=[['1',[2,1,140000,2,2500,1]]];
  const expected=scoreAccount({meta,ships:[{sid:1,b:2,wins:1,dmg:140000,frags:2,xp:2500,surv:1,
    scout:12000,pot:2000000,cap:4}]},refs);
  assert.equal(dailyPR(a,b,list,[],meta,refs),expected.T);
  assert.equal(dailyPR({},b,list,[],meta,refs),null);
});

test('日报只发白名单，去重绑定，首日建基准，跨日只发一次',async t=>{
  const root=fs.mkdtempSync(path.resolve('daily-test-'));
  const prev=process.env.WWS_DAILY_GROUPS;
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});if(prev===undefined)delete process.env.WWS_DAILY_GROUPS;else process.env.WWS_DAILY_GROUPS=prev;});
  let now=Date.parse('2026-12-14T15:00:00+08:00'), calls=0, sent=0;
  const lookup=qq=>qq==='3'?null:{id:12345,name:'Example',region:'asia'};
  const call=async (action,body)=>{
    assert.equal(body.group_id,123456);
    if(action==='get_group_member_list')return {retcode:0,data:[1,2,3].map(user_id=>({user_id}))};
    assert.equal(action,'send_group_msg');
    assert.equal(body.message[0].type,'image');
    sent++;
    return {retcode:0};
  };
  const capture=async ()=>{
    const v=[++calls,1,100,1,100,0],z=v.map(()=>0);
    return {time:now,rows:{1:[v,v,z,z,z]}};
  };
  const tick=()=>runDaily(capture,{},{root,clock:()=>now,lookup,call});
  process.env.WWS_DAILY_GROUPS='';
  await tick();
  assert.equal(calls,0);
  process.env.WWS_DAILY_GROUPS='123456';
  await tick();
  assert.equal(calls,1);
  assert.equal(sent,0);
  now=Date.parse('2026-12-15T04:00:00+08:00');
  await Promise.all([tick(),tick()]);
  await tick();
  assert.equal(calls,2);
  assert.equal(sent,1);
});

test('日报模拟卡片与无出击日',async()=>{
  const rows=['Sailor_01','BlueOcean','Captain_03','NorthStar'].map((name,i)=>{
    const total=[12-i*2,8-i*2,880000-i*150000,10-i*2,16600-i*3000,0];
    return {name,total,pr:[2256,1921,1456,865][i],modes:[[3],[3],[4-i],[2-i+Number(i===3)]],ships:[[1,total]],start:Date.parse('2026-12-14T04:00:00+08:00'),end:Date.parse('2026-12-15T04:00:00+08:00')};
  });
  rows[3].modes=[[2],[2],[1],[1]];
  const {svg}=dailyCard('20261214',{rows,missing:1,idle:1},{1:{zh:'大和'}});
  assert.match(svg,/55.6%/);
  assert.match(svg,/平均PR/);
  assert.match(svg,/1625/);
  assert.doesNotMatch(svg,/出击分布|今日邀约|热门舰船/);
  const img=await renderPng(svg);
  assert.equal(img.readUInt32BE(16),1280);
  if(process.env.DAILY_PREVIEW) fs.writeFileSync(process.env.DAILY_PREVIEW,img);
  assert.match(dailyCard('20261214',{rows:[],missing:0,idle:3},{}).svg,/没有新增/);
});
