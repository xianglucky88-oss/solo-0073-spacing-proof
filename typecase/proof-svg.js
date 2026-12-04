import {pathSvg} from './path-svg.js';
import {guidesSvg} from './guides-svg.js';
import {bounds} from './bounds.js';
import {flatten} from './polygons.js';
export function proofSvg(layout,guides){
  const {scale,width,lines}=layout;
  let x0=0,x1=width,y0=0,y1=layout.height||0;
  const glyphs=lines.flatMap(line=>line.glyphs.map(item=>{
    const x=line.offset+item.x,y=line.baseline;
    const box=bounds(flatten(item.glyph,layout.font.units*.006));
    if(box){x0=Math.min(x0,x+box[0]);x1=Math.max(x1,x+box[2]);y0=Math.min(y0,y-box[3]);y1=Math.max(y1,y-box[1]);}
    return `<path d="${pathSvg(item.glyph)}" fill="${item.missing?'#a82c1c':'#282625'}" fill-rule="evenodd" transform="translate(${x} ${y}) scale(1 -1)"/>`;
  }));
  const margin=16/scale,w=x1-x0+2*margin,h=Math.max(y1-y0+2*margin,1/scale);
  // 重排模式下标出固定版心（栏宽），与实际印出坐标共用同一套布局数值。
  const frame=layout.measure&&guides
    ?`<rect x="0" y="0" width="${layout.measure}" height="${layout.height}" fill="none" stroke="#bf5b33" stroke-width="${1/layout.scale}"/>`
    :'';
  const guideLines=guides&&lines.length?guidesSvg(layout):'';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w*scale)}" height="${Math.ceil(h*scale)}" viewBox="${x0-margin} ${y0-margin} ${w} ${h}"><rect x="${x0-margin}" y="${y0-margin}" width="${w}" height="${h}" fill="#fffdf4"/>${frame}${guideLines}${glyphs.join('')}</svg>`;
}
