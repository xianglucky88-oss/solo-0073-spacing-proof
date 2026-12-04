import {resolve} from './resolve.js';
import {placeLine} from './position.js';
import {lineSpacing} from './line-space.js';
import {alignLine} from './align.js';
import {collisions} from './collisions.js';
import {reflow} from './reflow.js';

// mode === 'reflow' 时按栏宽 measure（像素）与固定基线步距重排；否则保留手工分行旧用法。
export function layout(font,settings){
  const {text,kerning,spacing,align,size,mode,measurePx}=settings;
  if(!Number.isFinite(size)||size<18||size>160||typeof kerning!=='boolean')throw Error('字号或字偶设置无效。');
  const scale=size/font.units;
  if(mode==='reflow'){
    if(!Number.isFinite(measurePx)||measurePx<=0)throw Error('栏宽无效。');
    return reflow(font,{text,kerning,spacing,align,size,measure:measurePx/scale});
  }
  const step=lineSpacing(font,spacing);
  const draft=resolve(font,text).map(tokens=>placeLine(font,tokens,kerning));
  const width=Math.max(font.units,draft.reduce((m,line)=>Math.max(m,line.width),0));
  const lines=draft.map((line,index)=>({...alignLine(line,width,align),baseline:font.ascent+step*index}));
  return {ok:true,font,lines,width,height:lines.at(-1).baseline+font.descent,scale,
    contacts:collisions(lines,font),crossContacts:[],measure:null,breaks:[]};
}
