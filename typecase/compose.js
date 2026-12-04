import {scalar} from './scalar.js';
// 字库声明的组合关系：把预组合字符拆成 2–4 个已有字形（分量须是最终字形）。
// 预组合输入与分解序列经此展开后得到同一可印字形位置。
export function compose(raw,glyphs){
  if(raw==null)return new Map();
  if(!Array.isArray(raw)||raw.length>64)throw Error('最多 64 条组合关系。');
  const rules=new Map();
  for(const item of raw){
    const ch=scalar(item?.ch);
    if(rules.has(ch)||!Array.isArray(item.sequence)||item.sequence.length<2||item.sequence.length>4)
      throw Error('组合关系须唯一，且把一个字拆成 2–4 个分量。');
    rules.set(ch,item.sequence.map(c=>{
      const s=scalar(c);
      if(!glyphs.has(s))throw Error('组合关系的分量须是已有字形。');
      return s;
    }));
  }
  return rules;
}
