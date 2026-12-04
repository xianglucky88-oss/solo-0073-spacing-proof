import {flatten} from './polygons.js';
import {contact} from './contact.js';
import {bounds} from './bounds.js';
import {pathSvg} from './path-svg.js';
import {pairKey} from './pairs.js';
import {routeAt} from './route-model.js';

/**
 * 发布路线之后的排字与校样：
 *  - 同字号相邻字：使用发布路线在该字号生效的字偶（按该字号缩放成像素）；
 *  - 跨字号相邻字：不计字偶，但把两边轮廓按各自字号变换到同一基线坐标系，
 *    用实际墨迹做接触检测；
 *  - 同一行无论混用几个临时字号，所有字形共用同一条基线（baseline Y 相同）。
 */

function pointSegmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function inkGap(pathsA, pathsB) {
  let gap = Infinity;
  const edgesOf = paths => paths.flatMap(path => path.map((p, i) => [p, path[(i + 1) % path.length]]));
  const eA = edgesOf(pathsA), eB = edgesOf(pathsB);
  for (const path of pathsA) for (const p of path) for (const [c, d] of eB) gap = Math.min(gap, pointSegmentDistance(p, c, d));
  for (const path of pathsB) for (const p of path) for (const [a, b] of eA) gap = Math.min(gap, pointSegmentDistance(p, a, b));
  return gap;
}

/**
 * 排布一行（runs: [{ch, size}]，size 为该字临时字号 px）。
 * 返回像素坐标系（y 向上、基线 y=0）中的逐项位置与墨迹。
 */
export function layoutMixedLine(route, runs, {kerning = true} = {}) {
  const units = route.program.units;
  let pen = 0;
  const items = runs.map((run, i) => {
    const size = run.size;
    const at = routeAt(route, size);
    const glyph = at.anchor.glyphs.get(run.ch);
    if (!glyph) throw Error(`发布路线在字号 ${size} 没有字「${run.ch}」的轮廓。`);
    const k = size / units;
    const previous = runs[i - 1];
    let adjustPx = 0, kernKey = null, kernSource = null;
    if (kerning && previous && previous.size === size) {
      kernKey = pairKey(previous.ch, run.ch);
      const adjustUnits = at.anchor.pairs.get(kernKey);
      if (adjustUnits != null) {
        adjustPx = adjustUnits * k;
        kernSource = at.segment;
      }
    }
    pen += adjustPx;
    const x = pen;
    pen += glyph.advance * k;
    const flat = flatten(glyph, units * 0.006);
    const box = bounds(flat);
    const ink = flat.map(loop => loop.map(([x0, y0]) => [x + x0 * k, y0 * k]));
    return {
      ch: run.ch, size, k, x, adjustPx, advancePx: glyph.advance * k,
      glyph, flat, box, ink, kernKey, kernSource,
      inkBox: box ? [x + box[0] * k, box[1] * k, x + box[2] * k, box[3] * k] : null,
    };
  });
  return {items, width: pen};
}

/** 对若干行做相邻字实际墨迹接触核查（跨字号同样执行）。 */
export function mixedContactReport(route, rows, options) {
  return rows.map((runs, row) => {
    const line = layoutMixedLine(route, runs, options);
    return line.items.slice(1).map((item, i) => {
      const left = line.items[i], right = item;
      const hit = contact(left.ink, right.ink);
      const gap = inkGap(left.ink, right.ink);
      return {
        row, left: left.ch, right: right.ch,
        leftSize: left.size, rightSize: right.size,
        sameSize: left.size === right.size,
        kernAdjustPx: right.adjustPx, kernKey: right.kernKey,
        contact: hit, gap: Math.round(gap * 100) / 100,
      };
    });
  }).flat();
}

/** 生成混用字号、共用基线的矢量校样 SVG（用户单位即像素）。 */
export function mixedProofSvg(route, rows, {guides = true, labels = true, title = ''} = {}) {
  const PAD = 26, ROW_GAP = 30, LABEL_H = 20;
  const laid = rows.map(runs => layoutMixedLine(route, runs));
  const rowGeom = laid.map(line => {
    let asc = 0, desc = 0, minX = 0, maxX = line.width;
    for (const it of line.items) {
      if (it.inkBox) {
        asc = Math.max(asc, it.inkBox[3]);
        desc = Math.max(desc, -it.inkBox[1]);
        minX = Math.min(minX, it.inkBox[0]);
        maxX = Math.max(maxX, it.inkBox[2]);
      }
    }
    return {line, asc, desc, minX, maxX, rowW: maxX - minX};
  });
  const contentW = Math.max(...rowGeom.map(g => g.rowW));
  const width = Math.ceil(contentW + PAD * 2);
  // 纵向堆叠：每行基线屏幕 Y。
  let cursor = PAD + LABEL_H;
  const placed = rowGeom.map(g => {
    const by = cursor + g.asc; // 基线屏幕 y（y 向下）
    cursor = by + g.desc + ROW_GAP;
    return {...g, by, originX: PAD + Math.max(0, -g.minX)};
  });
  const height = Math.ceil(cursor - ROW_GAP + PAD);

  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title || '混用字号共用基线校样'}">`];
  parts.push(`<rect width="${width}" height="${height}" fill="#fffdf4"/>`);
  if (title) parts.push(`<text x="${PAD}" y="${PAD - 6}" font-size="15" fill="#713e29" font-family="serif">${title}</text>`);
  placed.forEach((g, r) => {
    if (guides) {
      parts.push(`<line x1="${g.originX - 10}" y1="${g.by}" x2="${g.originX + g.rowW + 10}" y2="${g.by}" stroke="#bf5b33" stroke-width="1.2" stroke-dasharray="7 5"/>`);
      parts.push(`<text x="${g.originX - 10}" y="${g.by - 4}" font-size="11" fill="#bf5b33" text-anchor="end">基线</text>`);
    }
    g.line.items.forEach(it => {
      const tx = g.originX + it.x;
      if (labels) {
        const labelY = g.by - it.inkBox[3] - 7;
        parts.push(`<text x="${tx}" y="${labelY}" font-size="12" fill="#6d594a" font-family="system-ui,sans-serif">${it.ch}@${it.size}</text>`);
      }
      parts.push(`<path d="${pathSvg(it.glyph)}" fill="#282625" fill-rule="evenodd" transform="translate(${tx.toFixed(3)} ${g.by}) scale(${it.k.toFixed(6)} ${(-it.k).toFixed(6)})"/>`);
    });
  });
  parts.push('</svg>');
  return parts.join('');
}
