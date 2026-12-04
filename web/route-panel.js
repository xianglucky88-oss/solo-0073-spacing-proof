import {publishRoute} from '../typecase/route-solve.js';
import {routeFont, routeMetricTable} from '../typecase/route-model.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {mixedProofSvg, mixedContactReport} from '../typecase/route-proof.js';
import {saveProof} from './download.js';
import {sampleProgram, blockedProgram} from '../typecase/route-sample.js';

const $ = (id) => document.getElementById(id);
const KERN = 'A\u0000V';
const MIXED_ROWS = [
  [{ch: 'A', size: 72}, {ch: 'V', size: 72}],
  [{ch: 'A', size: 48}, {ch: 'V', size: 72}],
  [{ch: 'A', size: 96}, {ch: 'V', size: 96}],
  [{ch: 'A', size: 24}, {ch: 'V', size: 144}],
];
const METRIC_SIZES = [24, 36, 48, 60, 72, 84, 96, 120, 144];

function table(headers, rows) {
  return `<div class="table"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')
  }</tbody></table></div>`;
}
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

function renderPublishedSummary(result) {
  const route = result.route;
  const chain = route.nodes.map(n => `<span class="chip">${esc(n.ref)}<b>${n.size}px</b></span>`).join('<span class="arrow">→</span>');
  const decisions = route.decisions.map(d => {
    const picks = d.batches.map(b => `${b.batchId}${b.covered ? '' : '（缺字/缺偶）'}：A${b.ranks.A}/V${b.ranks.V}`).join('；');
    return [d.gradeId, `${d.size}`, d.mandatory ? '必经' : '非必经',
      d.selectedBatchId ? `<b>${d.selectedBatchId}</b>` : '跳过', esc(picks)];
  });
  const edges = route.edgeReports.map(e => [
    `${esc(e.from)} → ${esc(e.to)}`, `${e.fromSize}→${e.toSize}`,
    e.ok ? '<span class="ok">全程通过</span>' : '<span class="bad">不通过</span>',
    e.minClearance == null ? '—' : Math.round(e.minClearance * 100) / 100,
    e.hardEvents.length,
  ]);
  const metrics = routeMetricTable(route, METRIC_SIZES).map(r => [
    r.size, esc(r.exactBatch), r.ascent, r.descent, r.advances.A, r.advances.V, r.pairs[KERN],
  ]);
  const contacts = mixedContactReport(route, MIXED_ROWS).map(c => [
    `第${c.row + 1}行`, `${c.left}@${c.leftSize}→${c.right}@${c.rightSize}`,
    c.sameSize ? '同字号' : '跨字号',
    c.kernAdjustPx ? `${Math.round(c.kernAdjustPx * 1000) / 1000}px` : '0（不计字偶）',
    c.contact ? '<span class="bad">接触</span>' : '<span class="ok">未接触</span>', c.gap,
  ]);
  $('route-summary').innerHTML = `
    <p class="route-chain">${chain}</p>
    <p>发布号 <b>${esc(result.releaseId)}</b>；偏好名次合计 ${route.cost}；每条相邻母稿段均通过整个字号区间几何核查。</p>
    <h3>档位与批次裁决（同档只选一批，全覆盖且字偶随批）</h3>
    ${table(['档位', '字号', '性质', '选中', '各批偏好名次（A/V）'], decisions)}
    <h3>全程区间几何核查（u∈[0,1]，非仅试印点）</h3>
    ${table(['段', '字号', '结论', '孔圈最小间隙', '硬事件数'], edges)}
    <h3>发布路线度量（字宽 / AV 字偶 / 竖向度量）</h3>
    ${table(['字号', '生效稿', 'ascent', 'descent', 'A 进宽', 'V 进宽', 'AV 字偶'], metrics)}
    <h3>混用字号同行的实际墨迹接触</h3>
    ${table(['校样行', '相邻字', '字号关系', '生效字偶(px)', '墨迹', '最小间隙(px)'], contacts)}`;
  $('route-status').className = 'route-status ok';
  $('route-status').textContent = `已发布 ${result.releaseId}：排字与 SVG 均冻结使用该路线的进宽、字形与位置。`;
}

function renderBlockedSummary(result) {
  const coverage = result.conflicts.filter(c => c.kind === 'batch-coverage')
    .map(c => [c.gradeId, `${c.size}`, c.mandatory ? '必经' : '非必经', esc(c.message)]);
  const intervals = result.charIntervals.map(x => [x.ch, x.intervals.map(i => `[${i[0]}, ${i[1]}]px`).join('、')]);
  const geometry = result.conflicts.filter(c => c.kind === 'interval-geometry')
    .slice(0, 12).map(c => [esc(c.edge.join('→')), c.chars?.join('') ?? '', c.eventKind, c.interval ? `[${c.interval[0]}, ${c.interval[1]}]` : '—', esc(c.message)]);
  $('route-summary').innerHTML = `
    <p class="route-blocked">${esc(result.message)}</p>
    <h3>批次共同路线冲突</h3>
    ${table(['档位', '字号', '性质', '诊断'], coverage)}
    <h3>哪些字在哪个字号区间不能兼顾（直连小→大母稿全程核查）</h3>
    ${table(['字', '冲突字号区间'], intervals)}
    <h3>几何冲突明细（节选）</h3>
    ${table(['边', '字', '类型', '区间/字号', '说明'], geometry)}
    <p>当前校样区显示并导出的是上一套已发布字样 <b>${esc(result.previousRelease.id)}</b>（${esc(result.previousRelease.title)}），未发布任何新的逐字首选稿。</p>`;
  $('route-status').className = 'route-status bad';
  $('route-status').textContent = `无共同路线：保留上一套 ${result.previousRelease.id}。`;
}

function renderProof() {
  const sheet = $('route-sheet');
  const status = $('route-status');
  try {
    const size = Number($('route-size').value) || 72;
    if (mode === 'blocked' && blocked) {
      const font = compileFont(blocked.previousRelease.font);
      const result = layout(font, {text: 'AV', kerning: true, spacing: 1.15, align: 'left', size: Math.min(160, Math.max(18, size))});
      sheet.innerHTML = proofSvg(result, true);
      return;
    }
    if (!published) { sheet.innerHTML = ''; return; }
    if ($('route-mixed').checked) {
      sheet.innerHTML = mixedProofSvg(published.route, MIXED_ROWS, {title: 'AV 发布路线 · 混用临时字号共用基线'});
    } else {
      // 关键：这里的字形/进宽/字偶全部来自发布路线在该字号的冻结字体，
      // 不会在排字时为每个字重新挑选首选批稿。
      const font = routeFont(published.route, size);
      const result = layout(font, {text: 'AV', kerning: true, spacing: 1.15, align: 'left', size});
      sheet.innerHTML = proofSvg(result, true);
    }
  } catch (error) {
    status.className = 'route-status bad';
    status.textContent = error.message;
  }
}

let published = null;
let blocked = null;
let mode = 'sample';

export function initRoutePanel() {
  if (!$('route-panel')) return;
  const runSample = () => {
    try {
      published = publishRoute(sampleProgram);
      mode = 'sample';
      renderPublishedSummary(published);
      renderProof();
    } catch (error) {
      $('route-status').className = 'route-status bad';
      $('route-status').textContent = error.message;
    }
  };
  const runBlocked = () => {
    try {
      blocked = publishRoute(blockedProgram);
      mode = 'blocked';
      renderBlockedSummary(blocked);
      renderProof();
    } catch (error) {
      $('route-status').className = 'route-status bad';
      $('route-status').textContent = error.message;
    }
  };
  $('route-run').addEventListener('click', runSample);
  $('route-blocked').addEventListener('click', runBlocked);
  $('route-refresh-proof').addEventListener('click', renderProof);
  $('route-size').addEventListener('change', renderProof);
  $('route-mixed').addEventListener('change', renderProof);
  $('route-save-svg').addEventListener('click', () => {
    const svg = $('route-sheet').querySelector('svg')?.outerHTML;
    if (svg) saveProof(svg);
  });
  runSample(); // 首次打开即载入规定样本并发布
}
