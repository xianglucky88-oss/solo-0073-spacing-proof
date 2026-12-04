import {layout} from './layout.js';
import {collisions} from './collisions.js';
import {buildProofModel, findLayoutInstance} from './plates.js';
import {inkKey, canonicalContours} from './ink-signature.js';
import {pathSvg} from './path-svg.js';

export function createRevisionHistory() {
  return {
    operations: [],
    undone: [],
    sequence: 0,
    apply(target, contours, note = '') {
      if (!target?.instanceId || !Array.isArray(contours)) throw Error('改印目标或修订轮廓无效。');
      const operation = {
        id: `rev-${String(++this.sequence).padStart(3, '0')}`,
        targetId: target.instanceId,
        row: target.row,
        index: target.index,
        source: target.source,
        contours,
        note,
      };
      this.operations.push(operation);
      this.undone.length = 0;
      return operation;
    },
    undo() {
      const operation = this.operations.pop();
      if (operation) this.undone.push(operation);
      return operation ?? null;
    },
    redo() {
      const operation = this.undone.pop();
      if (operation) this.operations.push(operation);
      return operation ?? null;
    },
    clear() {
      this.operations.length = 0;
      this.undone.length = 0;
      this.sequence = 0;
    },
  };
}

export function applyOperation(current, font, operation) {
  const found = findLayoutInstance(current, operation.targetId);
  if (!found) throw Error(`改印实例不存在：${operation.targetId}`);
  if (found.item.source !== operation.source) {
    throw Error(`改印实例字符已变化：${operation.targetId} 原为 ${operation.source}，现为 ${found.item.source}`);
  }
  const lines = current.lines.map(line => ({
    ...line,
    glyphs: line.glyphs.map(item => item.instanceId === operation.targetId ? {
      ...item,
      glyph: {
        ...item.glyph,
        // Advance and character identity intentionally remain those of the
        // original instance; only the printed ink is replaced.
        contours: operation.contours,
        revisionId: operation.id,
      },
    } : item),
  }));
  return {...current, lines, contacts: collisions(lines, font)};
}

function compactContact(contact) {
  return {
    kind: contact.kind,
    row: contact.row,
    index: contact.index,
    instanceId: contact.instanceId,
    char: contact.char,
    otherRow: contact.otherRow,
    otherIndex: contact.otherIndex,
    otherInstanceId: contact.otherInstanceId,
    otherChar: contact.otherChar,
    pair: contact.pair,
  };
}

function contactState(contacts) {
  return contacts.map(compactContact);
}

// Replay the current undo stack one operation at a time.  This records which
// plate each revision matched and the actual contact state immediately before
// and after that single-instance ink replacement.
export function buildRevisionTrace(font, settings, historyOrOperations) {
  const history = Array.isArray(historyOrOperations)
    ? {operations: historyOrOperations, undone: [], sequence: historyOrOperations.length}
    : historyOrOperations;
  const operations = history?.operations ?? [];
  let current = layout(font, settings);
  const steps = [];

  for (const operation of operations) {
    const beforeModel = buildProofModel(current);
    const targetBefore = findLayoutInstance(current, operation.targetId);
    if (!targetBefore) throw Error(`改印实例不存在：${operation.targetId}`);
    const fromPlateId = beforeModel.assignments.get(operation.targetId) ?? null;
    const revisedInkKey = inkKey(operation.contours);
    const matchedPlate = [...beforeModel.plates.values()].find(plate => plate.inkKey === revisedInkKey) ?? null;
    const contactsBefore = contactState(current.contacts);

    current = applyOperation(current, font, operation);

    const afterModel = buildProofModel(current);
    const toPlateId = afterModel.assignments.get(operation.targetId) ?? null;
    const targetAfter = findLayoutInstance(current, operation.targetId);
    const contactsAfter = contactState(current.contacts);
    const canonical = canonicalContours(operation.contours);

    steps.push({
      ...operation,
      fromPlateId,
      toPlateId,
      revisedInkKey,
      revisedPathD: pathSvg({contours: canonical}),
      matchedExistingPlate: Boolean(matchedPlate),
      matchedPlateId: matchedPlate?.id ?? null,
      independentPlate: !matchedPlate,
      sourceChar: targetAfter.item.source,
      advance: targetAfter.item.glyph.advance,
      position: {
        row: targetAfter.row + 1,
        index: targetAfter.index + 1,
        x: current.lines[targetAfter.row].offset + targetAfter.item.x,
        baseline: current.lines[targetAfter.row].baseline,
      },
      contactsBefore,
      contactsAfter,
    });
  }

  const model = buildProofModel(current);
  return {
    layout: current,
    model,
    steps,
    contacts: contactState(current.contacts),
    history: {
      sequence: history?.sequence ?? operations.length,
      appliedIds: operations.map(operation => operation.id),
      undoneIds: (history?.undone ?? []).map(operation => operation.id),
    },
  };
}

export function buildRevisionManifest(font, settings, trace) {
  return {
    format: 'spacing-proof-revision-manifest/1',
    proof: {
      text: settings.text,
      kerning: settings.kerning,
      spacing: settings.spacing,
      align: settings.align,
      size: settings.size,
    },
    font: {
      units: font.units,
      ascent: font.ascent,
      descent: font.descent,
      fallback: font.fallback,
      glyphCount: font.glyphs.size,
    },
    history: trace.history,
    plates: trace.model.plates.map(plate => ({
      id: plate.id,
      inkKey: plate.inkKey,
      pathD: plate.d,
      characters: plate.chars,
      occurrenceIds: plate.occurrenceIds,
    })),
    instances: trace.model.instances,
    revisions: trace.steps.map(step => ({
      id: step.id,
      targetInstanceId: step.targetId,
      row: step.row,
      index: step.index,
      sourceChar: step.source,
      advance: step.advance,
      position: step.position,
      note: step.note,
      fromPlateId: step.fromPlateId,
      toPlateId: step.toPlateId,
      matchedExistingPlate: step.matchedExistingPlate,
      matchedPlateId: step.matchedPlateId,
      independentPlate: step.independentPlate,
      revisedInkKey: step.revisedInkKey,
      revisedPathD: step.revisedPathD,
      contactsBefore: step.contactsBefore,
      contactsAfter: step.contactsAfter,
    })),
    contactState: trace.contacts,
  };
}
