// 平面排列：把所有旧轮廓段在相交/相触/共线处切分，合并几何重合的原子边，
// 记录全部接触区（含二次曲线切点与无法判定的近缝）。

import {
  DEFAULT_PLATE_OPTIONS, distance, bboxOf, clusterPoints, PlateImportError,
  directionsParallel, ringClosest,
} from './plate-geo.js';

const PARAM_EPS = 1e-9;

function makeSegment(edge, segId, edgeIndex = -1) {
  return {
    id: segId,
    a: edge.a, b: edge.b,
    contourIndex: edge.contourIndex,
    cmdIndex: edge.cmdIndex,
    kind: edge.kind,
    edgeIndex,
  };
}

// 接触区是否为需要上报/核对的真实接触：跨轮廓关系全部保留；同轮廓仅保留
// 共边/重走、自交与非相邻自触，展平曲线时相邻弦共享端点的噪声丢弃。
function isMeaningfulZone(zone, segments, sourceRings) {
  if (zone.kind === 'near-gap') return true;
  const ci = zone.contourIndexes?.[0], cj = zone.contourIndexes?.[1];
  if (ci === undefined || cj === undefined) return true;
  if (ci !== cj) return true;
  if (zone.kind === 'overlap-edge' || zone.kind === 'cross') return true;
  const [i, j] = zone.segIds ?? [];
  const s1 = segments[i], s2 = segments[j];
  if (s1 && s2 && s1.edgeIndex >= 0 && s2.edgeIndex >= 0) {
    const n = sourceRings[ci].edges.length;
    const adjacent = Math.abs(s1.edgeIndex - s2.edgeIndex) === 1 ||
      (s1.edgeIndex === 0 && s2.edgeIndex === n - 1) ||
      (s2.edgeIndex === 0 && s1.edgeIndex === n - 1);
    if (adjacent) return false;
  }
  return true;
}

// 求两线段的接触关系与切分参数。返回 null 表示无接触。
function analyzePair(s1, s2) {
  const p1 = s1.a, p2 = s1.b, p3 = s2.a, p4 = s2.b;
  const r = [p2[0] - p1[0], p2[1] - p1[1]];
  const s = [p4[0] - p3[0], p4[1] - p3[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  const qp = [p3[0] - p1[0], p3[1] - p1[1]];
  const scale = Math.max(1, Math.hypot(r[0], r[1]), Math.hypot(s[0], s[1]));
  const denomEps = 1e-12 * scale * scale;

  if (Math.abs(den) > denomEps) {
    const t = (qp[0] * s[1] - qp[1] * s[0]) / den;
    const u = (qp[0] * r[1] - qp[1] * r[0]) / den;
    if (t < -PARAM_EPS || t > 1 + PARAM_EPS || u < -PARAM_EPS || u > 1 + PARAM_EPS) return null;
    const tc = Math.max(0, Math.min(1, t));
    const uc = Math.max(0, Math.min(1, u));
    const point = [p1[0] + tc * r[0], p1[1] + tc * r[1]];
    const proper = tc > PARAM_EPS && tc < 1 - PARAM_EPS && uc > PARAM_EPS && uc < 1 - PARAM_EPS;
    return {
      kind: proper ? 'cross' : 'touch-point',
      point,
      splits: [{seg: s1.id, t: tc, point}, {seg: s2.id, t: uc, point: [p3[0] + uc * s[0], p3[1] + uc * s[1]]}],
      points: [point],
    };
  }

  // 平行：先判共线。
  const rLen2 = r[0] * r[0] + r[1] * r[1];
  if (rLen2 > 0) {
    const lineDist = Math.abs(qp[0] * r[1] - qp[1] * r[0]) / Math.sqrt(rLen2);
    if (lineDist <= 1e-8 * Math.max(1, scale)) {
      const t3 = (qp[0] * r[0] + qp[1] * r[1]) / rLen2;
      const t4 = ((p4[0] - p1[0]) * r[0] + (p4[1] - p1[1]) * r[1]) / rLen2;
      const lo = Math.max(0, Math.min(t3, t4));
      const hi = Math.min(1, Math.max(t3, t4));
      if (hi + PARAM_EPS >= lo) {
        const at = tk => [p1[0] + tk * r[0], p1[1] + tk * r[1]];
        const pLo = at(lo), pHi = at(hi);
        const sLen2 = s[0] * s[0] + s[1] * s[1];
        const uOf = p => sLen2 > 0 ? Math.max(0, Math.min(1, ((p[0] - p3[0]) * s[0] + (p[1] - p3[1]) * s[1]) / sLen2)) : 0;
        const tiny = hi - lo <= PARAM_EPS;
        return {
          kind: tiny ? 'touch-point' : 'overlap-edge',
          point: tiny ? pLo : null,
          points: tiny ? [pLo] : [pLo, pHi],
          splits: [
            {seg: s1.id, t: lo, point: pLo}, {seg: s1.id, t: hi, point: pHi},
            {seg: s2.id, t: uOf(pLo), point: pLo}, {seg: s2.id, t: uOf(pHi), point: pHi},
          ],
        };
      }
    }
  }
  return null;
}

function pointAt(seg, t) {
  if (t <= 0) return [seg.a[0], seg.a[1]];
  if (t >= 1) return [seg.b[0], seg.b[1]];
  return [seg.a[0] + (seg.b[0] - seg.a[0]) * t, seg.a[1] + (seg.b[1] - seg.a[1]) * t];
}

// 把接触区中的切点标注为“曲线切点”：接触点落在某条 Q 命令端点且方向与切线平行。
function enrichTangentZones(zones, sourceRings, options) {
  const qEnds = sourceRings.flatMap(r => r.qEnds.map(q => ({...q, contourIndex: r.contourIndex})));
  for (const zone of zones) {
    if (zone.kind !== 'touch-point' || !zone.point) continue;
    for (const q of qEnds) {
      const candidates = [
        {at: q.start, tan: q.tanStart, end: 'start'},
        {at: q.end, tan: q.tanEnd, end: 'end'},
      ];
      for (const cand of candidates) {
        if (distance(zone.point, cand.at) <= Math.max(options.snapEps * 10, 1e-6)) {
          const otherSeg = zone.segIds.map(id => zone._segments[id])
            .find(seg => seg && seg.cmdIndex !== q.cmdIndex);
          if (otherSeg) {
            const dir = [otherSeg.b[0] - otherSeg.a[0], otherSeg.b[1] - otherSeg.a[1]];
            if (directionsParallel(dir, cand.tan, options.angleEps)) {
              zone.kind = 'tangent';
              zone.curve = {contourIndex: q.contourIndex, cmdIndex: q.cmdIndex, end: cand.end, tangent: cand.tan};
            }
          }
        }
      }
    }
  }
}

// 构造单个字形的排列。返回原子边、节点、接触区与阻断区。
export function buildArrangement(sourceRings, options = {}) {
  const opt = {...DEFAULT_PLATE_OPTIONS, ...options};
  const segments = sourceRings.flatMap(r => r.edges.map((e, i) => makeSegment(e, 0, i)));
  segments.forEach((seg, id) => { seg.id = id; });
  const splitMap = new Map(segments.map(s => [s.id, [{t: 0, point: s.a}, {t: 1, point: s.b}]]));
  const zones = [];
  let zoneSeq = 0;

  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const rel = analyzePair(segments[i], segments[j]);
      if (!rel) continue;
      const zone = {
        id: `Z${++zoneSeq}`, kind: rel.kind,
        point: rel.point ?? null,
        points: rel.points, bbox: bboxOf(rel.points),
        segIds: [i, j], contourIndexes: [segments[i].contourIndex, segments[j].contourIndex],
        gap: 0,
      };
      zone._segments = segments;
      zones.push(zone);
      for (const sp of rel.splits) {
        const list = splitMap.get(sp.seg);
        if (!list.some(e => Math.abs(e.t - sp.t) <= PARAM_EPS && distance(e.point, sp.point) <= opt.snapEps)) {
          list.push({t: sp.t, point: sp.point});
        }
      }
    }
  }
  enrichTangentZones(zones, sourceRings, opt);
  for (const z of zones) delete z._segments;

  // 近缝守卫（轮廓级）：两条旧轮廓之间没有任何确切接触/相交记录，而最小净距
  // 落在可判容差内时，拓扑无法稳定判定 → 定位接触区并拒绝制版。
  // 已在切点/相交处建立确切接触的轮廓对整体豁免（曲线在切点附近的自然趋近
  // 不是歧义接触，展平弦的相邻近似也不应被逐条误报）。
  const blockers = [];
  const contactContourPairs = new Set();
  for (const z of zones) {
    const [ci, cj] = z.contourIndexes ?? [];
    if (ci === undefined || cj === undefined || ci === cj) continue;
    contactContourPairs.add(ci < cj ? `${ci}:${cj}` : `${cj}:${ci}`);
  }
  for (let ci = 0; ci < sourceRings.length; ci++) {
    for (let cj = ci + 1; cj < sourceRings.length; cj++) {
      if (contactContourPairs.has(`${ci}:${cj}`)) continue;
      const near = ringClosest(sourceRings[ci].points, sourceRings[cj].points);
      if (near.gap > opt.snapEps && near.gap < opt.judgeTolerance) {
        const zone = {
          id: `B${blockers.length + 1}`, kind: 'near-gap', gap: near.gap,
          points: [near.pa, near.pb], bbox: bboxOf([near.pa, near.pb]),
          contourPair: [ci, cj], contourIndexes: [ci, cj], segIds: null,
        };
        blockers.push(zone);
        zones.push(zone);
      }
    }
  }

  // 切分原段并收集全部端点。
  const rawEdges = [];
  const allPoints = [];
  for (const seg of segments) {
    const params = splitMap.get(seg.id).map(e => e.t).sort((a, b) => a - b);
    const unique = [];
    for (const t of params) {
      if (!unique.length || Math.abs(t - unique.at(-1)) > 1e-12) unique.push(t);
    }
    for (let k = 0; k < unique.length - 1; k++) {
      const t0 = unique[k], t1 = unique[k + 1];
      if (t1 - t0 <= 1e-12) continue;
      const pa = pointAt(seg, t0), pb = pointAt(seg, t1);
      if (distance(pa, pb) <= opt.snapEps) continue;
      const ea = allPoints.push(pa) - 1;
      const eb = allPoints.push(pb) - 1;
      rawEdges.push({pa, pb, ea, eb, source: {
        segId: seg.id, contourIndex: seg.contourIndex, cmdIndex: seg.cmdIndex, kind: seg.kind,
      }});
    }
  }

  // 端点按数值归并容差聚类为排列节点。
  const clusters = clusterPoints(allPoints, opt.snapEps);
  const pointToNode = new Array(allPoints.length);
  const nodes = [];
  for (const cluster of clusters) {
    const nodeId = nodes.length;
    const repIndex = cluster.indices[0];
    const rep = allPoints[repIndex];
    nodes.push({id: nodeId, x: rep[0], y: rep[1]});
    for (const idx of cluster.indices) pointToNode[idx] = nodeId;
  }

  // 合并同节点对的原子边（几何共边/重走边在此合一）。
  const edgeMap = new Map();
  const edges = [];
  for (const re of rawEdges) {
    let u = pointToNode[re.ea], v = pointToNode[re.eb];
    if (u === v) continue;
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    let edge = edgeMap.get(key);
    if (!edge) {
      const [nu, nv] = u < v ? [u, v] : [v, u];
      edge = {id: edges.length, u: nu, v: nv, a: [nodes[nu].x, nodes[nu].y], b: [nodes[nv].x, nodes[nv].y], sources: []};
      edgeMap.set(key, edge);
      edges.push(edge);
    }
    edge.sources.push(re.source);
  }

  const reportZones = zones.filter(z => isMeaningfulZone(z, segments, sourceRings));
  return {nodes, edges, zones: reportZones, blockers, segments, options: opt};
}

export function throwIfBlocked(arrangement, ch) {
  if (arrangement.blockers.length) {
    const zones = arrangement.blockers.map(z => ({...z, glyph: ch}));
    throw new PlateImportError(
      `字形「${ch}」存在 ${zones.length} 处超出可判容差的接触区（近缝 ${zones.map(z => z.gap.toFixed(4)).join('、')} 字库单位），已定位接触区并拒绝制版。`,
      zones,
      {blockerCount: zones.length},
    );
  }
}
