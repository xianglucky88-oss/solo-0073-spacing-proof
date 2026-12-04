import {metrics} from './metrics.js';
import {glyphs} from './glyphs.js';
import {pairs} from './pairs.js';
import {compose} from './compose.js';
export function compileFont(raw){
  if(!raw)throw Error('缺少字体资料。');
  const m=metrics(raw), shapes=glyphs(raw.glyphs,m.units);
  if(!shapes.has(raw.fallback))throw Error('缺字占位符须指向已有字形。');
  return {...m,glyphs:shapes,pairs:pairs(raw.pairs,shapes,m.units),fallback:raw.fallback,
    compose:compose(raw.compose,shapes),hasMarks:[...shapes.values()].some(g=>g.mark)};
}
