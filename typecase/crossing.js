const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const within=(a,b,p)=>Math.min(a[0],b[0])<=p[0]&&p[0]<=Math.max(a[0],b[0])&&Math.min(a[1],b[1])<=p[1]&&p[1]<=Math.max(a[1],b[1]);
export function intersects(a,b,c,d){
  const p=orient(a,b,c),q=orient(a,b,d),r=orient(c,d,a),s=orient(c,d,b);
  if(p*q<0&&r*s<0)return true;
  return (p===0&&within(a,b,c))||(q===0&&within(a,b,d))||(r===0&&within(c,d,a))||(s===0&&within(c,d,b));
}
