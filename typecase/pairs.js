import {scalar} from './scalar.js';
export const pairKey=(left,right)=>`${left}\u0000${right}`;
export const parsePairKey=key=>key.split('\u0000');
export function pairs(raw,glyphs,units){
  if(!Array.isArray(raw)||raw.length>256)throw Error('最多 256 项字偶调整。');
  const values=new Map();
  for(const item of raw){
    const left=scalar(item?.left),right=scalar(item?.right), adjustment=item.adjustment, key=pairKey(left,right);
    if(!glyphs.has(left)||!glyphs.has(right)||values.has(key)||!Number.isFinite(adjustment)||Math.abs(adjustment)>units||glyphs.get(left).advance+adjustment<=0)
      throw Error('字偶必须唯一，引用已定义字形，并保持正向前进量。');
    values.set(key,adjustment);
  }
  return values;
}
