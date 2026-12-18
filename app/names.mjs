import {canKeep} from './bind.mjs';
import {catalog,findShips,editAlias} from './shipnames.js';
import {nameCard,directory} from './cards/names.js';
import {renderPng} from './card.js';

const pending=new Map();
export function cancelChoice(key){pending.delete(key);}
export function remember(key,selection){
  const item={...selection,until:Date.now()+30000};
  pending.set(key,item);
  setTimeout(()=>{if(pending.get(key)===item)pending.delete(key);},30000).unref();
}
export function takeChoice(key,raw,event){
  if(!/^[1-9]\d*$/.test(raw.trim())||Array.isArray(event.message)&&event.message.some(s=>s.type!=='text'))return;
  const item=pending.get(key);
  if(!item||Date.now()>=item.until)return;
  const sid=item.ids[Number(raw)-1];
  if(!sid)return;
  pending.delete(key);
  return {cmd:'choice',rest:String(sid),player:item.player,edit:item.edit};
}
async function render(page,deps,compact=false){
  try{return {text:page.text,image:await (deps.renderNames||renderPng)(page.svg,2,
    compact?{palette:true,colours:128,dither:0,effort:1}:{})};}
  catch(e){console.error('[names] render failed:',e.message);return {text:page.text};}
}
async function listing(ships,mode,query,deps,page){
  const pages=directory(ships,mode,query);
  if(page&&(!Number(page)||Number(page)>pages.length))return {text:'请输入 1 到 '+pages.length+' 之间的页码。'};
  if(page||pages.length===1)return render(pages[Number(page||1)-1],deps);
  const cards=[];
  for(const p of pages)cards.push(await render(p,deps,true));
  return {cards,mode};
}
export async function nameAction(cmd,rest,deps,userId,player,edit){
  const list=catalog(deps.shipMeta,deps.aliasFile);
  if(edit){
    if(!canKeep(userId))return {text:'只有授权用户可以增删共享俗名。'};
    const ship=list.find(s=>String(s.sid)===rest);
    if(!ship)return {text:'舰船资料已变更，请重新查询。'};
    return {text:editAlias(list,ship,edit.alias,edit.remove,deps.aliasFile)};
  }
  if(cmd==='name'){
    const page=/^(info|page)(?: (\d+))?$/i.exec(rest);
    if(!rest||page){
      const all=page?.[1].toLowerCase()==='info';
      return listing(all?list:list.filter(s=>s.aliases.length),all?'info':'aliases','',deps,page?.[2]);
    }
  }
  const hits=findShips(list,rest);
  // Resolve a multi-word ship name before interpreting the final token as an edit.
  if(cmd==='dename'||cmd==='name'&&!hits.length&&rest.includes(' ')){
    if(!canKeep(userId))return {text:'只有授权用户可以增删共享俗名。'};
    const i=rest.lastIndexOf(' ');
    const targets=i<0?[]:findShips(list,rest.slice(0,i),true);
    if(!targets.length)return {text:'请用原名、亚服或国服全名，再空一格填俗名。'};
    if(targets.length>1){
      const out=await listing(targets,'pick',rest,deps);
      return {...out,selection:{ids:targets.map(s=>s.sid),edit:{alias:rest.slice(i+1),remove:cmd==='dename'}}};
    }
    return {text:editAlias(list,targets[0],rest.slice(i+1),cmd==='dename',deps.aliasFile)};
  }
  if(!hits.length)return {text:'找不到该舰船，请核对舰名或使用 wws name info。'};
  if(hits.length>1){
    const out=await listing(hits,'pick',rest,deps);
    return {...out,selection:{ids:hits.map(s=>s.sid),player}};
  }
  if(player?.period)return deps.recent({player,userId,mode:'pvp',period:player.period,sid:String(hits[0].sid)});
  if(player)return deps.shipReport(player,String(hits[0].sid));
  return {...await render(nameCard(hits[0]),deps),copy:hits[0].zh};
}
