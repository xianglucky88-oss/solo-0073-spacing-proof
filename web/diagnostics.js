export function report(result,list){
  const issues=result.contacts.map(p=>`第 ${p.row+1} 行，第 ${p.left+1} 与 ${p.right+1} 字的轮廓接触（${p.pair}）`);
  for(const [row,line] of result.lines.entries())for(const [index,glyph] of line.glyphs.entries())if(glyph.missing)issues.push(`第 ${row+1} 行第 ${index+1} 字缺字（${glyph.source}）`);
  if(!issues.length)issues.push('没有发现相邻轮廓接触或缺字。');
  list.replaceChildren(...issues.map(text=>Object.assign(document.createElement('li'),{textContent:text})));
}
