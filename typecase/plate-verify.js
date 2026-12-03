// 整理结果与原稿奇偶填充的独立核对：
//  - 确定性随机探针：同一展平表示下，原稿奇偶与交付环奇偶必须逐点一致；
//  - 扫描线面积：用更细的曲线参考展平积分原稿墨面积，与交付环面积比较；
//  - 边界带统计供校样报告使用。

import {parityAt, makeProbes, bboxOf} from './plate-geo.js';
import {flattenGlyphContours} from './plate-flatten.js';

// 扫描线偶数-奇数填充面积积分（rings 为点序列环数组）。
export function scanlineArea(rings, {step = 0.25, y0 = null, y1 = null} = {}) {
  const box = bboxOf(rings.flat());
  if (!box) return 0;
  const lo = y0 ?? box[1], hi = y1 ?? box[3];
  let area = 0;
  for (let y = lo + step / 2; y < hi; y += step) {
    const xs = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[(i + 1) % ring.length];
        if ((ay > y) !== (by > y)) {
          xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) area += (xs[i + 1] - xs[i]) * step;
  }
  return area;
}

// 逐点核对原稿源环与交付环的奇偶一致性。
export function probeEquivalence(sourceRings, plateRings, probes) {
  const mismatches = [];
  for (const p of probes) {
    const a = parityAt(sourceRings, p);
    const b = parityAt(plateRings, p);
    if (a !== b) mismatches.push({point: p, source: a, plate: b});
  }
  return {total: probes.length, mismatches};
}

// 对一个字形做完整填充核对。plateGlyph 为 normalizeGlyph 的结果。
export function verifyGlyphFill(glyph, plateGlyph, options = {}) {
  const tol = options.curveTolerance ?? 0.02;
  const sourceRings = flattenGlyphContours(glyph.contours, {curveTolerance: tol}).map(r => r.points);
  const plateRings = plateGlyph.rings.map(r => r.points);
  const box = bboxOf([...sourceRings.flat(), ...plateRings.flat()]);
  const probeCount = options.probeCount ?? 2400;
  const probes = makeProbes(box, probeCount, 20261203 + (glyph.ch?.codePointAt?.(0) ?? 0));
  const probeResult = probeEquivalence(sourceRings, plateRings, probes);

  // 细参考展平（更接近真实二次曲线）做面积核对。
  const fineRings = flattenGlyphContours(glyph.contours, {curveTolerance: options.referenceTolerance ?? 0.002}).map(r => r.points);
  const areaSource = scanlineArea(fineRings, {step: options.areaStep ?? 0.25});
  const areaPlate = scanlineArea(plateRings, {step: options.areaStep ?? 0.25});
  const areaRelDiff = areaSource === 0 ? (areaPlate === 0 ? 0 : 1) : Math.abs(areaPlate - areaSource) / areaSource;

  // 附加定点探针（由核对样本的构造给出）。
  const targeted = [];
  for (const [p, expected] of options.targeted ?? []) {
    const s = parityAt(sourceRings, p);
    const q = parityAt(plateRings, p);
    targeted.push({point: p, expected, source: s, plate: q, ok: expected == null ? s === q : s === expected && q === expected});
  }
  return {
    ch: glyph.ch,
    probeTotal: probeResult.total,
    probeMismatches: probeResult.mismatches.length,
    mismatchSamples: probeResult.mismatches.slice(0, 8),
    areaSource, areaPlate, areaRelDiff,
    targeted,
    targetedFailed: targeted.filter(t => !t.ok),
  };
}
