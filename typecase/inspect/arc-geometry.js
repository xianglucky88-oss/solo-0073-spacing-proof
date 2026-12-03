// 二次贝塞尔弧的数值几何，全部坐标为毫米，目标误差 0.01 mm 以内。
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1];
const sub2=(u,v)=>[u[0]-v[0],u[1]-v[1]];
export function qPoint(arc,t){
  const mt=1-t;
  return [
    mt*mt*arc.a[0]+2*mt*t*arc.b[0]+t*t*arc.c[0],
    mt*mt*arc.a[1]+2*mt*t*arc.b[1]+t*t*arc.c[1],
  ];
}
export function qDerivative(arc,t){
  return [
    2*(1-t)*(arc.b[0]-arc.a[0])+2*t*(arc.c[0]-arc.b[0]),
    2*(1-t)*(arc.b[1]-arc.a[1])+2*t*(arc.c[1]-arc.b[1]),
  ];
}
function qSecond(arc){
  return [2*(arc.c[0]-2*arc.b[0]+arc.a[0]),2*(arc.c[1]-2*arc.b[1]+arc.a[1])];
}
export function qBounds(arc){
  const xs=[arc.a[0],arc.c[0]],ys=[arc.a[1],arc.c[1]];
  for(const k of [0,1]){
    const A=arc.a[k],B=arc.b[k],C=arc.c[k],den=A-2*B+C;
    if(Math.abs(den)>1e-15){
      const t=(A-B)/den;
      if(t>0&&t<1){
        const p=qPoint(arc,t);
        xs.push(p[0]);ys.push(p[1]);
      }
    }
  }
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
// 两个包围盒之间的最小距离；相交或包含时为 0。
export function boxGap(a,b){
  const dx=Math.max(0,a[0]-b[2],b[0]-a[2]);
  const dy=Math.max(0,a[1]-b[3],b[1]-a[3]);
  return Math.hypot(dx,dy);
}
function split(arc,t){
  const ab=[arc.a[0]+(arc.b[0]-arc.a[0])*t,arc.a[1]+(arc.b[1]-arc.a[1])*t];
  const bc=[arc.b[0]+(arc.c[0]-arc.b[0])*t,arc.b[1]+(arc.c[1]-arc.b[1])*t];
  const mid=[ab[0]+(bc[0]-ab[0])*t,ab[1]+(bc[1]-ab[1])*t];
  return [{a:arc.a,b:ab,c:mid},{a:mid,b:bc,c:arc.c}];
}
function deviation(arc){
  return Math.hypot(2*arc.b[0]-arc.a[0]-arc.c[0],2*arc.b[1]-arc.a[1]-arc.c[1])/4;
}
// 把一条弧自适应展平为折线，弦偏差不超过 tol（毫米）。
export function flattenArc(arc,tol=1e-4,depth=0,out=[]){
  if(out.length===0)out.push(arc.a);
  if(deviation(arc)<=tol||depth>=18){
    out.push(arc.c);
    return out;
  }
  const [l,r]=split(arc,.5);
  flattenArc(l,tol,depth+1,out);
  flattenArc(r,tol,depth+1,out);
  return out;
}
function pointSegment(p,a,b){
  const ab=sub2(b,a),pa=sub2(p,a);
  const len2=dot(ab,ab);
  const t=len2===0?0:Math.min(1,Math.max(0,dot(pa,ab)/len2));
  const foot=[a[0]+ab[0]*t,a[1]+ab[1]*t];
  return {d:Math.hypot(p[0]-foot[0],p[1]-foot[1]),point:foot,t};
}
function segmentGap(a,b,c,d){
  // 两线段最近点：先求无限线交点参数，夹到 [0,1]，再补四个端点垂足。
  const u=sub2(b,a),v=sub2(d,c),w=sub2(a,c);
  const uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w);
  const denom=uu*vv-uv*uv;
  let s=0,t=0;
  if(denom>1e-14){
    s=Math.min(1,Math.max(0,(uv*vw-vv*uw)/denom));
    t=Math.min(1,Math.max(0,(uu*vw-uv*uw)/denom));
  }
  const pa=[a[0]+u[0]*s,a[1]+u[1]*s];
  const pb=[c[0]+v[0]*t,c[1]+v[1]*t];
  let best={d:Math.hypot(pa[0]-pb[0],pa[1]-pb[1]),p:pa,q:pb};
  for(const x of [a,b]){
    const f=pointSegment(x,c,d);
    if(f.d<best.d)best={d:f.d,p:x,q:f.point};
  }
  for(const y of [c,d]){
    const f=pointSegment(y,a,b);
    if(f.d<best.d)best={d:f.d,p:f.point,q:y};
  }
  return best;
}
// 点到二次弧：自适应细分定位最近弦足，再用牛顿迭代精修到曲线。
export function pointArcDistance(point,arc){
  const poly=flattenArc(arc,1e-4);
  let best={d:Infinity};
  for(let i=0;i<poly.length-1;i++){
    const f=pointSegment(point,poly[i],poly[i+1]);
    if(f.d<best.d)best=f;
  }
  return refine(point,arc,best.t);
}
function refine(point,arc,t0){
  let t=Math.min(1,Math.max(0,t0));
  for(let i=0;i<24;i++){
    const p=qPoint(arc,t),d=qDerivative(arc,t);
    const residual=dot(sub2(p,point),d);
    const dd=2*dot(d,d)+2*dot(sub2(p,point),qSecond(arc));
    if(Math.abs(dd)<1e-14)break;
    const next=Math.min(1,Math.max(0,t-residual/dd));
    if(Math.abs(next-t)<1e-12){t=next;break;}
    t=next;
  }
  const p=qPoint(arc,t);
  return {d:Math.hypot(point[0]-p[0],point[1]-p[1]),point:p,t};
}
// 两条二次弧的最近点对：各自展平成折线求段对段最小值，再交替投影精修。
export function arcPairDistance(arcA,arcB){
  const pa=flattenArc(arcA,1e-4);
  const pb=flattenArc(arcB,1e-4);
  let best={d:Infinity};
  for(let i=0;i<pa.length-1;i++)for(let j=0;j<pb.length-1;j++){
    const g=segmentGap(pa[i],pa[i+1],pb[j],pb[j+1]);
    if(g.d<best.d)best=g;
  }
  return polish(arcA,arcB,best);
}
function polish(arcA,arcB,best){
  let pa=best.p,pb=best.q,d=best.d;
  for(let i=0;i<32;i++){
    const na=pointArcDistance(pb,arcA);
    const nb=pointArcDistance(pa,arcB);
    pa=na.point;pb=nb.point;
    const nd=Math.hypot(pa[0]-pb[0],pa[1]-pb[1]);
    if(Math.abs(nd-d)<1e-7){d=nd;break;}
    d=nd;
  }
  return {d,p:pa,q:pb};
}
