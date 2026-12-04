import {resolve} from './resolve.js';
import {placeLine} from './position.js';
import {lineSpacing} from './line-space.js';
import {alignLine} from './align.js';
import {collisions} from './collisions.js';
export function layout(font,settings){
  const {text,kerning,spacing,align,size}=settings;
  if(!Number.isFinite(size)||size<18||size>160||typeof kerning!=='boolean')throw Error('字号或字偶设置无效。');
  const step=lineSpacing(font,spacing), scale=size/font.units;
  const draft=resolve(font,text).map(tokens=>placeLine(font,tokens,kerning));
  const width=Math.max(font.units,draft.reduce((m,line)=>Math.max(m,line.width),0));
  const lines=draft.map((line,row)=>{
    const aligned=alignLine(line,width,align);
    return {
      ...aligned,
      baseline:font.ascent+step*row,
      glyphs:aligned.glyphs.map((item,index)=>({
        ...item,
        instanceId:`r${row+1}c${index+1}`,
        row:row+1,
        index:index+1,
      })),
    };
  });
  return {font,lines,width,height:lines.at(-1).baseline+font.descent,scale,contacts:collisions(lines,font)};
}
