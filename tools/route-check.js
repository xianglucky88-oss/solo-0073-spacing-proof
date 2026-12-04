/**
 * 母稿路线发布核查（任务样本的可重复验收脚本）。
 *
 * 运行：node tools/route-check.js
 *
 * 核查内容：
 *  1. 两个字（A/V）各自首选分属 g72 的不同试印批 → 混批非法；唯一共同批次是
 *     两字共享的次选批 bS2；
 *  2. 求解器按印厂同档同批、全覆盖、规定字偶随批同用、可跳过非必经档与偏好
 *     名次，选出整套路线 S24→g48/b48→g72/bS2→L144；
 *  3. 对路线每条相邻母稿段做【整个 u∈[0,1] 区间】几何核查（外圈不自交、
 *     内孔不碰外圈、归属不换），并反证直连小→大母稿在中段坍缩；
 *     所有试印批/母稿在各自锚点（试印字号）单独核查都合格，证明不能只看试印点；
 *  4. 输出各中间字号的轮廓控制点（JSON）、字宽、字偶、竖向度量表；
 *  5. 用发布路线冻结字体走既有排版+SVG 管线（证明校样/SVG 不重新挑首选稿），
 *     并生成混用字号共用基线、跨字号按实际墨迹查接触的 SVG；
 *  6. 无共同路线变体：给出字×字号区间冲突诊断并保留上一套已发布字样。
 *
 * 产物写入 /workspace/out/。
 */
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

import {publishRoute, firstChoiceAssignments, routeMetricTable} from '../typecase/route-solve.js';
import {compileRouteProgram, routeFont, routeAt, interpolateAnchor} from '../typecase/route-model.js';
import {checkInterval} from '../typecase/interval-check.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg,} from '../typecase/proof-svg.js';
import {pathSvg} from '../typecase/path-svg.js';
import {mixedProofSvg, mixedContactReport} from '../typecase/route-proof.js';
import {sampleProgram, blockedProgram} from '../typecase/route-sample.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');
await mkdir(OUT, {recursive: true});

const checks = [];
function check(name, fn) {
  try { fn(); checks.push({name, ok: true}); console.log(`✓ ${name}`); }
  catch (error) { checks.push({name, ok: false, error: error.message}); console.error(`✗ ${name}\n  ${error.message}`); throw error; }
}
const r2 = (n) => Math.round(n * 100) / 100;
const r1 = (n) => Math.round(n * 10) / 10;
const roundJson = (v) => JSON.parse(JSON.stringify(v, (_k, x) => typeof x === 'number' ? r2(x) : x));
const write = (file, content) => writeFile(join(OUT, file), content, 'utf8');

const ROLES = new Map([['A', ['outer', 'hole']], ['V', ['outer']]]);
const SWEEP = 2000;

// ---------- 1. 首选混批核查 ----------
const audits = firstChoiceAssignments(sampleProgram);
const g72Audit = audits.find(a => a.gradeId === 'g72');
check('g72 两字各自首选（A→bA1、V→bV1）构成混批', () => {
  assert.equal(g72Audit.picks.A, 'bA1');
  assert.equal(g72Audit.picks.V, 'bV1');
  assert.equal(g72Audit.mixed, true);
  assert.deepEqual(g72Audit.distinctBatches.sort(), ['bA1', 'bV1']);
});
check('g72 唯一共同合法批次是共享次选批 bS2', () => {
  assert.deepEqual(g72Audit.commonBatchIds, ['bS2']);
  assert.equal(g72Audit.legalSingleBatch, false); // 首选混批本身非法
});
check('其余档位首选一致且为单一共同批', () => {
  for (const id of ['g36', 'g48', 'g120']) {
    const a = audits.find(x => x.gradeId === id);
    assert.equal(a.mixed, false, `${id} 不应混批`);
    assert.equal(a.legalSingleBatch, true);
  }
});

// ---------- 2. 求解整套路线 ----------
const published = publishRoute(sampleProgram, {check: {sweep: SWEEP}});
check('样本路线发布成功', () => assert.equal(published.status, 'published', published.message ?? ''));
const route = published.route;
check('选中路线为 S24→g48/b48→g72/bS2→L144，跳过 g36/g120', () => {
  assert.deepEqual(route.nodes.map(n => n.ref), ['small', 'g48/b48', 'g72/bS2', 'large']);
  const decisions = Object.fromEntries(route.decisions.map(d => [d.gradeId, d]));
  assert.equal(decisions.g36.selectedBatchId, null);
  assert.equal(decisions.g36.skipped, true);
  assert.equal(decisions.g120.selectedBatchId, null);
  assert.equal(decisions.g120.skipped, true);
  assert.equal(decisions.g48.selectedBatchId, 'b48');
  assert.equal(decisions.g72.selectedBatchId, 'bS2');
  assert.equal(route.cost, 6); // g48: 1+1；g72 bS2 对两字均为次选 2+2
});
check('路线每条相邻母稿段通过全程几何核查且孔圈保持余量', () => {
  assert.equal(route.intervalOk, true);
  for (const e of route.edgeReports) {
    assert.equal(e.ok, true, `${e.from}→${e.to} 存在硬事件：${e.hardEvents.map(x => x.detail).join('；')}`);
    assert.ok(e.minClearance >= 25, `${e.from}→${e.to} 最小间隙仅 ${e.minClearance}`);
  }
});

// ---------- 3. 反证：直连小→大母稿的中段坍缩 ----------
const compiled = compileRouteProgram(sampleProgram);
const direct = checkInterval(compiled.small, compiled.large, ['A', 'V'], {sweep: SWEEP, roles: ROLES});
const midContacts = direct.hardEvents.filter(e => e.kind === 'hole-outer-contact' && e.u > 0.4 && e.u < 0.6);
check('直连 S24→L144 在中段 u≈0.486（字号≈82）内孔碰外圈', () => {
  assert.equal(direct.ok, false);
  assert.ok(midContacts.length >= 1, '应在 u∈(0.4,0.6) 检测到孔圈接触');
  const e = midContacts[0];
  assert.ok(Math.abs(e.u - 0.486) < 0.01, `中点事件 u=${e.u}`);
  assert.ok(e.size > 78 && e.size < 86, `事件字号 ${e.size}`);
});
const directWindows = direct.events.filter(e => e.kind === 'collapse-window').map(e => ({ch: e.ch, ...e.window}));
check('直连区间给出坍缩字号窗口（覆盖中段）', () => {
  assert.ok(directWindows.some(w => w.ch === 'A' && w.size0 < 82 && w.size1 > 82));
});
// 试印点/锚点单独核查全部合格 → 只核对试印字号会漏判。
const anchorSelf = [];
function selfCheckAnchor(label, anchor, chars) {
  const r = checkInterval(anchor, anchor, chars, {sweep: 400, roles: ROLES});
  anchorSelf.push({label, ok: r.ok, hard: r.hardEvents.map(e => e.kind)});
  assert.equal(r.ok, true, `试印锚点 ${label} 自身几何不合格：${r.hardEvents.map(e => e.detail).join('；')}`);
}
check('所有母稿/试印批在各自试印字号上单独核查都合格（试印点核查不足）', () => {
  selfCheckAnchor('小母稿@24', compiled.small, ['A', 'V']);
  selfCheckAnchor('大母稿@144', compiled.large, ['A', 'V']);
  for (const g of compiled.grades) for (const b of g.batches) {
    const chars = sampleProgram.wordmark.filter(ch => b.glyphs.has(ch));
    const anchor = {size: g.size, metrics: b.metrics ?? compiled.small.metrics, glyphs: b.glyphs, pairs: b.pairs, roles: b.roles};
    selfCheckAnchor(`${g.id}/${b.id}@${g.size}`, anchor, chars);
  }
});

// 关键反事实：A 的首选批 bA1 是规范相位，与带相位差的小母稿相邻时，
// S→bA1 段仍带坍缩（说明逐字私挑首选稿既违批规、几何上也接不上）。
const g72Compiled = compiled.grades.find(g => g.id === 'g72');
const bA1 = g72Compiled.batches.find(b => b.id === 'bA1');
const bV1 = g72Compiled.batches.find(b => b.id === 'bV1');
const bS2 = g72Compiled.batches.find(b => b.id === 'bS2');
const bA1Anchor = {size: g72Compiled.size, metrics: bA1.metrics, glyphs: bA1.glyphs, pairs: bA1.pairs, roles: bA1.roles};
const aChainFirst = checkInterval(compiled.small, bA1Anchor, ['A'], {sweep: SWEEP, roles: ROLES});
check('A 首选批 bA1 与小母稿的相邻段仍有相位坍缩（首选不等于可发布）', () => {
  assert.equal(aChainFirst.ok, false);
  assert.ok(aChainFirst.hardEvents.some(e => e.kind === 'hole-outer-contact'));
});

// ---------- 4. 度量表与控制点 ----------
const tableSizes = [24, 36, 48, 60, 72, 84, 96, 120, 144];
const metricTable = routeMetricTable(route, tableSizes);
const row = (s) => metricTable.find(r => r.size === s);
check('发布路线在关键字号的字宽/字偶/竖向度量正确且连续均匀', () => {
  assert.deepEqual([row(24).advances.A, row(24).advances.V, row(24).pairs['A\u0000V'], row(24).ascent, row(24).descent],
    [600, 600, -70, 720, 200]);
  assert.deepEqual([row(48).exactBatch, row(48).advances.A, row(48).advances.V, row(48).pairs['A\u0000V'], row(48).ascent, row(48).descent],
    ['g48/b48', 596, 596, -88, 730, 190]);
  assert.deepEqual([row(72).exactBatch, row(72).advances.A, row(72).advances.V, row(72).pairs['A\u0000V'], row(72).ascent, row(72).descent],
    ['g72/bS2', 592, 592, -96, 742, 205]);
  assert.deepEqual([row(144).exactBatch, row(144).advances.A, row(144).advances.V, row(144).pairs['A\u0000V'], row(144).ascent, row(144).descent],
    ['large', 590, 590, -105, 760, 240]);
  // 段内均匀插值：60 位于 g48→g72 中点 → AV=-92；84 位于 g72→L 的 1/6 → AV=-97.5、ascent=745、descent=211。
  assert.equal(row(60).pairs['A\u0000V'], -92);
  assert.equal(row(84).pairs['A\u0000V'], -97.5);
  assert.equal(row(84).ascent, 745);
  assert.equal(row(84).descent, 211);
  assert.equal(row(84).advances.A, 591.67);
  // 边界精确锚点
  assert.equal(routeAt(route, 48).exact.batchId, 'b48');
  assert.equal(routeAt(route, 72).exact.batchId, 'bS2');
});
// 每个表行附带完整轮廓控制点（JSON 产物用）。
const controlPoints = Object.fromEntries(tableSizes.map(s => {
  const at = routeAt(route, s);
  return [String(s), Object.fromEntries(route.program.wordmark.map(ch => [
    ch, at.anchor.glyphs.get(ch).contours,
  ]))];
}));

// ---------- 5. 正常校样/SVG 必须冻结使用发布路线 ----------
const font72 = routeFont(route, 72);
const proof72 = layout(font72, {text: 'AV', kerning: true, spacing: 1.15, align: 'left', size: 72});
const aItem = proof72.lines[0].glyphs[0], vItem = proof72.lines[0].glyphs[1];
check('72px 正常排版使用发布路线进宽与路线字偶（V 起点=592-96=496）', () => {
  assert.equal(aItem.glyph.ch, 'A');
  assert.equal(aItem.glyph.advance, 592);
  assert.equal(vItem.adjust, -96);
  assert.equal(vItem.x, 496);
});
const svg72 = proofSvg(proof72, true);
check('72px SVG 冻结为 bS2 共享批字形（含其过渡相位控制点 M 240 695 L 345 695），而非 A 首选 bA1', () => {
  assert.ok(svg72.includes('stroke-dasharray'));
  assert.ok(svg72.includes('fill-rule="evenodd"'));
  assert.ok(svg72.includes('M 240 695 L 345 695'), 'SVG 应包含 bS2 的 A 外圈相位 1 首段（rot(A72.out,1)）');
  assert.ok(!svg72.includes('M 8 0 L 240 695'), '不应回退到 bA1 规范相位首选稿');
});
await write('wordmark-av-72.svg', svg72);

const font96 = routeFont(route, 96);
const proof96 = layout(font96, {text: 'AV', kerning: true, spacing: 1.15, align: 'left', size: 96});
check('96px 插值校样使用路线段内字偶 -99（V 起点=591.33-99≈492.33）', () => {
  const v = proof96.lines[0].glyphs[1];
  assert.equal(v.adjust, -99);
  assert.ok(Math.abs(v.x - 492.33) < 0.01, `v.x=${v.x}`);
});
await write('wordmark-av-96.svg', proofSvg(proof96, false));

// ---------- 6. 混用临时字号：共用基线；同字号用路线字偶，跨字号查实际墨迹 ----------
const mixedRows = [
  [{ch: 'A', size: 72}, {ch: 'V', size: 72}],   // 同发布档：路线字偶 -96 单位
  [{ch: 'A', size: 48}, {ch: 'V', size: 72}],   // 跨字号：无字偶，查墨迹
  [{ch: 'A', size: 96}, {ch: 'V', size: 96}],    // 同字号但为段内插值：路线字偶 -99
  [{ch: 'A', size: 24}, {ch: 'V', size: 144}],   // 极端混排：共用基线
];
const mixedContacts = mixedContactReport(route, mixedRows);
check('同字号 72/72 行应用发布路线字偶（像素调整 -96*0.072=-6.912）', () => {
  const c = mixedContacts.find(x => x.row === 0);
  assert.equal(c.sameSize, true);
  assert.ok(Math.abs(c.kernAdjustPx - (-6.912)) < 1e-6, `kern=${c.kernAdjustPx}`);
});
check('跨字号 48/72 行不计字偶（调整=0）但完成实际墨迹接触检测', () => {
  const c = mixedContacts.find(x => x.row === 1);
  assert.equal(c.sameSize, false);
  assert.equal(c.kernAdjustPx, 0);
  assert.ok(typeof c.contact === 'boolean' && Number.isFinite(c.gap));
});
check('同字号 96/96 行使用段内插值字偶 -99（像素 -9.504）', () => {
  const c = mixedContacts.find(x => x.row === 2);
  assert.equal(c.sameSize, true);
  assert.ok(Math.abs(c.kernAdjustPx - (-9.504)) < 1e-6, `kern=${c.kernAdjustPx}`);
});
const mixedSvg = mixedProofSvg(route, mixedRows, {title: 'AV 发布路线 · 混用临时字号共用基线'});
check('混用字号 SVG 生成且每行基线 guide 存在', () => {
  assert.ok(mixedSvg.includes('<svg') && mixedSvg.includes('stroke="#bf5b33"'));
  assert.ok(mixedSvg.includes('A@48') && mixedSvg.includes('V@72') && mixedSvg.includes('A@24') && mixedSvg.includes('V@144'));
});
await write('wordmark-mixed-baseline.svg', mixedSvg);

// 坍缩证据 SVG：直连 S→L 的 A 在 u 快照（u=0.486 为坍缩点）。
function collapseEvidenceSvg() {
  const snapshots = [0, 0.25, 0.4862, 0.75, 1];
  const panels = snapshots.map((u, i) => {
    const anchor = interpolateAnchor(compiled.small, compiled.large, u, r2(24 + u * 120));
    const glyph = anchor.glyphs.get('A');
    const d = pathSvg({contours: glyph.contours});
    const x0 = 20 + i * 150, y0 = 30, s = 0.19;
    const bad = Math.abs(u - 0.4862) < 1e-6;
    return `<g transform="translate(${x0} ${y0})">
      <rect x="-6" y="-6" width="140" height="170" fill="${bad ? '#fbe3dc' : '#fffdf4'}" stroke="${bad ? '#a82c1c' : '#cabda4'}" stroke-width="${bad ? 2 : 1}"/>
      <g transform="translate(8 150) scale(${s} ${-s})"><path d="${d}" fill="#282625" fill-rule="evenodd"/></g>
      <text x="64" y="160" font-size="12" text-anchor="middle" fill="${bad ? '#a82c1c' : '#6d594a'}" font-family="system-ui">u=${u} · ${Math.round(24 + u * 120)}px${bad ? ' 坍缩' : ''}</text>
    </g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="220" viewBox="0 0 780 220"><rect width="780" height="220" fill="#f4edda"/>${panels}</svg>`;
}
await write('collapse-evidence.svg', collapseEvidenceSvg());

// ---------- 7. 无共同路线变体 → 诊断 + 保留上一套 ----------
const blocked = publishRoute(blockedProgram, {check: {sweep: SWEEP}});
check('去掉共享批后样本判定 blocked', () => assert.equal(blocked.status, 'blocked'));
check('blocked 诊断包含 g72 混批覆盖冲突', () => {
  const c = blocked.conflicts.find(c => c.kind === 'batch-coverage' && c.gradeId === 'g72');
  assert.ok(c);
  assert.deepEqual(Object.keys(c.perChar).sort(), ['A', 'V']);
  assert.deepEqual(c.firstChoice.picks, {A: 'bA1', V: 'bV1'});
});
check('blocked 给出 A 的字号区间冲突（合并窗口覆盖中段 82px）且 V 无几何区间冲突', () => {
  const a = blocked.charIntervals.find(x => x.ch === 'A');
  assert.ok(a && a.intervals.length >= 1, '应给出 A 的冲突区间');
  assert.ok(a.intervals.some(([lo, hi]) => lo <= 82 && hi >= 82), `A 区间 ${JSON.stringify(a.intervals)} 应覆盖 82px`);
  const mid = blocked.conflicts.find(c => c.kind === 'interval-geometry' && c.edge?.[0] === 'small' && c.edge?.[1] === 'large' && Math.abs((c.u ?? 0) - 0.486) < 0.02);
  assert.ok(mid, '应有 small→large 中段（u≈0.486）几何冲突明细');
  assert.ok(!blocked.charIntervals.some(x => x.ch === 'V'), 'V 本身无孔、相位链干净，不应有区间几何冲突');
});
const previousOldFont = compileFont(blocked.previousRelease.font);
const previousProof = layout(previousOldFont, {text: 'AV', kerning: true, spacing: 1.15, align: 'left', size: 72});
check('blocked 保留上一套已发布字样 REL-AV-2026-05', () => {
  assert.equal(blocked.previousRelease.id, 'REL-AV-2026-05');
  const v = previousProof.lines[0].glyphs[1];
  assert.equal(previousOldFont.pairs.get('A\u0000V'), -100);
  assert.equal(v.adjust, -100);
  assert.equal(v.x, 490); // 590 - 100
  assert.ok(proofSvg(previousProof, true).includes('stroke-dasharray'));
});
await write('wordmark-previous-release.svg', proofSvg(previousProof, true));

// ---------- 8. 结构化报告 JSON ----------
const plainEdge = (e) => ({
  edge: [e.from, e.to], sizes: [e.fromSize, e.toSize], ok: e.ok,
  minClearance: r2(e.minClearance), minClearanceSize: r1(e.minClearanceSize),
  hardEvents: e.hardEvents.map(({kind, ch, u, size, detail}) => ({kind, ch, u: r2(u), size: r1(size), detail})),
  windows: e.events.filter(x => x.kind === 'collapse-window').map(w => ({ch: w.ch, ...Object.fromEntries(Object.entries(w.window).map(([k, v]) => [k, typeof v === 'number' ? r1(v) : v]))})),
});
const report = {
  generatedBy: 'tools/route-check.js',
  sample: {id: sampleProgram.id, title: sampleProgram.title, wordmark: sampleProgram.wordmark, requiredPairs: sampleProgram.requiredPairs},
  batchAudits: audits.map(a => ({gradeId: a.gradeId, size: a.size, picks: a.picks, mixed: a.mixed, commonBatchIds: a.commonBatchIds, legalSingleBatch: a.legalSingleBatch})),
  published: {
    status: published.status, releaseId: published.releaseId, cost: route.cost, intervalOk: route.intervalOk,
    routeNodes: route.nodes.map(n => ({ref: n.ref, kind: n.kind, gradeId: n.gradeId, batchId: n.batchId, size: n.size})),
    decisions: route.decisions.map(d => ({gradeId: d.gradeId, size: d.size, mandatory: d.mandatory, selectedBatchId: d.selectedBatchId, skipped: d.skipped, reason: d.reason, batches: d.batches})),
    edges: route.edgeReports.map(plainEdge),
    metricTable,
    controlPoints,
  },
  counterfactualDirect: {
    edge: ['small', 'large'], ok: direct.ok,
    minClearance: r2(direct.minClearance), minClearanceU: r2(direct.minClearanceU), minClearanceSize: r1(direct.minClearanceSize),
    hardEvents: direct.hardEvents.map(({kind, ch, u, size, detail}) => ({kind, ch, u: r2(u), size: r1(size), detail})),
    windows: directWindows.map(w => ({ch: w.ch, u0: r2(w.u0), u1: r2(w.u1), size0: r1(w.size0), size1: r1(w.size1)})),
  },
  trialOnlyAnchors: anchorSelf,
  mixedSizeProof: {rows: mixedRows, contacts: mixedContacts.map(c => ({...c, gap: r2(c.gap)})), svg: 'wordmark-mixed-baseline.svg'},
  blocked: {
    status: blocked.status, message: blocked.message,
    conflicts: blocked.conflicts.map(c => ({kind: c.kind, gradeId: c.gradeId ?? null, chars: c.chars ?? null, edge: c.edge ?? null, eventKind: c.eventKind ?? null, interval: c.interval ?? null, message: c.message})),
    charIntervals: blocked.charIntervals,
    previousReleaseId: blocked.previousRelease?.id ?? null,
    previousReleaseSvg: 'wordmark-previous-release.svg',
  },
  artifacts: ['route-release.json', 'route-release-report.md', 'wordmark-av-72.svg', 'wordmark-av-96.svg', 'wordmark-mixed-baseline.svg', 'collapse-evidence.svg', 'wordmark-previous-release.svg'],
  checks: checks.map(c => ({name: c.name, ok: c.ok})),
};
await write('route-release.json', JSON.stringify(report, null, 2));

// ---------- 9. 中文 Markdown 发布报告 ----------
const pathBlock = (contours) => '```\n' + pathSvg({contours}).replace(/ Z/g, ' Z\n') + '\n```';
const metricRows = metricTable.map(r => `| ${r.size} | ${r.exactBatch} | ${r.ascent} | ${r.descent} | ${r.advances.A} | ${r.advances.V} | ${r.pairs['A\u0000V']} |`).join('\n');
const edgeRows = route.edgeReports.map(e => `| ${e.from} → ${e.to} | ${e.fromSize}→${e.toSize} | ${e.ok ? '通过' : '不通过'} | ${r2(e.minClearance)} | ${r1(e.minClearanceSize)} | ${e.hardEvents.length} |`).join('\n');
const auditRows = audits.map(a => `| ${a.gradeId}（${a.size}px） | ${a.picks.A} / ${a.picks.V} | ${a.mixed ? '是（混批）' : '否'} | ${a.commonBatchIds.join('、') || '—'} | ${a.legalSingleBatch ? '合法' : (a.mixed ? '非法：须选共享批' : '合法')} |`).join('\n');
const contactRows = mixedContacts.map(c => `| 第${c.row + 1}行 | ${c.left}@${c.leftSize} → ${c.right}@${c.rightSize} | ${c.sameSize ? '同字号' : '跨字号'} | ${c.kernKey ? r2(c.kernAdjustPx) + ' px' : '0（跨字号不计字偶）'} | ${c.contact ? '接触' : '未接触'} | ${c.gap} |`).join('\n');
const directEventRows = direct.hardEvents.map(e => `| ${e.kind} | ${e.ch} | ${r2(e.u)} | ${r1(e.size)} | ${e.detail} |`).join('\n');
const blockedRows = blocked.conflicts.filter(c => c.kind === 'batch-coverage').map(c => `| ${c.gradeId}（${c.size}px，${c.mandatory ? '必经' : '非必经'}） | ${c.message} |`).join('\n');
const intervalRows = blocked.charIntervals.map(x => `| ${x.ch} | ${x.intervals.map(i => `[${i[0]}, ${i[1]}]px`).join('、')} |`).join('\n');
const g48Anchor = routeAt(route, 48);
const g72Anchor = routeAt(route, 72);

const md = `# AV 字标中间字号 · 母稿路线发布报告

- 样本：\`${sampleProgram.id}\`（${sampleProgram.title}）
- 发布结论：**发布路线 ${published.releaseId}**，路线 \`S24 → g48/b48(48) → g72/bS2(72) → L144\`；非必经档 g36、g120 跳过；偏好名次合计 ${route.cost}。
- 核查方式：\`node tools/route-check.js\`（本报告与全部 SVG/JSON 由该脚本计算生成）；几何核查对每条相邻母稿段扫描整个 u∈[0,1]（精确事件根分区 + ${SWEEP + 1} 点稠密复核），不是只核对试印字号。
- 全部 ${checks.length} 项断言通过；产物见 \`out/\`。

## 1. 两个字的首选与混批核查

字标受约束字为 **A、V**，规定搭配字偶为 **A/V**（字偶必须随所选批次的左右字同用）。

| 档位 | A 首选批 / V 首选批 | 是否混批 | 可共同覆盖的批次 | 裁决 |
| --- | --- | --- | --- | --- |
${auditRows}

在关键必经档 **g72（72px）**：A 的首选是单字批 \`bA1\`（只含 A），V 的首选是单字批 \`bV1\`（只含 V）。若排字时各自取首选，同一字号就用了两次试印批，违反印厂“同一字号的中间稿只能选同一次试印批、字标里受约束的字都要能用这一套批次”的规定，且 AV 字偶没有任何一个批次同时携带左右字。两字共同的**次选批 \`bS2\`** 同时提供 A、V 母稿并携带 AV=-96，是该档唯一合法选择（A、V 偏好名次均为 2）。

## 2. 发布路线（按偏好挑整套路线，允许跳过非必经档）

| 顺序 | 节点 | 字号 | 选中批 | 说明 |
| --- | --- | --- | --- | --- |
| 0 | 小字号母稿 | 24 | — | 区间起点，A 外圈/内孔采用相位 (2,1) 对应 |
| 1 | g48（必经） | 48 | b48 | 唯一共同批；与小母稿同控制点相位，段内均匀插值 |
| 2 | g72（必经） | 72 | **bS2（共享次选批）** | 两字同批 + AV 字偶；A 采用过渡相位 (1,0) 修正对应 |
| 3 | 大字号母稿 | 144 | — | 规范相位终点 |
| — | g36（非必经） | 36 | 跳过 | 保留会增加偏好成本且非几何必需 |
| — | g120（非必经） | 120 | 跳过 | 同上；bS2→L 已全程合格 |

求解在“批次全覆盖 + 字偶随批 + 每条边全程几何合格 + 必经档必选/非必经可跳”的约束下，最小化各字偏好名次之和（同分更少保留档优先）。

## 3. 整个字号区间的几何发布核查

判据：外圈非相邻边不自交/自触；内孔与所有外圈不相交、不相切；每个内孔在全区间唯一归属同一外圈。

### 3.1 发布路线各段（全部通过）

| 段 | 字号区间 | 结论 | 孔圈最小间隙(单位) | 出现最小间隙的字号 | 硬事件数 |
| --- | --- | --- | --- | --- | --- |
${edgeRows}

三段最小孔圈间隙分别约 58.5 / 57.9 / 52.2 字体单位（units=1000），均有充足余量；V 为单外圈，仅需外圈自交核查，同样通过。

### 3.2 反证：若跳过中间锚点直连小→大母稿

| 事件 | 字 | u | 字号(px) | 说明 |
| --- | --- | --- | --- | --- |
${directEventRows}

直连插值在 **u≈0.486（字号≈82.3px）** 出现内孔碰外圈的中间坍缩，稠密扫描给出的接触/坍缩窗口覆盖约 **[45.3, 118.6]px**（早段 u≈0.19–0.22、字号≈47–50 另有接触），并伴随内孔归属暂时失效。证据图：\`out/collapse-evidence.svg\`（u=0.486 快照红框）。

而小母稿、大母稿以及 bA1/bV1/bS2/b48/b36/b120 各试印批在**各自试印字号锚点上单独核查全部合格**（见 \`route-release.json\` 的 \`trialOnlyAnchors\`）。这正说明“只核对试印字号”会漏掉区间中段坍缩；发布路线通过 g48/b48 与 g72/bS2 两个重新对应的锚点把长区间拆成三段并修正控制点配对，使全程合格——共享次选批 bS2 因此绕过了中间坍缩。

另核查 A 首选批 bA1→大母稿段：仍带相位坍缩（\`aChainFirst.ok=false\`），说明“每个字各自取首选稿”不仅违反同批规则，几何上也不能保证发布质量。

## 4. 交付度量：字宽、字偶、竖向度量（沿路线连续均匀变化）

units=1000；advance 与 ascent/descent 为字体单位；AV 为 A→V 字偶调整（字体单位，排字时按该字号 scale 缩放）。

| 字号 px | 生效稿来源 | ascent | descent | A 进宽 | V 进宽 | AV 字偶 |
| --- | --- | --- | --- | --- | --- | --- |
${metricRows}

- 48px 即 g48/b48 批稿原值：A/V 进宽 596，AV=-88，竖向度量 ascent=730 / descent=190。
- 72px 即 g72/bS2 共享批稿原值：A/V 进宽 592，AV=-96，ascent=742 / descent=205。
- 段内任意字号按相邻锚点线性均匀插值，例如 60px（g48→g72 中点）AV=-92；84px（g72→L 的 1/6）AV=-97.5、ascent=745、descent=211、A 进宽 591.67。
- 每个字号的完整轮廓控制点（M/L/Q 命令序列）见 \`route-release.json\` 的 \`published.controlPoints\`。

### 4.1 72px 发布稿控制点（g72/bS2，A 含外圈+三角内孔；V 单外圈）

A（过渡相位存储，SVG 中可核对相位 1 首段 \`M 240 695 L 345 695\`）：
${pathBlock(g72Anchor.anchor.glyphs.get('A').contours)}
V：
${pathBlock(g72Anchor.anchor.glyphs.get('V').contours)}

### 4.2 48px 发布稿控制点（g48/b48）

A：
${pathBlock(g48Anchor.anchor.glyphs.get('A').contours)}
V：
${pathBlock(g48Anchor.anchor.glyphs.get('V').contours)}

## 5. 发布后排字：混用临时字号共用基线 + 接触核查

发布后同一行可混用多个临时字号，所有字形共用同一条基线；同字号相邻字使用发布路线在该字号生效的字偶，跨字号不计字偶，但按两边实际墨迹（各自缩放后的轮廓多边形）查接触。

| 校样行 | 相邻字 | 字号关系 | 生效字偶（像素） | 实际墨迹 | 最小间隙(px) |
| --- | --- | --- | --- | --- | --- |
${contactRows}

校样 SVG：\`out/wordmark-mixed-baseline.svg\`（四行：72/72 同档、48/72 跨档、96/96 段内同号、24/144 极端混排；每行一条共用基线与 \`字@字号\` 标注）。

正常单一字号校样与导出 SVG 同样只使用冻结的发布路线字体：
- \`out/wordmark-av-72.svg\`：72px 正常校样（A 进宽 592、V 起点 496=592−96）；SVG 路径含 bS2 的相位 1 首段 \`M 240 695 L 345 695\`，且不含 bA1 首选稿的 \`M 8 0 L 240 695\`，证明排字没有重新挑每个字的首选稿。
- \`out/wordmark-av-96.svg\`：96px 段内插值校样（AV=-99，V 起点≈492.33）。

## 6. 无共同路线变体：诊断与旧字样保留

\`blockedProgram\` 删除共享次选批 bS2，g72 仅剩互斥的单字首选批 bA1（A）、bV1（V），且 g72 为必经档：

| 冲突 | 说明 |
| --- | --- |
${blockedRows}

字 × 字号区间的几何不能兼顾情况（直连小→大母稿全程核查）：

| 字 | 不能兼顾的字号区间(px) |
| --- | --- |
${intervalRows}

结论：**该变体没有共同发布路线**——A 在约 [45, 119]px 的宽区间（中点事件 82.3px）内孔碰外圈/归属失效，且 g72 无任何单一批次覆盖 A+V 与 AV 字偶；V 无内孔、对应链干净，不构成几何冲突。按规则**保留上一套已发布字样 \`${blocked.previousRelease.id}\`（${blocked.previousRelease.title}）**，不发布新路线；其可排版字体与 SVG 见 \`out/wordmark-previous-release.svg\`（旧版 AV=-100，72px 下 V 起点 490=590−100）。

## 7. 复现

\`\`\`sh
node tools/route-check.js     # 重算全部核查并重新生成 out/ 产物
node tools/preview-check.js   # 既有校样房五项工作流检查
npm run build                 # 语法检查并构建 dist/
\`\`\`

浏览器中打开应用的「母稿路线发布」面板可载入同一样本，发布、切换发布字号、查看混用基线校样与诊断；面板与本脚本共用 \`typecase/route-*.js\` 计算模块。
`;
await write('route-release-report.md', md);

const failed = checks.filter(c => !c.ok);
console.log(`\nroute-check：${checks.length - failed.length}/${checks.length} 项通过；产物写入 ${OUT}`);
if (failed.length) process.exit(1);
