// 套印/接触扫描核对。
//
// 旧字模的接触记录有两类本质不同的来源：
//   A. 整理中已消去的共边/同边异向重走桥——其线段本体不再是刀线，扫描只是
//      “扫过”该处（端点可能恰好接在保留圈的顶点上，不能据此误报孔边接触）；
//   B. 不同墨块与保留下来的孔边/外圈在一点真实接触（含二次曲线切点）——
//      必须作为实际接触事件，分别走刀并参与套印核对。
// 本模块先按区判定，再把同一接触位置的多条段观测聚合成接触站点。

import {pointSegmentDistance, onSegment} from './plate-geo.js';

const ANCHOR_EPS = 1e-4;

function zoneSpan(zone) {
  if (zone.kind === 'overlap-edge' && Array.isArray(zone.points) && zone.points.length >= 2) {
    return [zone.points[0], zone.points[1]];
  }
  return null;
}

// 沿共边跨度取内部采样点（不含端点，端点本就与相邻圈相接）。
function spanInteriorSamples([p0, p1]) {
  return [0.25, 0.5, 0.75].map(t => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
}

function ringsNearPoint(glyph, p, eps = ANCHOR_EPS) {
  const hits = [];
  for (const ring of glyph.rings) {
    let best = Infinity;
    for (let i = 0; i < ring.points.length; i++) {
      best = Math.min(best, pointSegmentDistance(p, ring.points[i], ring.points[(i + 1) % ring.points.length]));
    }
    if (best <= eps) hits.push({ringId: ring.id, role: ring.role, distance: best});
  }
  return hits;
}

function pointOf(zone) {
  return zone.point ?? zone.points?.[0] ?? null;
}

// 单条接触区观测的判定（不含站点聚合）。
function classifyZone(glyph, zone) {
  const span = zoneSpan(zone);
  if (span) {
    const interiorHits = spanInteriorSamples(span).flatMap(p => ringsNearPoint(glyph, p));
    if (interiorHits.length === 0) {
      return {
        classification: 'eliminated-shared-edge',
        verdict: 'sweep-eliminated-shared-edge',
        ringIds: [],
        evidence: 'span-interior-not-on-any-retained-ring',
      };
    }
    const roles = new Set(interiorHits.map(h => h.role));
    return {
      classification: roles.has('hole') ? 'retained-hole-edge-contact' : 'retained-shared-edge',
      verdict: roles.has('hole') ? 'contact-retained-hole-edge' : 'retained-edge-contact',
      ringIds: [...new Set(interiorHits.map(h => h.ringId))],
      evidence: 'span-interior-on-retained-ring',
    };
  }

  const p = pointOf(zone);
  if (!p) return {classification: 'unknown', verdict: 'unknown', ringIds: []};
  const hits = ringsNearPoint(glyph, p);
  const holeHits = hits.filter(h => h.role === 'hole');
  const outerHits = hits.filter(h => h.role === 'outer');
  const intra = zone.contourIndexes?.[0] === zone.contourIndexes?.[1];

  if (holeHits.length > 0 && !intra) {
    return {
      classification: 'retained-hole-edge-contact',
      verdict: 'contact-retained-hole-edge',
      ringIds: hits.map(h => h.ringId),
      evidence: 'contact-point-on-retained-hole',
    };
  }
  if ((zone.kind === 'tangent' || zone.kind === 'touch-point') && outerHits.length >= 2) {
    return {
      classification: 'point-contact-separate-blocks',
      verdict: 'point-contact-separate-cuts',
      ringIds: hits.map(h => h.ringId),
      curve: zone.curve ?? null,
      evidence: 'two-outer-rings-meet-at-point',
    };
  }
  if (zone.kind === 'cross') {
    return {
      classification: 'arrangement-crossing-resolved',
      verdict: 'crossing-resolved',
      ringIds: hits.map(h => h.ringId),
      evidence: 'crossing-split-into-arrangement',
    };
  }
  if (intra) {
    // 同一旧轮廓内部的接点/自触：属旧字模编码结构，不是不同墨块的套印接触。
    return {
      classification: 'intra-contour-encoding',
      verdict: 'sweep-eliminated-shared-edge',
      ringIds: hits.map(h => h.ringId),
      evidence: 'intra-contour-junction-of-old-matrix',
    };
  }
  if (hits.length === 0) {
    return {classification: 'no-retained-ring-at-zone', verdict: 'sweep-eliminated-shared-edge', ringIds: [], evidence: 'zone-absent-from-plate-boundary'};
  }
  return {
    classification: 'retained-outer-contact',
    verdict: 'retained-outer-contact',
    ringIds: hits.map(h => h.ringId),
    evidence: 'contact-on-retained-outer',
  };
}

// 把同一接触站点的多条观测合并：同点聚类，或点落在某共边跨度上则并入该共边站点。
function aggregateSites(glyph, findings) {
  const n = findings.length;
  const parent = Array.from({length: n}, (_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };

  const pointDist = (f1, f2) => {
    const p1 = f1.locationPoint, p2 = f2.locationPoint;
    if (!p1 || !p2) return Infinity;
    return Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const fi = findings[i], fj = findings[j];
      // 同位置点观测（切点处多条段对）。
      if (pointDist(fi, fj) <= ANCHOR_EPS * 100) union(i, j);
      // 点观测落在另一观测的共边跨度上（桥端点/共边端点并入共边站点）。
      for (const [pointF, spanF] of [[fi, fj], [fj, fi]]) {
        if (!pointF.locationPoint || !spanF.span) continue;
        const [p0, p1] = spanF.span;
        if (onSegment(p0, p1, pointF.locationPoint, 1e-6) ||
            Math.hypot(pointF.locationPoint[0] - p0[0], pointF.locationPoint[1] - p0[1]) <= 1e-6 ||
            Math.hypot(pointF.locationPoint[0] - p1[0], pointF.locationPoint[1] - p1[1]) <= 1e-6) {
          union(i, j);
        }
      }
    }
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i);
  }

  const priority = {
    'contact-retained-hole-edge': 0,
    'point-contact-separate-cuts': 1,
    'crossing-resolved': 2,
    'retained-edge-contact': 3,
    'retained-outer-contact': 4,
    'sweep-eliminated-shared-edge': 5,
    'unknown': 6,
  };
  return [...groups.values()].map((indices, siteIndex) => {
    const siteFindings = indices.map(i => findings[i]);
    // 站点内含“跨度内部不落在任何保留刀线上”的共边/重走观测时，整站都是扫过
    // 已消去共边；其端点与保留圈顶点的重合只是旧编码的接线点，不构成新接触。
    const hasEliminatedOverlap = siteFindings.some(
      f => f.zoneKind === 'overlap-edge' && f.verdict === 'sweep-eliminated-shared-edge',
    );
    const verdict = hasEliminatedOverlap
      ? 'sweep-eliminated-shared-edge'
      : siteFindings.map(f => f.verdict).sort((a, b) => (priority[a] ?? 9) - (priority[b] ?? 9))[0];
    const points = siteFindings.map(f => f.locationPoint).filter(Boolean);
    const spans = siteFindings.map(f => f.span).filter(Boolean);
    const rep = points[0] ?? (spans[0] ? [(spans[0][0][0] + spans[0][1][0]) / 2, (spans[0][0][1] + spans[0][1][1]) / 2] : null);
    return {
      siteId: `${glyph.ch}-S${siteIndex + 1}`,
      glyph: glyph.ch,
      verdict,
      classification: siteFindings.find(f => f.verdict === verdict)?.classification ?? verdict,
      actionable: verdict !== 'sweep-eliminated-shared-edge',
      zoneIds: siteFindings.map(f => f.zoneId),
      ringIds: [...new Set(siteFindings.flatMap(f => f.ringIds))],
      point: rep,
      span: spans[0] ?? null,
      tangent: siteFindings.some(f => f.curve),
      observations: siteFindings.length,
    };
  }).sort((a, b) => a.siteId.localeCompare(b.siteId, 'zh'));
}

// 对一部已整理字库做套印接触扫描。
export function scanOverprint(plateFont) {
  const findings = [];
  const sites = [];
  for (const glyph of plateFont.glyphs) {
    const glyphFindings = [];
    for (const zone of glyph.contactZones ?? []) {
      const verdict = classifyZone(glyph, zone);
      const f = {
        glyph: glyph.ch,
        zoneId: zone.id,
        zoneKind: zone.kind,
        contourIndexes: zone.contourIndexes ?? null,
        location: zone.bbox ?? null,
        locationPoint: pointOf(zone),
        span: zoneSpan(zone),
        gap: zone.gap ?? 0,
        ...verdict,
        actionable: verdict.verdict !== 'sweep-eliminated-shared-edge',
      };
      findings.push(f);
      glyphFindings.push(f);
    }
    sites.push(...aggregateSites(glyph, glyphFindings));
  }
  const count = v => sites.filter(s => s.verdict === v).length;
  const summary = {
    rawZones: findings.length,
    contactSites: sites.length,
    sweptEliminatedSharedEdges: count('sweep-eliminated-shared-edge'),
    retainedHoleEdgeContacts: count('contact-retained-hole-edge'),
    pointContactSeparateCuts: count('point-contact-separate-cuts'),
    crossingResolved: count('crossing-resolved'),
    retainedOuterContacts: count('retained-outer-contact'),
    actionableSites: sites.filter(s => s.actionable).length,
  };
  return {findings, sites, summary};
}

export function scanGlyphOverprint(glyph) {
  return scanOverprint({glyphs: [glyph]});
}
