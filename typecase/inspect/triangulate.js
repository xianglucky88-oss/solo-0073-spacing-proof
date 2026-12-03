// 简单多边形（含孔，even-odd 填充规则）三角剖分与重叠面积，单位毫米。
const area2=(ring)=>{
  let s=0;
  for(let i=0;i<ring.length;i++){
    const p=ring[i],q=ring[(i+1)%ring.length];
    s+=p[0]*q[1]-q[0]*p[1];
  }
  return s;
};
function orient(ring,sign){
  const ccw=area2(ring)>0;
  return ccw===sign>0?ring:ring.slice().reverse();
}
export function pointInRing(p,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[j],b=ring[i];
    if((b[1]>p[1])!==(a[1]>p[1])&&p[0]<(a[0]-b[0])*(p[1]-b[1])/(a[1]-b[1])+b[0])inside=!inside;
  }
  return inside;
}
// 凸/简单多边形的逆时针扇形三角剖分。
function fanTriangles(ring){
  const ccw=orient(ring,true);
  const tris=[];
  for(let i=1;i<ccw.length-1;i++)tris.push([ccw[0],ccw[i],ccw[i+1]]);
  return tris;
}
// 区域三角化：只三角化各轮廓本身（全部逆时针正向），孔由 even-odd 点判定处理。
export function regionToTriangles(contours){
  if(!contours.length)return [];
  return contours.flatMap(ring=>fanTriangles(ring));
}
export function triangleArea(t){
  return Math.abs((t[1][0]-t[0][0])*(t[2][1]-t[0][1])-(t[2][0]-t[0][0])*(t[1][1]-t[0][1]))/2;
}
export function pointInRegion(point,contours){
  return contours.reduce((hit,ring)=>Boolean(hit^pointInRing(point,ring)),false);
}
function regionBounds(contours){
  const all=contours.flat();
  const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
// 两区域共同墨迹面积：包围盒超采样积分，按 even-odd 同时落在双方墨迹内计点。
// 步长 0.005mm（每平方毫米 40000 点），面积量化误差远小于 0.01mm 的判定需求。
export function overlapArea(contoursA,contoursB,step=0.005){
  const ba=regionBounds(contoursA),bb=regionBounds(contoursB);
  const x0=Math.max(ba[0],bb[0]),x1=Math.min(ba[2],bb[2]);
  const y0=Math.max(ba[1],bb[1]),y1=Math.min(ba[3],bb[3]);
  if(x1<=x0||y1<=y0)return 0;
  let count=0,total=0;
  for(let x=x0+step/2;x<x1;x+=step)for(let y=y0+step/2;y<y1;y+=step){
    total++;
    if(pointInRegion([x,y],contoursA)&&pointInRegion([x,y],contoursB))count++;
  }
  return total?count*step*step:0;
}
