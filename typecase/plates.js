import {canonicalContours, hashInkKey, inkKey} from './ink-signature.js';
import {pathSvg} from './path-svg.js';

function instanceRecord(line, row, item, model) {
  return {
    id: item.instanceId,
    row: row + 1,
    index: item.index ?? 0 + 1,
    char: item.source,
    missing: Boolean(item.missing),
    penX: item.x,
    lineOffset: line.offset,
    x: line.offset + item.x,
    baseline: line.baseline,
    advance: item.glyph.advance,
    adjust: item.adjust,
    plateId: model.assignments.get(item.instanceId) ?? null,
    inkKey: model.keysByInstance.get(item.instanceId) ?? null,
  };
}

// Build the reusable plate registry for one composed proof.  Plates are keyed
// only by parity-filled ink in glyph coordinates; character identity, advance,
// kerning and placement remain on each instance.
export function buildProofModel(layout) {
  const plates = new Map();
  const platesById = new Map();
  const assignments = new Map();
  const keysByInstance = new Map();
  const usedIds = new Set();

  layout.lines.forEach((line, row) => {
    line.glyphs.forEach((item, index) => {
      if (!item.instanceId) throw Error('排版实例缺少稳定定位 ID。');
      const key = inkKey(item.glyph.contours);
      keysByInstance.set(item.instanceId, key);
      let plate = plates.get(key);
      if (!plate) {
        const baseId = `plate-${hashInkKey(key)}`;
        let id = baseId;
        let suffix = 2;
        while (usedIds.has(id)) id = `${baseId}-${suffix++}`;
        usedIds.add(id);
        const contours = canonicalContours(item.glyph.contours);
        plate = {
          id,
          inkKey: key,
          contours,
          d: pathSvg({contours}),
          chars: new Set(),
          occurrenceIds: [],
        };
        plates.set(key, plate);
        platesById.set(id, plate);
      }
      plate.chars.add(item.source);
      plate.occurrenceIds.push(item.instanceId);
      assignments.set(item.instanceId, plate.id);
    });
  });

  const instances = layout.lines.flatMap((line, row) =>
    line.glyphs.map((item, index) => instanceRecord(line, row, {...item, index: index + 1}, {
      assignments,
      keysByInstance,
    })),
  );

  for (const plate of plates.values()) plate.chars = [...plate.chars];

  return {
    plates: [...plates.values()],
    platesById,
    assignments,
    keysByInstance,
    instances,
  };
}

export function findLayoutInstance(layout, instanceId) {
  for (let row = 0; row < layout.lines.length; row++) {
    const line = layout.lines[row];
    const index = line.glyphs.findIndex(item => item.instanceId === instanceId);
    if (index >= 0) return {row, line, index, item: line.glyphs[index]};
  }
  return null;
}
