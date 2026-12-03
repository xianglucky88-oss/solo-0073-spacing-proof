import {fitContourArcs} from './fit-arc-pair.js';
import {arcPairDistance,qBounds,boxGap,pointArcDistance} from './arc-geometry.js';
import {overlapArea,pointInRegion} from './triangulate.js';

// 已展平的毫米轮廓（含孔）转二次弧；每个轮廓视为闭合。
export function regionArcs(contours,label){
  return contours.flatMap((ring,ci)=>(
    fitContourArcs(ring,true).map(arc=>({arc,label:{...label,contour:ci}}))
  ));
}
// 两个墨迹区域的实测关系。
// status: clear（正净空）| tangent（相切为零）| overlap（有共同墨迹面积）。
export function regionDistance(regionA,regionB){
  const arcsA=regionArcs(regionA.contours,regionA.label);
  const arcsB=regionArcs(regionB.contours,regionB.label);
  if(!arcsA.length||!arcsB.length)throw Error('空墨迹区域无法求净空。');
  const boxedB=arcsB.map(item=>({item,b:qBounds(item.arc)}));
  // 可行上界：取首对弧的端点距离，保证后续间隙剪枝有参照。
  let best=arcPairDistance(arcsA[0].arc,arcsB[0].arc);
  best={...best,labelA:arcsA[0].label,labelB:arcsB[0].label};
  for(let ia=0;ia<arcsA.length;ia++){
    const itemA=arcsA[ia],ba=qBounds(itemA.arc);
    for(const {item:itemB,b:bb} of boxedB){
      // 仅当两包围盒的最小距离已不小于当前最优时才可安全剔除；
      // 不能用“包围盒相交”硬剪枝，否则会漏掉有正净空的最近弧对。
      if(boxGap(ba,bb)>=best.d)continue;
      const r=arcPairDistance(itemA.arc,itemB.arc);
      if(r.d<best.d)best={...r,labelA:itemA.label,labelB:itemB.label};
    }
  }
  const area=overlapArea(regionA.contours,regionB.contours);
  if(area>1e-10){
    // 穿透深度：取共同墨迹内一点到两块墨迹边界的最小距离，取负号表示侵入。
    // 边界点对在表面相切处会重合为零，无法表达侵入，故在重叠内部直接量测。
    const depth=penetrationDepth(regionA,regionB,arcsA,arcsB);
    return {
      status:'overlap',distance:-depth,overlapArea:area,
      pointA:best.p,pointB:best.q,labelA:best.labelA,labelB:best.labelB,
      note:'两墨迹存在共同面积，净空按不合格重叠上报。',
    };
  }
  const aInside=pointInRegion(best.p,regionB.contours);
  const bInside=pointInRegion(best.q,regionA.contours);
  if(best.d<=1e-5||aInside||bInside){
    return {
      status:'tangent',distance:0,
      pointA:best.p,pointB:best.q,labelA:best.labelA,labelB:best.labelB,
      note:'两墨迹刚好相切，净空为零。',
    };
  }
  return {
    status:'clear',distance:best.d,
    pointA:best.p,pointB:best.q,labelA:best.labelA,labelB:best.labelB,
    note:'两墨迹分离，净空为正。',
  };
}
// 在共同墨迹内取最深点：栅格采样重叠区，求每点到两侧弧边界的最小距离，取最大值。
function penetrationDepth(regionA,regionB,arcsA,arcsB){
  const step=0.01;
  const all=[...regionA.contours,...regionB.contours].flat();
  const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  let depth=0,found=false;
  const distToArcs=(point,arcs)=>{
    let d=Infinity;
    for(const {arc} of arcs)d=Math.min(d,pointArcDistance(point,arc).d);
    return d;
  };
  for(let x=x0+step/2;x<x1;x+=step)for(let y=y0+step/2;y<y1;y+=step){
    const p=[x,y];
    if(!pointInRegion(p,regionA.contours)||!pointInRegion(p,regionB.contours))continue;
    found=true;
    const d=Math.min(distToArcs(p,arcsA),distToArcs(p,arcsB));
    if(d>depth)depth=d;
  }
  return found?depth:0;
}
