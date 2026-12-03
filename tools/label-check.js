import assert from 'node:assert/strict';
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildLabelEntries} from '../labels/run.js';
import {enumerateColumnPlans} from '../labels/solver.js';
import {insideRect, blocksContact} from '../labels/geometry.js';
import {renderReportHtml} from '../labels/report.js';
import {cleanResult} from '../labels/serialize.js';

const here = dirname(fileURLToPath(import.meta.url));
const outRoot = join(here, '..', 'out', 'labels');
await mkdir(outRoot, {recursive: true});

function verifyFeasible(entry) {
  const {job, model, result} = entry;
  assert.equal(result.ok, true, `${job.id} 应存在可行竖排：${result.diagnostics?.map(d => d.message).join('; ')}`);
  const selected = result.solution.selectedGroups;

  const owner = new Map();
  for (const group of selected) {
    for (const tokenId of group.memberIds) {
      assert(!owner.has(tokenId), `${job.id}: 字符 ${tokenId} 被两个组占用`);
      owner.set(tokenId, group.id);
    }
  }

  const expectedScore = selected.reduce((sum, group) => sum + (group.required ? 0 : group.priority), 0);
  assert.equal(result.solution.score, expectedScore, `${job.id}: 优先值总和计算错误`);

  for (const block of result.solution.blocks) {
    const column = model.columns.find(column => column.id === block.columnId);
    assert(column, `${job.id}: 块缺少列`);
    assert(insideRect(block.polygons, column.rect), `${job.id}: ${block.id} 越过原列界 ${JSON.stringify(column.rect)}`);
    assert(insideRect(block.polygons, model.plate), `${job.id}: ${block.id} 越出整版`);
  }

  const blocks = result.solution.blocks;
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      if (blocks[i].columnId !== blocks[j].columnId) {
        assert(!blocksContact(blocks[i], blocks[j]), `${job.id}: ${blocks[i].id} 与 ${blocks[j].id} 跨列相碰`);
      }
    }
  }
}

const entries = buildLabelEntries();
const byId = Object.fromEntries(entries.map(entry => [entry.job.id, entry]));
const summaries = [];

for (const entry of entries) {
  const {job, result} = entry;
  const jobDir = join(outRoot, job.id);
  await mkdir(jobDir, {recursive: true});

  if (result.ok) verifyFeasible(entry);

  await writeFile(join(jobDir, 'result.json'), JSON.stringify(cleanResult(result), null, 2), 'utf8');
  await writeFile(join(jobDir, 'horizontal.svg'), entry.horizontalSvg, 'utf8');
  if (result.ok) {
    await writeFile(join(jobDir, 'proof.svg'), entry.proofSvg, 'utf8');
    await writeFile(join(jobDir, 'plate.svg'), entry.plateSvg, 'utf8');
  } else {
    await writeFile(join(jobDir, 'diagnostic.svg'), entry.diagnosticSvg, 'utf8');
  }

  summaries.push({
    id: job.id,
    title: job.title,
    feasible: result.ok,
    code: result.code,
    score: result.ok ? result.solution.score : null,
    selected: result.ok ? result.solution.selectedGroupIds : [],
    diagnostics: result.ok ? [] : result.diagnostics.map(d => d.message),
    audit: result.ok ? result.audit.map(a => ({groupId: a.groupId, status: a.status, reason: a.reason})) : [],
    files: [
      `out/labels/${job.id}/result.json`,
      `out/labels/${job.id}/horizontal.svg`,
      result.ok ? `out/labels/${job.id}/proof.svg` : `out/labels/${job.id}/diagnostic.svg`,
      ...(result.ok ? [`out/labels/${job.id}/plate.svg`] : []),
    ],
  });
}

async function readArtifact(id, filename) {
  return readFile(join(outRoot, id, filename), 'utf8');
}

// ---- 三个指定核查 + 并列/无解诊断的确定性断言 ----
{
  const {result} = byId['01-competing-triple'];
  assert.deepEqual(result.solution.selectedGroupIds, ['G_12']);
  assert.equal(result.solution.score, 12);
  const lost = result.audit.find(a => a.groupId === 'G_23');
  assert.equal(lost.status, 'not-selected-conflict');
  assert.match(lost.reason, /G_12/);
  const svg = await readArtifact('01-competing-triple', 'proof.svg');
  assert.match(svg, /data-token-ids="C_PRODUCT#0 C_PRODUCT#1"/);
  assert.match(svg, /G_12/);
  assert.match(svg, /G_23 未选/);
  console.log('核查一通过：123 中 G_12(优先12) 战胜争用组 G_23(优先9)，SVG/JSON 保留原文位置。');
}

{
  const entry = byId['02-tail-must-group'];
  const {model, result} = entry;
  assert.deepEqual(result.solution.selectedGroupIds, ['G_YEAR_24']);
  const singletonPlans = enumerateColumnPlans(model, model.columns[0], [], {forceRequired: false});
  const allSingleton = singletonPlans.find(plan => plan.selectedGroupIds.length === 0);
  assert(allSingleton, '应能枚举全部不组方案');
  const bottomIssue = allSingleton.issues.find(issue => issue.code === 'ink-outside-column' && issue.overflowMm.bottom > 0);
  assert(bottomIssue, '列尾不组时应有墨迹越出列高');
  const mandatoryPlan = result.solution.planByColumn.C_YEAR;
  assert.equal(mandatoryPlan.valid, true);
  console.log(`核查二通过：尾组 G_YEAR_24 必选；全单字方案下溢 ${bottomIssue.overflowMm.bottom.toFixed(2)}mm，成组后 ${result.solution.slotCounts.C_YEAR} 格装入列高。`);
}

{
  const {result} = byId['03-cross-boundary-punctuation'];
  assert.deepEqual(result.solution.selectedGroupIds, []);
  const high = result.audit.find(a => a.groupId === 'G_HIGH_20');
  const low = result.audit.find(a => a.groupId === 'G_LOW_02');
  assert.equal(high.status, 'physical-rejected');
  assert.equal(low.status, 'physical-rejected');
  assert(high.diagnostics.some(d => d.code === 'cross-column-ink-contact'), '高优先组必须记录跨列碰撞');
  assert(high.diagnostics.some(d => d.code === 'ink-outside-column'), '高优先组必须记录越过原列界');
  const svg = await readArtifact('03-cross-boundary-punctuation', 'proof.svg');
  assert.match(svg, /rejected-ghost/);
  assert.match(svg, /顺时针 90°/);
  assert.match(svg, /G_HIGH_20/);
  console.log('核查三通过：G_HIGH_20 虽优先值100且省格，仍因越界并碰撞左列 “/” 被拒绝；可行竖排选无组，幽灵位置入 SVG。');
}

{
  const {result} = byId['04-tie-source-order'];
  assert.deepEqual(result.solution.selectedGroupIds, ['G_EARLY_12']);
  const late = result.audit.find(a => a.groupId === 'G_LATE_23');
  assert.equal(late.status, 'not-selected-tie');
  assert.match(late.reason, /原文组起点/);
  console.log('并列规则通过：同优先值 8 时按原文组起点选择 G_EARLY_12，未获选组记录为起点并列。');
}

{
  const {result} = byId['05-unsat-mandatory-group-conflict'];
  assert.equal(result.ok, false);
  assert.equal(result.code, 'mandatory-group-conflict');
  assert.match(result.diagnostics[0].message, /G_REQ_12/);
  assert.match(result.diagnostics[0].message, /G_REQ_23/);
  assert.match(result.diagnostics[0].message, /第 2 位「2」/);
  const horizontal = await readArtifact('05-unsat-mandatory-group-conflict', 'horizontal.svg');
  assert.match(horizontal, /G_REQ_12/);
  assert.match(horizontal, /G_REQ_23/);
  console.log('无解诊断 A 通过：指出两个必选组共用原文第 2 位；原横排 SVG 仍生成。');
}

{
  const {result} = byId['06-unsat-physical-cross-tail'];
  assert.equal(result.ok, false);
  assert.equal(result.code, 'no-feasible-layout');
  assert(result.diagnostics.some(d => d.code === 'ink-outside-column' && d.message.includes('G_TAIL_20')));
  assert(result.diagnostics.some(d => d.code === 'cross-column-ink-contact' && d.message.includes('「/」')));
  const diagnostic = await readArtifact('06-unsat-physical-cross-tail', 'diagnostic.svg');
  assert.match(diagnostic, /无解诊断/);
  const horizontal = await readArtifact('06-unsat-physical-cross-tail', 'horizontal.svg');
  assert.match(horizontal, /G_TAIL_20/);
  console.log('无解诊断 B 通过：列尾必选组的高度收益不能消除越界与邻列标点碰撞；诊断 SVG/原横排均输出。');
}

await writeFile(join(outRoot, 'report.html'), renderReportHtml(entries), 'utf8');
await writeFile(join(outRoot, 'results.json'), JSON.stringify(summaries, null, 2), 'utf8');
await writeFile(join(outRoot, 'README.md'), `# 馆藏标签分组校样输出

运行 \`node tools/label-check.js\` 后生成。

- \`report.html\`：全部核查标签的校样、SVG、原文位置/转向/未获选组台账。
- 各任务目录：\`proof.svg\` 或 \`diagnostic.svg\`、\`plate.svg\`、\`horizontal.svg\`、\`result.json\`。
- \`results.json\`：裁决摘要。

裁决规则：必选组必须保留；候选组互斥（每字符最多一组）；按全局优先值总和最大化；同分按所有候选组原文起点的字典序选择更早起点集合。所有可行解都经过整版边界、原列界和跨列实际轮廓接触检查。
`, 'utf8');

console.log('\n全部标签核查与不变量检查通过。');
console.log(`报告：${join(outRoot, 'report.html')}`);
console.log(`机器结果：${join(outRoot, 'results.json')}`);
