import {flatten} from './polygons.js';
import {bounds,boxesMeet} from './bounds.js';
import {contact} from './contact.js';
// 曲线离散容差与 collisions/proof-svg 保持一致，保证屏幕、SVG、判断同一份墨迹。
export const FLAT_TOLERANCE_FACTOR=.006;
// 缓存每个字形离散后的轮廓（字体本地坐标，y 向上，原点在基线上）。
export function makeInkCache(font){
  const cache=new Map();
  return glyph=>{
    if(!cache.has(glyph))cache.set(glyph,flatten(glyph,font.units*FLAT_TOLERANCE_FACTOR));
    return cache.get(glyph);
  };
}
// 一行中每个字形平移到行内坐标后的轮廓（paths 为该字所有路径的集合），以及整行墨迹边界。
export function rowInk(line,inkAt){
  const paths=line.glyphs.flatMap(item=>
    inkAt(item.glyph).map(path=>path.map(([x,y])=>[x+item.x,y])));
  return {paths,box:bounds(paths)};
}
// 对齐后版心坐标下的墨迹盒；空白行没有墨迹。y 仍是字体本地坐标（基线为 0）。
export function lineInkBox(ink,offset){
  const box=ink.box;
  if(!box)return null;
  return [box[0]+offset,box[1],box[2]+offset,box[3]];
}
export function inkFits(box,measure){
  return !box||(box[0]>=-1e-9&&box[2]<=measure+1e-9);
}
// 相邻两行在统一基线坐标（y 向上，基线为各自 baseline）下是否发生真实墨迹接触，
// 孔洞由 evenodd 的 inside 判定当作空白，沿用 contact 的现有轮廓含义。
export function rowsTouch(upper,lower){
  if(!upper||!lower)return false;
  const a=upper.paths.map(path=>path.map(([x,y])=>[x+upper.offset,y+upper.baseline]));
  const b=lower.paths.map(path=>path.map(([x,y])=>[x+lower.offset,y+lower.baseline]));
  if(!boxesMeet(bounds(a),bounds(b)))return false;
  // contact 接收路径集合（含孔洞），逐对检测边相交与轮廓包含。
  if(contact(a,b))return true;
  return false;
}