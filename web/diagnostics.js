// 重排失败诊断：区分栏内放不下（宽度问题）与宽度够但行间碰撞。
export function describeFailure(result){
  if(result.reason==='overflow'){
    const notes=(result.overflows??[]).map(f=>`不可断片段「${f.text}」宽 ${Math.round(f.width)}，超过栏宽 ${Math.round(f.measure)}`);
    if(result.message)notes.push(result.message);
    return notes.length?notes:['存在栏内容不下的不可断文字。'];
  }
  if(result.reason==='collision'){
    const notes=(result.collisions??[]).map(c=>`第 ${c.upper+1} 行与第 ${c.lower+1} 行墨迹相碰`);
    return notes.length?[...new Set(notes)]:['宽度足够，但任意排法相邻两行的实际墨迹都会相碰。'];
  }
  return ['排版失败。'];
}
export function report(result,list){
  const issues=[];
  for(const p of result.contacts??[])
    issues.push(`第 ${p.row+1} 行，第 ${p.left+1} 与 ${p.right+1} 字的轮廓接触（${p.pair}）`);
  for(const p of result.crossContacts??[])
    issues.push(`第 ${p.upper+1} 行与第 ${p.lower+1} 行的行间墨迹相碰`);
  for(const [row,line] of (result.lines??[]).entries())
    for(const [index,glyph] of line.glyphs.entries())
      if(glyph.missing)issues.push(`第 ${row+1} 行第 ${index+1} 字缺字（${glyph.source}）`);
  for(const b of result.breaks??[])
    issues.push(`第 ${b.row+1} 行末软换行（原文第 ${b.origin.row+1} 段第 ${b.origin.column+1} 字处，${b.kind==='space'?'空格':'零宽空格'}断点）`);
  if(!issues.length)issues.push('没有发现相邻轮廓接触、行间碰撞或缺字。');
  list.replaceChildren(...issues.map(text=>Object.assign(document.createElement('li'),{textContent:text})));
}
