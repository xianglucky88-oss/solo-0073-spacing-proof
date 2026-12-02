export function saveProof(svg){
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  const a=document.createElement('a');a.href=url;a.download='spacing-proof.svg';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
