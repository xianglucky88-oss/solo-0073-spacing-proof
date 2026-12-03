// 生成核对校样 SVG：左栏为原稿 M/L/Q 命令的奇偶填充（校样所见原填充），
// 右栏为整理后的逐字内外圈刀路；已批准删除的小面与关键接触区另行标注。

import {escapeXml} from './plate-export.js';

function commandD(contours) {
  return contours.map(c => c.map(cmd => cmd.join(' ')).join(' ') + ' Z').join(' ');
}

function commandBBox(contours) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const cmd of c) {
    const nums = cmd.slice(1);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = nums[i], y = nums[i + 1];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return [x0, y0, x1, y1];
}

function layoutFor(bbox, cx, cy, cw, ch) {
  const [x0, y0, x1, y1] = bbox;
  const k = Math.min(cw / Math.max(1, x1 - x0), ch / Math.max(1, y1 - y0));
  const ww = (x1 - x0) * k, hh = (y1 - y0) * k;
  const OX = cx + (cw - ww) / 2 - k * x0;
  const OY = cy + (ch - hh) / 2 + k * y1;
  return {k, OX, OY};
}

const CELL_W = 300, CELL_H = 250, ROW_H = 286, TOP = 46;

export function plateProofSvg({sampleFont, plateDocument, normalizedFont, policyResult, audit}) {
  const glyphs = sampleFont.glyphs.filter(g => g.ch !== sampleFont.fallback || g.ch === '□');
  const width = 660;
  const height = TOP + glyphs.length * ROW_H + 20;
  const rows = glyphs.map((g, row) => {
    const y = TOP + row * ROW_H;
    const bbox = commandBBox(g.contours);
    const left = layoutFor(bbox, 16, y + 24, CELL_W, CELL_H - 24);
    const right = layoutFor(bbox, 344, y + 24, CELL_W, CELL_H - 24);
    const plateGlyph = plateDocument.glyphs.find(p => p.ch === g.ch);
    const normGlyph = normalizedFont?.glyphs?.find(p => p.ch === g.ch);

    const original = `<g transform="translate(${left.OX.toFixed(2)} ${left.OY.toFixed(2)}) scale(${left.k.toFixed(5)} ${(-left.k).toFixed(5)})">
      <path d="${commandD(g.contours)}" fill="#282625" fill-rule="evenodd" stroke="#282625" stroke-width="${(1.2 / left.k).toFixed(2)}" stroke-linejoin="round"/>
    </g>`;

    let cleaned = '';
    if (plateGlyph) {
      const allD = plateGlyph.rings.map(r =>
        r.points.map(([x, yy], i) => `${i ? 'L' : 'M'} ${x} ${yy}`).join(' ') + ' Z').join(' ');
      cleaned += `<g transform="translate(${right.OX.toFixed(2)} ${right.OY.toFixed(2)}) scale(${right.k.toFixed(5)} ${(-right.k).toFixed(5)})">`;
      cleaned += `<path d="${allD}" fill="#282625" fill-rule="evenodd"/>`;
      for (const r of plateGlyph.rings) {
        const d = r.points.map(([x, yy], i) => `${i ? 'L' : 'M'} ${x} ${yy}`).join(' ') + ' Z';
        const color = r.role === 'hole' ? '#b3541e' : '#1f3a5f';
        cleaned += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${(r.role === 'hole' ? 2.2 : 1.4) / right.k}" ${r.role === 'hole' ? 'stroke-dasharray="10 6"' : ''} stroke-linejoin="round"/>`;
      }
      // 已批准删除的小面：用橙色虚线圈出原位置。
      const deleted = policyResult?.decisions?.filter(d => d.decision === 'delete' && d.glyph === g.ch) ?? [];
      for (const d of deleted) {
        const oldRing = normGlyph?.rings?.find(r => r.id === d.ringId);
        if (!oldRing) continue;
        const dd = oldRing.points.map(([x, yy], i) => `${i ? 'L' : 'M'} ${x} ${yy}`).join(' ') + ' Z';
        cleaned += `<path d="${dd}" fill="none" stroke="#d2691e" stroke-width="${2.4 / right.k}" stroke-dasharray="14 8"/>`;
      }
      // 关键接触区定位点。
      const findings = audit?.findings?.filter(f => f.glyph === g.ch && f.actionable && f.point) ?? [];
      for (const f of findings) {
        cleaned += `<circle cx="${f.point[0]}" cy="${f.point[1]}" r="${7 / right.k}" fill="#c0392b" opacity="0.85"/>`;
      }
      cleaned += `</g>`;
      for (const d of deleted) {
        cleaned += `<text x="${344 + CELL_W / 2}" y="${y + CELL_H + 6}" text-anchor="middle" font-size="11" fill="#b3541e">已批准删除小面 ${d.faceId}（${d.areaMm2.toFixed(2)} mm²，${escapeXml(d.approvedBy ?? '')}）</text>`;
      }
    }

    const zoneTags = plateGlyph?.contactZones?.map(z => {
      if (z.kind === 'tangent') return '曲线切点';
      if (z.kind === 'overlap-edge') return '共边/重走';
      if (z.kind === 'cross') return '曲线相交';
      if (z.kind === 'touch-point') return '单点相触';
      return z.kind;
    }).filter((v, i, a) => a.indexOf(v) === i).join(' · ') ?? '';

    return `<g>
      <rect x="16" y="${y + 24}" width="${CELL_W}" height="${CELL_H - 24}" rx="6" fill="#fffdf4" stroke="#ddd3b8"/>
      <rect x="344" y="${y + 24}" width="${CELL_W}" height="${CELL_H - 24}" rx="6" fill="#f7f9fc" stroke="#cdd8e6"/>
      <text x="16" y="${y + 16}" font-size="15" font-weight="bold" fill="#282625">原稿奇偶填充「${escapeXml(g.ch)}」</text>
      <text x="344" y="${y + 16}" font-size="15" font-weight="bold" fill="#1f3a5f">整理后刀路「${escapeXml(g.ch)}」 · ${plateGlyph?.cutOrder.length ?? 0} 圈 · ${escapeXml(zoneTags)}</text>
      ${original}${cleaned}
    </g>`;
  }).join('');

  const legend = `<text x="16" y="26" font-size="13" fill="#555">左：旧字模 M/L/Q 轮廓按 even-odd 填充（校样原墨迹）　右：无自交闭合刀路；蓝=外圈，橙虚线=保留孔圈，红圆点=实际接触保留孔边/切点，橙虚框=已批准删除小面</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Noto Sans CJK SC, PingFang SC, Microsoft YaHei, sans-serif">
  <rect width="100%" height="100%" fill="#f4efe2"/>${legend}${rows}</svg>`;
}
