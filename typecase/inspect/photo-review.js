import {applyAffine} from './affine.js';

const dist2=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function pointSegment(p,a,b){
  const ab=[b[0]-a[0],b[1]-a[1]],pa=[p[0]-a[0],p[1]-a[1]];
  const len2=ab[0]*ab[0]+ab[1]*ab[1];
  const t=len2===0?0:Math.min(1,Math.max(0,(pa[0]*ab[0]+pa[1]*ab[1])/len2));
  const foot=[a[0]+ab[0]*t,a[1]+ab[1]*t];
  return {d:dist2(p,foot),foot,t};
}
// 测点落回批准纸样后，找出误差范围内同样可能的边。
function candidateEdges(paperPoint,edges,tolerance){
  const ranked=edges.map(edge=>({edge,...pointSegment(paperPoint,edge.p,edge.q)}))
    .filter(c=>c.d<=tolerance)
    .sort((a,b)=>a.d-b.d);
  if(!ranked.length)return {candidates:[],nearest:null};
  const best=ranked[0].d;
  return {candidates:ranked.filter(c=>c.d<=best+1e-6),nearest:ranked[0]};
}
// 边是否属于校样员选定的边界：轮廓级 ID 精确匹配，或字形级 ID 命中该字任意轮廓。
function belongsTo(edge,expectedId){
  return edge.boundaryId===expectedId||edge.glyphId===expectedId;
}
// 一次印样照片复查。
// input: {cal, photoPoints:[{id,photo,expectedBoundaryId}], approved, edges, tolerance(mm), edgeTolerance(mm)}
export function reviewPhoto(input){
  const {cal,photoPoints,edges,tolerance=0.05,edgeTolerance=0.05}=input;
  if(photoPoints.length!==2)throw Error('复查须提交两枚可确认的墨边测点。');
  const papers=photoPoints.map(p=>applyAffine(cal,p.photo));
  const attributions=photoPoints.map((point,i)=>{
    const {candidates,nearest}=candidateEdges(papers[i],edges,edgeTolerance);
    if(!nearest)return {pointId:point.id,paper:papers[i],status:'no-edge',candidates:[]};
    const expected=point.expectedBoundaryId;
    const onSelected=belongsTo(nearest.edge,expected);
    const rival=candidates.find(c=>!belongsTo(c.edge,expected));
    if(!onSelected){
      return {pointId:point.id,paper:papers[i],status:'wrong-ownership',
        nearest,rival:nearest,candidates,expected};
    }
    if(rival){
      return {pointId:point.id,paper:papers[i],status:'ambiguous',
        nearest,rival,candidates,expected};
    }
    return {pointId:point.id,paper:papers[i],status:'accepted',nearest,candidates,expected};
  });
  const blockers=attributions.filter(a=>a.status!=='accepted');
  const measuredGap=dist2(papers[0],papers[1]);
  if(blockers.length){
    return {
      status:'return-for-remeasure',
      measuredGap,
      papers,
      attributions,
      reasons:blockers.map(a=>a.status==='wrong-ownership'
        ?`测点 ${a.pointId} 看似落在窄缝，实际对应 ${a.nearest.edge.ch}（${a.nearest.edge.boundaryId}）而非预定边界 ${a.expected}，退回补测，原校样保留。`
        :`测点 ${a.pointId} 在误差范围内存在同样可能的邻字边缘，无法唯一归属，退回补测。`),
      retainOriginalProof:true,
    };
  }
  // 采信后核对是否测在预定最近位置：测点到批准最近点的偏差须在容差内。
  const intended=[input.approved.intended.pointA,input.approved.intended.pointB];
  const intendedDeviations=papers.map((p,i)=>dist2(p,intended[i]));
  const onNearest=intendedDeviations.every(d=>d<=tolerance);
  const deviation=measuredGap-input.approved.distance;
  return {
    status:'accepted',
    measuredGap,
    papers,
    attributions,
    approvedMinimum:input.approved.distance,
    deviation, // 实测间距 - 批准最小净空（毫米）
    intendedDeviations,
    onNearestPosition:onNearest,
    signOff:onNearest,
    note:onNearest
      ?'两枚测点分别落在所选边界且无邻字歧义，测于预定最近位置，可据此签核最小净空。'
      :'测点虽落在所选边界，但远离窄缝的预定最近位置，不能用这对点签核最小净空。',
  };
}
