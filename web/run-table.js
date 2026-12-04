export function showRuns(tbody, lines, font) {
  const origin = item => {
    const record = font?.lineage?.glyphs?.[item.source];
    if (record) return record.source;
    if (item.missing) return '缺字占位';
    return '主库';
  };
  const rows = lines.flatMap((line, row) => line.glyphs.map(item => {
    const tr = document.createElement('tr');
    for (const v of [
      row + 1,
      item.source === ' ' ? '空格' : item.source,
      origin(item),
      Math.round((item.x + line.offset) * 100) / 100,
      item.adjust,
      item.glyph.advance,
    ]) tr.insertCell().textContent = v;
    return tr;
  }));
  tbody.replaceChildren(...rows);
}
