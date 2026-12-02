export function readSettings(form){
  const input=k=>form.elements.namedItem(k);
  return {text:input('text').value,kerning:input('kerning').checked,align:input('align').value,spacing:input('spacing').valueAsNumber,size:input('size').valueAsNumber};
}
