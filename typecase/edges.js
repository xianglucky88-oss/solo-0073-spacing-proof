export function* edges(paths){
  for(const path of paths)for(let i=0;i<path.length;i++)yield [path[i],path[(i+1)%path.length]];
}
