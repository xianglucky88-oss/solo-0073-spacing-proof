export function alignLine(line,width,align){
  if(!['left','center','right'].includes(align))throw Error('对齐方式无效。');
  const offset=(width-line.width)*({left:0,center:.5,right:1}[align]);
  return {...line,offset};
}
