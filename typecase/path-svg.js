export function pathSvg(glyph){return glyph.contours.map(contour=>`${contour.map(cmd=>cmd.join(' ')).join(' ')} Z`).join(' ');}
