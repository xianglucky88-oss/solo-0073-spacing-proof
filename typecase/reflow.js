import {tokenize,prepareSection} from './tokenize.js';
import {placeLine} from './position.js';
import {alignLine} from './align.js';
import {lineSpacing} from './line-space.js';
import {contact} from './contact.js';
import {makeInkCache,rowInk,lineInkBox,inkFits,rowsTouch} from './ink.js';

const EPS=1e-9,MAX_ROWS=5;

// 放置并对齐一行字形（调用方已剔除分隔空格），返回行内位置、对齐偏移与墨迹。
function buildRow(font,glyphList,measure,align,kerning,inkAt){
  const placed=placeLine(font,glyphList,kerning);
  const aligned=alignLine(placed,measure,align);
  const ink=rowInk(aligned,inkAt);
  return {line:aligned,ink,box:lineInkBox(ink,aligned.offset)};
}
// 计算一行实际纳入的字形与下一行起始索引。
// 空格型断点：分隔空格被消费——它不在行末占宽（若落在区间末尾则剥离），也不进入下一行行首，
// 因此下一行统一从该空格之后继续。零宽空格不占字形位，下一行从 e 继续。
function rowGlyphs(glyphs,s,e,gap){
  let end=e;
  if(gap&&gap.type==='space'&&e>s&&glyphs[e-1].breakable)end--; // 行末分隔空格剥离、不占宽
  const next=gap&&gap.type==='space'
    ?(end<e?e:e+1)  // 剥离了行末空格：下一行从 e（空格之后）；否则空格在 e，跳到 e+1
    :e;
  return {glyphs:glyphs.slice(s,end),next};
}
function fitsWidth(row,measure){
  return row.line.width<=measure+EPS&&inkFits(row.box,measure);
}
function sourceText(glyphs,s,e){
  let text='';
  for(let i=s;i<e;i++)text+=glyphs[i].source===' '?'␠':glyphs[i].source;
  return text;
}
// 行内相邻字形的真实轮廓接触检查，与 collisions.js 同语义、同容差。
function inlineContacts(line,row,inkAt){
  const found=[];
  const paths=line.glyphs.map(item=>inkAt(item.glyph).map(path=>path.map(([x,y])=>[x+item.x,y])));
  line.glyphs.slice(1).forEach((item,i)=>{
    if(!paths[i].length||!paths[i+1].length)return; // 空格等无墨迹字形不可能接触
    let touched=false;
    for(const pa of paths[i])for(const pb of paths[i+1])if(contact(pa,pb)){touched=true;break;}
    if(touched)found.push({row,left:i,right:i+1,pair:line.glyphs[i].source+item.source});
  });
  return found;
}
// 上一行墨迹指纹：同一 (段,起点,终点) 构造出的行几何一致，用其位置作记忆化键即可。
function fingerprint(entry){
  return `${entry.ink.box?entry.ink.box.join(','):'x'}@${entry.line.offset}`;
}

// 按版心宽度 measure（字体单位）与固定基线步距重排整段样文。
export function reflow(font,settings){
  const {text,kerning,spacing,align,size,measure}=settings;
  if(!Number.isFinite(size)||size<18||size>160||typeof kerning!=='boolean')throw Error('字号或字偶设置无效。');
  if(!Number.isFinite(measure)||measure<=0)throw Error('栏宽无效。');
  const step=lineSpacing(font,spacing),scale=size/font.units;
  const sections=tokenize(font,text).map(prepareSection);
  const inkAt=makeInkCache(font);
  const failure=(reason,extra)=>({ok:false,reason,font,scale,measure,step,width:measure,height:0,
    lines:[],contacts:[],crossContacts:[],...extra});

  // 第一阶段：是否存在宽度上不可断且超栏的文字（任何排法都放不下），指出具体片段。
  const overflows=[];
  for(const section of sections){
    const g=section.glyphs;
    for(let s=0;s<g.length;){
      let e=s+1;
      while(e<g.length&&!section.gaps[e])e++; // 没有可断边界之前都属于同一不可断片段
      const gap=e<g.length?section.gaps[e]:null;
      const {glyphs:part}=rowGlyphs(g,s,e,gap);
      const row=buildRow(font,part,measure,align,kerning,inkAt);
      if(!fitsWidth(row,measure))overflows.push({text:sourceText(g,s,e),width:row.line.width,measure});
      s=e;
    }
  }
  if(overflows.length)return failure('overflow',{overflows});

  // 第二阶段：只按宽度（不含行间碰撞）求最少行数，判断是否连五行都排不开。
  const widthMemo=new Map();
  function widthOnly(si,pi){
    if(si===sections.length)return 0;
    const key=si*1000+pi;
    if(widthMemo.has(key))return widthMemo.get(key);
    const section=sections[si],g=section.glyphs;
    let result;
    if(!g.length)result=1+widthOnly(si+1,0);
    else{
      result=Infinity;
      for(let e=g.length;e>pi;e--){
        if(e<g.length&&!section.gaps[e])continue;
        const gap=e<g.length?section.gaps[e]:null;
        const {glyphs:part,next}=rowGlyphs(g,pi,e,gap);
        const row=buildRow(font,part,measure,align,kerning,inkAt);
        if(!fitsWidth(row,measure))continue;
        // 软换行切出的行不得为空白：仅当后面还有字形（会再产生一行）时禁止，
        // 整段本就只有空格的收尾行仍允许保留。
        const hasMore=e<g.length||si<sections.length-1;
        if(hasMore&&!part.some(item=>item.source!==' '))continue;
        const nextState=e===g.length?widthOnly(si+1,0):widthOnly(si,next);
        if(Number.isFinite(nextState))result=Math.min(result,1+nextState);
      }
    }
    widthMemo.set(key,result);
    return result;
  }
  const minimum=widthOnly(0,0);
  if(!Number.isFinite(minimum)||minimum>MAX_ROWS){
    return failure('overflow',{overflows:[],minimum,
      message:Number.isFinite(minimum)?`最少需要 ${minimum} 行，超出五行限制。`:'存在栏内容不下的不可断文字。'});
  }

  // 候选行缓存：同一 (段,起点,终点,间隙) 只放置、对齐、算墨迹一次。
  const rowCache=new Map();
  function candidate(si,pi,e,gap){
    const key=si*1000000+pi*1000+e;
    if(rowCache.has(key))return rowCache.get(key);
    const g=sections[si].glyphs;
    const built=rowGlyphs(g,pi,e,gap);
    const row=buildRow(font,built.glyphs,measure,align,kerning,inkAt);
    rowCache.set(key,{...row,next:built.next});
    return rowCache.get(key);
  }
  // 方案优选：先比 SSE，平局时靠前的行优先在原文更靠后的位置断（断点元组逐位取大）。
  function better(cand,best){
    if(!best)return true;
    if(cand.sse!==best.sse)return cand.sse<best.sse;
    const a=cand.breaks,b=best.breaks,n=Math.min(a.length,b.length);
    for(let i=0;i<n;i++)if(a[i]!==b[i])return a[i]>b[i];
    return a.length>b.length;
  }

  // 第三阶段：在恰好 limit 行内，自底向上记忆化求最优排法（碰撞只依赖相邻行）。
  function search(limit){
    const collisions=[],memo=new Map();
    function solve(si,pi,rowNo,budget,upper){
      if(si===sections.length)return budget===0?{sse:0,breaks:[],plan:[]}:null;
      if(budget<=0)return null;
      const section=sections[si],g=section.glyphs;
      if(!g.length){ // 保留用户手输的空行：不参与墨迹碰撞，不计 SSE/断点
        const rest=solve(si+1,0,rowNo+1,budget-1,null);
        if(!rest)return null;
        const blank={line:{glyphs:[],width:0,offset:0},ink:{paths:[],box:null},
          baseline:rowNo*step,break:null};
        return {sse:rest.sse,breaks:rest.breaks,plan:[blank,...rest.plan]};
      }
      const key=`${si}:${pi}:${budget}:${upper?fingerprint(upper):''}`;
      if(memo.has(key))return memo.get(key);
      let best=null;
      for(let e=g.length;e>pi;e--){
        if(e<g.length&&!section.gaps[e])continue;
        const gap=e<g.length?section.gaps[e]:null;
        const row=candidate(si,pi,e,gap);
        if(!fitsWidth(row,measure))continue;
        // 软换行切出的行不得为空白；整段只有空格的收尾行允许保留（用户空行走上方空段分支）。
        const hasMore=e<g.length||si<sections.length-1;
        if(hasMore&&!row.line.glyphs.some(item=>item.source!==' '))continue;
        const entry={...row,baseline:rowNo*step,break:gap};
        if(upper&&rowsTouch({...upper.ink,offset:upper.line.offset,baseline:upper.baseline},
          {...entry.ink,offset:entry.line.offset,baseline:entry.baseline})){
          collisions.push({upper:rowNo-1,lower:rowNo,origin:gap?.origin??null});
          continue;
        }
        let rest;
        if(e===g.length)rest=solve(si+1,0,rowNo+1,budget-1,null);
        else rest=solve(si,row.next,rowNo+1,budget-1,entry); // 续接索引已含空格保留/剥离语义
        if(!rest)continue;
        const breakVal=gap?gap.origin.index:null;
        const cand={sse:(measure-row.line.width)**2+rest.sse,
          breaks:breakVal===null?rest.breaks:[breakVal,...rest.breaks],
          plan:[entry,...rest.plan]};
        if(better(cand,best))best=cand;
      }
      memo.set(key,best);
      return best;
    }
    return {best:solve(0,0,0,limit,null),collisions};
  }

  let chosen=null,lastCollisions=[];
  for(let limit=minimum;limit<=MAX_ROWS;limit++){
    const {best,collisions}=search(limit);
    lastCollisions=collisions;
    if(best){chosen=best;break;}
  }
  if(!chosen)return failure('collision',{collisions:lastCollisions});

  const rows=chosen.plan;
  const lines=rows.map(row=>({...row.line,baseline:row.baseline,break:row.break}));
  const contacts=lines.flatMap((line,row)=>inlineContacts(line,row,inkAt));
  const crossContacts=[];
  for(let i=1;i<rows.length;i++){
    const upper=rows[i-1],lower=rows[i];
    if(rowsTouch({...upper.ink,offset:upper.line.offset,baseline:upper.baseline},
      {...lower.ink,offset:lower.line.offset,baseline:lower.baseline})){
      crossContacts.push({upper:i-1,lower:i});
    }
  }
  return {
    ok:true,font,lines,width:measure,
    height:(lines.length-1)*step+font.ascent+font.descent,
    scale,measure,step,contacts,crossContacts,
    breaks:lines.map((line,i)=>line.break?{row:i,origin:line.break.origin,kind:line.break.type}:null).filter(Boolean),
  };
}
