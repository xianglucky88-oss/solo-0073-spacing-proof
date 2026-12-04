import {flatten} from './polygons.js';
import {contact} from './contact.js';
export function collisions(lines,font){
  const cache=new Map();
  function outline(item){
    const glyph=item.glyph;
    if(!cache.has(glyph))cache.set(glyph,flatten(glyph,font.units*.006));
    return cache.get(glyph).map(path=>path.map(([x,y])=>[x+item.x,y+(item.y??0)]));
  }
  return lines.flatMap((line,row)=>{
    const paths=line.glyphs.map(outline);
    const clusters=[];
    for(const [i,item] of line.glyphs.entries()){
      if(item.glyph.mark&&clusters.length)clusters.at(-1).push(i);
      else clusters.push([i]);
    }
    return clusters.slice(1).flatMap((cluster,c)=>clusters[c].flatMap(i=>cluster.flatMap(j=>
      contact(paths[i],paths[j])?[{row,left:i,right:j,pair:line.glyphs[i].source+line.glyphs[j].source}]:[])));
  });
}
