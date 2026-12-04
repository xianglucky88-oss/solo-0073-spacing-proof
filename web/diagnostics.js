export function report(result,list){
  const issues=result.contacts.map(p=>{
    if(p.kind==='cross-line'){
      return `第 ${p.row} 行「${p.char}」（${p.instanceId}）与第 ${p.otherRow} 行「${p.otherChar}」（${p.otherInstanceId}）的实际轮廓接触`;
    }
    return `第 ${p.row} 行，第 ${p.index} 与 ${p.otherIndex} 字的轮廓接触（${p.pair}）`;
  });
  for(const [row,line] of result.lines.entries())for(const [index,glyph] of line.glyphs.entries())if(glyph.missing)issues.push(`第 ${row+1} 行第 ${index+1} 字缺字（${glyph.source}）`);
  if(!issues.length)issues.push('没有发现相邻轮廓接触或缺字。');
  list.replaceChildren(...issues.map(text=>Object.assign(document.createElement('li'),{textContent:text})));
}
