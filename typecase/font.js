import {metrics} from './metrics.js';
import {glyphs} from './glyphs.js';
import {pairs, pairKey} from './pairs.js';
import {scalar} from './scalar.js';

const PAIR_KINDS = ['main', 'source', 'source-lock', 'cross', 'cross-override'];

// 校验并保留字源谱系。谱系只做记录与核对，不参与排版计算；
// 与实际字形或字偶不符的谱系会被拒绝，避免重新导入后给出错误字源。
export function lineage(raw, glyphShapes, pairValues) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw Error('字源谱系结构无效。');
  if (raw.generator !== 'typecase-merge') throw Error('字源谱系来源无法识别。');
  if (!Array.isArray(raw.sources) || raw.sources.length < 1 || raw.sources.length > 8)
    throw Error('字源谱系中的字库列表无效。');
  const sourceIds = new Set();
  for (const entry of raw.sources) {
    if (typeof entry?.id !== 'string' || !entry.id || sourceIds.has(entry.id) ||
        !Number.isInteger(entry.units) || entry.units < 32 || entry.units > 4096)
      throw Error('字源谱系中的字库条目无效。');
    sourceIds.add(entry.id);
  }
  if (typeof raw.glyphs !== 'object' || raw.glyphs === null || Array.isArray(raw.glyphs))
    throw Error('字源谱系的字形记录无效。');
  const glyphLineage = {};
  for (const [ch, record] of Object.entries(raw.glyphs)) {
    scalar(ch);
    if (typeof record?.source !== 'string' || !sourceIds.has(record.source) || !glyphShapes.has(ch))
      throw Error(`字源谱系中 ${ch} 的来源无效。`);
    glyphLineage[ch] = {source: record.source};
  }
  if (!Array.isArray(raw.pairs) || raw.pairs.length > 256) throw Error('字源谱系的字偶记录无效。');
  const pairLineage = [];
  const seenPairKeys = new Set();
  for (const record of raw.pairs) {
    const left = scalar(record?.left);
    const right = scalar(record?.right);
    if (!PAIR_KINDS.includes(record.kind)) throw Error('字源谱系的字偶类型无效。');
    const key = pairKey(left, right);
    if (!pairValues.has(key)) throw Error(`字源谱系中字偶 ${left}${right} 与字库不符。`);
    if (seenPairKeys.has(key)) throw Error(`字源谱系中字偶 ${left}${right} 重复。`);
    seenPairKeys.add(key);
    if ((record.kind === 'source' || record.kind === 'source-lock') && !sourceIds.has(record.source))
      throw Error(`字源谱系中字偶 ${left}${right} 的来源无效。`);
    pairLineage.push({left, right, kind: record.kind, ...(record.source ? {source: record.source} : {})});
  }
  for (const name of ['notes', 'conflicts'])
    if (raw[name] !== undefined && !Array.isArray(raw[name])) throw Error(`字源谱系的${name}记录无效。`);
  return {
    generator: raw.generator,
    sources: raw.sources.map(({id, units}) => ({id, units})),
    glyphs: glyphLineage,
    pairs: pairLineage,
    notes: Array.isArray(raw.notes) ? raw.notes : [],
    conflicts: Array.isArray(raw.conflicts) ? raw.conflicts : [],
  };
}

export function compileFont(raw){
  if(!raw)throw Error('缺少字体资料。');
  const m=metrics(raw), shapes=glyphs(raw.glyphs,m.units);
  if(!shapes.has(raw.fallback))throw Error('缺字占位符须指向已有字形。');
  const pairValues=pairs(raw.pairs,shapes,m.units);
  return {
    ...m,
    glyphs:shapes,
    pairs:pairValues,
    fallback:raw.fallback,
    ...(raw.lineage!==undefined?{lineage:lineage(raw.lineage,shapes,pairValues)}:{}),
  };
}
