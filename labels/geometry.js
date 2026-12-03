import {placeLine} from '../typecase/position.js';
import {flatten} from '../typecase/polygons.js';
import {contact} from '../typecase/contact.js';
import {EPS, isDigit} from './model.js';

export function orientationOf(ch, turns = {}) {
  const value = turns[ch] ?? 'upright';
  if (value === 'cw' || value === 'clockwise' || value === 90 || value === '+90') {
    return {mode: 'rotate', angle: 90, code: 'cw', label: '顺时针转向 90°', symbol: '↻'};
  }
  if (value === 'ccw' || value === 'counterclockwise' || value === -90 || value === '-90') {
    return {mode: 'rotate', angle: -90, code: 'ccw', label: '逆时针转向 90°', symbol: '↺'};
  }
  return {mode: 'upright', angle: 0, code: 'upright', label: '保持竖体正立', symbol: '·'};
}

function glyphPolygons(glyph) {
  return flatten(glyph, 1).map(path => path.map(([x, y]) => [x, y]));
}

export function boundsOfPolygons(polygons) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const path of polygons) {
    for (const [x, y] of path) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
  }
  return box;
}

function transformDesignPoint(x, y, scale, orientation, penUnits = 0) {
  // 先把字体 y 向上的坐标换成 SVG/排版坐标 y 向下，再按字库指定方向旋转。
  const qx = (x + penUnits) * scale;
  const qy = -y * scale;
  if (orientation.code === 'cw') return [-qy, qx];
  if (orientation.code === 'ccw') return [qy, -qx];
  return [qx, qy];
}

function centerPolygons(polygons, cx, cy) {
  const before = boundsOfPolygons(polygons);
  const dx = cx - (before[0] + before[2]) / 2;
  const dy = cy - (before[1] + before[3]) / 2;
  const placed = polygons.map(path => path.map(([x, y]) => [x + dx, y + dy]));
  return {polygons: placed, bounds: boundsOfPolygons(placed)};
}

function cellCenter(column, slotIndex, pitch) {
  return {
    cx: column.rect.x + column.rect.width / 2,
    cy: column.rect.y + (slotIndex + 0.5) * pitch,
  };
}

export function placeSingleton(token, slotIndex, column, model) {
  const scale = model.typography.size / model.font.units;
  const {cx, cy} = cellCenter(column, slotIndex, model.typography.pitch);
  const orientation = isDigit(token.ch)
    ? {mode: 'upright', angle: 0, code: 'vertical-upright', label: '数字竖体，逐字竖向推进', symbol: '|'}
    : orientationOf(token.ch, model.turns);
  const local = glyphPolygons(token.glyph).map(path =>
    path.map(([x, y]) => transformDesignPoint(x, y, scale, orientation))
  );
  const centered = centerPolygons(local, cx, cy);
  return {
    id: `block:${token.id}:${slotIndex}`,
    kind: 'single',
    columnId: column.id,
    slotIndex,
    tokenIds: [token.id],
    sourceIndices: [token.sourceIndex],
    chars: [token.ch],
    orientation,
    scale,
    ...centered,
  };
}

export function placeGroup(group, slotIndex, column, model) {
  const tokens = group.memberIndices.map(index => column.tokens[index]);
  const scale = model.typography.size / model.font.units;
  const line = placeLine(
    model.font,
    tokens.map(token => ({glyph: token.glyph, source: token.ch})),
    true,
  );
  const orientation = {mode: 'upright', angle: 0, code: 'horizontal-pair', label: '组内保持原文左到右并套用横向字偶', symbol: '⇄'};
  const local = [];
  const digits = [];
  tokens.forEach((token, i) => {
    const item = line.glyphs[i];
    for (const path of glyphPolygons(token.glyph)) {
      local.push(path.map(([x, y]) => transformDesignPoint(x, y, scale, orientation, item.x)));
    }
    digits.push({
      tokenId: token.id,
      sourceIndex: token.sourceIndex,
      ch: token.ch,
      penXUnits: item.x,
      adjustUnits: item.adjust,
      advanceUnits: token.glyph.advance,
      penXMm: item.x * scale,
      adjustMm: item.adjust * scale,
      advanceMm: token.glyph.advance * scale,
    });
  });
  const {cx, cy} = cellCenter(column, slotIndex, model.typography.pitch);
  const centered = centerPolygons(local, cx, cy);
  return {
    id: `block:${group.id}:${slotIndex}`,
    kind: 'group',
    columnId: column.id,
    groupId: group.id,
    slotIndex,
    tokenIds: group.memberIds,
    sourceIndices: group.memberIndices,
    chars: group.chars,
    orientation,
    scale,
    digits,
    kerningWidthUnits: line.width,
    kerningWidthMm: line.width * scale,
    ...centered,
  };
}

export function rectOverflow(bounds, rect) {
  return {
    left: rect.x - bounds[0],
    right: bounds[2] - (rect.x + rect.width),
    top: rect.y - bounds[1],
    bottom: bounds[3] - (rect.y + rect.height),
  };
}

export function insideRect(polygons, rect, eps = EPS) {
  for (const path of polygons) {
    for (const [x, y] of path) {
      if (x < rect.x - eps || x > rect.x + rect.width + eps || y < rect.y - eps || y > rect.y + rect.height + eps) {
        return false;
      }
    }
  }
  return true;
}

export function blockGeometryIssues(block, column, plate) {
  const issues = [];
  const overflow = rectOverflow(block.bounds, column.rect);
  const outside = Object.entries(overflow).filter(([, value]) => value > EPS);
  if (outside.length) {
    issues.push({
      code: 'ink-outside-column',
      blockId: block.id,
      columnId: column.id,
      groupId: block.groupId ?? null,
      tokenIds: block.tokenIds,
      chars: block.chars.join(''),
      overflowMm: Object.fromEntries(outside),
      overflow,
      columnRect: {...column.rect},
      bounds: [...block.bounds],
    });
  }
  if (!insideRect(block.polygons, plate)) {
    issues.push({
      code: 'ink-outside-plate',
      blockId: block.id,
      columnId: column.id,
      groupId: block.groupId ?? null,
      tokenIds: block.tokenIds,
      chars: block.chars.join(''),
      plateRect: {x: 0, y: 0, width: plate.width, height: plate.height},
      bounds: [...block.bounds],
    });
  }
  return issues;
}

export function blocksContact(a, b) {
  return contact(a.polygons, b.polygons);
}

export function centerOfBounds(bounds) {
  return [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
}
