// 补充字库按主库单位换算：缩放轮廓坐标与前进量，并与主库共享基线（原点不变）。
// 全程保留浮点完整精度，保证重新导入后的位置、接触与 SVG 完全一致。
export function scaleNumber(value, sourceUnits, targetUnits) {
  if (!Number.isInteger(sourceUnits) || sourceUnits <= 0 || !Number.isInteger(targetUnits) || targetUnits <= 0)
    throw Error('字库单位无效，无法换算。');
  return (value * targetUnits) / sourceUnits;
}

export function scaleContours(contours, sourceUnits, targetUnits) {
  const factor = targetUnits / sourceUnits;
  return contours.map(contour =>
    contour.map(([code, ...coords]) => [code, ...coords.map(value => value * factor)]));
}

export function scaleGlyph(glyph, sourceUnits, targetUnits) {
  return {
    ch: glyph.ch,
    advance: scaleNumber(glyph.advance, sourceUnits, targetUnits),
    contours: scaleContours(glyph.contours, sourceUnits, targetUnits),
  };
}

export function scaleAdjustment(adjustment, sourceUnits, targetUnits) {
  return scaleNumber(adjustment, sourceUnits, targetUnits);
}
