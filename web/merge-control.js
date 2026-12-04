import {buildMergeModel} from '../typecase/merge-model.js';
import {solveMerge} from '../typecase/merge-solve.js';
import {mergeFonts} from '../typecase/merge-build.js';

// 执行一次补字合成，返回可直接用于排版的编译字库与完整报告。
export function runMerge(request, options = {}) {
  const model = buildMergeModel(request);
  const solution = solveMerge(model, options);
  if (!solution.found) {
    // 硬约束无解（多为锁与指定互斥）：回退为不强制锁的合成，保证当前校样仍可用，冲突仍在报告中列出。
    const fallbackSolution = solveMerge(model, {respectLocks: false});
    if (!fallbackSolution.found) throw Error('在当前约束下没有可行的补字方案，请放宽容量或字偶要求。');
    const result = mergeFonts(model, fallbackSolution);
    return finalize(result, fallbackSolution);
  }
  const result = mergeFonts(model, solution);
  return finalize(result, solution);
}

function finalize(result, solution) {
  return {
    rawFont: result.font,
    font: result.compiled,
    coverage: result.coverage,
    conflicts: result.conflicts,
    notes: result.notes,
    uncovered: result.uncovered,
    assignment: result.assignment,
    exhausted: solution.exhausted,
    nodes: solution.nodes,
  };
}

export function renderMergeReport(merge, list) {
  const items = [];
  for (const conflict of merge.conflicts)
    items.push(`⚠ ${conflict.message}`);
  for (const note of merge.notes)
    items.push(`· ${note.message}`);
  for (const entry of merge.coverage)
    if (entry.count) items.push(`字源 ${entry.id} 覆盖 ${entry.count} 字：${entry.chars.join(' ')}`);
  if (merge.uncovered.length)
    items.push(`仍保留缺字占位：${merge.uncovered.join(' ')}`);
  if (!items.length) items.push('补字合成完成，没有冲突或未生效项。');
  list.replaceChildren(...items.map(text => Object.assign(document.createElement('li'), {textContent: text})));
}
