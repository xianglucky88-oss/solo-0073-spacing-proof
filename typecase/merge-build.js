import {pairKey, parsePairKey} from './pairs.js';
import {scaleGlyph, scaleAdjustment} from './convert.js';
import {compileFont} from './font.js';

// 把求解结果落到具体字库：
//  - 主库已有字与缺字占位原样保留；
//  - 补入的字按各字库单位换算轮廓与前进量，与主库共享基线；
//  - 左右同源时带入该源源字偶（按单位换算调整量）；
//  - 跨来源字偶只在两字来源不同时生效；
//  - 输出含 lineage 字源谱系的原始 JSON，重新导入可完全复现位置、接触与 SVG。
export function mergeFonts(model, solution) {
  const {main, mainFont, sources, sourceById, missing, missingIndex, locks, crossPairs, staticConflicts} = model;
  const assignment = solution.assignment;
  const originOf = ch => (missingIndex.has(ch) ? assignment.get(ch) ?? null : null);

  const conflicts = staticConflicts.map(item => ({...item}));
  const notes = [];
  const uncovered = [];
  const coverage = new Map(sources.map(source => [source.id, []]));

  const glyphsOut = main.glyphs.map(glyph => ({
    ch: glyph.ch,
    advance: glyph.advance,
    contours: glyph.contours.map(contour => contour.map(cmd => [...cmd])),
  }));
  const pairsOut = (main.pairs ?? []).map(item => ({...item}));
  const pairLineage = [];
  for (const item of pairsOut) pairLineage.push({left: item.left, right: item.right, kind: 'main'});
  const pairIndex = new Map(pairsOut.map(item => [pairKey(item.left, item.right), item]));

  const glyphLineage = {};
  for (const ch of missing) {
    const sourceId = assignment.get(ch);
    if (sourceId === undefined || sourceId === null) {
      uncovered.push(ch);
      continue;
    }
    const source = sourceById.get(sourceId);
    const scaled = scaleGlyph(source.font.glyphs.get(ch), source.font.units, mainFont.units);
    glyphsOut.push({ch, advance: scaled.advance, contours: scaled.contours});
    glyphLineage[ch] = {source: sourceId};
    coverage.get(sourceId).push(ch);
  }

  const hasGlyph = ch => mainFont.glyphs.has(ch) || glyphLineage[ch] !== undefined;
  const advanceOf = ch => {
    const mainGlyph = mainFont.glyphs.get(ch);
    if (mainGlyph && !missingIndex.has(ch)) return mainGlyph.advance;
    const sourceId = originOf(ch);
    if (sourceId === null || sourceId === undefined) return mainFont.glyphs.get(mainFont.fallback).advance;
    const source = sourceById.get(sourceId);
    return source.font.glyphs.get(ch).advance * (mainFont.units / source.font.units);
  };

  const lockKeys = new Set(locks.map(lock => pairKey(lock.left, lock.right)));
  const importedLockKeys = new Set();

  const importPair = (left, right, adjustment, kind, sourceId) => {
    const key = pairKey(left, right);
    if (!hasGlyph(left) || !hasGlyph(right)) return false;
    if (advanceOf(left) + adjustment <= 0) return false;
    if (pairIndex.has(key)) return false;
    const item = {left, right, adjustment};
    pairsOut.push(item);
    pairIndex.set(key, item);
    pairLineage.push({left, right, kind, ...(sourceId ? {source: sourceId} : {})});
    return true;
  };

  // 同源源字偶：两个字都来自同一补充字库时带入；锁中与主库字相邻的情形按锁的指定导入。
  for (const source of sources) {
    for (const [key, rawAdjustment] of source.font.pairs) {
      const [left, right] = parsePairKey(key);
      const leftSource = originOf(left);
      const rightSource = originOf(right);
      const adjustment = scaleAdjustment(rawAdjustment, source.font.units, mainFont.units);
      if (leftSource === source.id && rightSource === source.id) {
        if (!importPair(left, right, adjustment, 'source', source.id) && !lockKeys.has(key))
          conflicts.push({kind: 'pair-rejected', pair: [left, right], source: source.id,
            message: `字偶 ${left}${right} 的源字偶导入后无法保持正向前进，已跳过。`});
        continue;
      }
      if (lockKeys.has(key)) {
        const leftMain = mainFont.glyphs.has(left) && !missingIndex.has(left);
        const rightMain = mainFont.glyphs.has(right) && !missingIndex.has(right);
        const lockFits =
          leftSource === source.id && rightMain && source.font.glyphs.has(right) ||
          rightSource === source.id && leftMain && source.font.glyphs.has(left);
        if (lockFits) {
          if (importPair(left, right, adjustment, 'source-lock', source.id)) importedLockKeys.add(key);
        }
      }
    }
  }

  // 用户按主库单位补写的跨来源字偶：只在两字来源不同时生效。
  for (const cross of crossPairs) {
    const key = pairKey(cross.left, cross.right);
    if (!hasGlyph(cross.left) || !hasGlyph(cross.right)) {
      conflicts.push({kind: 'cross-inactive', pair: [cross.left, cross.right],
        message: `跨来源字偶 ${cross.left}${cross.right} 含仍未补入的缺字，未生效。`});
      continue;
    }
    const leftSource = originOf(cross.left);
    const rightSource = originOf(cross.right);
    const leftMain = mainFont.glyphs.has(cross.left) && !missingIndex.has(cross.left);
    const rightMain = mainFont.glyphs.has(cross.right) && !missingIndex.has(cross.right);
    // 两字都来自同一补充字库时跨源字偶惰性；主库字不算补充字库来源，不构成同源。
    if (!leftMain && !rightMain && leftSource !== null && leftSource === rightSource) {
      notes.push({kind: 'cross-inert', pair: [cross.left, cross.right],
        message: `跨来源字偶 ${cross.left}${cross.right} 的两字同源（${leftSource}），按规则不生效。`});
      continue;
    }
    if (advanceOf(cross.left) + cross.adjustment <= 0) {
      conflicts.push({kind: 'cross-rejected', pair: [cross.left, cross.right],
        message: `跨来源字偶 ${cross.left}${cross.right} 应用后无法保持正向前进，已跳过。`});
      continue;
    }
    const existing = pairIndex.get(key);
    if (existing) {
      existing.adjustment = cross.adjustment;
      pairLineage.push({left: cross.left, right: cross.right, kind: 'cross-override'});
      notes.push({kind: 'cross-override', pair: [cross.left, cross.right],
        message: `跨来源字偶 ${cross.left}${cross.right} 覆盖了锁带入的源字偶。`});
    } else {
      const item = {left: cross.left, right: cross.right, adjustment: cross.adjustment};
      pairsOut.push(item);
      pairIndex.set(key, item);
      pairLineage.push({left: cross.left, right: cross.right, kind: 'cross'});
    }
  }

  // 复核每个指定的同源字偶是否真正保留。
  for (const lock of locks) {
    const key = pairKey(lock.left, lock.right);
    const leftSource = originOf(lock.left);
    const rightSource = originOf(lock.right);
    const leftMissing = missingIndex.has(lock.left);
    const rightMissing = missingIndex.has(lock.right);
    let preserved;
    let reason = '';
    if (leftMissing && rightMissing) {
      preserved = leftSource !== null && leftSource !== undefined && leftSource === rightSource;
      if (!preserved) reason = '两个缺字最终未能使用同一字源。';
    } else {
      const missingCh = leftMissing ? lock.left : lock.right;
      const mainCh = leftMissing ? lock.right : lock.left;
      const sourceId = originOf(missingCh);
      if (sourceId === null || sourceId === undefined) {
        preserved = false;
        reason = `缺字 ${missingCh} 未能补入。`;
      } else if (!sourceById.get(sourceId).font.glyphs.has(mainCh)) {
        preserved = false;
        reason = `字源 ${sourceId} 不含主库字 ${mainCh}。`;
      } else if (!importedLockKeys.has(key)) {
        preserved = false;
        reason = `字源 ${sourceId} 缺少可保持正向前进的字偶 ${lock.left}${lock.right}。`;
      } else {
        preserved = true;
      }
    }
    if (!preserved && !conflicts.some(c => c.kind.startsWith('lock') && c.key === key))
      conflicts.push({kind: 'lock-unpreserved', key, pair: [lock.left, lock.right],
        designation: [model.sourcesFor.get(lock.left), model.sourcesFor.get(lock.right)].filter(Boolean),
        message: `指定的同源字偶 ${lock.left}${lock.right} 无法保留：${reason}`});
  }

  const lineage = {
    generator: 'typecase-merge',
    sources: sources.map(source => ({id: source.id, units: source.font.units})),
    glyphs: glyphLineage,
    pairs: pairLineage,
    notes,
    conflicts,
  };

  const font = {
    units: main.units,
    ascent: main.ascent,
    descent: main.descent,
    fallback: main.fallback,
    glyphs: glyphsOut,
    pairs: pairsOut,
    lineage,
  };
  const compiled = compileFont(font);

  return {
    font,
    compiled,
    conflicts,
    notes,
    uncovered,
    coverage: sources.map(source => ({id: source.id, chars: coverage.get(source.id), count: coverage.get(source.id).length})),
    assignment: Object.fromEntries(assignment),
    lineage,
  };
}
