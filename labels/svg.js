import {pathSvg} from '../typecase/path-svg.js';
import {placeLine} from '../typecase/position.js';
import {blocksContact, centerOfBounds} from './geometry.js';

const PX_PER_MM = 3.78;
const round = value => Math.round(value * 1000) / 1000;

export function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[char]);
}

function polygonsPath(polygons) {
  return polygons
    .map(polygon => `M${polygon.map(([x, y]) => `${round(x)} ${round(y)}`).join(' L ')} Z`)
    .join(' ');
}

function textWidth(text, fontSize) {
  return [...String(text)].reduce((width, ch) => {
    return width + (/[⺀-鿿＀-￯→↻↺⇄·]/.test(ch) ? fontSize : fontSize * 0.58);
  }, 0);
}

function statusInfo(entry) {
  switch (entry?.status) {
    case 'required-selected': return {label: '必选已保', color: '#166534'};
    case 'selected': return {label: `已选 +${entry.priority}`, color: '#15803d'};
    case 'physical-rejected': return {label: '未获选·物理拦截', color: '#b91c1c'};
    case 'not-selected-conflict': return {label: '未获选·争用', color: '#c2410c'};
    case 'not-selected-tie': return {label: '未获选·起点并列', color: '#a16207'};
    case 'not-selected-score': return {label: '未获选·分值较低', color: '#6b7280'};
    default: return {label: '未获选', color: '#6b7280'};
  }
}

function blockTitle(block) {
  const source = block.sourceIndices.map(i => `原文第${i + 1}位`).join('、');
  if (block.kind === 'group') {
    const kerning = block.digits.map(d => `${d.ch}@${d.sourceIndex + 1} 字偶${round(d.adjustMm)}mm`).join('；');
    return `${block.groupId}｜${block.chars.join('')}｜${source}｜横向字偶：${kerning}`;
  }
  return `${block.chars[0]}｜${source}｜${block.orientation.label}`;
}

function renderInkBlock(block) {
  const data = [
    `data-block-id="${escapeXml(block.id)}"`,
    `data-column="${escapeXml(block.columnId)}"`,
    `data-slot="${block.slotIndex}"`,
    `data-token-ids="${escapeXml(block.tokenIds.join(' '))}"`,
    block.groupId ? `data-group="${escapeXml(block.groupId)}"` : '',
    `data-orientation="${escapeXml(block.orientation.code)}"`,
  ].filter(Boolean).join(' ');
  return `<g class="ink-block" ${data}><title>${escapeXml(blockTitle(block))}</title><path d="${polygonsPath(block.polygons)}" fill="#24211d" fill-rule="nonzero"/></g>`;
}

function renderTraceTag(block, column, pitch) {
  const cellX = column.rect.x;
  const cellY = column.rect.y + block.slotIndex * pitch;
  const y = cellY + pitch - 0.7;
  if (block.kind === 'group') {
    const label = `${block.groupId} [${block.sourceIndices.map(i => i + 1).join('·')}]`;
    return `<text class="trace-tag group-tag" x="${round(cellX + 0.8)}" y="${round(cellY + 1.55)}" font-size="1.55" fill="#166534" stroke="#fffdf4" stroke-width="0.45" paint-order="stroke">${escapeXml(label)}</text>`;
  }
  const label = `#${block.sourceIndices[0] + 1}`;
  const rotationTag = block.orientation.code === 'cw' || block.orientation.code === 'ccw'
    ? `<text class="turn-tag" x="${round(block.bounds[2] + 0.35)}" y="${round(block.bounds[1] + 1.5)}" font-size="1.45" fill="#9a3412" stroke="#fffdf4" stroke-width="0.4" paint-order="stroke">${block.orientation.symbol}${block.orientation.angle}°</text>`
    : '';
  return `<text class="trace-tag digit-tag" x="${round(cellX + column.rect.width - 0.7)}" y="${round(y)}" text-anchor="end" font-size="1.45" fill="#9a3412" stroke="#fffdf4" stroke-width="0.4" paint-order="stroke">${label}</text>${rotationTag}`;
}

function renderUnselectedConnectors(model, result) {
  const blockByToken = new Map();
  for (const block of result.solution.blocks) {
    for (const tokenId of block.tokenIds) blockByToken.set(tokenId, block);
  }
  const auditById = new Map((result.audit ?? []).map(entry => [entry.groupId, entry]));
  const connectors = [];
  for (const group of model.groups) {
    if (result.solution.selectedGroupIds.includes(group.id)) continue;
    const blocks = group.memberIds.map(id => blockByToken.get(id));
    if (blocks.some(block => !block)) continue;
    const [x0, y0] = centerOfBounds(blocks[0].bounds);
    const [x1, y1] = centerOfBounds(blocks[1].bounds);
    const entry = auditById.get(group.id);
    const physical = entry?.status === 'physical-rejected';
    const color = physical ? '#b91c1c' : '#7c3aed';
    const midX = (x0 + x1) / 2;
    const midY = (y0 + y1) / 2;
    const label = `${group.id} 未选${physical ? '·物理' : ''}`;
    connectors.push(`<path class="unselected-link" d="M${round(x0)} ${round(y0)} C${round(x0)} ${round((y0 + y1) / 2)} ${round(x1)} ${round((y0 + y1) / 2)} ${round(x1)} ${round(y1)}" fill="none" stroke="${color}" stroke-width="0.28" stroke-dasharray="1.1 0.75" opacity="0.85"/>
<text class="unselected-label" x="${round(midX + 0.8)}" y="${round(midY)}" font-size="1.55" fill="${color}" stroke="#fffdf4" stroke-width="0.5" paint-order="stroke">${escapeXml(label)}</text>`);
  }
  return connectors.join('\n');
}

function renderGhostBlocks(ghostBlocks, existingBlocks = []) {
  return ghostBlocks.map(ghost => {
    const contacts = existingBlocks
      .filter(block => block.columnId !== ghost.block.columnId && blocksContact(ghost.block, block))
      .map(block => `<circle cx="${round(centerOfBounds(block.bounds)[0])}" cy="${round(centerOfBounds(block.bounds)[1])}" r="1.1" fill="none" stroke="#dc2626" stroke-width="0.35"/>`)
      .join('');
    return `<g class="rejected-ghost" data-group="${escapeXml(ghost.groupId)}">
<path d="${polygonsPath(ghost.block.polygons)}" fill="#dc2626" fill-opacity="0.10" stroke="#dc2626" stroke-width="0.32" stroke-dasharray="1.2 0.7"/>
<text x="${round(ghost.block.bounds[0])}" y="${round(ghost.block.bounds[1] - 0.8)}" font-size="1.7" fill="#b91c1c" stroke="#fffdf4" stroke-width="0.45" paint-order="stroke">${escapeXml(ghost.groupId)} 假设位置（拦截）</text>
${contacts}
</g>`;
  }).join('\n');
}

function renderGhosts(model, result, ghostBlocks = []) {
  return renderGhostBlocks(ghostBlocks, result.solution.blocks);
}

function wrapText(text, maxWidth, fontSize) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const ch of String(text)) {
    const chWidth = /[⺀-鿿＀-￯→↻↺⇄·]/.test(ch) ? fontSize : fontSize * 0.58;
    if (width + chWidth > maxWidth && line) {
      lines.push(line);
      line = ch;
      width = chWidth;
    } else {
      line += ch;
      width += chWidth;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function renderProofSvg(model, result, options = {}) {
  if (!result.ok) throw new Error('失败结果不能渲染成功校样；请使用诊断 SVG/报告。');
  const {plate, typography} = model;
  const OX = 30;
  const OY = 36;
  const pitch = typography.pitch;

  const traceLines = [];
  const auditById = new Map((result.audit ?? []).map(entry => [entry.groupId, entry]));
  for (const group of model.sourceOrderGroups) {
    const column = model.columns.find(c => c.id === group.columnId);
    const entry = auditById.get(group.id);
    const status = statusInfo(entry);
    const detail = `${column.id} 原文[${group.start + 1}–${group.end}] “${group.chars.join('')}” ${group.required ? '必选组' : `候选优先值 ${group.priority}`}${entry?.conflictsWithSelected?.length ? `；争用 ${entry.conflictsWithSelected.join(',')}` : ''}${entry?.diagnostics?.length ? '；物理限制见 JSON/报告' : ''}`;
    traceLines.push({text: `${group.id}　${detail}`, status});
  }
  const turnTokens = [];
  for (const column of model.columns) {
    for (const token of column.tokens) {
      const turn = model.turns[token.ch];
      if (turn && turn !== 'upright' && !/^[0-9]$/.test(token.ch)) {
        const code = turn === 'cw' || turn === 90 ? '顺时针 90°（↻）' : turn === 'ccw' || turn === -90 ? '逆时针 90°（↺）' : String(turn);
        turnTokens.push({text: `标点 “${token.ch}”　${column.id} 原文第 ${token.sourceIndex + 1} 位 → 字库指定转向 ${code}`, status: {label: '转向', color: '#9a3412'}});
      }
    }
  }
  traceLines.push(...turnTokens);

  const maxLineWidth = Math.max(20, ...traceLines.map(line => textWidth(line.text, 2.75)));
  const rootW = Math.max(plate.width + OX * 2, maxLineWidth + OX * 2 + 12, 150);
  const listY = OY + plate.height + 13;
  const rootH = listY + 9 + traceLines.length * 4.55 + 8;

  const columnGuides = model.columns.map(column => {
    const r = column.rect;
    const cells = result.solution.planByColumn[column.id]?.blocks.map(block =>
      `<rect x="${round(r.x)}" y="${round(r.y + block.slotIndex * pitch)}" width="${round(r.width)}" height="${round(pitch)}" fill="none" stroke="#d8e4ec" stroke-width="0.16"/>`
    ).join('');
    return `<g class="column-guide">
<rect x="${round(r.x)}" y="${round(r.y)}" width="${round(r.width)}" height="${round(r.height)}" fill="#e7f0f7" fill-opacity="0.42" stroke="#356a8c" stroke-width="0.28" stroke-dasharray="1.5 0.9"/>
<text x="${round(r.x)}" y="${round(r.y - 1.4)}" font-size="2.55" fill="#356a8c">${escapeXml(column.id)} · 右→左第 ${column.rtlOrder + 1} 列 · 列高 ${round(r.height)}</text>
${cells}
</g>`;
  }).join('\n');

  const selectedHighlights = result.solution.blocks
    .filter(block => block.kind === 'group')
    .map(block => {
      const column = model.columns.find(c => c.id === block.columnId);
      return `<rect x="${round(column.rect.x + 0.25)}" y="${round(column.rect.y + block.slotIndex * pitch + 0.25)}" width="${round(column.rect.width - 0.5)}" height="${round(pitch - 0.5)}" rx="0.9" fill="#16a34a" fill-opacity="0.10" stroke="#166534" stroke-width="0.32"/>`;
    }).join('\n');

  const ink = result.solution.blocks.map(renderInkBlock).join('\n');
  const tags = result.solution.blocks.map(block => {
    const column = model.columns.find(c => c.id === block.columnId);
    return renderTraceTag(block, column, pitch);
  }).join('\n');
  const connectors = renderUnselectedConnectors(model, result);
  const ghosts = renderGhosts(model, result, options.ghostBlocks ?? []);

  const list = traceLines.map((line, index) => {
    const y = listY + 5.5 + index * 4.55;
    return `<text x="${OX}" y="${round(y)}" font-size="2.75" fill="#3f3f46"><tspan fill="${line.status.color}" font-weight="700">${escapeXml(line.status.label)}</tspan>　${escapeXml(line.text)}</text>`;
  }).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(rootW * PX_PER_MM)}" height="${Math.round(rootH * PX_PER_MM)}" viewBox="0 0 ${round(rootW)} ${round(rootH)}" role="img" aria-label="馆藏标签竖排分组校样">
<rect width="100%" height="100%" fill="#fffdf4"/>
<text x="${OX}" y="17" font-size="5.2" font-weight="700" fill="#1c1c1a">${escapeXml(model.job.title ?? model.job.id)}</text>
<text x="${OX}" y="25.5" font-size="2.7" fill="#666666">竖排分组校样 · 坐标单位 mm · 先最大化候选优先值，并列按原文组起点；虚线框为原列界</text>
<g transform="translate(${OX} ${OY})">
<rect x="0" y="0" width="${round(plate.width)}" height="${round(plate.height)}" fill="#ffffff" stroke="#1c1c1a" stroke-width="0.38"/>
${columnGuides}
${selectedHighlights}
${ink}
${tags}
${connectors}
${ghosts}
</g>
<text x="${OX}" y="${round(listY - 3)}" font-size="3.4" font-weight="700" fill="#1c1c1a">回查台账：两位数字原文位置、标点转向、未获选组</text>
${list}
</svg>`;
}

export function renderPlateSvg(model, result) {
  if (!result.ok) throw new Error('失败结果没有可输出的竖排制版。');
  const {plate} = model;
  const ink = result.solution.blocks.map(renderInkBlock).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(plate.width * PX_PER_MM)}" height="${Math.round(plate.height * PX_PER_MM)}" viewBox="0 0 ${round(plate.width)} ${round(plate.height)}" role="img" aria-label="馆藏标签竖排制版 SVG">
<rect x="0" y="0" width="${round(plate.width)}" height="${round(plate.height)}" fill="#ffffff"/>
<rect x="0" y="0" width="${round(plate.width)}" height="${round(plate.height)}" fill="none" stroke="#111111" stroke-width="0.25"/>
${ink}
</svg>`;
}

export function renderDiagnosticSvg(model, result, ghostBlocks = []) {
  const {plate} = model;
  const OX = 30;
  const OY = 36;
  const fontSize = 2.8;
  const wrapped = result.diagnostics.flatMap(diagnostic => wrapText(diagnostic.message, 150, fontSize));
  const rootW = Math.max(plate.width + OX * 2, 190);
  const listY = OY + plate.height + 14;
  const lineHeight = 4.3;
  const rootH = listY + 10 + wrapped.length * lineHeight + 8;

  const columnGuides = model.columns.map(column => {
    const r = column.rect;
    return `<g class="column-guide">
<rect x="${round(r.x)}" y="${round(r.y)}" width="${round(r.width)}" height="${round(r.height)}" fill="#fef2f2" fill-opacity="0.55" stroke="#b91c1c" stroke-width="0.3" stroke-dasharray="1.5 0.9"/>
<text x="${round(r.x)}" y="${round(r.y - 1.4)}" font-size="2.55" fill="#991b1b">${escapeXml(column.id)} · 原列界 ${round(r.width)}×${round(r.height)}</text>
</g>`;
  }).join('\n');

  const list = wrapped.map((line, index) =>
    `<text x="${OX}" y="${round(listY + 6 + index * lineHeight)}" font-size="${fontSize}" fill="#7f1d1d">${escapeXml(line)}</text>`
  ).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(rootW * PX_PER_MM)}" height="${Math.round(rootH * PX_PER_MM)}" viewBox="0 0 ${round(rootW)} ${round(rootH)}" role="img" aria-label="无解诊断 SVG">
<rect width="100%" height="100%" fill="#fffdf4"/>
<text x="${OX}" y="17" font-size="5.2" font-weight="700" fill="#7f1d1d">${escapeXml(model.job.title ?? model.job.id)} · 竖排无解诊断</text>
<text x="${OX}" y="25.5" font-size="2.7" fill="#666666">红色虚线为被物理/组冲突拦截的假设组；原横排仍可按 renderHorizontalSvg 照常制版</text>
<g transform="translate(${OX} ${OY})">
<rect x="0" y="0" width="${round(plate.width)}" height="${round(plate.height)}" fill="#ffffff" stroke="#1c1c1a" stroke-width="0.38"/>
${columnGuides}
${renderGhostBlocks(ghostBlocks, [])}
</g>
<text x="${OX}" y="${round(listY - 3)}" font-size="3.4" font-weight="700" fill="#7f1d1d">互相妨碍的原文组与物理限制</text>
${list}
</svg>`;
}

export function renderHorizontalSvg(model) {
  const size = model.typography.size;
  const scale = size / model.font.units;
  const left = 14;
  const top = 18;
  const rowGap = 34;
  const rows = model.columns.map((column, columnIndex) => {
    const baselineY = top + columnIndex * rowGap + model.font.ascent * scale;
    const line = placeHorizontalLine(model, column);
    const rowWidth = line.width * scale;
    const glyphs = line.glyphs.map((item, index) => {
      const token = column.tokens[index];
      return `<g data-column="${escapeXml(column.id)}" data-source-index="${index}" data-ch="${escapeXml(token.ch)}"><title>${escapeXml(`${column.id} 原文第 ${index + 1} 位「${token.ch}」；横向字偶调整 ${round(item.adjust * scale)}mm` )}</title><path d="${pathSvg(item.glyph)}" transform="translate(${round(item.x)} 0)" fill="#24211d" fill-rule="evenodd"/></g>`;
    }).join('');
    const groups = model.groups.filter(group => group.columnId === column.id).map((group, orderInColumn) => {
      const first = line.glyphs[group.start];
      const second = line.glyphs[group.start + 1];
      const x0 = left + first.x * scale;
      const x1 = left + (second.x + column.tokens[group.start + 1].glyph.advance) * scale;
      const yTop = baselineY - model.font.ascent * scale + 1.2;
      const yBottom = baselineY + model.font.descent * scale + 1;
      const bracketY = yBottom + 2.2 + orderInColumn * 4.2;
      const color = group.required ? '#166534' : '#b45309';
      const label = `${group.id}${group.required ? ' 必选' : ` P${group.priority}`}`;
      return `<g class="original-group">
<rect x="${round(x0)}" y="${round(yTop)}" width="${round(x1 - x0)}" height="${round(yBottom - yTop)}" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-width="0.22" stroke-dasharray="1 0.6"/>
<path d="M${round(x0)} ${round(bracketY - 1)} V${round(bracketY)} H${round(x1)} V${round(bracketY - 1)}" fill="none" stroke="${color}" stroke-width="0.28"/>
<text x="${round((x0 + x1) / 2)}" y="${round(bracketY + 2.6)}" text-anchor="middle" font-size="2.25" fill="${color}">${escapeXml(label)}</text>
</g>`;
    }).join('');
    const sourceLabels = column.tokens.map((token, index) => {
      const item = line.glyphs[index];
      const x = left + (item.x + token.glyph.advance / 2) * scale;
      const y = baselineY - model.font.ascent * scale - 1.2;
      return `<text x="${round(x)}" y="${round(y)}" text-anchor="middle" font-size="1.7" fill="#6b7280">${index + 1}</text>`;
    }).join('');
    return `<g>
<text x="${left}" y="${round(baselineY - model.font.ascent * scale - 5)}" font-size="3.2" font-weight="700" fill="#1c1c1a">${escapeXml(column.id)} · 原横排 ${escapeXml(column.text)}</text>
<g transform="translate(${left} ${round(baselineY)}) scale(${round(scale)} ${round(-scale)})">${glyphs}</g>
${sourceLabels}
${groups}
</g>`;
  }).join('\n');

  const maxWidth = Math.max(120, ...model.columns.map(column => {
    const line = placeHorizontalLine(model, column);
    return 28 + line.width * scale + 20;
  }));
  const height = top + model.columns.length * rowGap + 18;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(maxWidth * PX_PER_MM)}" height="${Math.round(height * PX_PER_MM)}" viewBox="0 0 ${round(maxWidth)} ${round(height)}" role="img" aria-label="原横排制版 SVG">
<rect width="100%" height="100%" fill="#fffdf4"/>
<text x="14" y="11" font-size="4.2" font-weight="700" fill="#1c1c1a">${escapeXml(model.job.title ?? model.job.id)} · 原横排照常制版（保留横向字偶与候选范围重合）</text>
${rows}
</svg>`;
}

function placeHorizontalLine(model, column) {
  return placeLine(model.font, column.tokens.map(token => ({glyph: token.glyph, source: token.ch})), true);
}
