import {scalar} from './scalar.js';
import {pairKey} from './pairs.js';
import {compileFont} from './font.js';

const MAX_SOURCES = 8;
const MAX_CROSS = 256;

// 归一化补字请求并做静态校验。所有输入在这里被转成稳定、可比较的内部结构。
// request:
//   main       主库原始 JSON（已可编译）
//   sources    按优先顺序排列的补充字库 [{id, font}]
//   missing    缺字列表（单字符，按补字列表顺序）
//   sourcesFor 可选，个别缺字的指定来源 {字: sourceId}
//   locks      可选，必须保留同一字源的相邻字偶 [[left,right], ...]
//   crossPairs 可选，用户按主库单位补写的跨来源字偶 [{left,right,adjustment}]
export function buildMergeModel(request) {
  if (!request || typeof request !== 'object') throw Error('缺少补字请求。');
  const mainFont = compileFont(request.main);

  const sourcesRaw = request.sources;
  if (!Array.isArray(sourcesRaw) || sourcesRaw.length < 1 || sourcesRaw.length > MAX_SOURCES)
    throw Error(`需要 1–${MAX_SOURCES} 个按优先顺序排列的补充字库。`);

  const sources = [];
  const seenIds = new Set();
  for (let index = 0; index < sourcesRaw.length; index++) {
    const entry = sourcesRaw[index];
    const id = typeof entry?.id === 'string' && entry.id ? entry.id : `source-${index + 1}`;
    if (seenIds.has(id)) throw Error(`补充字库标识重复：${id}`);
    seenIds.add(id);
    sources.push({id, index, font: compileFont(entry.font)});
  }
  const sourceById = new Map(sources.map(source => [source.id, source]));

  // 缺字：主库已有字与缺字占位保留，只对主库没有的字符补字；顺序即补字列表顺序。
  if (!Array.isArray(request.missing)) throw Error('需要缺字列表。');
  const missing = [];
  const missingSeen = new Set();
  for (const raw of request.missing) {
    const ch = scalar(raw);
    if (mainFont.glyphs.has(ch) || missingSeen.has(ch)) continue;
    missingSeen.add(ch);
    missing.push(ch);
  }
  const missingIndex = new Map(missing.map((ch, index) => [ch, index]));

  // 个别缺字的指定来源。
  const sourcesFor = new Map();
  const staticConflicts = [];
  for (const [rawCh, rawId] of Object.entries(request.sourcesFor ?? {})) {
    const ch = scalar(rawCh);
    if (!missingIndex.has(ch)) continue;
    const source = sourceById.get(rawId);
    if (!source) throw Error(`缺字 ${ch} 指定了不存在的补充字库：${rawId}`);
    if (!source.font.glyphs.has(ch)) {
      staticConflicts.push({
        kind: 'designation-unavailable', ch, source: rawId,
        message: `缺字 ${ch} 指定的字源 ${rawId} 中没有该字形，指定无法保留。`,
      });
      continue;
    }
    sourcesFor.set(ch, rawId);
  }

  // 必须保留同一字源的相邻字偶。
  const locks = [];
  const lockKeySet = new Set();
  for (const rawPair of request.locks ?? []) {
    if (!Array.isArray(rawPair) || rawPair.length !== 2) throw Error('同源字偶必须是两个字符。');
    const left = scalar(rawPair[0]);
    const right = scalar(rawPair[1]);
    const key = pairKey(left, right);
    if (lockKeySet.has(key)) continue;
    lockKeySet.add(key);
    const leftMissing = missingIndex.has(left);
    const rightMissing = missingIndex.has(right);
    if (!leftMissing && !rightMissing) continue; // 都在主库，天然同源（主库），无需处理

    const conflicts = [];
    const check = (ch, position) => {
      if (!missingIndex.has(ch)) {
        if (!mainFont.glyphs.has(ch))
          conflicts.push({kind: 'lock-unknown', ch, pair: [left, right],
            message: `同源字偶 ${left}${right} 中的 ${ch} 既不在主库也不在补字列表，字偶无法保留。`});
        return null;
      }
      const designated = sourcesFor.get(ch);
      const options = sources.filter(s => s.font.glyphs.has(ch)).map(s => s.id);
      if (!options.length)
        conflicts.push({kind: 'lock-uncoverable', ch, pair: [left, right],
          message: `同源字偶 ${left}${right} 中的缺字 ${ch} 没有任何补充字库提供，字偶无法保留。`});
      else if (designated && !options.includes(designated))
        conflicts.push({kind: 'lock-designation', ch, pair: [left, right], source: designated,
          message: `同源字偶 ${left}${right} 与缺字 ${ch} 指定字源 ${designated} 冲突，字偶无法保留。`});
      return {ch, position, designated, options};
    };
    const leftSide = check(left, 'left');
    const rightSide = check(right, 'right');
    if (conflicts.length) {
      staticConflicts.push(...conflicts);
      continue;
    }
    // 两个缺字若各自指定了不同字源，直接互斥。
    const leftDesignated = sourcesFor.get(left);
    const rightDesignated = sourcesFor.get(right);
    if (leftMissing && rightMissing && leftDesignated && rightDesignated && leftDesignated !== rightDesignated) {
      staticConflicts.push({kind: 'lock-designation', pair: [left, right],
        sources: [leftDesignated, rightDesignated],
        message: `同源字偶 ${left}${right} 的两个缺字指定了不同字源（${leftDesignated}/${rightDesignated}），字偶无法保留。`});
      continue;
    }
    locks.push({left, right, key, leftSide, rightSide});
  }

  // 用户按主库单位补写的跨来源字偶；只在两字来源不同时生效，同源时保持惰性。
  const crossPairs = [];
  const crossKeys = new Set();
  for (const item of request.crossPairs ?? []) {
    const left = scalar(item?.left);
    const right = scalar(item?.right);
    const adjustment = item?.adjustment;
    if (!Number.isFinite(adjustment) || Math.abs(adjustment) > mainFont.units)
      throw Error(`跨来源字偶 ${left}${right} 的调整量需在 ±${mainFont.units} 主库单位内。`);
    const key = pairKey(left, right);
    if (crossKeys.has(key)) throw Error(`跨来源字偶 ${left}${right} 重复。`);
    crossKeys.add(key);
    const known = ch => mainFont.glyphs.has(ch) || missingIndex.has(ch);
    if (!known(left) || !known(right))
      throw Error(`跨来源字偶 ${left}${right} 引用了不在主库且不在补字列表的字符。`);
    crossPairs.push({left, right, key, adjustment});
    if (crossPairs.length > MAX_CROSS) throw Error(`最多 ${MAX_CROSS} 项跨来源字偶。`);
  }

  return {
    main: request.main, mainFont, sources, sourceById, missing, missingIndex,
    sourcesFor, locks, crossPairs, staticConflicts,
    limits: {glyphCapacity: 96, pairCapacity: 256, maxSources: MAX_SOURCES},
  };
}
