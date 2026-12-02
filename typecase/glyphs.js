import {scalar} from './scalar.js';
import {contours} from './outline-input.js';
export function glyphs(raw,units){
  if(!Array.isArray(raw)||!raw.length||raw.length>96)throw Error('需要 1–96 个字形。');
  const all=new Map();
  for(const glyph of raw){
    const ch=scalar(glyph?.ch), advance=glyph.advance;
    if(all.has(ch)||!Number.isFinite(advance)||advance<=0||advance>units*3)throw Error('字形重复或前进量无效。');
    all.set(ch,{ch,advance,contours:contours(glyph.contours,units*3)});
  }
  return all;
}
