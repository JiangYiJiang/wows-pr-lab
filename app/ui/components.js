'use strict';
const {C,layout,frame,type:fonts}=require('../cardui');
const {Q,rainbow,tierOf,nextTier}=require('./ratings');
const {width:W,pad:P,gap:G,radius:R}=layout;
const inner=W-2*P, inset=24, step=40;
const bold=new Set(['title','hero','metric','section','subtitle']);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const fmt=(v,d=0)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const pct=v=>Number.isFinite(v)?fmt(v,2)+'%':'—';
const signed=v=>Number.isFinite(v)?(v>=0?'+':'')+fmt(v,2):'—';
const stamp=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ');
const labels={battles:'总场次',winrate:'胜率',avgDamage:'场均伤害',avgFrags:'场均击沉',avgXp:'场均经验',survival:'存活率',T:'PR'};
function metric(key,r){
  const v=r[key];
  if(!Number.isFinite(v)||r.unrated&&key==='T')return ['—',C.dim];
  const colors={battles:Q.battles,winrate:Q.wr,avgXp:Q.xp,T:Q.score,survival:x=>rainbow(x/80),
    avgDamage:x=>Number.isFinite(r.z?.dmg)?Q.z(r.z.dmg):rainbow((x-20000)/100000),
    avgFrags:x=>Number.isFinite(r.z?.frags)?Q.z(r.z.frags):rainbow(x/2)};
  const s=['winrate','survival'].includes(key)?pct(v):fmt(v,key==='avgFrags'?2:0);
  return [s,r.unrated?C.dim:colors[key](v)];
}
const stats=['battles','winrate','avgDamage','avgFrags','avgXp'];
function fit(value,size,max){
  const chars=Array.from(String(value));
  const measure=c=>size*(/[^ -~]/.test(c)?1.04:/[MW@%]/.test(c)?1.14:/[il. ,:]/.test(c) ? .4 : /[0-9]/.test(c) ? .64 : .79);
  let width=0;
  for(const c of chars)width+=measure(c);
  if(width<=max)return value;
  while(chars.length&&width+size>max)width-=measure(chars.pop());
  return chars.join('')+'…';
}
function splitName(value,max){
  const name=String(value);
  if(fit(name,fonts.body,max)===name)return [name];
  const chars=Array.from(name);
  // 优先平衡两行，在下划线或空格处换行。
  const options=[];
  for(let i=1;i<chars.length;i++){
    const a=chars.slice(0,i).join(''),b=chars.slice(i).join('');
    if(fit(a,fonts.body,max)===a&&fit(b,fonts.body,max)===b)
      options.push({parts:[a,b],cost:Math.abs(chars.length/2-i)-(/[_ -]$/.test(a)?2:0)});
  }
  if(options.length)return options.sort((a,b)=>a.cost-b.cost)[0].parts;
  const first=fit(name,fonts.body,max).slice(0,-1);
  return [first,name.slice(first.length)];
}
function pages(rows,draw,size=64){
  const count=Math.ceil(rows.length/size);
  return Array.from({length:count},(_,i)=>draw(rows.slice(i*size,(i+1)*size),
    count>1?'    ·    第 '+(i+1)+' / '+count+' 页':'',i));
}
class Card{
  constructor(kind){this.kind=kind;this.y=0;this.parts=[];this.lines=[];}
  text(x,y,value,role='body',color=C.text,end=false,max=inner,heavy=bold.has(role)){
    const size=fonts[role];
    this.parts.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${heavy?700:400}" fill="${color}" text-anchor="${end==='middle'?'middle':end?'end':'start'}">${esc(fit(value,size,max))}</text>`);
  }
  box(x,y,w,h,fill=C.card,r=R,opacity=1){
    this.parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" opacity="${opacity}"/>`);
  }
  header(title,kind,meta,realm='ASIA'){
    this.text(P,56,'WOWS   /   '+realm+'      ·      '+kind,'caption',C.cyan,false,inner-148,true);
    this.text(P,132,title,'title',C.text,false,inner-148);
    this.text(P,180,meta,'caption',C.dim);
    this.lines.push(title+' · '+kind,meta);
    this.y=212;
  }
  banner(score,note='',width=inner){
    const y=this.y,valid=Number.isFinite(score),tier=valid?tierOf(score):null;
    const paint=tier?.color||C.dim,ink=tier?.rainbow?C.bg1:paint;
    const label=tier?.zh||'暂不评分',detail=valid?nextTier(score).text:note;
    this.box(P,y,width,96,paint,R,tier?.rainbow?1:.14);
    this.box(P,y+16,6,64,paint,3);
    this.text(P+inset,y+61,label,'section',ink);
    this.text(P+214,y+57,detail,'caption',tier?.rainbow?C.bg1:C.dim,false,Math.min(560,width-590));
    this.text(P+width-260,y+58,valid?'PR 3.0':'','label',tier?.rainbow?C.bg1:C.dim,true);
    this.text(P+width-inset,y+66,fmt(score),'hero',ink,true);
    this.lines.push(valid?label+'  PR '+score:label+'  '+note);this.y+=96+G;
  }
  panels(count,height,draw){
    const width=(inner-G*(count-1))/count;
    for(let i=0;i<count;i++){
      const x=P+i*(width+G);
      this.box(x,this.y,width,height);
      draw(i,x+inset,this.y,width-2*inset);
    }
    this.y+=height;
  }
  grid(cells,columns,large=false){
    const w=inner/columns,h=large?132:108;
    this.box(P,this.y,inner,h*Math.ceil(cells.length/columns));
    cells.forEach(([label,value,color],i)=>{
      const x=P+w*(i%columns),y=this.y+Math.floor(i/columns)*h;
      if(i%columns)this.box(x,y+inset,1,h-2*inset,C.line2,0);
      this.text(x+inset,y+43,label,'label',C.dim);
      const font=large?'metric':'section';
      this.text(x+inset,y+(large?104:88),value,font,color,false,w-inset);
    });
    this.lines.push(cells.map(([l,v])=>l+' '+v).join('  '));this.y+=h*Math.ceil(cells.length/columns);
  }
  metrics(row){this.grid(stats.map(k=>[labels[k],...metric(k,row)]),5,true);}
  section(title,aside=''){
    this.y+=step;
    this.box(P,this.y+5,6,34,C.cyan,3);
    this.text(P+22,this.y+35,title,'section');
    this.text(W-P,this.y+32,aside,'caption',C.dim,true,inner/2);
    this.y+=48+G;this.lines.push([title,aside].filter(Boolean).join('  '));
  }
  table(head,weights,rows,{rowHeight=64,wrapNames=true}={}){
    const w=weights.map(n=>inner*n/weights.reduce((a,b)=>a+b));
    const h=rowHeight;
    // 长舰名按完整字符拆成两行，数值保持整行垂直居中。
    const nameWidth=w[0]-2*inset;
    const lines=rows.map(([name])=>wrapNames?splitName(name,nameWidth):[name]);
    this.box(P,this.y,inner,h*(1+rows.length)+lines.filter(l=>l.length>1).length*36);
    [head,...rows].forEach((row,i)=>{
      let x=P;
      const y=this.y,wrap=i&&lines[i-1].length>1;
      const height=wrap?h+36:h;
      if(i&&i%2)this.box(P,y,inner,height,C.card,0);
      row.forEach((cell,j)=>{
        const [v,color]=Array.isArray(cell)?cell:[cell,i?C.text:C.dim];
        if(!j&&wrap){
          lines[i-1].forEach((line,k)=>this.text(x+inset,y+42+k*36,line,'body',color,false,nameWidth));
        }else{
          this.text(j?x+w[j]-inset:x+inset,y+height/2+10,v,i?'body':'label',color,!!j,j?w[j]-12:nameWidth,!!(i&&j));
        }
        x+=w[j];
      });
      this.y+=height;
      this.lines.push(row.map(c=>Array.isArray(c)?c[0]:c).join('  '));
    });
  }
  battles(first,rows,pr=false,survival=false,options){
    const cols=[...stats,...(pr?['T']:[]),...(survival?['survival']:[])];
    const widths={battles:135,T:150,winrate:154,avgDamage:182,avgFrags:156,avgXp:156,survival:150};
    this.table([first,...cols.map(k=>labels[k])],[275,...cols.map(k=>widths[k])],
      rows.map(r=>[r.name,...cols.map(k=>metric(k,r))]),options);
  }
  shares(data,total,padding=0){
    const left=P+196,width=inner-394;
    for(const [name,n] of data){
      const share=Number.isFinite(n)&&total>0?n/total:null;
      this.text(P+padding,this.y+38,name,'body',C.text,false,180);
      this.box(left,this.y+18,width,20,C.line,10);
      if(share>0)this.box(left,this.y+18,width*share,20,C.cyan,10);
      this.text(W-P-padding,this.y+38,share===null?'—':pct(100*share),'body',share===null?C.dim:C.text,true);
      this.y+=66;
    }
  }
  note(value,color=C.dim){
    this.text(P,this.y+44,value,'caption',color);this.y+=52;this.lines.push(value);
  }
  finish(){return {svg:frame(this.kind,this.y+P,this.parts.join('')),text:this.lines.join('\n')};}
}
module.exports={Card,pages,C,Q,fmt,pct,signed,stamp,stats,layout,fit,splitName,inner,inset,metric};
