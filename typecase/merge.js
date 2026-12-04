import {scalar} from './scalar.js';
import {pairKey} from './pairs.js';

/*
 * 字偶合并（kerning consolidation）
 *
 * 输入一份合并案例：
 *   pairs     原来逐字调过的字偶表（有序，输入次序即并列裁决次序），项为 {left,right,value|adjustment}
 *   sides     每个字模的左/右侧各自可加入的类别：{ 字: { left:[类别...], right:[类别...] } }
 *   classes   候选类对共享偏移：[{ left:左字右侧类别, right:右字左侧类别, offset:数 }]
 *             也可用 offsets:[...] 给出该类对的全部候选共享偏移
 *   locked    不可变手调字偶（显式 0 同样锁定）：[{left,right,value}]
 *   proof     指定校样：{ text, intervals:[{left,right,min,max}], maxWidths:[每行印宽上限] }
 *   advances  可选的字符前进量（也可由 glyphs / font.glyphs 提供）
 *
 * 裁决次序（字典序）：普通例外数最少 -> 相对原逐字表的总改变量最少 -> 输入次序最前的决策向量。
 * 普通例外只能保留原字偶偏移；锁定字偶永远取锁定值；其余字偶取所分配类对选中的共享偏移。
 */

const EPS = 1e-9;
const keyOf = (left, right) => pairKey(left, right);
const classKeyOf = (leftCategory, rightCategory) => `${leftCategory}\u0000${rightCategory}`;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function finiteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(`${label} 必须是有限数值。`);
  return value;
}

function oneChar(value, label) {
  try {
    return scalar(value);
  } catch {
    throw Error(`${label} 必须是单个可排版字符。`);
  }
}

function categoryList(raw, label) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 16) throw Error(`${label} 必须是类别名数组。`);
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item.length || item.length > 24 || /[\u0000]/.test(item))
      throw Error(`${label} 中的类别名无效。`);
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function candidateOffsets(raw, label) {
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length || list.length > 16) throw Error(`${label} 至少需要一个候选偏移。`);
  const out = [];
  for (const item of list) {
    const v = finiteNumber(item, label);
    if (Math.abs(v) > 4096) throw Error(`${label} 超出字库单位范围。`);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/* 把多种输入形态归一成求解器使用的结构。 */
export function normalizeMergeCase(raw) {
  if (!raw || typeof raw !== 'object') throw Error('缺少字偶合并案例资料。');
  const units = raw.units ?? raw.font?.units ?? 1000;
  finiteNumber(units, 'units');
  if (!Number.isInteger(units) || units < 32 || units > 4096) throw Error('字体单位无效。');

  const advances = new Map();
  const ingestAdvances = (source) => {
    if (!source) return;
    if (source instanceof Map) {
      for (const [ch, glyph] of source) advances.set(ch, typeof glyph === 'number' ? glyph : glyph?.advance);
      return;
    }
    if (Array.isArray(source)) {
      for (const glyph of source) {
        if (glyph && typeof glyph === 'object' && glyph.ch != null)
          advances.set(oneChar(glyph.ch, '字形'), finiteNumber(glyph.advance, '前进量'));
      }
      return;
    }
    if (typeof source === 'object') {
      for (const [ch, value] of Object.entries(source))
        advances.set(oneChar(ch, '前进量键'), typeof value === 'object' ? value?.advance : value);
    }
  };
  ingestAdvances(raw.advances);
  ingestAdvances(raw.glyphs);
  ingestAdvances(raw.font?.glyphs);

  const rawPairList = raw.pairs ?? raw.font?.pairs ?? [];
  if (!Array.isArray(rawPairList) || rawPairList.length > 256) throw Error('合并字偶表最多 256 项。');
  const pairs = [];
  const pairByKey = new Map();
  rawPairList.forEach((item, index) => {
    if (!item || typeof item !== 'object') throw Error(`第 ${index + 1} 项字偶无效。`);
    const left = oneChar(item.left, `第 ${index + 1} 项左字`);
    const right = oneChar(item.right, `第 ${index + 1} 项右字`);
    const value = finiteNumber(item.value ?? item.adjustment, `第 ${index + 1} 项字偶偏移`);
    if (Math.abs(value) > units) throw Error(`字偶 ${left}${right} 的偏移超出字体单位。`);
    const key = keyOf(left, right);
    if (pairByKey.has(key)) throw Error(`字偶 ${left}${right} 重复。`);
    const pair = { index, key, left, right, value };
    pairs.push(pair);
    pairByKey.set(key, pair);
  });

  const sides = new Map();
  const rawSides = raw.sides ?? raw.merge?.sides ?? {};
  if (typeof rawSides !== 'object' || Array.isArray(rawSides)) throw Error('字模类别资料无效。');
  for (const [ch, sideInfo] of Object.entries(rawSides)) {
    const glyph = oneChar(ch, '类别归属字模');
    if (!sideInfo || typeof sideInfo !== 'object') throw Error(`字模 ${glyph} 的左右类别无效。`);
    sides.set(glyph, {
      left: categoryList(sideInfo.left, `字模 ${glyph} 左侧类别`),
      right: categoryList(sideInfo.right, `字模 ${glyph} 右侧类别`),
    });
  }

  const classCandidates = new Map();
  const ingestClass = (item, index) => {
    const leftCategory = typeof item?.left === 'string' ? item.left : null;
    const rightCategory = typeof item?.right === 'string' ? item.right : null;
    if (!leftCategory || !rightCategory) throw Error(`第 ${index + 1} 个类对缺少类别名。`);
    const candidates = candidateOffsets(item.offsets ?? item.offset, `类对 ${leftCategory}×${rightCategory} 偏移`);
    const ck = classKeyOf(leftCategory, rightCategory);
    if (!classCandidates.has(ck)) classCandidates.set(ck, candidates);
  };
  if (Array.isArray(raw.classes)) raw.classes.forEach(ingestClass);
  else if (Array.isArray(raw.merge?.classes)) raw.merge.classes.forEach(ingestClass);
  const rawClassOffsets = raw.classOffsets ?? raw.merge?.classOffsets ?? raw.font?.merge?.classOffsets;
  if (rawClassOffsets && typeof rawClassOffsets === 'object' && !Array.isArray(rawClassOffsets)) {
    Object.entries(rawClassOffsets).forEach(([name, spec], i) => {
      const [leftCategory, rightCategory] = name.split(/[|\u0000]/);
      ingestClass({ left: leftCategory, right: rightCategory, ...(typeof spec === 'object' ? spec : { offset: spec }) }, i);
    });
  }

  const locked = new Map();
  const lockedOrder = [];
  const rawLocked = raw.locked ?? raw.merge?.locked ?? [];
  if (!Array.isArray(rawLocked)) throw Error('锁定手调字偶必须是数组。');
  rawLocked.forEach((item, index) => {
    const left = oneChar(item?.left, `第 ${index + 1} 个锁定字偶左字`);
    const right = oneChar(item?.right, `第 ${index + 1} 个锁定字偶右字`);
    const key = keyOf(left, right);
    const old = pairByKey.get(key);
    let value;
    if (item.value != null || item.adjustment != null) {
      value = finiteNumber(item.value ?? item.adjustment, `锁定字偶 ${left}${right} 偏移`);
    } else if (old) {
      value = old.value;
    } else {
      throw Error(`锁定字偶 ${left}${right} 不在原逐字表中且未给出偏移。`);
    }
    if (old && Math.abs(old.value - value) > EPS)
      throw Error(`锁定字偶 ${left}${right} 的锁定值与原表不一致。`);
    if (!locked.has(key)) {
      locked.set(key, value);
      lockedOrder.push(key);
    }
  });

  const proofRaw = raw.proof ?? raw.merge?.proof ?? null;
  let text = raw.text ?? proofRaw?.text ?? '';
  if (typeof text !== 'string') throw Error('校样文字必须是字符串。');
  if (text.length > 160) throw Error('校样文本最多 160 个 UTF-16 字符单位。');
  const lineTexts = text.replace(/\r\n/g, '\n').split('\n');
  if (lineTexts.length > 5) throw Error('校样最多五行。');
  const lines = lineTexts.map(line => [...line]);

  const intervals = [];
  const rawIntervals = proofRaw?.intervals ?? raw.intervals ?? [];
  if (!Array.isArray(rawIntervals)) throw Error('字偶间距区间必须是数组。');
  rawIntervals.forEach((item, index) => {
    const left = oneChar(item?.left, `第 ${index + 1} 个区间字偶左字`);
    const right = oneChar(item?.right, `第 ${index + 1} 个区间字偶右字`);
    const min = finiteNumber(item.min, `区间 ${left}${right} 下限`);
    const max = finiteNumber(item.max, `区间 ${left}${right} 上限`);
    if (min > max) throw Error(`字偶 ${left}${right} 的间距区间上下限颠倒。`);
    intervals.push({ index, key: keyOf(left, right), left, right, min, max });
  });

  const maxWidths = new Map();
  const rawWidths = proofRaw?.maxWidths ?? proofRaw?.widths ?? raw.maxWidths ?? [];
  const ingestWidth = (entry, index) => {
    if (entry == null) return;
    if (typeof entry === 'number') {
      const cap = finiteNumber(entry, `第 ${index + 1} 行印宽上限`);
      if (cap <= 0) throw Error('印宽上限必须为正数。');
      maxWidths.set(index, cap);
    } else if (typeof entry === 'object') {
      const line = Number.isInteger(entry.line) ? entry.line : index;
      const cap = finiteNumber(entry.max ?? entry.width ?? entry.limit, `第 ${line + 1} 行印宽上限`);
      if (line < 0 || line >= lines.length) throw Error(`印宽上限指向不存在的第 ${line + 1} 行。`);
      if (cap <= 0) throw Error('印宽上限必须为正数。');
      maxWidths.set(line, cap);
    } else throw Error('印宽上限格式无效。');
  };
  if (Array.isArray(rawWidths)) rawWidths.forEach(ingestWidth);
  else if (typeof rawWidths === 'object') Object.entries(rawWidths).forEach(([line, cap]) => ingestWidth({ line: Number(line), max: cap }, Number(line)));

  return { units, pairs, pairByKey, sides, classCandidates, locked, lockedOrder, lines, intervals, maxWidths, advances, text };
}

const intervalAllows = (interval, value) => value >= interval.min - EPS && value <= interval.max + EPS;

/* 构造某一最终方案的实际间距解析器：单个字偶规则（锁定/普通例外）优先于类对规则。 */
export function makeResolver(nc, solution) {
  const individual = new Map();
  for (const key of nc.lockedOrder) individual.set(key, { value: nc.locked.get(key), kind: 'locked' });
  for (const key of solution.exceptions) {
    const pair = nc.pairByKey.get(key);
    individual.set(key, { value: pair.value, kind: 'exception' });
  }
  const assignment = solution.assignments; // Map: ch -> {left:cat|null,right:cat|null}
  const classOffsets = solution.classOffsets; // Map: classKey -> value
  return function resolve(left, right) {
    const key = keyOf(left, right);
    const solo = individual.get(key);
    if (solo) {
      const side = assignment.get(left)?.right;
      const other = assignment.get(right)?.left;
      let maskedClass = null;
      if (side && other) {
        const ck = classKeyOf(side, other);
        if (classOffsets.has(ck)) maskedClass = { classKey: ck, value: classOffsets.get(ck) };
      }
      return { ...solo, key, maskedClass };
    }
    const rightCategory = assignment.get(left)?.right;
    const leftCategory = assignment.get(right)?.left;
    if (rightCategory && leftCategory) {
      const ck = classKeyOf(rightCategory, leftCategory);
      if (classOffsets.has(ck)) return { value: classOffsets.get(ck), kind: 'class', key, classKey: ck };
    }
    return { value: 0, kind: 'none', key };
  };
}

/* 旧逐字表解析器：原表照原值，缺项为 0；显式 0 与缺项在数值上相同但来源标记为 old。 */
export function makeOldResolver(nc) {
  return function resolve(left, right) {
    const key = keyOf(left, right);
    const pair = nc.pairByKey.get(key);
    return { value: pair ? pair.value : 0, kind: pair ? 'old' : 'none', key };
  };
}

/* 按排版引擎同一套推进规则复算校样，并给出每个字偶的生效/遮住/推移谱系。 */
export function traceProof(nc, solution) {
  const resolveNew = solution ? makeResolver(nc, solution) : makeOldResolver(nc);
  const resolveOld = makeOldResolver(nc);
  const tracedLines = nc.lines.map((chars, row) => {
    const needAdvance = chars.map(ch => nc.advances.get(ch));
    if (needAdvance.some(a => !Number.isFinite(a)))
      throw Error(`第 ${row + 1} 行有字符缺少前进量，无法复算印宽。`);
    let penOld = 0;
    let penNew = 0;
    const tokens = chars.map((ch, i) => {
      const left = i > 0 ? chars[i - 1] : null;
      const oldEdge = i > 0 ? resolveOld(left, ch) : null;
      const newEdge = i > 0 ? resolveNew(left, ch) : null;
      if (i > 0) {
        penOld += oldEdge.value;
        penNew += newEdge.value;
      }
      const xOld = penOld;
      const xNew = penNew;
      penOld += nc.advances.get(ch);
      penNew += nc.advances.get(ch);
      return {
        ch, index: i, xOld, xNew, deltaX: xNew - xOld,
        adjustOld: oldEdge?.value ?? 0, adjustNew: newEdge?.value ?? 0,
        edge: newEdge ? {
          row, index: i, left, right: ch, key: keyOf(left, ch),
          oldValue: oldEdge.value, newValue: newEdge.value, change: newEdge.value - oldEdge.value,
          provenance: newEdge.kind, classKey: newEdge.classKey ?? null,
          maskedClass: newEdge.maskedClass ?? null,
        } : null,
      };
    });
    const edges = tokens.slice(1).map(t => t.edge);
    const widthOld = penOld;
    const widthNew = penNew;
    const maxWidth = nc.maxWidths.get(row) ?? null;
    return {
      row, text: chars.join(''), tokens, edges,
      widthOld, widthNew, maxWidth,
      widthOk: maxWidth == null ? true : widthNew <= maxWidth + EPS,
    };
  });
  return tracedLines;
}

function intervalChecks(nc, resolve) {
  return nc.intervals.map(interval => {
    const hit = resolve(interval.left, interval.right);
    return { ...interval, value: hit.value, provenance: hit.kind, ok: intervalAllows(interval, hit.value) };
  });
}

/* 冲突诊断：即便合并无解，也对原校样给出具体冲突字偶与印宽。 */
export function diagnoseMerge(nc) {
  const oldTrace = traceProof(nc, null);
  const conflicts = [];
  for (const check of intervalChecks(nc, makeOldResolver(nc))) {
    if (!check.ok) conflicts.push({
      type: 'interval', level: 'pair',
      left: check.left, right: check.right, key: check.key,
      min: check.min, max: check.max, value: check.value,
      source: nc.locked.has(check.key) ? 'locked' : 'old-table',
      message: `字偶 ${check.left}${check.right} 的实际间距 ${check.value} 不在要求区间 [${check.min}, ${check.max}] 内${nc.locked.has(check.key) ? '（锁定值不可改）' : '（原逐字表值）'}。`,
    });
  }
  for (const line of oldTrace) {
    if (line.maxWidth != null && line.widthOld > line.maxWidth + EPS) {
      conflicts.push({
        type: 'width', level: 'line', row: line.row, text: line.text,
        width: line.widthOld, maxWidth: line.maxWidth, excess: line.widthOld - line.maxWidth,
        contributors: line.edges.filter(e => e.oldValue !== 0).map(e => ({ key: e.key, left: e.left, right: e.right, adjust: e.oldValue })),
        message: `第 ${line.row + 1} 行印宽 ${line.widthOld} 超过上限 ${line.maxWidth}（超出 ${line.widthOld - line.maxWidth}）。`,
      });
    }
  }
  for (const interval of nc.intervals) {
    if (nc.locked.has(interval.key) && !intervalAllows(interval, nc.locked.get(interval.key))) {
      if (!conflicts.some(c => c.type === 'interval' && c.key === interval.key))
        conflicts.push({ type: 'locked-interval', level: 'pair', key: interval.key, message: `锁定字偶 ${interval.left}${interval.right} 的显式偏移 ${nc.locked.get(interval.key)} 无法满足区间 [${interval.min}, ${interval.max}]。` });
    }
  }
  return { conflicts, originalProof: oldTrace, intervalChecks: intervalChecks(nc, makeOldResolver(nc)) };
}

/* ---------------- 精确求解 ---------------- */

function lexKey(E, C, tie) { return [E, C, tie]; }
function keyLess(a, b) {
  if (a[0] !== b[0]) return a[0] < b[0];
  if (Math.abs(a[1] - b[1]) > EPS) return a[1] < b[1];
  for (let i = 0; i < Math.max(a[2].length, b[2].length); i++) {
    const x = a[2][i] ?? -1;
    const y = b[2][i] ?? -1;
    if (x !== y) return x < y;
  }
  return false;
}

export function solveMerge(rawCase) {
  const nc = normalizeMergeCase(rawCase);

  // 锁定值是所有方案的常量；先做不可调和的锁定区间检查。
  for (const interval of nc.intervals) {
    if (nc.locked.has(interval.key) && !intervalAllows(interval, nc.locked.get(interval.key))) {
      return { ok: false, reason: 'locked-interval', ...diagnoseMerge(nc), normalized: nc };
    }
  }

  // 决策变量 1：每个相关字模侧的类别归属（按输入中首次出现排序，域内按提供次序）。
  const sideVars = [];
  const sideId = new Map();
  const addSide = (ch, side, domain) => {
    const id = `${ch}\u0000${side}`;
    if (sideId.has(id)) return;
    sideId.set(id, sideVars.length);
    sideVars.push({ ch, side, domain });
  };
  for (const p of nc.pairs) {
    addSide(p.left, 'right', nc.sides.get(p.left)?.right ?? []);
    addSide(p.right, 'left', nc.sides.get(p.right)?.left ?? []);
  }
  for (const chars of nc.lines) {
    for (let i = 1; i < chars.length; i++) {
      addSide(chars[i - 1], 'right', nc.sides.get(chars[i - 1])?.right ?? []);
      addSide(chars[i], 'left', nc.sides.get(chars[i])?.left ?? []);
    }
  }

  // 决策变量 2：每个候选类对的共享偏移（按候选表次序）。
  const offsetVars = [...nc.classCandidates.entries()].map(([classKey, domain]) => ({ classKey, domain }));

  const nonLocked = nc.pairs.filter(p => !nc.locked.has(p.key));
  const excSlotOfPair = new Map(nonLocked.map((p, j) => [p.index, j]));

  let best = null; // {key, build()}

  const tieLength = sideVars.length + offsetVars.length + nc.pairs.length;
  const makeTie = (assignIdx, offsetIdx, excBits) => {
    const tie = new Array(tieLength).fill(-2);
    sideVars.forEach((_, i) => { tie[i] = assignIdx[i]; });
    offsetVars.forEach((_, i) => { tie[sideVars.length + i] = offsetIdx[i]; });
    for (const p of nc.pairs) {
      const slot = sideVars.length + offsetVars.length + p.index;
      if (nc.locked.has(p.key)) tie[slot] = -2;
      else tie[slot] = excBits[excSlotOfPair.get(p.index)];
    }
    return tie;
  };

  const consider = (E, C, tie, context) => {
    const key = lexKey(E, C, tie);
    if (!best || keyLess(key, best.key)) {
      best = { key, context };
    }
  };

  // 枚举类别归属（含空域侧：该侧无法进入任何类对）。
  const assignIdx = new Array(sideVars.length).fill(0);
  function enumerateAssignments(pos) {
    if (pos === sideVars.length) { enumerateOffsets(); return; }
    const variable = sideVars[pos];
    if (variable.domain.length === 0) {
      assignIdx[pos] = -1; // 无可加入类别
      enumerateAssignments(pos + 1);
      return;
    }
    for (let d = 0; d < variable.domain.length; d++) {
      assignIdx[pos] = d;
      enumerateAssignments(pos + 1);
    }
  }

  const offsetIdx = new Array(offsetVars.length).fill(0);
  function enumerateOffsets() {
    enumerateOffsetPos(0);
  }
  function enumerateOffsetPos(pos) {
    if (pos === offsetVars.length) { evaluatePlan(); return; }
    for (let d = 0; d < offsetVars[pos].domain.length; d++) {
      offsetIdx[pos] = d;
      enumerateOffsetPos(pos + 1);
    }
  }

  // 对一个完整的归属+偏移计划，求解普通例外位（最小例外数、最小改变量）。
  function evaluatePlan() {
    const sideCat = new Map();
    sideVars.forEach((v, i) => {
      const d = assignIdx[i];
      if (d >= 0) sideCat.set(`${v.ch}\u0000${v.side}`, v.domain[d]);
    });
    const offsets = new Map();
    offsetVars.forEach((v, i) => offsets.set(v.classKey, v.domain[offsetIdx[i]]));

    const classValueForKey = (left, right) => {
      const rc = sideCat.get(`${left}\u0000right`);
      const lc = sideCat.get(`${right}\u0000left`);
      if (!rc || !lc) return null;
      const ck = classKeyOf(rc, lc);
      return offsets.has(ck) ? offsets.get(ck) : null;
    };

    // 区间约束中不属原表的字偶：在本计划下只有类对一条路。
    for (const interval of nc.intervals) {
      if (nc.pairByKey.has(interval.key)) continue;
      const value = classValueForKey(interval.left, interval.right) ?? 0;
      if (!intervalAllows(interval, value)) return;
    }

    // 每个非锁定原字偶在本计划下的两种落点。
    const info = nonLocked.map(p => {
      const classVal = classValueForKey(p.left, p.right);
      const interval = nc.intervals.find(i => i.key === p.key);
      const canClass = classVal != null && (!interval || intervalAllows(interval, classVal));
      const canException = !interval || intervalAllows(interval, p.value);
      const domain = [];
      if (canClass) domain.push(0);   // 0 = 走类对共享偏移
      if (canException) domain.push(1); // 1 = 普通例外，保留原偏移
      return { pair: p, classVal, d: classVal == null ? 0 : Math.abs(classVal - p.value), domain };
    });
    if (info.some(x => x.domain.length === 0)) return;

    // 印宽线性式：每行 const[l] + Σ coef[l][j] * e_j <= cap[l]。
    const lineModel = nc.lines.map((chars, row) => {
      let constant = chars.reduce((sum, ch) => sum + (nc.advances.get(ch) ?? 0), 0);
      const coef = new Array(nonLocked.length).fill(0);
      chars.forEach((ch, i) => {
        if (i === 0) return;
        const left = chars[i - 1];
        const key = keyOf(left, ch);
        if (nc.locked.has(key)) { constant += nc.locked.get(key); return; }
        const pair = nc.pairByKey.get(key);
        if (!pair) {
          constant += classValueForKey(left, ch) ?? 0;
          return;
        }
        const decisionSlot = excSlotOfPair.get(pair.index);
        const meta = info[decisionSlot];
        if (meta.classVal == null) { constant += meta.pair.value; return; }
        constant += meta.classVal;
        coef[decisionSlot] += meta.pair.value - meta.classVal;
      });
      return { row, constant, coef, cap: nc.maxWidths.get(row) ?? null };
    });

    const excBits = new Array(nonLocked.length).fill(0);
    const recurse = (j, curE, curC, assignedCoef) => {
      if (best && curE > best.key[0]) return;
      if (best && curE === best.key[0] && curC > best.key[1] + EPS) return;
      // 印宽下界剪枝：剩余变量独立取使线性和最小的位。
      for (const model of lineModel) {
        if (model.cap == null) continue;
        let lhs = model.constant;
        for (let k = 0; k < j; k++) lhs += model.coef[k] * excBits[k];
        for (let k = j; k < info.length; k++) {
          let minTerm = Infinity;
          for (const e of info[k].domain) minTerm = Math.min(minTerm, model.coef[k] * e);
          lhs += minTerm;
        }
        if (lhs > model.cap + EPS) return;
      }
      if (j === info.length) {
        // 精确复核印宽。
        for (const model of lineModel) {
          if (model.cap == null) continue;
          const width = model.constant + model.coef.reduce((s, c, k) => s + c * excBits[k], 0);
          if (width > model.cap + EPS) return;
        }
        const tie = makeTie(assignIdx, offsetIdx, excBits);
        consider(curE, curC, tie, { assignIdx: [...assignIdx], offsetIdx: [...offsetIdx], excBits: [...excBits], sideCat, offsets });
        return;
      }
      const meta = info[j];
      // 输入次序固定为字偶表次序；位值 0（类对）先枚举，保证并列时输入次序靠前。
      for (const e of [0, 1]) {
        if (!meta.domain.includes(e)) continue;
        excBits[j] = e;
        recurse(j + 1, curE + e, curC + (e === 0 ? meta.d : 0), assignedCoef);
      }
      excBits[j] = 0;
    };
    recurse(0, 0, 0, null);
  }

  enumerateAssignments(0);

  if (!best) {
    return { ok: false, reason: 'no-feasible-plan', ...diagnoseMerge(nc), normalized: nc };
  }

  // 用最优决策重建方案并独立复算全部保护条件。
  const ctx = best.context;
  const assignment = new Map();
  sideVars.forEach((v, i) => {
    const d = ctx.assignIdx[i];
    if (!assignment.has(v.ch)) assignment.set(v.ch, { left: null, right: null });
    if (d >= 0) assignment.get(v.ch)[v.side] = v.domain[d];
  });
  const classOffsets = new Map();
  offsetVars.forEach((v, i) => classOffsets.set(v.classKey, v.domain[ctx.offsetIdx[i]]));
  const exceptions = [];
  ctx.excBits.forEach((e, j) => { if (e === 1) exceptions.push(nonLocked[j].key); });

  const solution = {
    ok: true,
    units: nc.units,
    assignments: assignment,
    assignmentList: [...assignment.entries()].map(([ch, sides]) => ({ ch, ...sides })),
    classOffsets,
    classOffsetList: [...classOffsets.entries()].map(([classKey, offset]) => {
      const [left, right] = classKey.split('\u0000');
      return { left, right, offset };
    }),
    exceptions,
    exceptionPairs: exceptions.map(key => nc.pairByKey.get(key)),
    locked: nc.lockedOrder.map(key => ({ ...nc.pairByKey.get(key), value: nc.locked.get(key) })),
    objective: { exceptions: best.key[0], change: Math.round(best.key[1] * 1e6) / 1e6 },
    tie: best.key[2],
  };

  const proof = traceProof(nc, solution);
  const intervalResults = intervalChecks(nc, makeResolver(nc, solution));
  const allIntervalsOk = intervalResults.every(r => r.ok);
  const allWidthsOk = proof.every(l => l.widthOk);
  if (!allIntervalsOk || !allWidthsOk) {
    // 搜索与复算不一致属于内部错误；按冲突处理并保留原校样。
    return { ok: false, reason: 'verification-failed', conflicts: [...intervalResults.filter(r => !r.ok).map(r => ({ type: 'interval', ...r })), ...proof.filter(l => !l.widthOk).map(l => ({ type: 'width', row: l.row, text: l.text, width: l.widthNew, maxWidth: l.maxWidth }))], originalProof: traceProof(nc, null), normalized: nc };
  }
  solution.proof = proof;
  solution.intervalResults = intervalResults;
  solution.diagnostics = diagnoseMerge(nc);
  return solution;
}

/* 浏览器侧直接由方案构造数字查找（方案中的 Map 或 JSON 反序列化后的普通对象均可）。 */
export function kerningLookup(solution) {
  const individual = new Map();
  for (const p of solution.locked ?? []) individual.set(p.key, p.value);
  for (const p of solution.exceptionPairs ?? []) individual.set(p.key, p.value);
  const sideOf = (store, ch) => (store instanceof Map ? store.get(ch) : store?.[ch]);
  const offsetOf = (store, ck) => (store instanceof Map ? store.get(ck) : store?.[ck]);
  const assignment = solution.assignments;
  const classOffsets = solution.classOffsets;
  return function lookup(left, right) {
    const key = pairKey(left, right);
    if (individual.has(key)) return individual.get(key);
    const rc = sideOf(assignment, left)?.right;
    const lc = sideOf(assignment, right)?.left;
    if (rc && lc) {
      const ck = classKeyOf(rc, lc);
      const offset = offsetOf(classOffsets, ck);
      if (offset != null) return offset;
    }
    return 0;
  };
}

/* JSON 安全的方案摘要（Map 转普通对象，便于 CLI 与界面展示）。 */
export function solutionToJSON(solution) {
  if (!solution || solution.ok === false) return solution;
  const assignments = {};
  if (solution.assignments instanceof Map)
    for (const [ch, sides] of solution.assignments) assignments[ch] = sides;
  else Object.assign(assignments, solution.assignments);
  const classOffsets = {};
  if (solution.classOffsets instanceof Map)
    for (const [ck, value] of solution.classOffsets) classOffsets[ck.replace('\u0000', '|')] = value;
  else for (const [ck, value] of Object.entries(solution.classOffsets ?? {})) classOffsets[ck] = value;
  return {
    ok: true,
    objective: solution.objective,
    assignments: solution.assignmentList ?? Object.entries(assignments).map(([ch, s]) => ({ ch, ...s })),
    classOffsets: solution.classOffsetList ?? Object.entries(classOffsets).map(([name, offset]) => {
      const [left, right] = name.split('|');
      return { left, right, offset };
    }),
    exceptions: solution.exceptions,
    locked: solution.locked?.map(p => ({ left: p.left, right: p.right, value: p.value })),
    proof: solution.proof?.map(line => ({
      row: line.row, text: line.text, widthOld: line.widthOld, widthNew: line.widthNew,
      maxWidth: line.maxWidth, widthOk: line.widthOk,
      edges: line.edges.map(e => ({ ...e })),
      tokens: line.tokens.map(t => ({ ch: t.ch, xOld: t.xOld, xNew: t.xNew, deltaX: t.deltaX, adjustOld: t.adjustOld, adjustNew: t.adjustNew })),
    })),
    intervalResults: solution.intervalResults?.map(r => ({ left: r.left, right: r.right, min: r.min, max: r.max, value: r.value, provenance: r.provenance, ok: r.ok })),
    conflicts: [],
  };
}

export {cmp as compareNumbers};
