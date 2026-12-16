'use strict';
const {Card,C}=require('../ui/components');
const {nameTable}=require('../ui/name-table');
const kinds={Destroyer:'驱逐舰',Battleship:'战列舰',Cruiser:'巡洋舰',AirCarrier:'航空母舰',Submarine:'潜艇'};
const labels=['原名','亚服译名','国服译名','俗名'];
const fields=s=>[s.name||'—',s.zh||'—',s.cn||'—',s.aliases.join('、')||'—'];
function nameCard(s){
  const card=new Card('names');
  card.header(s.zh||s.name,'舰名查询',[s.tier+' 级',kinds[s.type]||s.type,s.idStr,'ID '+s.sid].join('    ·    '));
  nameTable(card,['名称类型','舰船名称'],[222,962],fields(s).map((v,i)=>[labels[i],v]),[1]);
  return card.finish();
}
function directory(list,mode,query=''){
  const choices=mode==='pick',short=mode==='aliases';
  const title=choices?'选择舰船':short?'舰船俗名':'舰船名录';
  const seen=new Set(),duplicates=new Set();
  for(const s of list){
    if(seen.has(s.zh))duplicates.add(s.zh);
    seen.add(s.zh);
  }
  const limit=48,total=Math.max(1,Math.ceil(list.length/limit)),pages=[];
  for(let i=0;i<total;i++){
    const card=new Card('names'),start=i*limit;
    const rows=list.slice(start,start+limit).map((s,j)=>{
      const [original,zh,china,aliases]=fields(s);
      const asia=duplicates.has(zh)?zh+' · '+s.tier+'级 '+(s.idStr||s.sid):zh;
      if(short)return [asia,aliases];
      return choices?[String(start+j+1),asia,original,china]:[original,asia,china,aliases];
    });
    card.header(title,choices?'匹配结果':'wws name'+(short?'':' info'),
      (choices?'「'+query+'」   ·   ':'')+'共 '+list.length+' 艘    ·    第 '+(i+1)+' / '+total+' 页');
    if(choices)nameTable(card,['编号','亚服译名','原名','国服译名'],[106,344,390,344],rows,[0,1]);
    else if(short)nameTable(card,['亚服译名','俗名'],[500,684],rows,[1]);
    else nameTable(card,labels,[342,302,302,238],rows,[1]);
    if(!list.length)card.note('暂无已绑定的俗名。');
    if(choices)card.note('请在 30 秒内回复目标舰船的编号。',C.cyan);
    else if(total>1)card.note('单页查看    wws name '+(short?'page':'info')+' '+(i+1<total?i+2:1),C.cyan);
    pages.push(card.finish());
  }
  return pages;
}
module.exports={nameCard,directory};
