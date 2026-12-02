import {flattenQuadratic} from './quadratic.js';
export function flatten(glyph,tolerance){
  return glyph.contours.map(path=>{
    const points=[path[0].slice(1)];
    for(const [code,x,y,u,v] of path.slice(1)){
      if(code==='L')points.push([x,y]);
      else flattenQuadratic(points.at(-1),[x,y],[u,v],tolerance,points);
    }
    return points;
  });
}
