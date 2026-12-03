// 字形轮廓整理主流程：
// 原稿奇偶填充 → 排列边界 → 按“墨在左”追踪简单闭合环 → 判定内外圈与外圈归属。
// 单点相触在顶点角度配对时自然拆成各自的环，不会合成自交的 8 字刀路。

import {buildArrangement, throwIfBlocked} from './plate-arrange.js';
import {flattenGlyphContours} from './plate-flatten.js';
import {
  DEFAULT_PLATE_OPTIONS, parityAt, signedArea, bboxOf, distance,
  pointSegmentDistance, segmentsIntersect, PlateImportError,
} from './plate-geo.js';

// 校验输出环：无重复点、无自交、无重走边。
export function validateSimpleRing(points) {
  const issues = [];
  const n = points.length;
  if (n < 3) issues.push('环点数不足');
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    if (distance(a, b) === 0) issues.push(`第 ${i} 条边为零长重走边`);
  }
  const seenEdges = new Set();
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    const key = [a, b].map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).sort().join('|');
    if (seenEdges.has(key)) issues.push('存在重复走边');
    seenEdges.add(key);
    for (let j = i + 1; j < n; j++) {
      // 相邻边（含首尾相接）共享顶点，属正常拐角。
      if (j === (i + 1) % n || (j + 1) % n === i) continue;
      const c = points[j], d = points[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d, 1e-9)) {
        issues.push(`环在边 ${i} 与边 ${j} 处自交或自触`);
        break;
      }
    }
    if (issues.some(x => x.includes('自交'))) break;
  }
  return issues;
}

// 单环（自身奇偶）是否包含点 p。
function ringContainsPoint(points, p) {
  return parityAt([points], p) === 1;
}

// 取环首边内侧（相对行进方向）的一个保证贴近环内的探针点。
function interiorProbe(points, towardLeft) {
  const a = points[0], b = points[1 % points.length];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len; // 左法向
  const off = Math.max(1e-6, Math.min(len * 0.05, 0.25));
  const sign = towardLeft ? 1 : -1;
  return [(a[0] + b[0]) / 2 + nx * off * sign, (a[1] + b[1]) / 2 + ny * off * sign];
}

// 在边界原子边上按角度配对追踪环。返回点序列数组。
function traceBoundaryRings(boundaryArcs, edges, nodes) {
  const arcsByEdge = new Map(boundaryArcs.map((arc, idx) => [arc.edge, idx]));
  // 每个节点上的边界射线（按极角升序）。
  const raysAt = new Map();
  for (const edge of edges) {
    if (!arcsByEdge.has(edge.id)) continue;
    for (const [nodeId, otherId] of [[edge.u, edge.v], [edge.v, edge.u]]) {
      if (!raysAt.has(nodeId)) raysAt.set(nodeId, []);
      const o = nodes[otherId];
      const n = nodes[nodeId];
      raysAt.get(nodeId).push({
        edgeId: edge.id, other: otherId,
        angle: Math.atan2(o.y - n.y, o.x - n.x),
      });
    }
  }
  for (const list of raysAt.values()) list.sort((a, b) => a.angle - b.angle);

  // nextArc[i]：沿墨在左的方向到达弧终点后，角度序上的顺时针后继弧。
  const nextArc = new Array(boundaryArcs.length).fill(-1);
  boundaryArcs.forEach((arc, i) => {
    const atNode = arc.to;
    const rays = raysAt.get(atNode);
    const backEdge = rays.find(r => r.edgeId === arc.edge);
    const idx = rays.indexOf(backEdge);
    const pred = rays[(idx - 1 + rays.length) % rays.length];
    const nextIdx = arcsByEdge.get(pred.edgeId);
    const nextArcData = boundaryArcs[nextIdx];
    if (nextArcData.from !== atNode) {
      throw new PlateImportError('边界环追踪在接触区无法稳定配对。', [{
        kind: 'topology', point: [nodes[atNode].x, nodes[atNode].y],
        bbox: [nodes[atNode].x, nodes[atNode].y, nodes[atNode].x, nodes[atNode].y],
      }]);
    }
    nextArc[i] = nextIdx;
  });

  const visited = new Array(boundaryArcs.length).fill(false);
  const rings = [];
  for (let start = 0; start < boundaryArcs.length; start++) {
    if (visited[start]) continue;
    const cycle = [];
    let cur = start;
    let guard = 0;
    while (cur !== -1 && !visited[cur] && guard++ <= boundaryArcs.length + 2) {
      visited[cur] = true;
      const arc = boundaryArcs[cur];
      cycle.push([nodes[arc.from].x, nodes[arc.from].y]);
      cur = nextArc[cur];
    }
    if (cur !== start) throw new PlateImportError('边界环追踪未闭合。', []);
    rings.push(cycle);
  }
  return rings;
}

function attachContacts(rings, zones) {
  for (const ring of rings) {
    ring.contactZones = [];
    for (const zone of zones) {
      if (!zone.points && zone.kind !== 'overlap-edge') continue;
      const probes = zone.points ?? [];
      let hit = false;
      for (const zp of probes) {
        for (let i = 0; i < ring.points.length; i++) {
          const a = ring.points[i], b = ring.points[(i + 1) % ring.points.length];
          if (pointSegmentDistance(zp, a, b) <= Math.max(1e-5, 1e-6 * 10)) { hit = true; break; }
        }
        if (hit) break;
      }
      if (hit) ring.contactZones.push(zone.id);
    }
  }
}

// 整理单个字形。glyph: {ch, advance?, contours:[...]}。
export function normalizeGlyph(glyph, options = {}) {
  const opt = {...DEFAULT_PLATE_OPTIONS, ...options};
  if (!glyph || typeof glyph.ch !== 'string') throw Error('制版字形缺少字符标识。');
  const sourceRings = flattenGlyphContours(glyph.contours, opt);
  const arrangement = buildArrangement(sourceRings, opt);
  throwIfBlocked(arrangement, glyph.ch);

  const sourcePointRings = sourceRings.map(r => r.points);
  const boundaryArcs = [];
  const sideMap = [];
  for (const edge of arrangement.edges) {
    const [ax, ay] = edge.a, [bx, by] = edge.b;
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const nx = -(by - ay) / len, ny = (bx - ax) / len; // a→b 的左法向
    // 探针必须紧贴原子边、不得跨过邻近的平行/相切边：取边长的千分之一并封顶 1e-4。
    const off = Math.max(1e-9, Math.min(len * 1e-3, 1e-4));
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const parityPlus = parityAt(sourcePointRings, [mx + nx * off, my + ny * off]);
    const parityMinus = parityAt(sourcePointRings, [mx - nx * off, my - ny * off]);
    sideMap.push({edge: edge.id, parityPlus, parityMinus, off});
    if (parityPlus === parityMinus) continue; // 两侧同墨（已消去共边）或两侧皆空
    if (parityPlus === 1) boundaryArcs.push({edge: edge.id, from: edge.u, to: edge.v});
    else boundaryArcs.push({edge: edge.id, from: edge.v, to: edge.u});
  }

  const rawCycles = traceBoundaryRings(boundaryArcs, arrangement.edges, arrangement.nodes);

  const rings = rawCycles.map((points, i) => {
    const area = signedArea(points);
    const issues = validateSimpleRing(points);
    const ring = {
      id: `R${i}`,
      points,
      area,                 // 有符号面积（y 向上）：正=外环，负=孔环
      inkArea: Math.abs(area),
      bbox: bboxOf(points),
      valid: issues.length === 0,
      issues,
      contactZones: [],
    };
    // 独立探针复核：行进左侧（墨侧）奇偶必须为 1。
    const leftProbe = interiorProbe(points, true);
    ring.inkOnLeft = parityAt(sourcePointRings, leftProbe) === 1;
    ring.role = area > 0 ? 'outer' : 'hole';
    return ring;
  });

  attachContacts(rings, arrangement.zones);

  // 嵌套树：用每个环自身内侧探针判定包含关系，面积最小的包含环为直接父环。
  const probes = rings.map(r => interiorProbe(r.points, r.role === 'outer'));
  const parent = new Array(rings.length).fill(-1);
  for (let i = 0; i < rings.length; i++) {
    let best = -1;
    for (let j = 0; j < rings.length; j++) {
      if (i === j) continue;
      if (ringContainsPoint(rings[j].points, probes[i])) {
        if (best === -1 || Math.abs(rings[j].area) < Math.abs(rings[best].area)) best = j;
      }
    }
    parent[i] = best;
  }
  // 孔环归属：沿父链找到第一个外环。
  for (let i = 0; i < rings.length; i++) {
    rings[i].ownerId = null;
    if (rings[i].role !== 'hole') continue;
    let cur = parent[i], guard = 0;
    while (cur !== -1 && guard++ <= rings.length + 1) {
      if (rings[cur].role === 'outer') { rings[i].ownerId = rings[cur].id; break; }
      cur = parent[cur];
    }
  }
  const blocks = rings.filter(r => r.role === 'outer').map(outer => ({
    id: `B${outer.id.slice(1)}`,
    outerRingId: outer.id,
    holeRingIds: rings.filter(h => h.role === 'hole' && h.ownerId === outer.id).map(h => h.id),
  }));
  // 先切孔、后切外圈：逐墨块给出刀路顺序。
  const cutOrder = [];
  for (const block of blocks) {
    cutOrder.push(...block.holeRingIds, block.outerRingId);
  }

  return {
    ch: glyph.ch,
    advance: glyph.advance ?? null,
    rings,
    blocks,
    cutOrder,
    contactZones: arrangement.zones.map(z => ({...z, _segments: undefined})),
    sideMap,
    sourceRingCount: sourceRings.length,
    droppedEdgeCount: arrangement.edges.length - boundaryArcs.length,
    options: opt,
  };
}

// 整理整部字库（原始 JSON 字库对象）。
export function normalizePlateFont(rawFont, options = {}) {
  if (!rawFont || !Array.isArray(rawFont.glyphs) || !rawFont.glyphs.length) throw Error('字库缺少字形集。');
  const seen = new Set();
  const glyphs = [];
  for (const [index, glyph] of rawFont.glyphs.entries()) {
    if (typeof glyph?.ch !== 'string' || [...glyph.ch].length !== 1) throw Error(`第 ${index + 1} 个字形字符标识无效。`);
    if (seen.has(glyph.ch)) throw Error(`字库中字形「${glyph.ch}」重复。`);
    seen.add(glyph.ch);
    glyphs.push(normalizeGlyph(glyph, {...options, glyphIndex: index}));
  }
  return {
    format: 'plate-normalized/v1',
    units: rawFont.units ?? null,
    ascent: rawFont.ascent ?? null,
    descent: rawFont.descent ?? null,
    fallback: rawFont.fallback ?? null,
    glyphs,
  };
}
