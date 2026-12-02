export function contours(raw,limit){
  if(!Array.isArray(raw)||raw.length>8)throw Error('每个字形最多八条轮廓。');
  let total=0;
  return raw.map(path=>{
    if(!Array.isArray(path)||path.length<3||path.length>40||path[0]?.[0]!=='M')throw Error('闭合轮廓必须从 M 起笔，含至少两个绘图段。');
    total+=path.length;
    if(total>100)throw Error('字形绘图段过多。');
    return path.map((cmd,i)=>{
      const n=i===0&&cmd?.[0]==='M'||i>0&&cmd?.[0]==='L'?2:i>0&&cmd?.[0]==='Q'?4:0;
      if(!Array.isArray(cmd)||!n||cmd.length!==n+1||cmd.slice(1).some(v=>!Number.isFinite(v)||Math.abs(v)>limit))
        throw Error('轮廓仅接受有效坐标的 M、L、Q 段。');
      return [...cmd];
    });
  });
}
