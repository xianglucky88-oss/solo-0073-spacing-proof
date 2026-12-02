export function lineSpacing(font,spacing){
  if(!Number.isFinite(spacing)||spacing<.8||spacing>2.2)throw Error('行距倍率需在 0.8–2.2 之间。');
  return (font.ascent+font.descent)*spacing;
}
