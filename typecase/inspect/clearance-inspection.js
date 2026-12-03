import {calibrate,equallyCredible,alternativeConsequences} from './calibration.js';
import {approvedClearance,allEdges} from './print-proof.js';
import {reviewPhoto} from './photo-review.js';

// 细字印刷净空抽检的完整流程。
// request:
// {
//   layout, selectorA, selectorB,        // 批准字号、排版与校样员选定的两块墨迹/孔边
//   rulers, rulerTolerance:{x,y},        // 编号纸面标尺点（含可能标错者）与横纵误差限（毫米）
//   photoPoints:[{id,photo,expectedBoundaryId},{...}],
//   edgeTolerance, pointTolerance        // 墨边归属容差、预定最近位置容差（毫米）
// }
export function inspectClearance(request){
  const {
    layout,selectorA,selectorB,rulers,rulerTolerance,
    photoPoints,edgeTolerance=0.05,pointTolerance=0.05,
  }=request;
  const approved=approvedClearance(layout,selectorA,selectorB);
  const edges=allEdges(layout);
  const calibration=calibrate(rulers,rulerTolerance);
  if(calibration.status!=='ok'){
    return {stage:'calibration',approved,calibration,
      status:'ruler-recheck',reason:calibration.reason,retainOriginalProof:true};
  }
  const alternatives=calibration.alternatives;
  if(equallyCredible(alternatives)){
    const attribute=(paperPoint)=>{
      let best=null;
      for(const edge of edges){
        const d=pointToSegment(paperPoint,edge.p,edge.q);
        if(!best||d.d<best.d)best={edgeId:edge.boundaryId,glyphId:edge.glyphId,edge,d:d.d};
      }
      return best;
    };
    const consequences=alternativeConsequences(alternatives,photoPoints,attribute);
    if(consequences.conflict){
      return {stage:'calibration',approved,
        status:'ruler-recheck',
        reason:consequences.kind==='ownership'
          ?'同样可信的校准会让测点归属到不同字符或孔边，先补查标尺。'
          :'同样可信的校准使实测间距相差超过 0.01 毫米，先补查标尺。',
        alternatives:consequences.views,retainOriginalProof:true};
    }
  }
  const review=reviewPhoto({
    cal:alternatives[0].cal,photoPoints,approved,edges,
    tolerance:pointTolerance,edgeTolerance,
  });
  return {stage:'review',approved,
    calibration:{support:alternatives[0].support,inlierIds:alternatives[0].inlierIds,
      rejectedRulerIds:calibration.rejectedRulerIds,maxErr:alternatives[0].maxErr},
    ...review};
}
function pointToSegment(p,a,b){
  const ab=[b[0]-a[0],b[1]-a[1]],pa=[p[0]-a[0],p[1]-a[1]];
  const len2=ab[0]*ab[0]+ab[1]*ab[1];
  const t=len2===0?0:Math.min(1,Math.max(0,(pa[0]*ab[0]+pa[1]*ab[1])/len2));
  const foot=[a[0]+ab[0]*t,a[1]+ab[1]*t];
  return {d:Math.hypot(p[0]-foot[0],p[1]-foot[1]),foot};
}
