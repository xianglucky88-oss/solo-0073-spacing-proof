import {compileFont} from '../typecase/font.js';
export async function readFont(file){
  if(!file||file.size>260000)throw Error('请选择 260 KB 以内的轮廓 JSON。');
  const raw=JSON.parse(await file.text());
  return {font:compileFont(raw),raw,label:file.name};
}
