import {edges} from './edges.js';
export function inside(paths,[x,y]){
  let covered=false;
  for(const [[a,b],[c,d]] of edges(paths))if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)covered=!covered;
  return covered;
}
