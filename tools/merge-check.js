import assert from 'node:assert/strict';
import {solveMerge, kerningLookup, solutionToJSON} from '../typecase/merge.js';
import {pairKey} from '../typecase/pairs.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {
  mergeCase, mergeFontDocument, mergeConflictCase,
  mergeTinyConflictCase, mergeWidthChoiceCase,
} from '../typecase/merge-case.js';

const NUL = '\u0000';
const ck = (left, right) => `${left}${NUL}${right}`;

/* 复查脚本：内建样例覆盖
 *  1) 同形（O/0）但必须保留的普通例外，且能看到它遮住同形共享类对；
 *  2) 显式零偏移的锁定字偶 KX；
 *  3) 一行两处改动（AV +5、TO −5）互相抵消，后续字形被前文推移后复位；
 *  4) 不可兼顾时保留原校样并给出冲突字偶与印宽；
 *  5) 发布表接入同一排版管线（预览/碰墨/导出共用实际间距）。
 */
export function checkMerge() {
  const result = solveMerge(mergeCase);
  assert.equal(result.ok, true, '主案例必须可合并');
  assert.deepEqual(result.objective, {exceptions: 1, change: 41}, '最优目标应为 1 个普通例外、总改变量 41');

  // 唯一普通例外：同形字 0 与 V 的字偶，单独保留原偏移 -120。
  assert.deepEqual(result.exceptions, [pairKey('0', 'V')], '唯一普通例外只能是 0V');
  assert.ok(result.locked.some(p => p.key === pairKey('K', 'X') && p.value === 0), 'KX 显式零必须锁定');
  assert.equal(result.assignments.get('0').right, 'R-Round', '并列时按输入次序选择首个可加入类别 R-Round');

  const lookup = kerningLookup(result);
  assert.equal(lookup('0', 'V'), -120, '例外字偶本身取原偏移');
  assert.equal(lookup('O', 'V'), -115, '同形 OV 走共享类对偏移');
  assert.equal(lookup('K', 'X'), 0, '锁定零偏移生效');
  assert.equal(lookup('A', 'V'), -100);
  assert.equal(lookup('T', 'O'), -60);

  const [lineAVTO, lineOV0V, lineKX, lineKXA] = result.proof;

  // —— 样本三：AVTO 两处改动互相抵消 ——
  assert.equal(lineAVTO.text, 'AVTO');
  assert.equal(lineAVTO.widthOld, 2184, '原表行宽 2184');
  assert.equal(lineAVTO.widthNew, 2184, '抵消后发布行宽仍为 2184');
  assert.equal(lineAVTO.maxWidth, 2184);
  assert.ok(lineAVTO.widthOk);
  const edgeAV = lineAVTO.edges.find(e => e.left === 'A' && e.right === 'V');
  const edgeTO = lineAVTO.edges.find(e => e.left === 'T' && e.right === 'O');
  assert.deepEqual([edgeAV.oldValue, edgeAV.newValue, edgeAV.change], [-105, -100, 5]);
  assert.deepEqual([edgeTO.oldValue, edgeTO.newValue, edgeTO.change], [-55, -60, -5]);
  const tokV = lineAVTO.tokens[1], tokT = lineAVTO.tokens[2], tokO = lineAVTO.tokens[3];
  assert.equal(tokV.deltaX, 5, 'V 被 AV 的 +5 推移');
  assert.equal(tokT.deltaX, 5, 'T 自身边无改动，仅被前文推移');
  assert.equal(tokO.deltaX, 0, 'O 处 TO 的 -5 把前文推移抵消复位');

  // —— 样本一：OV0V 中类对生效与例外遮住同形类对 ——
  assert.equal(lineOV0V.text, 'OV0V');
  const edgeOV = lineOV0V.edges.find(e => e.left === 'O' && e.right === 'V');
  const edge0V = lineOV0V.edges.find(e => e.left === '0' && e.right === 'V');
  assert.equal(edgeOV.provenance, 'class');
  assert.equal(edgeOV.newValue, -115);
  assert.equal(edgeOV.classKey, ck('R-Round', 'L-V'));
  assert.equal(edge0V.provenance, 'exception', '0V 由普通例外单独生效');
  assert.equal(edge0V.newValue, -120);
  assert.ok(edge0V.maskedClass, '例外应报告被它遮住的类对规则');
  assert.equal(edge0V.maskedClass.classKey, ck('R-Round', 'L-V'));
  assert.equal(edge0V.maskedClass.value, -115, '遮住的类对偏移是 -115，例外仍取 -120');
  // 位置谱系：第二个 V 自身边（0V）无改变，其 +5 位移完全来自更早的 OV。
  const secondV = lineOV0V.tokens[3];
  assert.equal(secondV.deltaX, 5);
  assert.equal(secondV.adjustNew - secondV.adjustOld, 0, '0V 自身相对原表无改变');

  // —— 样本二：KX 显式零锁定 ——
  assert.equal(lineKX.text, 'KX');
  const edgeKX = lineKX.edges[0];
  assert.equal(edgeKX.provenance, 'locked');
  assert.equal(edgeKX.oldValue, 0);
  assert.equal(edgeKX.newValue, 0);
  assert.equal(lineKX.widthNew, 1200);
  assert.equal(lineKXA.edges.filter(e => e.provenance === 'locked').length, 1);
  const edgeXA = lineKXA.edges.find(e => e.left === 'X' && e.right === 'A');
  assert.equal(edgeXA.provenance, 'class');
  assert.equal(edgeXA.change, 0, 'XA 类对偏移与原表一致（零改变类）');

  // 所有区间与印宽在方案上复核通过。
  assert.ok(result.intervalResults.every(r => r.ok), '全部字偶区间满足');
  assert.ok(result.proof.every(l => l.widthOk), '全部行印宽不超限');

  // JSON 摘要可序列化（CLI/界面使用）。
  const json = JSON.parse(JSON.stringify(solutionToJSON(result)));
  assert.equal(json.objective.exceptions, 1);
  assert.ok(json.exceptions.includes(pairKey('0', 'V')));

  // —— 发布表接入真实排版管线：与 trace 同一套实际间距 ——
  const font = compileFont(mergeFontDocument);
  assert.equal(font.pairs.get(pairKey('K', 'X')), 0, '原字库仍保留显式零旧表项');
  const settings = {text: mergeCase.proof.text, kerning: true, spacing: 1.15, size: 92, align: 'left'};
  const mergedLayout = layout(font, {...settings, kerningLookup: lookup});
  const oldLayout = layout(font, settings); // 不传 lookup => 逐字旧表照原值
  assert.equal(mergedLayout.lines[0].width, 2184);
  assert.equal(oldLayout.lines[1].width, 2148, '旧表 OV0V 行宽 2148');
  assert.equal(mergedLayout.lines[1].width, 2153, '发布表 OV0V 行宽 2153');
  // 管线中 0V 边的调整量就是例外值，位置与 trace 一致。
  const mergedOV0V = mergedLayout.lines[1].glyphs;
  assert.equal(mergedOV0V[3].adjust, -120, '排版管线里 0V 取例外实际间距');
  assert.equal(mergedOV0V[1].adjust, -115, '排版管线里 OV 取类对实际间距');
  assert.equal(mergedOV0V[3].x, lineOV0V.tokens[3].xNew, '排版位置与谱系复算一致');
  // 碰墨检测与 SVG 导出消费同一份 layout 结果（同一实际间距）。
  assert.ok(Array.isArray(mergedLayout.contacts));
  const svg = proofSvg(mergedLayout, true);
  assert.ok(svg.includes('<svg') && svg.includes('stroke-dasharray'));
  const svgNoGuides = proofSvg(mergedLayout, false);
  assert.ok(!svgNoGuides.includes('stroke-dasharray'));

  // —— 宽度约束驱动候选偏移选择 ——
  const widthChoice = solveMerge(mergeWidthChoiceCase);
  assert.equal(widthChoice.ok, true);
  assert.deepEqual(widthChoice.objective, {exceptions: 0, change: 20});
  assert.equal(widthChoice.classOffsetList[0].offset, -40, '960 印宽上限迫使选择 -40 候选');
  assert.equal(widthChoice.proof[0].widthNew, 960);

  // —— 不可兼顾：锁定区间冲突 + 印宽超限 ——
  const conflict = solveMerge(mergeConflictCase);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'locked-interval');
  const intervalConflict = conflict.conflicts.find(c => c.type === 'interval' && c.key === pairKey('K', 'X'));
  assert.ok(intervalConflict, '冲突必须点名冲突字偶 KX');
  assert.equal(intervalConflict.value, 0);
  const widthConflict = conflict.conflicts.find(c => c.type === 'width' && c.row === 0);
  assert.ok(widthConflict, '冲突必须显示超限行与印宽');
  assert.equal(widthConflict.width, 2184);
  assert.equal(widthConflict.maxWidth, 2000);
  assert.equal(widthConflict.excess, 184);
  // 保留原校样：旧字库仍可按原逐字值校印冲突样例文本（KX 的显式零在 X 字的边调整上）。
  const oldProofOnConflict = layout(font, {...settings, text: mergeConflictCase.proof.text});
  assert.equal(oldProofOnConflict.lines[0].width, 2184);
  assert.equal(oldProofOnConflict.lines[1].width, 1200);
  assert.equal(oldProofOnConflict.lines[1].glyphs[1].source, 'X');
  assert.equal(oldProofOnConflict.lines[1].glyphs[1].adjust, 0, '旧表 KX 显式零照常校印');

  // —— 搜索穷尽仍无解的最小案例 ——
  const tiny = solveMerge(mergeTinyConflictCase);
  assert.equal(tiny.ok, false);
  assert.equal(tiny.reason, 'no-feasible-plan');
  assert.ok(tiny.conflicts.some(c => c.type === 'interval' && c.key === pairKey('A', 'B')));
  assert.ok(tiny.conflicts.some(c => c.type === 'width' && c.maxWidth === 150));

  // 确定性：同样输入两次求解目标与决策一致。
  const again = solveMerge(mergeCase);
  assert.deepEqual(again.objective, result.objective);
  assert.deepEqual(again.exceptions, result.exceptions);
  assert.equal(kerningLookup(again)('0', 'V'), -120);

  console.log('merge 复查通过：同形例外遮住类对、显式零锁定、抵消行谱系、冲突回退与同一间距管线全部符合预期。');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  checkMerge();
}
