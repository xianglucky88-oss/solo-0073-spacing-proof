import {bounds,boxesMeet} from './bounds.js';
import {edges} from './edges.js';
import {intersects} from './crossing.js';
import {inside} from './inside.js';
export function contact(a,b){
  if(!boxesMeet(bounds(a),bounds(b)))return false;
  const bEdges=[...edges(b)];
  for(const [p,q] of edges(a))for(const [r,s] of bEdges)if(intersects(p,q,r,s))return true;
  return a.some(path=>inside(b,path[0]))||b.some(path=>inside(a,path[0]));
}
