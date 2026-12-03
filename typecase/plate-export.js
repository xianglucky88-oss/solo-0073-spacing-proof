// 制版交付导出：逐字保留内外圈与外圈归属，刀路顺序保证每字先切孔、后切外圈。
// 输出纯 JSON（切版机可消费的闭合边界），并附刀路 SVG 与校对用结构。

import {PLATE_FORMAT, toMm2} from './plate-geo.js';

const round6 = n => Math.round(n * 1e6) / 1e6;

export function ringToPathD(points) {
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'} ${round6(x)} ${round6(y)}`).join(' ')} Z`;
}

// plateFont：normalizePlateFont 的结果；policyResult 可选（已裁剪）。
export function buildPlateDocument(plateFont, ctx = {}) {
  const opt = {...(plateFont.options ?? {}), ...(ctx.options ?? {})};
  const policyResult = ctx.policyResult ?? null;
  const marksByGlyph = new Map((policyResult?.marks ?? []).map(m => [m.glyph, m]));
  const glyphs = plateFont.glyphs.map((g, glyphIndex) => {
    const rings = g.rings.map(r => ({
      id: r.id,
      role: r.role,
      ownerId: r.ownerId,
      areaUnits2: round6(Math.abs(r.area)),
      areaMm2: round6(toMm2(Math.abs(r.area), opt.unitsPerMm ?? 40)),
      points: r.points.map(([x, y]) => [round6(x), round6(y)]),
    }));
    const ringById = new Map(rings.map(r => [r.id, r]));
    const cutOrder = [...g.cutOrder];
    const cutPaths = cutOrder.map((id, order) => {
      const r = ringById.get(id);
      return {
        order: order + 1,
        ringId: id,
        role: r.role,
        ownerId: r.ownerId,
        cut: r.role === 'hole' ? 'hole-first' : 'outer-after-holes',
        d: ringToPathD(r.points),
      };
    });
    return {
      ch: g.ch,
      glyphIndex: g.glyphIndex ?? glyphIndex,
      advance: g.advance,
      rings,
      blocks: g.blocks.map(b => ({...b})),
      cutOrder,
      cutPaths,
      marks: marksByGlyph.has(g.ch) ? [marksByGlyph.get(g.ch)] : [],
      contactZones: (g.contactZones ?? []).map(z => ({
        id: z.id, kind: z.kind, classification: z.classification ?? null,
        location: z.bbox ?? null, gap: z.gap ?? 0, curve: z.curve ?? null,
      })),
    };
  });

  return {
    format: PLATE_FORMAT,
    version: 1,
    createdAt: ctx.createdAt ?? new Date().toISOString(),
    generator: 'typecase/plate',
    coordinateSystem: 'font-units-y-up',
    units: plateFont.units,
    ascent: plateFont.ascent,
    descent: plateFont.descent,
    fallback: plateFont.fallback,
    tolerances: {
      curveTolerance: opt.curveTolerance ?? 0.02,
      snapEps: opt.snapEps ?? 1e-6,
      judgeTolerance: opt.judgeTolerance ?? 0.5,
      unitsPerMm: opt.unitsPerMm ?? 40,
      maxDeleteAreaMm2: opt.maxDeleteAreaMm2 ?? 2,
      minSeparationUnits: opt.minSeparationUnits ?? 0,
    },
    cuttingOrderRule: 'per-glyph: every hole ring is cut before its owning outer ring; point-touch blocks remain separate paths',
    policy: policyResult ? {
      approvedDeletions: policyResult.deletedCount,
      markedGlyphs: policyResult.markedGlyphs,
      decisions: policyResult.decisions.map(d => ({
        glyph: d.glyph, faceId: d.faceId, decision: d.decision, reason: d.reason,
        areaMm2: round6(d.areaMm2), clearanceUnits: d.clearanceUnits == null ? null : round6(d.clearanceUnits),
        approvedBy: d.approvedBy,
      })),
    } : null,
    overprint: ctx.audit ? {
      summary: ctx.audit.summary,
      sites: ctx.audit.sites.map(s => ({
        siteId: s.siteId, glyph: s.glyph, verdict: s.verdict, classification: s.classification,
        actionable: s.actionable, zoneIds: s.zoneIds, ringIds: s.ringIds,
        point: s.point, tangent: s.tangent, observations: s.observations,
      })),
      findings: ctx.audit.findings.map(f => ({
        glyph: f.glyph, zoneId: f.zoneId, zoneKind: f.zoneKind,
        classification: f.classification, verdict: f.verdict,
        ringIds: f.ringIds, actionable: f.actionable, location: f.location,
      })),
    } : null,
    marks: policyResult?.marks ?? [],
    markedGlyphs: policyResult?.markedGlyphs ?? [],
    glyphs,
  };
}

// 仅含刀路的 SVG（按字库坐标，y 翻转显示），供车间快速预览。
export function plateCutSvg(document) {
  const cells = document.glyphs.map((g, i) => {
    const all = g.rings.flatMap(r => r.points);
    if (!all.length) return '';
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of all) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = 40, w = x1 - x0 + pad * 2, h = y1 - y0 + pad * 2;
    const sx = 220 / w;
    const k = Math.min(sx, 220 / h);
    const ox = 20 + i * 260, oy = 30;
    const tx = x => ox + (x - x0 + pad) * k;
    const ty = y => oy + (y1 + pad - y) * k;
    const paths = g.cutPaths.map(p => {
      const ring = g.rings.find(r => r.id === p.ringId);
      const d = ring.points.map(([x, y], j) => `${j ? 'L' : 'M'}${tx(x).toFixed(1)} ${ty(y).toFixed(1)}`).join(' ') + ' Z';
      const color = p.role === 'hole' ? '#b3541e' : '#1f3a5f';
      return `<path d="${d}" fill="${p.role === 'hole' ? 'none' : 'rgba(31,58,95,.10)'}" stroke="${color}" stroke-width="${p.role === 'hole' ? 1.6 : 1.2}" ${p.role === 'hole' ? 'stroke-dasharray="5 3"' : ''}/>`;
    }).join('');
    return `<g transform="translate(0,0)"><text x="${ox}" y="20" font-size="14" fill="#333">${escapeXml(g.ch)}（${g.cutOrder.length} 圈，孔先切）</text>${paths}</g>`;
  }).join('');
  const width = Math.max(640, document.glyphs.length * 260 + 40);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="300" viewBox="0 0 ${width} 300" font-family="sans-serif"><rect width="100%" height="100%" fill="#fffdf4"/>${cells}</svg>`;
}

export function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));
}
