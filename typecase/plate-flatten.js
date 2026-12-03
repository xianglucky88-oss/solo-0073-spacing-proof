// 把旧字模的 M/L/Q 轮廓展平为带溯源信息的折线环。
// 展平是确定性的：同一输入与同一 curveTolerance 永远得到同一结果。

import {DEFAULT_PLATE_OPTIONS} from './plate-geo.js';

function quadraticDeviation(a, b, c) {
  // 控制点弦中点偏差估计 |2b-a-c|/4（与既有 typecase/quadratic.js 同一口径）。
  return Math.hypot(2 * b[0] - a[0] - c[0], 2 * b[1] - a[1] - c[1]) / 4;
}

// 递归细分二次曲线，收集从 a 到 c 的采样点（a 已在调用方）。
function sampleQuadratic(a, b, c, tolerance, depth, out) {
  if (quadraticDeviation(a, b, c) <= tolerance || depth === 8) {
    out.push([c[0], c[1]]);
    return;
  }
  const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
  const middle = [(ab[0] + bc[0]) / 2, (ab[1] + bc[1]) / 2];
  sampleQuadratic(a, ab, middle, tolerance, depth + 1, out);
  sampleQuadratic(middle, bc, c, tolerance, depth + 1, out);
}

function finitePoint(v) {
  return Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
}

// 解析单个轮廓命令数组为折线环。
export function flattenContour(commands, contourIndex, tolerance = DEFAULT_PLATE_OPTIONS.curveTolerance) {
  if (!Array.isArray(commands) || commands.length < 3) throw Error('制版轮廓须从 M 起笔并包含至少两个绘图段。');
  if (commands[0]?.[0] !== 'M' || !finitePoint(commands[0].slice(1))) {
    throw Error(`第 ${contourIndex + 1} 条轮廓缺少合法的 M 起点。`);
  }
  const points = [[commands[0][1], commands[0][2]]];
  const edges = [];
  const qEnds = [];
  let current = points[0];
  const addEdge = (a, b, cmdIndex, kind) => {
    if (a[0] === b[0] && a[1] === b[1]) return; // 丢弃零长段（重走/重合起点）
    edges.push({a: [a[0], a[1]], b: [b[0], b[1]], contourIndex, cmdIndex, kind});
  };
  for (let cmdIndex = 1; cmdIndex < commands.length; cmdIndex++) {
    const cmd = commands[cmdIndex];
    if (!Array.isArray(cmd) || !['L', 'Q'].includes(cmd[0])) {
      throw Error(`第 ${contourIndex + 1} 条轮廓第 ${cmdIndex + 1} 段仅接受 L、Q。`);
    }
    if (cmd[0] === 'L') {
      if (cmd.length !== 3 || !finitePoint(cmd.slice(1))) throw Error('L 段坐标不合法。');
      const end = [cmd[1], cmd[2]];
      addEdge(current, end, cmdIndex, 'L');
      points.push(end);
      current = end;
    } else {
      if (cmd.length !== 5 || !finitePoint(cmd.slice(1, 3)) || !finitePoint(cmd.slice(3, 5))) {
        throw Error('Q 段需要控制点与终点四个有限坐标。');
      }
      const control = [cmd[1], cmd[2]];
      const end = [cmd[3], cmd[4]];
      qEnds.push({
        cmdIndex, start: [current[0], current[1]], control, end: [end[0], end[1]],
        tanStart: [control[0] - current[0], control[1] - current[1]],
        tanEnd: [end[0] - control[0], end[1] - control[1]],
      });
      const samples = [];
      sampleQuadratic(current, control, end, tolerance, 0, samples);
      let prev = current;
      for (const p of samples) {
        addEdge(prev, p, cmdIndex, 'Q');
        points.push(p);
        prev = p;
      }
      current = end;
    }
  }
  // 闭合：若末点不等于起点，补一条闭合边；若等于则不重复。
  const start = points[0];
  const last = points.at(-1);
  if (last[0] !== start[0] || last[1] !== start[1]) {
    addEdge(last, start, -1, 'Z');
    points.push([start[0], start[1]]);
  } else if (points.length > 1 && points[0] === points.at(-1)) {
    points.pop(); // 存储为不重复闭合点序列，环语义由取模闭合给出
  }
  if (points.length < 3 || edges.length < 3) throw Error(`第 ${contourIndex + 1} 条轮廓展平后不足以构成闭合边界。`);
  return {contourIndex, points, edges, qEnds};
}

// 解析一个字形的全部旧轮廓。
export function flattenGlyphContours(contours, options = {}) {
  const tolerance = options.curveTolerance ?? DEFAULT_PLATE_OPTIONS.curveTolerance;
  if (!Array.isArray(contours)) throw Error('字形轮廓必须是数组。');
  return contours.map((c, i) => flattenContour(c, i, tolerance));
}
