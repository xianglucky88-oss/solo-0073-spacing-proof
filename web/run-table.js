export function showRuns(tbody,lines){
  const rows=lines.flatMap((line,row)=>line.glyphs.map(item=>{
    const tr=document.createElement('tr');
    const origin=item.origin?`${item.origin.row+1}-${item.origin.column+1}`:'';
    for(const v of [row+1,item.source===' '?'空格':item.source,origin,
      Math.round((item.x+line.offset)*100)/100,item.adjust,item.glyph.advance])
      tr.insertCell().textContent=v;
    return tr;
  }));
  tbody.replaceChildren(...rows);
}
