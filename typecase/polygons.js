import {flattenQuadratic} from './quadratic.js';
export function flatten(glyph,tolerance){
  return glyph.contours.map(path=>{
    if(path.length<2)return []; // 空轮廓（如空格）没有任何墨迹点
    const points=[path[0].slice(1)];
    for(const [code,x,y,u,v] of path.slice(1)){
      if(code==='L')points.push([x,y]);
      else flattenQuadratic(points.at(-1),[x,y],[u,v],tolerance,points);
    }
    return points;
  });
}
