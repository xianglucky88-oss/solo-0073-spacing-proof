import {flatten} from './polygons.js';
import {contact} from './contact.js';

function compactContact(kind,line,row,index,otherLine,otherRow,otherIndex,item,other) {
  const base={
    kind,
    row:row+1,
    index:index+1,
    instanceId:item.instanceId,
    char:item.source,
    otherRow:otherRow+1,
    otherIndex:otherIndex+1,
    otherInstanceId:other.instanceId,
    otherChar:other.source,
    pair:`${item.source}${other.source}`,
  };
  if(kind==='inline'){
    // Preserve the original proof-report fields.
    return {...base,left:index,right:otherIndex};
  }
  return {...base,left:index,right:otherIndex};
}

export function collisions(lines,font){
  const cache=new Map();
  function localOutline(glyph){
    if(!cache.has(glyph))cache.set(glyph,flatten(glyph,font.units*.006));
    return cache.get(glyph);
  }
  // Convert font coordinates (y up) into the SVG proof coordinate system
  // (y down after the per-line baseline transform).  A common reflection for
  // one line preserves intersection; adding each baseline is required for
  // contacts between different lines.
  const worldLines=lines.map(line=>line.glyphs.map(item=>
    localOutline(item.glyph).map(path=>path.map(([x,y])=>[line.offset+item.x+x,line.baseline-y]))
  ));

  const records=[];
  for(let row=0;row<lines.length;row++){
    const line=lines[row];
    const paths=worldLines[row];
    for(let i=0;i<line.glyphs.length-1;i++){
      if(contact(paths[i],paths[i+1])){
        records.push(compactContact('inline',line,row,i,line,row,i+1,line.glyphs[i],line.glyphs[i+1]));
      }
    }
  }

  for(let row=0;row<lines.length;row++){
    for(let otherRow=row+1;otherRow<lines.length;otherRow++){
      const line=lines[row],otherLine=lines[otherRow];
      for(let i=0;i<line.glyphs.length;i++){
        for(let j=0;j<otherLine.glyphs.length;j++){
          if(contact(worldLines[row][i],worldLines[otherRow][j])){
            records.push(compactContact('cross-line',line,row,i,otherLine,otherRow,j,line.glyphs[i],otherLine.glyphs[j]));
          }
        }
      }
    }
  }
  return records;
}
