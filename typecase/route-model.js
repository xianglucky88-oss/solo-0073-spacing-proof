import {contours as parseContours} from './outline-input.js';
import {scalar} from './scalar.js';
import {pairKey} from './pairs.js';

/**
 * 母稿路线数据合同（字标中间字号发布）。
 *
 * program = {
 *   id, title, units,
 *   wordmark: ['A','V'],                 // 字标中受印厂批次约束的字（顺序即排字顺序）
 *   requiredPairs: [{left:'A',right:'V'}],// 规定搭配字偶，必须随所选批次的左右字同用
 *   small:  Anchor,                      // 小字号母稿（区间起点）
 *   large:  Anchor,                      // 大字号母稿（区间终点）
 *   grades: [Grade],                     // 中间字号档（按字号升序）
 *   previousRelease: Release|null,       // 上一套已发布字样（无共同路线时保留）
 * }
 * Anchor  = { size, metrics:{ascent,descent}, glyphs:{ ch:{advance,contours} }, pairs:[{left,right,adjustment}], roles? }
 * Grade   = { id, size, mandatory, batches:[Batch], prefer:{ ch:[batchId,...] } }
 * Batch   = { id, glyphs:{ ch:{advance,contours} }, pairs:[...], metrics? }
 *
 * 同一字号档只能选一个批次；一个批次可以同时提供多个字的母稿。
 */

const round2 = (n) => Math.round(n * 100) / 100;
export const round3 = (n) => Math.round(n * 1000) / 1000;

function validateMetrics(m, units, where) {
  if (!m || !Number.isInteger(m.ascent) || m.ascent < 1 || m.ascent > units * 2 ||
      !Number.isInteger(m.descent) || m.descent < 0 || m.descent > units) {
    throw Error(`${where} 的竖向度量无效（需要 ascent 1..${units * 2}、descent 0..${units} 整数）。`);
  }
  return {ascent: m.ascent, descent: m.descent};
}

function normalizeGlyphMap(rawGlyphs, units, where) {
  if (!rawGlyphs || typeof rawGlyphs !== 'object') throw Error(`${where} 缺少字形表。`);
  const map = new Map();
  for (const [ch, g] of Object.entries(rawGlyphs)) {
    scalar(ch);
    if (!g || !Number.isFinite(g.advance) || g.advance <= 0 || g.advance > units * 3) {
      throw Error(`${where} 中「${ch}」的字宽无效。`);
    }
    const contours = parseContours(g.contours ?? [], units * 3);
    if (!contours.length) throw Error(`${where} 中「${ch}」缺少轮廓。`);
    map.set(ch, {ch, advance: g.advance, contours});
  }
  return map;
}

function normalizePairs(rawPairs, glyphs, units, where) {
  const map = new Map();
  for (const item of rawPairs ?? []) {
    const left = scalar(item?.left), right = scalar(item?.right), adjustment = item.adjustment;
    const key = pairKey(left, right);
    if (!glyphs.has(left) || !glyphs.has(right) || map.has(key) ||
        !Number.isFinite(adjustment) || Math.abs(adjustment) > units ||
        glyphs.get(left).advance + adjustment <= 0) {
      throw Error(`${where} 字偶 ${left}/${right} 无效或重复。`);
    }
    map.set(key, adjustment);
  }
  return map;
}

function normalizeAnchor(raw, units, where) {
  if (!raw || !Number.isFinite(raw.size) || raw.size <= 0 || raw.size > 400) {
    throw Error(`${where} 的字号无效。`);
  }
  const metrics = validateMetrics(raw.metrics, units, where);
  const glyphs = normalizeGlyphMap(raw.glyphs, units, where);
  const pairs = normalizePairs(raw.pairs, glyphs, units, where);
  const roles = new Map();
  for (const [ch, roleList] of Object.entries(raw.roles ?? {})) {
    if (!glyphs.has(ch)) throw Error(`${where} roles 引用了未定义字形「${ch}」。`);
    if (!Array.isArray(roleList) || roleList.length !== glyphs.get(ch).contours.length ||
        roleList.some(r => r !== 'outer' && r !== 'hole')) {
      throw Error(`${where} 中「${ch}」的轮廓角色（outer/hole）数量与轮廓不一致。`);
    }
    roles.set(ch, [...roleList]);
  }
  return {size: raw.size, metrics, glyphs, pairs, roles, id: raw.id ?? where};
}

export function compileRouteProgram(raw) {
  if (!raw || typeof raw !== 'object') throw Error('缺少母稿路线资料。');
  const units = raw.units;
  if (!Number.isInteger(units) || units < 32 || units > 4096) throw Error('units 无效。');
  if (!Array.isArray(raw.wordmark) || raw.wordmark.length < 1 || raw.wordmark.length > 16) {
    throw Error('字标需要 1–16 个受约束的字。');
  }
  const wordmark = [];
  for (const ch of raw.wordmark) { scalar(ch); if (!wordmark.includes(ch)) wordmark.push(ch); }
  const requiredPairs = (raw.requiredPairs ?? []).map(p => {
    const left = scalar(p?.left), right = scalar(p?.right);
    return {left, right, key: pairKey(left, right)};
  });
  if (new Set(requiredPairs.map(p => p.key)).size !== requiredPairs.length) throw Error('规定字偶重复。');

  const small = normalizeAnchor(raw.small, units, '小字号母稿');
  const large = normalizeAnchor(raw.large, units, '大字号母稿');
  if (!(small.size < large.size)) throw Error('小字号母稿字号必须小于大字号母稿。');
  for (const ch of wordmark) {
    if (!small.glyphs.has(ch) || !large.glyphs.has(ch)) throw Error(`小/大母稿必须都包含字标字「${ch}」。`);
  }
  for (const p of requiredPairs) {
    if (!small.pairs.has(p.key) || !large.pairs.has(p.key)) {
      throw Error(`小/大母稿必须都携带规定字偶 ${p.left}/${p.right}。`);
    }
  }

  const grades = (raw.grades ?? []).map((g, gi) => {
    if (!g || !g.id || !Number.isFinite(g.size) || !(small.size < g.size && g.size < large.size)) {
      throw Error(`第 ${gi + 1} 个中间字号档的字号必须严格位于小、大母稿之间。`);
    }
    if (typeof g.mandatory !== 'boolean') throw Error(`档位 ${g.id} 必须声明 mandatory。`);
    if (!Array.isArray(g.batches) || !g.batches.length) throw Error(`档位 ${g.id} 至少需要一批试印。`);
    const batchIds = new Set();
    const batches = g.batches.map(b => {
      if (!b?.id || batchIds.has(b.id)) throw Error(`档位 ${g.id} 的试印批 id 无效或重复。`);
      batchIds.add(b.id);
      const glyphs = normalizeGlyphMap(b.glyphs ?? {}, units, `档位 ${g.id} 批次 ${b.id}`);
      const pairs = normalizePairs(b.pairs, glyphs, units, `档位 ${g.id} 批次 ${b.id}`);
      let metrics = null;
      if (b.metrics) metrics = validateMetrics(b.metrics, units, `批次 ${b.id} 竖向度量`);
      const roles = new Map();
      for (const [ch, roleList] of Object.entries(b.roles ?? {})) {
        if (!glyphs.has(ch)) throw Error(`批次 ${b.id} roles 引用未定义字形「${ch}」。`);
        if (!Array.isArray(roleList) || roleList.length !== glyphs.get(ch).contours.length ||
            roleList.some(r => r !== 'outer' && r !== 'hole')) throw Error(`批次 ${b.id}「${ch}」角色无效。`);
        roles.set(ch, [...roleList]);
      }
      return {id: b.id, glyphs, pairs, metrics, roles};
    });
    const prefer = {};
    for (const [ch, order] of Object.entries(g.prefer ?? {})) {
      scalar(ch);
      if (!wordmark.includes(ch)) throw Error(`档位 ${g.id} 偏好只能针对字标内的字（${ch}）。`);
      if (!Array.isArray(order) || order.some(id => !batchIds.has(id)) || new Set(order).size !== order.length) {
        throw Error(`档位 ${g.id} 中「${ch}」的偏好批次顺序无效。`);
      }
      prefer[ch] = [...order];
    }
    return {id: g.id, size: g.size, mandatory: g.mandatory, batches, prefer};
  }).sort((a, b) => a.size - b.size);
  const gradeSizes = grades.map(g => g.size);
  if (new Set(gradeSizes).size !== gradeSizes.length) throw Error('中间字号档字号不得重复。');

  const previousRelease = raw.previousRelease ?? null;
  if (previousRelease && typeof previousRelease !== 'object') throw Error('上一套发布字样资料无效。');

  return {
    id: raw.id ?? 'wordmark-route', title: raw.title ?? '字标母稿路线', units,
    wordmark, requiredPairs, small, large, grades, previousRelease,
  };
}

// ---------- 连续均匀插值 ----------

export function lerp(a, b, u) { return a + (b - a) * u; }

export function interpolateCommands(ca, cb, u) {
  if (ca.length !== cb.length) throw Error('插值轮廓命令数量不一致。');
  return ca.map((cmdA, i) => {
    const cmdB = cb[i];
    if (cmdA[0] !== cmdB[0] || cmdA.length !== cmdB.length) throw Error('插值轮廓命令结构不一致。');
    const out = [cmdA[0]];
    for (let k = 1; k < cmdA.length; k++) out.push(round3(lerp(cmdA[k], cmdB[k], u)));
    return out;
  });
}

export function interpolateContours(ca, cb, u) {
  if (ca.length !== cb.length) throw Error('插值轮廓数量不一致。');
  return ca.map((pathA, i) => interpolateCommands(pathA, cb[i], u));
}

export function interpolateAnchor(a, b, u, sizeOverride) {
  const glyphs = new Map();
  for (const [ch, ga] of a.glyphs) {
    const gb = b.glyphs.get(ch);
    if (!gb) continue;
    glyphs.set(ch, {
      ch,
      advance: round2(lerp(ga.advance, gb.advance, u)),
      contours: interpolateContours(ga.contours, gb.contours, u),
    });
  }
  const pairKeys = new Set([...a.pairs.keys(), ...b.pairs.keys()]);
  const pairs = new Map();
  for (const key of pairKeys) {
    const va = a.pairs.get(key), vb = b.pairs.get(key);
    pairs.set(key, round2(lerp(va ?? vb, vb ?? va, u)));
  }
  const metrics = {
    ascent: Math.round(lerp(a.metrics.ascent, b.metrics.ascent, u)),
    descent: Math.round(lerp(a.metrics.descent, b.metrics.descent, u)),
  };
  const roles = new Map();
  for (const [ch, r] of a.roles) roles.set(ch, r);
  for (const [ch, r] of b.roles) roles.set(ch, r);
  return {size: sizeOverride ?? round2(lerp(a.size, b.size, u)), metrics, glyphs, pairs, roles};
}

/**
 * 已发布路线节点链：[{kind:'end',which:'small',anchor}, {kind:'grade',gradeId,batchId,size,anchor}, ..., large]
 * route.at(size) 找到包含该字号的相邻锚点段并做均匀插值；返回冻结锚点与来源。
 */
export function routeAt(route, size) {
  const nodes = route.nodes;
  if (!Number.isFinite(size) || size < nodes[0].anchor.size || size > nodes.at(-1).anchor.size) {
    throw Error(`字号 ${size} 超出发布路线覆盖区间 [${nodes[0].anchor.size}, ${nodes.at(-1).anchor.size}]。`);
  }
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i].anchor, b = nodes[i + 1].anchor;
    if (size <= b.size + 1e-9) {
      const u = b.size === a.size ? 0 : (size - a.size) / (b.size - a.size);
      const anchor = interpolateAnchor(a, b, u, size);
      return {
        size, anchor, u,
        segment: {from: nodes[i].ref, to: nodes[i + 1].ref, u},
        exact: Math.abs(size - b.size) < 1e-9 ? nodes[i + 1] : Math.abs(size - a.size) < 1e-9 ? nodes[i] : null,
      };
    }
  }
  const last = nodes.at(-1);
  return {size, anchor: last.anchor, u: 1, segment: {from: last.ref, to: last.ref, u: 1}, exact: last};
}

/** 把路线在某字号的结果冻结成现有排版管线可直接使用的编译字体形态。 */
export function routeFont(route, size, fallback = '□') {
  const at = routeAt(route, size);
  const {anchor} = at;
  const glyphs = new Map();
  for (const [ch, g] of anchor.glyphs) glyphs.set(ch, {ch, advance: g.advance, contours: g.contours});
  return {
    units: route.program.units,
    ascent: anchor.metrics.ascent,
    descent: anchor.metrics.descent,
    glyphs,
    pairs: anchor.pairs,
    fallback: glyphs.has(fallback) ? fallback : [...glyphs.keys()][0],
    route: {id: route.id, releaseId: route.releaseId, size, ...at.segment},
  };
}

/** 路线在一组字号上的度量表（字宽/字偶/竖向度量），供报告与 UI 使用。 */
export function routeMetricTable(route, sizes) {
  return sizes.map(size => {
    const at = routeAt(route, size);
    const row = {
      size,
      exactBatch: at.exact?.ref ?? 'interpolated',
      ascent: at.anchor.metrics.ascent,
      descent: at.anchor.metrics.descent,
      advances: {},
      pairs: {},
    };
    for (const ch of route.program.wordmark) row.advances[ch] = at.anchor.glyphs.get(ch)?.advance ?? null;
    for (const p of route.program.requiredPairs) row.pairs[p.key] = at.anchor.pairs.get(p.key) ?? null;
    return row;
  });
}
