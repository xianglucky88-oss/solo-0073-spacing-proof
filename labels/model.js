import {compileFont} from '../typecase/font.js';
import {labelFont, labelTurns} from './label-font.js';

export const EPS = 1e-6;

export function isDigit(ch) {
  return typeof ch === 'string' && /^[0-9]$/.test(ch);
}

function finiteNumber(value, name, {positive = false, nonNegative = false} = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${name} 必须是有限数值。`);
  if (positive && n <= 0) throw new Error(`${name} 必须大于 0。`);
  if (nonNegative && n < 0) throw new Error(`${name} 不能为负。`);
  return n;
}

function normalizeMargin(margin, plate) {
  if (margin == null) return {top: 0, right: 0, bottom: 0, left: 0};
  if (typeof margin === 'number') return {top: margin, right: margin, bottom: margin, left: margin};
  return {
    top: Number(margin.top ?? 0),
    right: Number(margin.right ?? margin.horizontal ?? 0),
    bottom: Number(margin.bottom ?? 0),
    left: Number(margin.left ?? margin.horizontal ?? 0),
  };
}

function normalizeRect(value, fallbackName) {
  if (!value || typeof value !== 'object') throw new Error(`${fallbackName} 必须包含 x、y、width、height。`);
  const rect = {
    x: finiteNumber(value.x, `${fallbackName}.x`),
    y: finiteNumber(value.y, `${fallbackName}.y`),
    width: finiteNumber(value.width ?? value.w, `${fallbackName}.width`, {positive: true}),
    height: finiteNumber(value.height ?? value.h, `${fallbackName}.height`, {positive: true}),
  };
  return rect;
}

function generateColumns(job, plate) {
  const layout = job.layout ?? {};
  const count = Math.max(1, Math.floor(Number(layout.columnCount ?? layout.count ?? 1)));
  const width = finiteNumber(layout.columnWidth ?? layout.width, 'columnWidth', {positive: true});
  const height = finiteNumber(layout.columnHeight ?? layout.height, 'columnHeight', {positive: true});
  const gap = finiteNumber(layout.columnGap ?? layout.gap ?? 0, 'columnGap', {nonNegative: true});
  const margin = normalizeMargin(layout.margin ?? job.margin, plate);
  const rightEdge = plate.width - margin.right;
  const top = margin.top;
  if (rightEdge <= margin.left) throw new Error('整版左右边距大于版宽。');
  const columns = [];
  for (let order = 0; order < count; order += 1) {
    const x = rightEdge - width - order * (width + gap);
    const y = top;
    if (x < margin.left - EPS || y < margin.top - EPS || x + width > plate.width - margin.right + EPS || y + height > plate.height - margin.bottom + EPS) {
      throw new Error(`第 ${order + 1} 个固定列超出整版边界（列高 ${height}、列距 ${gap}）。`);
    }
    columns.push({
      id: layout.columnIds?.[order] ?? `C${order + 1}`,
      rtlOrder: order,
      rect: {x, y, width, height},
      generated: true,
    });
  }
  return columns;
}

export function normalizeJob(job) {
  if (!job || typeof job !== 'object') throw new Error('缺少标签排版任务。');
  const plateInput = job.plate ?? job.sheet;
  if (!plateInput || typeof plateInput !== 'object') throw new Error('缺少整版 plate.width/height。');
  const plate = {
    x: 0,
    y: 0,
    width: finiteNumber(plateInput.width, 'plate.width', {positive: true}),
    height: finiteNumber(plateInput.height, 'plate.height', {positive: true}),
  };

  const typography = {
    size: finiteNumber(job.typography?.size ?? job.fontSize ?? 8, '字号 size', {positive: true}),
    pitch: finiteNumber(job.typography?.pitch ?? job.verticalPitch ?? 8, '竖向格距 pitch', {positive: true}),
  };
  if (typography.size > 200 || typography.pitch > 200) throw new Error('字号或竖向格距超出支持范围。');

  const generatedColumns = job.layout ? generateColumns(job, plate) : [];
  const rawColumns = Array.isArray(job.columns) && job.columns.length
    ? job.columns
    : generatedColumns;

  const columns = rawColumns.map((raw, index) => {
    const id = String(raw.id ?? `C${index + 1}`);
    let rect;
    if (raw.rect) {
      rect = normalizeRect(raw.rect, `列 ${id}`);
    } else if (raw.x != null || raw.width != null) {
      rect = normalizeRect(raw, `列 ${id}`);
    } else {
      const generated = generatedColumns.find(column => column.id === id) ?? generatedColumns[index];
      if (!generated) throw new Error(`列 ${id} 缺少几何 rect，且没有可生成的 layout 列参数。`);
      rect = {...generated.rect};
    }
    if (raw.text == null || typeof raw.text !== 'string') throw new Error(`列 ${id} 缺少原文 text。`);
    const tokens = Array.from(raw.text).map((ch, sourceIndex) => ({
      id: `${id}#${sourceIndex}`,
      columnId: id,
      sourceIndex,
      ch,
    }));
    const generatedOrder = generatedColumns.find(column => column.id === id)?.rtlOrder;
    return {
      id,
      rtlOrder: Number.isInteger(raw.rtlOrder)
        ? raw.rtlOrder
        : Number.isInteger(raw.order)
          ? raw.order
          : Number.isInteger(generatedOrder)
            ? generatedOrder
            : index,
      rect,
      text: raw.text,
      field: raw.field ?? raw.fields ?? null,
      tokens,
    };
  });

  const columnById = new Map(columns.map(column => [column.id, column]));
  const seenGroupIds = new Set();
  const seenPairKeys = new Set();
  const groups = (job.groups ?? []).map((raw, groupIndex) => {
    const id = String(raw.id ?? `G${groupIndex + 1}`);
    if (seenGroupIds.has(id)) throw new Error(`组 ID 重复：${id}`);
    seenGroupIds.add(id);
    const columnId = String(raw.column ?? raw.columnId ?? columns[0]?.id);
    const column = columnById.get(columnId);
    if (!column) throw new Error(`组 ${id} 引用了不存在的列 ${columnId}`);

    let indices;
    if (Array.isArray(raw.members)) {
      indices = raw.members.map(value => Number(value));
    } else if (raw.start != null) {
      const start = Number(raw.start);
      indices = [start, start + 1];
    } else if (raw.index != null) {
      const start = Number(raw.index);
      indices = [start, start + 1];
    } else {
      throw new Error(`组 ${id} 必须用 start 或 members 指定两位数字位置。`);
    }
    if (indices.length !== 2 || indices.some(n => !Number.isInteger(n))) {
      throw new Error(`组 ${id} 必须恰好包含两个原文位置。`);
    }
    const [start, second] = indices;
    if (start < 0 || second >= column.tokens.length || second !== start + 1) {
      throw new Error(`组 ${id} 的两位数字必须是 ${column.id} 中相邻的两个字符。`);
    }
    const firstToken = column.tokens[start];
    const secondToken = column.tokens[second];
    if (!isDigit(firstToken.ch) || !isDigit(secondToken.ch)) {
      throw new Error(`组 ${id} 指向的“${firstToken.ch}${secondToken.ch}”不是两个数字。`);
    }
    const pairKey = `${columnId}:${start}`;
    if (seenPairKeys.has(pairKey)) throw new Error(`列 ${columnId} 的原文位置 ${start} 已定义过候选组。`);
    seenPairKeys.add(pairKey);

    const required = raw.required === true || raw.kind === 'required' || raw.must === true;
    const priority = required ? 0 : finiteNumber(raw.priority ?? raw.weight ?? 0, `组 ${id} 优先值`, {nonNegative: true});
    return {
      id,
      columnId,
      start,
      end: start + 2,
      memberIndices: [start, start + 1],
      memberIds: [firstToken.id, secondToken.id],
      chars: [firstToken.ch, secondToken.ch],
      required,
      priority,
      note: raw.note ?? '',
    };
  });

  const sourceOrderGroups = [...groups].sort((a, b) => {
    const ca = columnById.get(a.columnId);
    const cb = columnById.get(b.columnId);
    return ca.rtlOrder - cb.rtlOrder || a.start - b.start || a.id.localeCompare(b.id);
  });
  const optionalGroups = sourceOrderGroups.filter(group => !group.required);
  const tieRank = new Map(optionalGroups.map((group, rank) => [group.id, rank]));
  const candidateCount = optionalGroups.length;
  const tieMaskOf = group => {
    if (group.required) return 0n;
    const rank = tieRank.get(group.id);
    return 1n << BigInt(candidateCount - 1 - rank);
  };

  const tokenIndex = new Map();
  for (const column of columns) for (const token of column.tokens) tokenIndex.set(token.id, token);
  const groupsByColumnStart = new Map();
  for (const group of groups) groupsByColumnStart.set(`${group.columnId}:${group.start}`, group);

  return {
    job,
    plate,
    typography,
    columns,
    groups,
    sourceOrderGroups,
    optionalGroups,
    tieRank,
    candidateCount,
    tieMaskOf,
    tokenIndex,
    groupsByColumnStart,
    turns: job.turns ?? job.font?.turns ?? labelTurns,
  };
}

export function prepareJob(job) {
  const model = normalizeJob(job);
  const rawFont = job.font ?? labelFont;
  const font = compileFont(rawFont);
  for (const column of model.columns) {
    for (const token of column.tokens) {
      const glyph = font.glyphs.get(token.ch);
      if (!glyph) throw new Error(`字库缺少字符 ${token.ch}（列 ${column.id} 原文第 ${token.sourceIndex + 1} 位）。`);
      token.glyph = glyph;
    }
  }
  model.font = font;
  return model;
}
