// 照片坐标 -> 纸面毫米坐标的二维仿射变换：paper = M · photo + t。
// 采用最小二乘；不允许翻转纸面（行列式必须为正）。
function solve3(mat){
  const n=3,b=mat.map(r=>r.slice());
  for(let col=0;col<n;col++){
    let pivot=col;
    for(let r=col+1;r<n;r++)if(Math.abs(b[r][col])>Math.abs(b[pivot][col]))pivot=r;
    if(Math.abs(b[pivot][col])<1e-14)return null;
    [b[col],b[pivot]]=[b[pivot],b[col]];
    for(let r=0;r<n;r++){
      if(r===col)continue;
      const f=b[r][col]/b[col][col];
      for(let k=col;k<=n;k++)b[r][k]-=f*b[col][k];
    }
  }
  // 高斯-约当消元后第 i 行仅剩对角元 b[i][i]，解为末列除以该对角元。
  return b.map((r,i)=>r[n]/r[i]);
}
export function fitAffine(pairs){
  if(pairs.length<3)throw Error('仿射校准至少需要三个标尺点。');
  const sx=[0,0,0],sy=[0,0,0];
  const N=[[0,0,0],[0,0,0],[0,0,0]];
  for(const [photo,paper] of pairs){
    const [u,v]=photo,[x,y]=paper;
    N[0][0]+=u*u;N[0][1]+=u*v;N[0][2]+=u;
    N[1][0]+=u*v;N[1][1]+=v*v;N[1][2]+=v;
    N[2][0]+=u;N[2][1]+=v;N[2][2]+=1;
    sx[0]+=u*x;sx[1]+=v*x;sx[2]+=x;
    sy[0]+=u*y;sy[1]+=v*y;sy[2]+=y;
  }
  const mx=solve3(N.map((r,i)=>[...r,sx[i]]));
  const my=solve3(N.map((r,i)=>[...r,sy[i]]));
  if(!mx||!my)throw Error('标尺点共线，无法拟合仿射变换。');
  const det=mx[0]*my[1]-mx[1]*my[0];
  if(!(det>0))throw Error('校准会翻转纸面，拒绝采用。');
  return {m:[[mx[0],mx[1]],[my[0],my[1]]],t:[mx[2],my[2]],det};
}
export function applyAffine(cal,photo){
  const [u,v]=photo;
  return [
    cal.m[0][0]*u+cal.m[0][1]*v+cal.t[0],
    cal.m[1][0]*u+cal.m[1][1]*v+cal.t[1],
  ];
}
// 反算到纸面后的横纵误差（毫米）。
export function residual(cal,photo,paper){
  const p=applyAffine(cal,photo);
  return {dx:p[0]-paper[0],dy:p[1]-paper[1],
    ex:Math.abs(p[0]-paper[0]),ey:Math.abs(p[1]-paper[1])};
}
export function isInlier(cal,photo,paper,tol){
  const r=residual(cal,photo,paper);
  return r.ex<=tol.x&&r.ey<=tol.y;
}
export function nonCollinear(pairs){
  if(pairs.length<3)return false;
  for(let i=0;i<pairs.length-2;i++)for(let j=i+1;j<pairs.length-1;j++)for(let k=j+1;k<pairs.length;k++){
    const a=pairs[i][0],b=pairs[j][0],c=pairs[k][0];
    if(Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))>1e-9)return true;
  }
  return false;
}
