// 小面删除策略：必须同时满足
//  1) 工艺员在审批记录中明确允许（approvedBy 非空且 faceId 匹配）；
//  2) 与其他墨块和孔净距满足要求（不得相触/重叠）；
//  3) 实际墨面积小于给定实物面积上限。
// 任一不满足都保留，并在受影响字形上留痕。

import {DEFAULT_PLATE_OPTIONS, ringDistance, toMm2, bboxOf} from './plate-geo.js';

function ringById(glyph, id) {
  return glyph.rings.find(r => r.id === id);
}

// 评估单个外环作为小面的全部度量（不做面积过滤）。
export function evaluateOuterFace(glyph, outer, opt) {
  const block = glyph.blocks.find(b => b.outerRingId === outer.id);
  const holeAreas = (block?.holeRingIds ?? [])
    .map(id => ringById(glyph, id))
    .filter(Boolean)
    .reduce((sum, h) => sum + Math.abs(h.area), 0);
  const inkAreaUnits2 = Math.max(0, Math.abs(outer.area) - holeAreas);
  const areaMm2 = toMm2(inkAreaUnits2, opt.unitsPerMm);
  const ownHoles = new Set(block?.holeRingIds ?? []);
  let clearance = Infinity, nearestRingId = null;
  for (const other of glyph.rings) {
    if (other.id === outer.id || ownHoles.has(other.id)) continue;
    const d = ringDistance(outer.points, other.points);
    if (d < clearance) { clearance = d; nearestRingId = other.id; }
  }
  return {
    faceId: `${glyph.ch}:${outer.id}`,
    glyph: glyph.ch, glyphIndex: glyph.glyphIndex ?? null,
    ringId: outer.id, blockId: block?.id ?? null,
    bbox: outer.bbox ?? bboxOf(outer.points),
    areaUnits2: inkAreaUnits2, areaMm2,
    clearanceUnits: Number.isFinite(clearance) ? clearance : null,
    nearestRingId,
    separated: (Number.isFinite(clearance) ? clearance : Infinity) > opt.minSeparationUnits,
    underAreaLimit: areaMm2 < opt.maxDeleteAreaMm2,
    hasHoles: (block?.holeRingIds?.length ?? 0) > 0,
  };
}

// 列出低于面积上限的小面候选（附带分离度测量）。
export function listSmallFaceCandidates(plateFont, policy = {}) {
  const opt = {...DEFAULT_PLATE_OPTIONS, ...policy};
  const candidates = [];
  for (const glyph of plateFont.glyphs) {
    for (const outer of glyph.rings.filter(r => r.role === 'outer')) {
      const record = evaluateOuterFace(glyph, outer, opt);
      if (record.underAreaLimit) candidates.push(record);
    }
  }
  return candidates;
}

function approvalMap(approvals) {
  const map = new Map();
  for (const a of approvals ?? []) {
    if (a && typeof a.faceId === 'string' && typeof a.approvedBy === 'string' && a.approvedBy.trim()) {
      map.set(a.faceId, a);
    }
  }
  return map;
}

// 应用策略，返回裁剪后的 plateFont、逐项决定与字形标记。
export function applySmallFacePolicy(plateFont, policy = {}) {
  const opt = {...DEFAULT_PLATE_OPTIONS, ...policy};
  const approvals = approvalMap(policy.approvals);
  const decisions = [];
  const removedByGlyph = new Map();

  // 全部外环的评估记录（用于审批了超面积面时给出 area-limit 决定）。
  const allRecords = new Map();
  for (const glyph of plateFont.glyphs) {
    for (const outer of glyph.rings.filter(r => r.role === 'outer')) {
      const rec = evaluateOuterFace(glyph, outer, opt);
      allRecords.set(rec.faceId, rec);
    }
  }

  const decide = (c, approval) => {
    if (!c.underAreaLimit) return {decision: 'retain', reason: 'area-limit'};
    if (!c.separated) {
      return {decision: 'retain', reason: c.clearanceUnits === 0 ? 'contacts-other-block-or-hole' : 'too-close-to-other-block-or-hole'};
    }
    if (!approval) return {decision: 'retain', reason: 'no-engineer-approval'};
    return {decision: 'delete', reason: 'approved-isolated-under-area'};
  };

  for (const [faceId, c] of allRecords) {
    // 只对“小面候选”或“被明确审批的面”产生决定，避免对普通大墨块刷屏。
    const approval = approvals.get(faceId);
    if (!c.underAreaLimit && !approval) continue;
    const {decision, reason} = decide(c, approval);
    decisions.push({...c, decision, reason, approvedBy: approval?.approvedBy ?? null});
    if (decision === 'delete') {
      if (!removedByGlyph.has(c.glyph)) removedByGlyph.set(c.glyph, []);
      removedByGlyph.get(c.glyph).push({
        faceId: c.faceId, ringId: c.ringId, blockId: c.blockId,
        areaMm2: c.areaMm2, areaUnits2: c.areaUnits2,
        approvedBy: approval.approvedBy, approvalNote: approval.note ?? null,
        grantedAt: approval.grantedAt ?? null,
      });
    }
  }

  const removedRingIds = new Set();
  const marks = [];
  for (const [ch, removed] of removedByGlyph) {
    for (const item of removed) {
      const glyph = plateFont.glyphs.find(g => g.ch === ch);
      const block = glyph.blocks.find(b => b.outerRingId === item.ringId);
      removedRingIds.add(item.ringId);
      for (const holeId of block?.holeRingIds ?? []) removedRingIds.add(holeId);
    }
    marks.push({glyph: ch, kind: 'approved-small-face-deleted', affected: true, deletedFaces: removed});
  }

  // 裁剪出交付字库：删除被批准小面的外环及其自有孔，重建块与刀序。
  const prunedGlyphs = plateFont.glyphs.map(glyph => {
    const deletedHere = marks.find(m => m.glyph === glyph.ch);
    if (!deletedHere) return glyph;
    const rings = glyph.rings.filter(r => !removedRingIds.has(r.id));
    const keptIds = new Set(rings.map(r => r.id));
    const blocks = glyph.blocks
      .filter(b => keptIds.has(b.outerRingId))
      .map(b => ({...b, holeRingIds: b.holeRingIds.filter(id => keptIds.has(id))}));
    const cutOrder = [];
    for (const block of blocks) cutOrder.push(...block.holeRingIds, block.outerRingId);
    return {...glyph, rings, blocks, cutOrder, policyMark: deletedHere};
  });

  return {
    plateFont: {...plateFont, glyphs: prunedGlyphs},
    decisions,
    marks,
    markedGlyphs: marks.map(m => m.glyph),
    deletedCount: marks.reduce((n, m) => n + m.deletedFaces.length, 0),
  };
}
