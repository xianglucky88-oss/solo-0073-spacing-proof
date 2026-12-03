export function cleanResult(result) {
  const {model, ...rest} = result;
  const clean = structuredClone(rest);
  if (clean.solution) {
    clean.solution.tieMask = clean.solution.tieMaskText;
    delete clean.solution.tieMask;
    clean.solution.planByColumn = Object.fromEntries(
      Object.entries(clean.solution.planByColumn).map(([id, plan]) => [
        id,
        {
          columnId: plan.columnId,
          selectedGroupIds: plan.selectedGroupIds,
          score: plan.score,
          slotCount: plan.slotCount,
          valid: plan.valid,
          issues: plan.issues,
          blocks: plan.blocks.map(block => ({
            id: block.id,
            kind: block.kind,
            columnId: block.columnId,
            slotIndex: block.slotIndex,
            groupId: block.groupId ?? null,
            tokenIds: block.tokenIds,
            sourceIndices: block.sourceIndices,
            chars: block.chars,
            orientation: block.orientation,
            bounds: block.bounds,
          })),
        },
      ]),
    );
  }
  clean.modelSummary = {
    plate: model.plate,
    typography: model.typography,
    turns: model.turns,
    columns: model.columns.map(column => ({
      id: column.id,
      rtlOrder: column.rtlOrder,
      rect: column.rect,
      text: column.text,
      tokens: column.tokens.map(token => ({id: token.id, sourceIndex: token.sourceIndex, ch: token.ch})),
    })),
    groups: model.groups.map(group => ({...group})),
  };
  return clean;
}
