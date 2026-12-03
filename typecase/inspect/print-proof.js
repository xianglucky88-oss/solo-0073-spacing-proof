import {flatten} from '../polygons.js';
import {regionDistance} from './region-distance.js';

// 排版单位 -> 毫米：1pt = 1/72 inch = 25.4/72 mm。
export const PT_TO_MM=25.4/72;
const mm=(v,scale)=>v*scale;
// 把排版结果中的某个字形实例转成毫米闭合轮廓，并标注外轮廓/孔边、行列与字符。
export function glyphRegion(layout,lineIndex,glyphIndex,scale=layout.scale*PT_TO_MM){
  const line=layout.lines[lineIndex];
  const item=line.glyphs[glyphIndex];
  const originX=line.offset+item.x;
  // 字体 y 向上，纸面 y 向下，基线处翻转。
  const rings=flatten(item.glyph,layout.font.units*.004).map(ring=>
    ring.map(([x,y])=>[mm(originX+x,scale),mm(line.baseline-y,scale)]));
  return {
    contours:rings,
    label:{kind:'glyph',ch:item.source??item.glyph.ch,row:lineIndex,index:glyphIndex,
      outer:0,holeFrom:1},
  };
}
// 校样员选定的测量边界：字符墨迹（可选某条轮廓/孔边）或指定孔边。
// selector: {row,index,contour?}；contour 省略表示整个字形的全部轮廓。
// 整个字形的边界 ID 为 r{row}g{index}；单条轮廓（含孔边）为 r{row}g{index}c{contour}。
export function selectedBoundary(layout,selector){
  const region=glyphRegion(layout,selector.row,selector.index);
  const glyphId=`r${selector.row}g${selector.index}`;
  const boundaryId=selector.contour===undefined?glyphId:`${glyphId}c${selector.contour}`;
  const label={...region.label,boundaryId,glyphId,contour:selector.contour};
  if(selector.contour===undefined)return {contours:region.contours,label};
  if(!region.contours[selector.contour])throw Error('指定的孔边轮廓不存在。');
  return {contours:[region.contours[selector.contour]],label};
}
// 批准纸样上两块选定墨迹的最小净空（毫米）与预定最近位置。
export function approvedClearance(layout,selectorA,selectorB){
  const a=selectedBoundary(layout,selectorA);
  const b=selectedBoundary(layout,selectorB);
  const result=regionDistance(a,b);
  return {
    ...result,
    boundaryA:a.label.boundaryId,boundaryB:b.label.boundaryId,
    glyphA:a.label.glyphId,glyphB:b.label.glyphId,
    // 预定最近位置：批准轮廓上的最近点对，复查测点必须落在其误差邻域内才算测在窄缝处。
    intended:{pointA:result.pointA,pointB:result.pointB},
  };
}
export function allEdges(layout){
  // 供照片测点归属判定的全部带编号边：逐轮廓逐边给出中点与端点。
  const edges=[];
  layout.lines.forEach((line,row)=>line.glyphs.forEach((item,index)=>{
    const region=glyphRegion(layout,row,index);
    const glyphId=`r${row}g${index}`;
    region.contours.forEach((ring,contour)=>{
      for(let i=0;i<ring.length;i++){
        const p=ring[i],q=ring[(i+1)%ring.length];
        edges.push({
          edgeId:`${glyphId}c${contour}e${i}`,
          boundaryId:`${glyphId}c${contour}`,glyphId,
          ch:item.source??item.glyph.ch,row,index,contour,
          p,q,mid:[(p[0]+q[0])/2,(p[1]+q[1])/2],
          isHole:contour>=1,
        });
      }
    });
  }));
  return edges;
}
