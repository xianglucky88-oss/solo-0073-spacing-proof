import {scalar} from './scalar.js';
import {contours} from './outline-input.js';
const point=(value,limit)=>Array.isArray(value)&&value.length===2&&value.every(v=>Number.isFinite(v)&&Math.abs(v)<=limit)?[value[0],value[1]]:null;
function anchors(raw,limit){
  if(raw==null)return undefined;
  if(typeof raw!=='object'||Array.isArray(raw))throw Error('相接位置须按类别给出。');
  const table={};
  for(const [kind,list] of Object.entries(raw)){
    if(!Array.isArray(list)||!list.length||list.length>4)throw Error('每类相接位置为 1–4 个候选，按位移升序。');
    table[kind]=list.map(value=>{
      const p=point(value,limit);
      if(!p)throw Error('相接位置坐标无效。');
      return p;
    });
  }
  return table;
}
export function glyphs(raw,units){
  if(!Array.isArray(raw)||!raw.length||raw.length>96)throw Error('需要 1–96 个字形。');
  const all=new Map(),limit=units*3;
  for(const glyph of raw){
    const ch=scalar(glyph?.ch), advance=glyph.advance, mark=glyph.mark;
    if(all.has(ch)||!Number.isFinite(advance)||advance<0||advance>limit)throw Error('字形重复或前进量无效。');
    if(mark!=null&&typeof mark!=='string')throw Error('附标类别须为文字。');
    if(mark?advance!==0:advance===0)throw Error('附标本身不加横向推进，基字必须正向推进。');
    let hang;
    if(mark){
      hang=point(glyph.hang,limit);
      if(!hang)throw Error('附标须给出自身相接点。');
    }
    all.set(ch,{ch,advance,mark,hang,anchors:anchors(glyph.anchors,limit),contours:contours(glyph.contours,limit)});
  }
  return all;
}
