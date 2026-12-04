import {intersects} from './crossing.js';
import {inside} from './inside.js';

/**
 * 连续字号区间核查。
 *
 * 路线在两个相邻母稿锚点 A(u=0) 与 B(u=1) 之间对同名轮廓做逐控制点的
 * 均匀线性插值。本模块不只在试印字号（锚点本身）上核对，而是扫描整个
 * u∈[0,1]：
 *  - 对外圈多边形做非相邻边的自交/自触检查；
 *  - 对内孔与所有外圈做边界接触检查（相交或相切）；
 *  - 记录每个内孔在整条区间上的归属外圈（必须唯一且不更换）。
 *
 * 对仅含 M/L 的轮廓，每条边都是端点随 u 仿射移动的线段；对 Q 曲线先按
 * 固定参数细分成同样随 u 仿射移动的折线，再用四个方向多项式的根把
 * [0,1] 切成符号恒定的区间做精确判定，另加稠密扫描兜底与最小间隙报告。
 */

const ROOT_EPS = 1e-10;
const HIT_EPS = 1e-7;

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const lerpNum = (a, b, u) => a + (b - a) * u;

// 三个仿射点 P(u)=P0+u(P1-P0) 的有向面积（关于 u 的二次多项式系数）。
function orientPoly(a0, a1, b0, b1, c0, c1) {
  const v0 = sub(b0, a0), v1 = sub(b1, a1);
  const w0 = sub(c0, a0), w1 = sub(c1, a1);
  return [cross(v0, w0), cross(v0, w1) + cross(v1, w0), cross(v1, w1)];
}

function rootsInUnit(poly) {
  const [c0, c1, c2] = poly;
  const roots = [];
  const add = (r) => {
    if (Number.isFinite(r) && r >= -ROOT_EPS && r <= 1 + ROOT_EPS) {
      r = Math.min(1, Math.max(0, r));
      if (!roots.some(x => Math.abs(x - r) < 1e-9)) roots.push(r);
    }
  };
  if (Math.abs(c2) < 1e-12) {
    if (Math.abs(c1) > 1e-12) add(-c0 / c1);
  } else {
    const disc = c1 * c1 - 4 * c2 * c0;
    if (disc < -1e-9) return roots;
    const d = Math.sqrt(Math.max(0, disc));
    add((-c1 - d) / (2 * c2));
    add((-c1 + d) / (2 * c2));
  }
  return roots;
}

// 把一条命令轮廓展开成“移动顶点环”：每个顶点在 u=0/1 各有坐标。
// Q 的编码与 SVG 一致：['Q', 控制点x, 控制点y, 终点x, 终点y]。
const Q_SEGMENTS = 24;
function movingLoop(contourA, contourB) {
  if (contourA.length !== contourB.length) throw Error('相邻母稿轮廓命令结构不一致，无法逐点插值。');
  const verts = []; // {p0:[x,y], p1:[x,y]}
  let startA = null, startB = null;
  const pushVertex = (a, b) => verts.push({p0: [a[0], a[1]], p1: [b[0], b[1]]});
  for (let i = 0; i < contourA.length; i++) {
    const ca = contourA[i], cb = contourB[i];
    if (ca[0] !== cb[0]) throw Error('相邻母稿轮廓命令类型不一致。');
    if (i === 0) {
      if (ca[0] !== 'M') throw Error('轮廓必须以 M 起笔。');
      startA = [ca[1], ca[2]]; startB = [cb[1], cb[2]];
      pushVertex(startA, startB);
      continue;
    }
    if (ca[0] === 'L') {
      pushVertex([ca[1], ca[2]], [cb[1], cb[2]]);
    } else if (ca[0] === 'Q') {
      const cA = [ca[1], ca[2]], eA = [ca[3], ca[4]];
      const cB = [cb[1], cb[2]], eB = [cb[3], cb[4]];
      for (let k = 1; k <= Q_SEGMENTS; k++) {
        const t = k / Q_SEGMENTS, mt = 1 - t;
        const bA = [
          mt * mt * startA[0] + 2 * mt * t * cA[0] + t * t * eA[0],
          mt * mt * startA[1] + 2 * mt * t * cA[1] + t * t * eA[1],
        ];
        const bB = [
          mt * mt * startB[0] + 2 * mt * t * cB[0] + t * t * eB[0],
          mt * mt * startB[1] + 2 * mt * t * cB[1] + t * t * eB[1],
        ];
        pushVertex(bA, bB);
      }
      startA = eA; startB = eB;
    } else throw Error('仅支持 M、L、Q 轮廓命令。');
  }
  return verts;
}

const evalLoop = (loop, u) => loop.map(v => [lerpNum(v.p0[0], v.p1[0], u), lerpNum(v.p0[1], v.p1[1], u)]);

function movingEdges(loop) {
  const n = loop.length;
  return Array.from({length: n}, (_, i) => ({a: loop[i], b: loop[(i + 1) % n]}));
}
const evalEdge = (e, u) => [
  [lerpNum(e.a.p0[0], e.a.p1[0], u), lerpNum(e.a.p0[1], e.a.p1[1], u)],
  [lerpNum(e.b.p0[0], e.b.p1[0], u), lerpNum(e.b.p0[1], e.b.p1[1], u)],
];
const sharesVertex = (i, j, n) => {
  const d = Math.abs(i - j) % n;
  return d === 0 || d === 1 || d === n - 1;
};

// 两条移动线段在 u∈[0,1] 是否相交/接触；返回首次命中的候选 u。
function firstContactU(e, f) {
  const candidates = [0, 1];
  const pts = [
    [e.a, e.b, f.a], [e.a, e.b, f.b], [f.a, f.b, e.a], [f.a, f.b, e.b],
  ];
  for (const [p, q, r] of pts) {
    for (const r0 of rootsInUnit(orientPoly(p.p0, p.p1, q.p0, q.p1, r.p0, r.p1))) candidates.push(r0);
  }
  candidates.sort((a, b) => a - b);
  const uniq = [];
  for (const u of candidates) if (!uniq.some(x => Math.abs(x - u) < 1e-9)) uniq.push(u);
  const test = (u) => {
    const [a, b] = evalEdge(e, u), [c, d] = evalEdge(f, u);
    return intersects(a, b, c, d);
  };
  for (const u of uniq) {
    if (test(u)) return u;
    for (const du of [-HIT_EPS, HIT_EPS]) {
      const v = u + du;
      if (v >= 0 && v <= 1 && test(v)) return v;
    }
  }
  for (let i = 0; i < uniq.length - 1; i++) {
    const mid = (uniq[i] + uniq[i + 1]) / 2;
    if (uniq[i + 1] - uniq[i] > 1e-12 && test(mid)) return mid;
  }
  return null;
}

function pointSegmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function minClearance(loopA, loopB, u) {
  const A = evalLoop(loopA, u), B = evalLoop(loopB, u);
  let gap = Infinity;
  const edgesA = A.map((p, i) => [p, A[(i + 1) % A.length]]);
  const edgesB = B.map((p, i) => [p, B[(i + 1) % B.length]]);
  for (const p of A) for (const [c, d] of edgesB) gap = Math.min(gap, pointSegmentDistance(p, c, d));
  for (const p of B) for (const [a, b] of edgesA) gap = Math.min(gap, pointSegmentDistance(p, a, b));
  return gap;
}

function mergeWindows(flags, us) {
  const windows = [];
  let start = -1;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] && start < 0) start = i;
    if ((!flags[i] || i === flags.length - 1) && start >= 0) {
      const end = flags[i] ? i : i - 1;
      windows.push([us[start], us[end]]);
      start = -1;
    }
  }
  return windows;
}

/**
 * 核查两个相邻锚点之间、指定字符的整条插值区间。
 * anchors: {size, glyphs: Map<ch,{advance,contours}>}
 * 返回 {ok, events, badWindows, ownership, minClearance}。
 */
export function checkInterval(anchorA, anchorB, chars, options = {}) {
  const sweep = options.sweep ?? 900;
  const touchEps = options.touchEps ?? 1e-6;
  const events = [];
  const ownership = [];
  let worstClearance = Infinity, worstU = 0;

  for (const ch of chars) {
    const ga = anchorA.glyphs.get(ch), gb = anchorB.glyphs.get(ch);
    if (!ga || !gb) {
      events.push({kind: 'missing-glyph', ch, u: 0, size: anchorA.size, detail: '相邻锚点缺少该字母稿。'});
      continue;
    }
    if (ga.contours.length !== gb.contours.length) {
      events.push({kind: 'topology', ch, u: 0, size: anchorA.size, detail: '轮廓数量在相邻母稿间不一致。'});
      continue;
    }
    // 约定：每个字形轮廓数组中，显式 role 来自数据；没有 role 时按绕向+包含推断。
    // 这里直接由调用方在轮廓对象上挂 role 不可行（命令数组），故用 anchor 级
    // roles: Map<ch, string[]>（'outer'|'hole'），缺省把第一条当外圈、其余当内孔。
    const roles = options.roles?.get(ch) ?? ga.contours.map((_, i) => i === 0 ? 'outer' : 'hole');
    const loops = ga.contours.map((c, i) => movingLoop(c, gb.contours[i]));
    const outerIdx = loops.map((_, i) => i).filter(i => roles[i] === 'outer');
    const holeIdx = loops.map((_, i) => i).filter(i => roles[i] === 'hole');

    // 1) 外圈自交/自触（连续事件扫描）。
    for (const oi of outerIdx) {
      const edges = movingEdges(loops[oi]), n = edges.length;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (sharesVertex(i, j, n)) continue;
        const u = firstContactU(edges[i], edges[j]);
        if (u !== null) events.push({
          kind: 'outer-self-intersection', ch, contour: oi, u,
          size: lerpNum(anchorA.size, anchorB.size, u),
          detail: `外圈第 ${oi + 1} 条轮廓的第 ${i + 1}/${j + 1} 边在 u=${u.toFixed(6)} 自交或自触。`,
        });
      }
    }

    // 2) 内孔 vs 外圈（连续事件扫描）。
    for (const hi of holeIdx) for (const oi of outerIdx) {
      const eh = movingEdges(loops[hi]), eo = movingEdges(loops[oi]);
      for (let i = 0; i < eh.length; i++) for (let j = 0; j < eo.length; j++) {
        const u = firstContactU(eh[i], eo[j]);
        if (u !== null) events.push({
          kind: 'hole-outer-contact', ch, hole: hi, outer: oi, u,
          size: lerpNum(anchorA.size, anchorB.size, u),
          detail: `内孔第 ${hi + 1} 条轮廓与外圈第 ${oi + 1} 条在 u=${u.toFixed(6)} 相碰（内孔碰外圈）。`,
        });
      }
    }

    // 3) 稠密扫描：接触窗口、最小间隙、归属稳定性。
    const us = Array.from({length: sweep + 1}, (_, i) => i / sweep);
    const contactFlags = us.map(() => false);
    const clearanceFlags = us.map(() => false);
    let chWorst = Infinity, chWorstU = 0;
    for (let k = 0; k < us.length; k++) {
      const u = us[k];
      const evLoops = loops.map(l => evalLoop(l, u));
      // 自交与孔圈接触的稠密复核（带包围盒快速跳过）。
      const pairHit = (P, Q) => {
        const eP = P.map((p, i) => [p, P[(i + 1) % P.length]]);
        const eQ = Q.map((p, i) => [p, Q[(i + 1) % Q.length]]);
        for (const [a, b] of eP) for (const [c, d] of eQ) {
          if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
              Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
          if (intersects(a, b, c, d)) return true;
        }
        return false;
      };
      for (const oi of outerIdx) {
        const P = evLoops[oi];
        const n = P.length;
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          if (sharesVertex(i, j, n)) continue;
          if (intersects(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) contactFlags[k] = true;
        }
      }
      for (const hi of holeIdx) for (const oi of outerIdx) {
        if (pairHit(evLoops[hi], evLoops[oi])) contactFlags[k] = true;
        const gap = minClearance(loops[hi], loops[oi], u);
        if (gap < chWorst) { chWorst = gap; chWorstU = u; }
        if (gap < touchEps) clearanceFlags[k] = true;
      }
      // 归属：内孔重心被哪个外圈包含。
      for (const hi of holeIdx) {
        const H = evLoops[hi];
        const centroid = H.reduce((s, p) => [s[0] + p[0] / H.length, s[1] + p[1] / H.length], [0, 0]);
        const owners = outerIdx.filter(oi => inside([evLoops[oi]], centroid));
        ownership.push({ch, hole: hi, u, size: lerpNum(anchorA.size, anchorB.size, u), owners});
      }
    }
    if (chWorst < worstClearance) { worstClearance = chWorst; worstU = chWorstU; }

    const collisionWindows = mergeWindows(contactFlags, us).map(([u0, u1]) => ({
      u0, u1,
      size0: lerpNum(anchorA.size, anchorB.size, u0),
      size1: lerpNum(anchorA.size, anchorB.size, u1),
    }));
    // 用最小间隙窗口补充“接近坍缩”的区间（间隙低于接触阈值）。
    const gapWindows = mergeWindows(clearanceFlags, us).map(([u0, u1]) => ({
      u0, u1,
      size0: lerpNum(anchorA.size, anchorB.size, u0),
      size1: lerpNum(anchorA.size, anchorB.size, u1),
    }));
    for (const w of [...collisionWindows, ...gapWindows]) {
      const um = (w.u0 + w.u1) / 2;
      if (!events.some(e => e.kind === 'collapse-window' && e.ch === ch && Math.abs(e.u - um) < 1e-6)) {
        events.push({
          kind: 'collapse-window', ch, u: um,
          size: lerpNum(anchorA.size, anchorB.size, um),
          window: w, detail: `在字号区间 [${w.size0.toFixed(1)}, ${w.size1.toFixed(1)}] 出现轮廓坍缩/接触。`,
        });
      }
    }

    // 归属稳定性：每个孔在全部采样点上的 owner 集合必须恒定且恰有一个外圈。
    for (const hi of holeIdx) {
      const rows = ownership.filter(o => o.ch === ch && o.hole === hi);
      const sig = rows.map(r => r.owners.join('|')).filter(Boolean);
      const distinct = [...new Set(sig)];
      const ambiguous = rows.some(r => r.owners.length !== 1);
      if (ambiguous || distinct.length !== 1) {
        events.push({
          kind: 'hole-ownership', ch, hole: hi, u: 0,
          size: anchorA.size,
          detail: `内孔归属在区间内发生变化或无法唯一归属（${distinct.join(' → ') || '无外圈包含'}）。`,
        });
      }
    }
  }

  const HARD_KINDS = new Set([
    'outer-self-intersection', 'hole-outer-contact', 'hole-ownership', 'missing-glyph', 'topology',
  ]);
  const hardEvents = events.filter(e => HARD_KINDS.has(e.kind));
  return {
    ok: hardEvents.length === 0,
    events,
    hardEvents,
    ownership,
    minClearance: Number.isFinite(worstClearance) ? worstClearance : null,
    minClearanceU: worstU,
    minClearanceSize: lerpNum(anchorA.size, anchorB.size, worstU),
  };
}

/** 只做布尔判定的便捷封装。 */
export function intervalValid(anchorA, anchorB, chars, options) {
  return checkInterval(anchorA, anchorB, chars, options).ok;
}

/** 计算某字符在指定 u 处内孔与外圈的最小间隙（单位：字体单位）。 */
export function clearanceAt(anchorA, anchorB, ch, u, roles) {
  const ga = anchorA.glyphs.get(ch), gb = anchorB.glyphs.get(ch);
  if (!ga || !gb || ga.contours.length !== gb.contours.length) return Infinity;
  const roleList = roles?.get(ch) ?? ga.contours.map((_, i) => i === 0 ? 'outer' : 'hole');
  const loops = ga.contours.map((c, i) => movingLoop(c, gb.contours[i]));
  const outerIdx = loops.map((_, i) => i).filter(i => roleList[i] === 'outer');
  const holeIdx = loops.map((_, i) => i).filter(i => roleList[i] === 'hole');
  let gap = Infinity;
  for (const hi of holeIdx) for (const oi of outerIdx) gap = Math.min(gap, minClearance(loops[hi], loops[oi], u));
  return gap;
}
