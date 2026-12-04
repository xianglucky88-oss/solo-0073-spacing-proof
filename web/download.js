export function saveProof(svg){
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  const a=document.createElement('a');a.href=url;a.download='spacing-proof.svg';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// 导出含字源谱系的合成字库；重新导入后位置、轮廓接触与 SVG 完全一致，且仍可核对字源。
export function saveFontJson(rawFont){
  const text=JSON.stringify(rawFont);
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='merged-font.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
