// 在两个采样顶点之间用两条二次弧逼近：先按端点切向配一条二次贝塞尔，再在 t=0.5 拆成两段。
const sub=(a,b,t)=>a+(b-a)*t;
// 采样轮廓上某顶点的切向：优先取离开该点的弦方向（均匀采样下为一阶切向估计），
// 开口轮廓末端回退为进入弦方向。
function tangentAt(vertices,index,closed){
  const n=vertices.length;
  if(closed)index=((index%n)+n)%n;
  const p=vertices[index];
  const nextIndex=index+1;
  if(closed||nextIndex<n){
    const q=vertices[nextIndex%n];
    const v=[q[0]-p[0],q[1]-p[1]];
    const len=Math.hypot(v[0],v[1]);
    if(len>0)return [v[0]/len,v[1]/len];
  }
  const prev=vertices[index-1]??p;
  const v=[p[0]-prev[0],p[1]-prev[1]];
  const len=Math.hypot(v[0],v[1]);
  return len===0?[1,0]:[v[0]/len,v[1]/len];
}
function fitOne(p0,p1,t0,t1){
  const dx=p1[0]-p0[0],dy=p1[1]-p0[1],chord=Math.hypot(dx,dy);
  if(chord===0)return [p0[0],p0[1]];
  // 控制点取两端切向射线的交点：对圆弧的二次逼近精确成立，对一般光滑曲线为端点切向最优拟合。
  const cross=t0[0]*t1[1]-t0[1]*t1[0];
  const along=t0[0]*dx+t0[1]*dy;
  if(Math.abs(cross)<1e-12||along<=0){
    return [(p0[0]+p1[0])/2,(p0[1]+p1[1])/2];
  }
  // 解 p0 + λ t0 = p1 + μ t1。
  const mu=(t0[0]*dy-t0[1]*dx)/cross;
  const lambda=Math.abs(t0[0])>1e-12?(dx+mu*t1[0])/t0[0]:(dy+mu*t1[1])/t0[1];
  if(!Number.isFinite(lambda)||!Number.isFinite(mu)||lambda<=0||mu<=0||lambda>chord*8){
    return [(p0[0]+p1[0])/2,(p0[1]+p1[1])/2];
  }
  return [p0[0]+t0[0]*lambda,p0[1]+t0[1]*lambda];
}
function splitPair(p0,p1,b){
  // de Casteljau 在 t=0.5 拆分，接缝点位于原曲线且两段切向连续。
  const ab=[sub(p0[0],b[0],.5),sub(p0[1],b[1],.5)];
  const bc=[sub(b[0],p1[0],.5),sub(b[1],p1[1],.5)];
  const mid=[sub(ab[0],bc[0],.5),sub(ab[1],bc[1],.5)];
  return [{a:p0,b:ab,c:mid},{a:mid,b:bc,c:p1}];
}
export function fitArcPair(vertices,index,closed=true){
  const p0=vertices[index],p1=vertices[(index+1)%vertices.length];
  const t0=tangentAt(vertices,index,closed);
  const t1=tangentAt(vertices,(index+1)%vertices.length,closed);
  return splitPair(p0,p1,fitOne(p0,p1,t0,t1));
}
export function fitContourArcs(vertices,closed=true){
  let ring=vertices;
  if(closed&&ring.length>1){
    const first=ring[0],last=ring[ring.length-1];
    if(first[0]===last[0]&&first[1]===last[1])ring=ring.slice(0,-1);
  }
  const n=ring.length;
  if(n<2)throw Error('采样轮廓至少需要两个顶点。');
  const arcs=[];
  const spans=closed?n:n-1;
  for(let i=0;i<spans;i++){
    const j=closed?(i+1)%n:i+1;
    const p0=ring[i],p1=ring[j];
    const t0=tangentAt(ring,i,closed);
    const t1=tangentAt(ring,j,closed);
    arcs.push(...splitPair(p0,p1,fitOne(p0,p1,t0,t1)));
  }
  return arcs;
}
