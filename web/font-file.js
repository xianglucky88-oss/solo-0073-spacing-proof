import {compileFont} from '../typecase/font.js';
export async function readFont(file){
  if(!file||file.size>260000)throw Error('请选择 260 KB 以内的轮廓 JSON。');
  return {font:compileFont(JSON.parse(await file.text())),label:file.name};
}
