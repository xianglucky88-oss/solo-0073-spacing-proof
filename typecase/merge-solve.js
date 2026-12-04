import {pairKey, parsePairKey} from './pairs.js';
import {scaleAdjustment} from './convert.js';

const NODE_BUDGET = 100000;

// 为缺字选择字源。
// 选择规则（在满足全部硬约束的可行解里取字典序最优）：
//   1. 覆盖的缺字总数最多；
//   2. 按字源优先顺序，逐个比较该源覆盖的缺字数（靠前的源覆盖越多越优）；
//   3. 仍平局时，按补字列表顺序让靠前缺字使用更靠前的字源。
// 硬约束：指定字源、同源源锁、96 字形容量、256 字偶容量、应用字偶后左字仍正向前进。
export function solveMerge(model, options = {}) {
  const {mainFont, sources, missing, missingIndex, sourcesFor, locks, crossPairs, limits} = model;
  const respectLocks = options.respectLocks !== false;
  const activeLocks = respectLocks ? locks : [];

  // 用并查集把同源字偶连成必须同字源的变量组。
  const parent = new Map(missing.map(ch => [ch, ch]));
  const find = ch => {
    let root = ch;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(ch) !== root) {
      const next = parent.get(ch);
      parent.set(ch, root);
      ch = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  for (const lock of activeLocks)
    if (missingIndex.has(lock.left) && missingIndex.has(lock.right)) union(lock.left, lock.right);

  // 变量组：组成员、可选字源（取交集）、是否允许留空。
  const groupsMap = new Map();
  for (const ch of missing) {
    const root = find(ch);
    if (!groupsMap.has(root)) groupsMap.set(root, {members: [], optionIds: null, canBeEmpty: true, designated: null, conflicting: false});
    const group = groupsMap.get(root);
    group.members.push(ch);
    const covers = sources.filter(s => s.font.glyphs.has(ch)).map(s => s.id);
    group.optionIds = group.optionIds === null ? covers : group.optionIds.filter(id => covers.includes(id));
    const designated = sourcesFor.get(ch);
    if (designated) {
      if (group.designated && group.designated !== designated) group.conflicting = true;
      group.designated = designated;
      group.canBeEmpty = false;
    }
  }
  const groups = [...groupsMap.values()].map(group => {
    let optionIds = group.optionIds ?? [];
    if (group.designated && !group.conflicting) optionIds = optionIds.filter(id => id === group.designated);
    // 按字源优先顺序排列候选，保证平局时靠前字源优先。
    optionIds = sources.filter(s => optionIds.includes(s.id)).map(s => s.id);
    return {...group, optionIds};
  });
  // 约束最多的组先决策。
  groups.sort((a, b) => b.members.length - a.members.length || missingIndex.get(a.members[0]) - missingIndex.get(b.members[0]));

  // 与主库字相连的锁：缺字所选源必须包含该主库字，否则无法带入同源源字偶。
  const mainLinked = new Map();
  for (const lock of activeLocks) {
    const link = (missingCh, mainCh) => {
      if (!mainLinked.has(missingCh)) mainLinked.set(missingCh, []);
      mainLinked.get(missingCh).push(mainCh);
    };
    if (missingIndex.has(lock.left) && !missingIndex.has(lock.right)) link(lock.left, lock.right);
    if (missingIndex.has(lock.right) && !missingIndex.has(lock.left)) link(lock.right, lock.left);
  }

  const sourceOf = new Map(); // 缺字 -> sourceId 或 null（留空保留占位）
  const coveredCount = new Map(sources.map(s => [s.id, 0]));

  const advanceOf = (ch, sourceId) => {
    if (!missingIndex.has(ch)) return mainFont.glyphs.get(ch).advance;
    if (sourceId === null) return mainFont.glyphs.get(mainFont.fallback).advance;
    const source = model.sourceById.get(sourceId);
    return source.font.glyphs.get(ch).advance * (mainFont.units / source.font.units);
  };

  // 与引擎 pairs.js 一致：字偶保持左字前进量加调整量后仍为正。
  const keepsForward = (leftCh, leftSource, adjustment) =>
    advanceOf(leftCh, leftSource) + adjustment > 0;

  // 与主库字相连的锁，做成快速集合，供字偶判定使用。
  const lockPairKeys = new Set(activeLocks.map(lock => pairKey(lock.left, lock.right)));

  // 部分赋值下，把 ch 放入 sourceId 是否立即违反字偶正向或锁约束。
  // groupContext：与 ch 同组、即将一起定为 sourceId 的其余成员。
  const MAIN = Symbol('main-font');
  function pairFeasible(ch, sourceId, groupMembers) {
    const inGroup = new Set(groupMembers);
    // MAIN=主库字；undefined=尚未决策的缺字；null=留空保留占位；字符串=已选补充字库。
    const origin = id => inGroup.has(id) ? sourceId
      : missingIndex.has(id) ? sourceOf.get(id)
      : MAIN;

    const source = model.sourceById.get(sourceId);
    // 该源源内字偶：两侧都来自该源时带入；锁中「该源补字 + 主库字」按锁的指定也带入。
    for (const [key, adj] of source.font.pairs) {
      const [l, r] = parsePairKey(key);
      if (l !== ch && r !== ch) continue;
      const lSrc = origin(l);
      const rSrc = origin(r);
      if (lSrc === undefined || rSrc === undefined) continue; // 邻字尚未决策
      const bothFromSource = lSrc === sourceId && rSrc === sourceId;
      const lockedWithMain = lockPairKeys.has(key) &&
        ((lSrc === sourceId && rSrc === MAIN) || (rSrc === sourceId && lSrc === MAIN)) &&
        source.font.glyphs.has(l) && source.font.glyphs.has(r);
      if (!bothFromSource && !lockedWithMain) continue;
      const scaled = scaleAdjustment(adj, source.font.units, mainFont.units);
      if (!keepsForward(l, lSrc === MAIN ? null : lSrc, scaled)) return false;
    }
    // 跨来源字偶（用户已按主库单位书写，无需再换算）。
    for (const cross of crossPairs) {
      if (cross.left !== ch && cross.right !== ch) continue;
      const lSrc = origin(cross.left);
      const rSrc = origin(cross.right);
      if (lSrc === undefined || rSrc === undefined) continue;
      if (lSrc !== MAIN && lSrc !== null && lSrc === rSrc) continue; // 同源时跨源字偶惰性
      if (!keepsForward(cross.left, lSrc === MAIN ? null : lSrc, cross.adjustment)) return false;
    }
    // 与主库字相连的锁：候选源必须含该主库字。
    for (const mainCh of mainLinked.get(ch) ?? [])
      if (!source.font.glyphs.has(mainCh)) return false;
    return true;
  }

  // 完整赋值后统计合成字库的字偶总数，用于 256 容量约束。
  function pairCount(assignment) {
    const origin = ch => (missingIndex.has(ch) ? assignment.get(ch) ?? null : null);
    let count = mainFont.pairs.size;
    for (const source of sources) {
      for (const [key] of source.font.pairs) {
        const [l, r] = parsePairKey(key);
        if (!mainFont.glyphs.has(l) && !missingIndex.has(l)) continue;
        if (!mainFont.glyphs.has(r) && !missingIndex.has(r)) continue;
        const lSrc = origin(l);
        const rSrc = origin(r);
        const locked = lockPairKeys.has(key);
        const bothFromSource = lSrc === source.id && rSrc === source.id;
        const sourceAndMain = (lSrc === source.id && rSrc === null && mainFont.glyphs.has(r)) ||
                              (rSrc === source.id && lSrc === null && mainFont.glyphs.has(l));
        if (bothFromSource || (locked && sourceAndMain)) count += 1;
      }
    }
    for (const cross of crossPairs) {
      const lSrc = origin(cross.left);
      const rSrc = origin(cross.right);
      if (lSrc !== null || rSrc !== null) {
        const sameSource = lSrc !== null && lSrc === rSrc;
        if (!sameSource) count += 1;
      }
    }
    return count;
  }

  function score() {
    const total = [...coveredCount.values()].reduce((a, b) => a + b, 0);
    const vector = sources.map(s => coveredCount.get(s.id));
    // 平局指标：按补字列表顺序记录每个缺字的字源序号（留空记为大数）。
    const tie = missing.map(ch => {
      const id = sourceOf.get(ch);
      return id === undefined || id === null ? sources.length : model.sourceById.get(id).index;
    });
    return {total, vector, tie};
  }

  function better(candidate, current) {
    if (!current) return true;
    if (candidate.total !== current.total) return candidate.total > current.total;
    for (let i = 0; i < candidate.vector.length; i++)
      if (candidate.vector[i] !== current.vector[i]) return candidate.vector[i] > current.vector[i];
    for (let i = 0; i < candidate.tie.length; i++)
      if (candidate.tie[i] !== current.tie[i]) return candidate.tie[i] < current.tie[i];
    return false;
  }

  let best = null;
  let nodes = 0;
  let exhausted = true;

  function dfs(index) {
    if (++nodes > NODE_BUDGET) {
      exhausted = false;
      return;
    }
    if (index === groups.length) {
      const added = missing.filter(ch => sourceOf.get(ch) !== null).length;
      if (mainFont.glyphs.size + added > limits.glyphCapacity) return;
      if (pairCount(sourceOf) > limits.pairCapacity) return;
      const candidate = score();
      if (better(candidate, best?.score)) best = {assignment: new Map(sourceOf), score: candidate};
      return;
    }
    const group = groups[index];
    if (group.conflicting) return; // 同组指定了互斥字源：尊重锁时无解，交由冲突报告与回退处理。
    const choices = [...group.optionIds];
    if (group.canBeEmpty) choices.push(null); // null = 暂不覆盖，保留缺字占位
    for (const sourceId of choices) {
      if (sourceId !== null && group.members.some(ch => !pairFeasible(ch, sourceId, group.members))) continue;
      for (const ch of group.members) sourceOf.set(ch, sourceId);
      if (sourceId !== null) coveredCount.set(sourceId, coveredCount.get(sourceId) + group.members.length);
      dfs(index + 1);
      if (sourceId !== null) coveredCount.set(sourceId, coveredCount.get(sourceId) - group.members.length);
      for (const ch of group.members) sourceOf.delete(ch);
      if (!exhausted) return;
    }
  }

  dfs(0);
  return {
    assignment: best ? best.assignment : new Map(),
    found: best !== null,
    exhausted,
    nodes,
    groups,
    activeLocks,
  };
}
