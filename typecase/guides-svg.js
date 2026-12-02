export function guidesSvg(layout){
  return layout.lines.map(line=>[-layout.font.ascent,0,layout.font.descent].map(d=>`<path d="M0 ${line.baseline+d}H${layout.width}" stroke="${d===0?'#bf5b33':'#adaca9'}" stroke-width="${1/layout.scale}" stroke-dasharray="${3/layout.scale} ${3/layout.scale}"/>`).join('')).join('');
}
