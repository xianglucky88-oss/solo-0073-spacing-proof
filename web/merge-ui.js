import {scalar} from '../typecase/scalar.js';
import {pairKey} from '../typecase/pairs.js';

// 解析补字面板输入。多源补充字库按文件选择顺序作为优先顺序。
export function readMergeRequest(form, mainFont, sourceFiles) {
  const value = name => form.elements.namedItem(name)?.value ?? '';

  const missing = [...value('missing').replace(/\s+/g, '')];
  const seen = new Set();
  const missingChars = [];
  for (const ch of missing) {
    scalar(ch);
    if (!seen.has(ch)) {
      seen.add(ch);
      missingChars.push(ch);
    }
  }
  if (!missingChars.length) throw Error('请先填写需要补入的缺字。');

  if (!sourceFiles.length) throw Error('请至少添加一个按优先顺序排列的补充字库。');
  const sources = sourceFiles.map((entry, index) => ({
    id: entry.id || `source-${index + 1}`,
    font: entry.rawFont,
  }));
  const sourceIds = new Set(sources.map(source => source.id));

  // 个别缺字的指定来源，每行「字 来源标识」，空白分隔。
  const sourcesFor = {};
  for (const line of value('sourcesFor').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length !== 2) throw Error(`指定字源行格式无效：${trimmed}（应为「字 来源标识」）`);
    const [ch, id] = parts;
    scalar(ch);
    if (!sourceIds.has(id)) throw Error(`指定字源 ${id} 不在已添加的补充字库中。`);
    sourcesFor[ch] = id;
  }

  // 必须同源的相邻字偶，每行两个字符（可含空白分隔）。
  const locks = [];
  for (const line of value('locks').split('\n')) {
    const chars = [...line.replace(/\s+/g, '')];
    if (!chars.length) continue;
    if (chars.length !== 2) throw Error(`同源字偶行必须恰好两个字符：${line}`);
    locks.push(chars);
  }

  // 用户按主库单位补写的跨来源字偶，每行「左 右 调整量」。
  const crossPairs = [];
  const crossKeys = new Set();
  for (const line of value('crossPairs').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length !== 3) throw Error(`跨来源字偶行格式无效：${trimmed}（应为「左 右 调整量」）`);
    const [left, right, adjustmentText] = parts;
    scalar(left);
    scalar(right);
    const adjustment = Number(adjustmentText);
    if (!Number.isFinite(adjustment)) throw Error(`跨来源字偶 ${left}${right} 的调整量不是数字。`);
    const key = pairKey(left, right);
    if (crossKeys.has(key)) throw Error(`跨来源字偶 ${left}${right} 重复。`);
    crossKeys.add(key);
    crossPairs.push({left, right, adjustment});
  }

  return {
    main: mainFont,
    sources,
    missing: missingChars,
    ...(Object.keys(sourcesFor).length ? {sourcesFor} : {}),
    ...(locks.length ? {locks} : {}),
    ...(crossPairs.length ? {crossPairs} : {}),
  };
}
