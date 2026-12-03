import {fitAffine,applyAffine,residual,nonCollinear} from './affine.js';

// 标尺观测：{id, photo:[u,v], paper:[x,y]}，少数 id 标错（纸面位置与编号不符）。
// 解释一枚标尺：反算到纸面后横纵误差分别不超过 tol.x / tol.y（毫米）。
// 选取能解释最多观测、行列式为正（不翻转纸面）的仿射校准；至少三个不共线点支持。
export function calibrate(rulers,tol,{minSupport=3}={}){
  if(!Array.isArray(rulers)||rulers.length<minSupport)throw Error('标尺点不足，无法校准。');
  const candidates=[];
  const n=rulers.length;
  for(let i=0;i<n-2;i++)for(let j=i+1;j<n-1;j++)for(let k=j+1;k<n;k++){
    const base=[rulers[i],rulers[j],rulers[k]];
    const pairs=base.map(r=>[r.photo,r.paper]);
    if(!nonCollinear(pairs))continue;
    let cal;
    try{cal=fitAffine(pairs);}catch{continue;}
    const inliers=rulers.filter(r=>{
      const res=residual(cal,r.photo,r.paper);
      return res.ex<=tol.x&&res.ey<=tol.y;
    });
    if(inliers.length<minSupport)continue;
    candidates.push({cal,inlierIds:inliers.map(r=>r.id).sort(),support:inliers.length});
  }
  if(!candidates.length)return {status:'insufficient',reason:'没有满足横纵容差且不翻转纸面的校准，须补查标尺。'};
  const maxSupport=Math.max(...candidates.map(c=>c.support));
  let best=candidates.filter(c=>c.support===maxSupport);
  // 同一组支持点只保留一个代表，再用全部支持点重拟合以减小数值误差。
  const groups=new Map();
  for(const c of best){
    const key=c.inlierIds.join('|');
    if(!groups.has(key))groups.set(key,c.inlierIds);
  }
  const refined=[...groups.values()].map(ids=>{
    const data=ids.map(id=>rulers.find(r=>r.id===id));
    const cal=fitAffine(data.map(r=>[r.photo,r.paper]));
    return {cal,inlierIds:ids,support:ids.length,
      maxErr:Math.max(...data.map(r=>Math.max(residual(cal,r.photo,r.paper).ex,residual(cal,r.photo,r.paper).ey)))};
  });
  return {status:'ok',alternatives:refined,
    rejectedRulerIds:rulers.map(r=>r.id).filter(id=>!refined[0].inlierIds.includes(id))};
}
// 并列校准是否“同样可信”：支持点数相同（调用方只传入同支持数的候选）。
export function equallyCredible(alternatives){
  return alternatives.length>1;
}
// 并列校准对两枚照片测点的后果：归属或实测间距是否分歧。
export function alternativeConsequences(alternatives,photoPoints,attribute){
  const views=alternatives.map(alt=>{
    const papers=photoPoints.map(p=>applyAffine(alt.cal,p.photo));
    const gap=Math.hypot(papers[0][0]-papers[1][0],papers[0][1]-papers[1][1]);
    const owners=photoPoints.map((p,i)=>attribute(papers[i],p));
    return {inlierIds:alt.inlierIds,papers,gap,owners};
  });
  for(let i=1;i<views.length;i++){
    if(views[i].owners.some((o,k)=>o.edgeId!==views[0].owners[k].edgeId))
      return {conflict:true,kind:'ownership',views};
    if(Math.abs(views[i].gap-views[0].gap)>0.01)
      return {conflict:true,kind:'gap',views};
  }
  return {conflict:false,views};
}
