export function readSettings(form){
  const input=k=>form.elements.namedItem(k);
  const mode=input('mode').checked?'reflow':'manual';
  return {
    text:input('text').value,
    kerning:input('kerning').checked,
    align:input('align').value,
    spacing:input('spacing').valueAsNumber,
    size:input('size').valueAsNumber,
    mode,
    measurePx:input('measure').valueAsNumber,
  };
}
