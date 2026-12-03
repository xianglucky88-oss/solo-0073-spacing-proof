// 制版轮廓整理：基础几何与奇偶判定。
// 所有坐标沿用字库单位（y 轴向上，与轮廓 JSON 一致），导出时再按切版机需要处理方向。

export const PLATE_FORMAT = 'plate-cut/v1';

export const DEFAULT_PLATE_OPTIONS = Object.freeze({
  // 二次曲线展平的最大弦偏差（字库单位）。必须小于可判容差。
  curveTolerance: 0.02,
  // 数值归并容差：同一接触点在不同求交计算中的浮点偏差。
  snapEps: 1e-6,
  // 工艺可判容差（字库单位）：小于该间距且无确切相交/重合证据的接触区，
  // 无法稳定判定“相触还是有缝”，按超出可判容差处理并拒绝制版。
  judgeTolerance: 0.5,
  // 实物换算：1 毫米对应的字库单位（示例字库 1000 units = 40 mm 字身）。
  unitsPerMm: 40,
  // 允许删除的小面实物面积上限（平方毫米）；仅在工艺员明确批准时生效。
  maxDeleteAreaMm2: 2,
  // 小面与其他墨块/孔之间要求的最小净距（字库单位），0 表示不得相触/重叠。
  minSeparationUnits: 0,
  // 接触点切线平行判定的角度容差（弧度）。
  angleEps: 1e-3,
});

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const scale = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const length = a => Math.hypot(a[0], a[1]);
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// 三角形定向：>0 表示 a→b→c 逆时针（y 向上）。
export function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

export function bboxOf(points) {
  if (!points || !points.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

// 有向面积的两倍（Shoelace）；y 向上时正数为逆时针外环，负数为顺时针孔环。
export function signedArea2(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - y0 * x1;
  }
  return sum;
}
export const signedArea = points => signedArea2(points) / 2;

// 点到线段的最短距离。
export function pointSegmentDistance(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const len2 = abx * abx + aby * aby;
  if (len2 === 0) return distance(p, a);
  let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + abx * t), p[1] - (a[1] + aby * t));
}

// 两线段是否有任何交点（含端点相触、共线重合）。
export function segmentsIntersect(a, b, c, d, eps = 1e-12) {
  const p = orient(a, b, c), q = orient(a, b, d);
  const r = orient(c, d, a), s = orient(c, d, b);
  const crossOpposite = (p * q < 0 && r * s < 0) ||
    (Math.abs(p) <= eps && onSegment(a, b, c)) ||
    (Math.abs(q) <= eps && onSegment(a, b, d)) ||
    (Math.abs(r) <= eps && onSegment(c, d, a)) ||
    (Math.abs(s) <= eps && onSegment(c, d, b));
  return crossOpposite;
}

export function onSegment(a, b, p, eps = 1e-9) {
  return Math.min(a[0], b[0]) - eps <= p[0] && p[0] <= Math.max(a[0], b[0]) + eps &&
    Math.min(a[1], b[1]) - eps <= p[1] && p[1] <= Math.max(a[1], b[1]) + eps;
}

// 两线段最短距离；相交/相触时为 0。
export function segmentDistance(a, b, c, d) {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b),
  );
}

// 环（点序列，隐式闭合）之间的最短距离。
export function ringDistance(ringA, ringB) {
  return ringClosest(ringA, ringB).gap;
}

// 两环最近点对与距离（用于接触区定位）。
export function ringClosest(ringA, ringB) {
  let best = {gap: Infinity, pa: ringA[0] ?? [0, 0], pb: ringB[0] ?? [0, 0]};
  const consider = (a, b, c, d) => {
    const g = segmentDistance(a, b, c, d);
    if (g < best.gap) {
      let pa, pb;
      if (g === 0) {
        pa = closestOnSegment(a, b, c, d);
        pb = closestOnSegment(c, d, a, b);
      } else {
        const candidates = [
          {g: pointSegmentDistance(a, c, d), pa: a, pb: nearestOnSegmentPoint(a, c, d)},
          {g: pointSegmentDistance(b, c, d), pa: b, pb: nearestOnSegmentPoint(b, c, d)},
          {g: pointSegmentDistance(c, a, b), pa: nearestOnSegmentPoint(c, a, b), pb: c},
          {g: pointSegmentDistance(d, a, b), pa: nearestOnSegmentPoint(d, a, b), pb: d},
        ].sort((x, y) => x.g - y.g);
        pa = candidates[0].pa; pb = candidates[0].pb;
      }
      best = {gap: g, pa, pb};
    }
  };
  for (let i = 0; i < ringA.length; i++) {
    const a = ringA[i], b = ringA[(i + 1) % ringA.length];
    for (let j = 0; j < ringB.length; j++) {
      consider(a, b, ringB[j], ringB[(j + 1) % ringB.length]);
    }
  }
  return best;
}

function nearestOnSegmentPoint(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const len2 = abx * abx + aby * aby;
  if (len2 === 0) return [a[0], a[1]];
  let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + abx * t, a[1] + aby * t];
}

// 相交线段的一个代表接触点（取参数求解近似由调用方场景保证足够）。
function closestOnSegment(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-15) return [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
  const qp = [c[0] - a[0], c[1] - a[1]];
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den;
  const tc = Math.max(0, Math.min(1, t));
  return [a[0] + tc * r[0], a[1] + tc * r[1]];
}

// 原稿奇偶填充判定：points 为若干展平后的闭合环，射线法半开规则避免顶点重复计数。
export function parityAt(rings, p) {
  const [px, py] = p;
  let covered = false;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      if ((ay > py) !== (by > py)) {
        const xint = ax + ((bx - ax) * (py - ay)) / (by - ay);
        if (px < xint) covered = !covered;
      }
    }
  }
  return covered ? 1 : 0;
}

// 确定性伪随机探针（用于整理结果与原稿填充的逐点核对）。
export function makeProbes(bbox, count, seed = 20261203) {
  const [x0, y0, x1, y1] = bbox;
  let state = seed >>> 0;
  const rand = () => {
    // xorshift32
    state ^= state << 13; state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
  const probes = [];
  for (let i = 0; i < count; i++) {
    probes.push([x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0)]);
  }
  return probes;
}

// 并查集式点聚类：距离 ≤ eps 的点归入同一簇，返回每簇代表点与直径。
export function clusterPoints(points, eps) {
  const n = points.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (distance(points[i], points[j]) <= eps) union(i, j);
    }
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i);
  }
  return [...groups.values()].map(indices => {
    const pts = indices.map(i => points[i]);
    let diameter = 0;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        diameter = Math.max(diameter, distance(pts[i], pts[j]));
    const centroid = pts.reduce((acc, p) => [acc[0] + p[0] / pts.length, acc[1] + p[1] / pts.length], [0, 0]);
    return { indices, points: pts, rep: centroid, diameter, bbox: bboxOf(pts) };
  });
}

export class PlateImportError extends Error {
  constructor(message, zones = [], details = {}) {
    super(message);
    this.name = 'PlateImportError';
    this.zones = zones;
    this.details = details;
  }
}

export function toMm2(areaUnits2, unitsPerMm) {
  return areaUnits2 / (unitsPerMm * unitsPerMm);
}

// 角度差是否平行（无向直线方向，模 π）。
export function directionsParallel(d1, d2, angleEps = DEFAULT_PLATE_OPTIONS.angleEps) {
  const a1 = Math.atan2(d1[1], d1[0]);
  const a2 = Math.atan2(d2[1], d2[0]);
  let diff = Math.abs(a1 - a2) % Math.PI;
  if (diff > Math.PI / 2) diff = Math.PI - diff;
  return diff <= angleEps;
}
