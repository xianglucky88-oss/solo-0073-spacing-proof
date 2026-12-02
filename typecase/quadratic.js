function midpoint(a,b){return [(a[0]+b[0])/2,(a[1]+b[1])/2];}
export function flattenQuadratic(a,b,c,tolerance,points,depth=0){
  const deviation=Math.hypot(2*b[0]-a[0]-c[0],2*b[1]-a[1]-c[1])/4;
  if(deviation<=tolerance||depth===8){points.push(c);return;}
  const ab=midpoint(a,b),bc=midpoint(b,c),middle=midpoint(ab,bc);
  flattenQuadratic(a,ab,middle,tolerance,points,depth+1);
  flattenQuadratic(middle,bc,c,tolerance,points,depth+1);
}
