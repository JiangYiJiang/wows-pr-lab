'use strict';
const fs=require('node:fs');
const path=require('node:path');
const cn=require('./data/names_zh_cn.json');
const meta=require('./data/shipmeta.json');
const extra=require('./data/ship-search.json');
const seeds={3750705136:['7234'],4180621136:['2234'],3751753712:['麻省'],4181669712:['黎姐']};
const defaultFile=path.join(__dirname,'../data/ship-aliases.json');
const normalize=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function read(file){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}
  catch(e){if(e.code!=='ENOENT')throw e;return {};}
}
function catalog(data=meta,file=process.env.SHIP_ALIAS_FILE||defaultFile){
  const saved=read(file);
  return Object.entries({...extra,...data}).map(([id,m])=>({
    ...m,sid:Number(id),cn:cn[m.idStr],aliases:saved[id]??seeds[id]??[]
  })).sort((a,b)=>b.tier-a.tier||String(a.zh).localeCompare(String(b.zh),'zh-Hans'));
}
function findShips(list,query,officialOnly=false){
  const key=normalize(query);
  if(!key)return [];
  const literal=[],exact=[],alias=[],partial=[];
  for(const s of list){
    if(!officialOnly&&(String(s.sid)===query||normalize(s.idStr)===key))return [s];
    const names=[s.name,s.zh,s.cn].filter(Boolean);
    if(names.some(n=>n.toLowerCase()===query.toLowerCase()))literal.push(s);
    else if(names.some(n=>normalize(n)===key))exact.push(s);
    else if(!officialOnly){
      if(s.aliases.some(n=>normalize(n)===key)||normalize(s.slug)===key)alias.push(s);
      else if([...names,s.slug,...s.aliases].some(n=>normalize(n).includes(key)))partial.push(s);
    }
  }
  return [literal,exact,alias,partial].find(g=>g.length)||[];
}
function matchShip(name,data){
  const hits=findShips(catalog(data),name);
  if(hits.length===1)return hits[0];
  return {error:hits.length?'匹配到多艘舰船，请输入完整舰名或数字 ID。':'找不到该舰船，请核对舰名或使用 wws name info。'};
}
// Read-modify-write is synchronous inside the single OneBot process. Empty arrays override defaults.
function editAlias(list,ship,alias,remove,file=process.env.SHIP_ALIAS_FILE||defaultFile){
  const key=normalize(alias);
  if(!key||Array.from(alias).length>24||!/^[\p{L}\p{M}\p{N}_.·-]+$/u.test(alias)||['info','page'].includes(key))
    return '俗名限 1～24 个字符，可用文字、数字、下划线、点或短横线。info 和 page 为保留词。';
  const index=ship.aliases.findIndex(n=>normalize(n)===key);
  if(remove&&index<0)return '这艘船没有绑定该俗名。';
  if(!remove){
    if(index>=0)return '这艘船已绑定该俗名。';
    if(list.some(s=>[s.zh,s.name,s.cn,s.slug,s.idStr,String(s.sid)].some(n=>normalize(n)===key)))
      return '俗名与已有正式舰名或编号冲突。';
  }
  const saved=read(file);
  saved[ship.sid]=remove?ship.aliases.filter((_,i)=>i!==index):[...ship.aliases,alias];
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+'.tmp',JSON.stringify(saved,null,2)+'\n',{mode:0o600});
  fs.renameSync(file+'.tmp',file);
  return (remove?'已删除':'已添加')+'「'+(ship.zh||ship.name)+'」的全群共享俗名「'+alias+'」。';
}
module.exports={catalog,findShips,matchShip,editAlias};
