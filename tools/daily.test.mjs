import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runDaily,dailyPR,weeklyReport} from '../app/daily.mjs';
import {periodScore} from '../app/pr3.js';
import {dailyCard} from '../app/dailycard.mjs';
import {renderPng} from '../app/card.js';

test('日报按单船累计差值使用新版估算，旧快照缺字段时不打分',()=>{
  const meta={4276041424:{type:'Cruiser',slug:'test',tier:10}};
  const refs={sigma:{},calibration:{sortedZ:[-1,0,1]},baseline:{test:{
    dmg:70000,wr:50,scout:5000,pot:1000000,cap:2,frags:1,surv:40}}};
  const a={rows:{4276041424:[[4]]},scoring:{4276041424:[[20000,3000000,5]]}};
  const b={scoring:{4276041424:[[32000,5000000,9]]}};
  const list=[['4276041424',[2,1,140000,2,2500,1]]];
  const expected=periodScore([{sid:4276041424,b:2,wins:1,dmg:140000,frags:2,xp:2500,surv:1,
    scout:12000,pot:2000000,cap:4}],meta);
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
  for(let d=16;d<=21;d++){
    now+=86400000;
    await tick();
  }
  assert.equal(sent,8);
  await tick();
  assert.equal(sent,8);
  assert.equal(fs.readdirSync(path.join(root,'123456')).length,8);
});

test('周报逐日统计胜率，缺失日期断线，整周按累计差值统计',()=>{
  const days=Array.from({length:8},(_,i)=>{
    const v=[i*2,i,0,0,0,0],z=v.map(()=>0);
    return {key:String(20261214+i),data:i===3?{}:{1:{rows:{1:[v,v,z,z,z]}}}};
  });
  const report=weeklyReport(new Map([['1','Test']]),days);
  assert.deepEqual(report.trend.map(d=>d.wr),[50,50,null,null,50,50,50]);
  assert.equal(report.rows[0].total[0],14);
});

test('日报模拟卡片与无出击日',async()=>{
  const rows=['Sailor_01','BlueOcean','Captain_03','NorthStar'].map((name,i)=>{
    const total=[12-i*2,8-i*2,880000-i*150000,10-i*2,16600-i*3000,0];
    return {name,total,pr:[2256,1921,1456,865][i],modes:[[3],[3],[4-i],[2-i+Number(i===3)]],ships:[[1,total]],start:Date.parse('2026-12-14T04:00:00+08:00'),end:Date.parse('2026-12-15T04:00:00+08:00')};
  });
  rows[3].modes=[[2],[2],[1],[1]];
  const {svg}=dailyCard('20261214',{rows,missing:1,idle:1},{1:{zh:'大和'}});
  assert.match(svg,/55\.56%/);
  assert.match(svg,/平均 PR/);
  assert.match(svg,/1,625/);
  assert.doesNotMatch(svg,/出击分布|今日邀约|热门舰船/);
  const img=await renderPng(svg);
  assert.equal(img.readUInt32BE(16),1280);
  if(process.env.DAILY_PREVIEW) fs.writeFileSync(process.env.DAILY_PREVIEW,img);
  const trend=[1450,1870,1695,2150,1890,2310,2010].map((pr,i)=>({
    key:String(20261214+i),pr,wr:[51,63,48,57,52,71,59][i]}));
  const week=dailyCard('20261220',{rows,trend});
  assert.match(week.svg,/本周高光/);
  assert.match(week.svg,/最多场次/);
  assert.doesNotMatch(week.svg,/今日高光|WWS日报/);
  const weekly=await renderPng(week.svg);
  assert.equal(weekly.readUInt32BE(16),1280);
  if(process.env.WEEK_PREVIEW) fs.writeFileSync(process.env.WEEK_PREVIEW,weekly);
  assert.match(dailyCard('20261214',{rows:[],missing:0,idle:3},{}).svg,/没有新增/);
});
test('V3 period scoring combines raw totals, keeps 500/N and blends Recent only',()=>{
  const sid=4276041424,meta={[sid]:{type:'Battleship',tier:10}};
  const row=(b,wins)=>({sid,b,wins,dmg:b*82000,frags:b,scout:15000*b,pot:b*1e6,surv:0});
  for(const n of [1,2,79,80,200,400,500]){
    const a=periodScore([row(n,0)],meta);
    const b=periodScore([row(n,1)],meta);
    assert.ok(Math.abs(b.value-a.value-500/n)<1e-8);
    assert.equal(b.longWeight,0);
    if(n>1) assert.ok(Math.abs(periodScore([row(1,1),row(n-1,0)],meta).value-b.value)<1e-8);
  }
  for(const [n,w] of [[200,0],[250,.15625],[300,.5],[350,.84375],[400,1]]){
    assert.equal(periodScore([row(n,0)],meta,true).longWeight,w);
  }
  assert.equal(periodScore([row(1,0)],{}),null);
});

test('周报折线在缺失日断开，空值不作零分',()=>{
  const trend=[1250,1460,null,1710,1800,null,1500].map((pr,i)=>({
    key:String(20261214+i),pr,wr:pr===null?null:55
  }));
  const {svg}=dailyCard('20261220',{rows:[],trend});
  const paths=[...svg.matchAll(/<path d="([^"]+)" stroke="[^"]+" stroke-width="5"/g)];
  assert.equal(paths.length,2);
  for(const [,d] of paths)assert.equal(d.match(/M/g).length,3);
  assert.doesNotMatch(svg,/NaN|Infinity|undefined|（估）/);
});
