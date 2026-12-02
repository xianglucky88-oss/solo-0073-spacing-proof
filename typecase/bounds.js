export function bounds(paths){
  if(!paths.length)return null;
  const box=[Infinity,Infinity,-Infinity,-Infinity];
  for(const path of paths)for(const [x,y] of path){box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);}
  return box;
}
export function boxesMeet(a,b){return a&&b&&a[0]<=b[2]&&b[0]<=a[2]&&a[1]<=b[3]&&b[1]<=a[3];}
