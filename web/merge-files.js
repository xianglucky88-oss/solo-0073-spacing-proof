import {compileFont} from '../typecase/font.js';

// 读取并编译多个补充字库。调用方保证这些是用户刚选择的文件，彼此隔离解析。
export async function readSourceFonts(fileList) {
  const files = [...fileList];
  if (files.length < 1 || files.length > 8) throw Error('一次最多添加 8 个补充字库。');
  const entries = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    if (file.size > 260000) throw Error(`补充字库 ${file.name} 超过 260 KB。`);
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw Error(`补充字库 ${file.name} 不是有效的 JSON。`);
    }
    entries.push({id: makeId(file.name, index), label: file.name, rawFont: parsed, font: compileFont(parsed)});
  }
  return entries;
}

function makeId(fileName, index) {
  const base = fileName.replace(/\.json$/i, '').replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 24);
  return base || `source-${index + 1}`;
}
