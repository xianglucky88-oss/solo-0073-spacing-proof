import {flatten} from './polygons.js';
import {contact} from './contact.js';
export function collisions(lines,font){
  const cache=new Map();
  function outline(item){
    const glyph=item.glyph;
    if(!cache.has(glyph))cache.set(glyph,flatten(glyph,font.units*.006));
    return cache.get(glyph).map(path=>path.map(([x,y])=>[x+item.x,y]));
  }
  return lines.flatMap((line,row)=>{
    const paths=line.glyphs.map(outline);
    return line.glyphs.slice(1).flatMap((item,i)=>contact(paths[i],paths[i+1])?
      [{row,left:i,right:i+1,pair:line.glyphs[i].source+item.source}]:[]);
  });
}
