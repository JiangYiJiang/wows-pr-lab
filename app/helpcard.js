'use strict';
const {Card,C,layout,inner,inset,fit}=require('./ui/components');
const {type}=require('./cardui');
function wrap(line){
  const result=[];
  let part='';
  for(const token of line.match(/[a-zA-Z0-9_-]+|./gu)||[]){
    const next=part+token;
    if(part&&fit(next,type.body,inner-2*inset-32)!==next&&!/^[。，、？]/.test(token)){
      result.push(part.trim());
      part='';
    }
    part+=token;
  }
  return result.concat(part.trim());
}
function instructions(card,items){
  const blocks=items.map(([title,...body])=>[title,body.flatMap(wrap)]);
  const height=blocks.reduce((sum,[,lines])=>sum+86+lines.length*42,0);
  card.box(layout.pad,card.y,inner,height);
  for(const [i,[title,lines]] of blocks.entries()){
    const x=layout.pad+inset;
    if(i)card.box(x,card.y,inner-2*inset,1,C.line);
    card.text(x,card.y+48,title,'subtitle',title.startsWith('wws ')?C.cyan:C.text);
    lines.forEach((line,j)=>card.text(x,card.y+94+42*j,line,'body',C.dim));
    card.y+=86+lines.length*42;
  }
}
function helpCardSvg(commands,guide){
  const card=new Card('help');
  card.header(guide?'使用指南':'指令速查',guide?'wws help info':'wws help',
    guide?'一次发送一条指令，各项参数用空格分隔。':'把「昵称」换成游戏昵称，绑定后可用 me 代表自己。');
  if(guide){
    guide.forEach(([title,items],i)=>{
      card.section(title,String(i+1).padStart(2,'0')+' / '+String(guide.length).padStart(2,'0'));
      instructions(card,items);
    });
  }else{
    const examples=new Map(commands.map(([key,syntax,label])=>[key,['wws '+syntax.replace('<ID>','昵称').replace('<A>','me').replace('<B>','昵称'),label]]));
    const groups=[
      ['账号管理',['bind','binding','unbind']],
      ['战绩与估值',['me','player','info','ship','ships','rank','oper','cw','valuation']],
      ['近期战绩',['recent','history','rankHistory','shipHistory']],
      ['军团与服务器',['clan','online']],
      ['舰名与俗名',['search','name','aliases','directory']],
      ['双人对比',['pk','vpk']]
    ];
    for(const [title,keys] of groups){
      card.section(title);
      card.box(layout.pad,card.y,inner,keys.length*76);
      for(const [i,key] of keys.entries()){
        const [command,label]=examples.get(key);
        if(i)card.box(layout.pad+inset,card.y,inner-2*inset,1,C.line);
        card.text(layout.pad+inset,card.y+49,command,'subtitle',C.cyan);
        card.text(layout.width-layout.pad-inset,card.y+49,label,'body',C.text,true);
        card.y+=76;
      }
    }
    card.note('群友已绑定时，可用 wws @群友 或 wws pk me @群友 查询。');
    card.note('wws help info    查看完整指南与日期示例',C.cyan);
  }
  return card.finish().svg;
}
module.exports={helpCardSvg};
