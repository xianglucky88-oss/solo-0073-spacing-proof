import {placeLine} from '../typecase/position.js';
import {escapeXml} from './svg.js';
import {centerOfBounds} from './geometry.js';

function esc(value) {
  return escapeXml(value);
}

function originalTrace(model) {
  return model.columns.map(column => {
    const line = placeLine(
      model.font,
      column.tokens.map(token => ({glyph: token.glyph, source: token.ch})),
      true,
    );
    const scale = model.typography.size / model.font.units;
    return {
      columnId: column.id,
      rows: column.tokens.map((token, index) => {
        const item = line.glyphs[index];
        return {
          columnId: column.id,
          sourceIndex: index,
          ch: token.ch,
          originalXMm: item.x * scale,
          adjustMm: item.adjust * scale,
          advanceMm: token.glyph.advance * scale,
          orientation: model.turns[token.ch] ?? 'upright',
        };
      }),
    };
  });
}

function blockLookup(result) {
  const map = new Map();
  if (!result.ok) return map;
  for (const block of result.solution.blocks) {
    for (const tokenId of block.tokenIds) map.set(tokenId, block);
  }
  return map;
}

function candidateTable(model, result) {
  const audit = new Map((result.audit ?? []).map(entry => [entry.groupId, entry]));
  const rows = model.sourceOrderGroups.map(group => {
    const entry = audit.get(group.id);
    const selected = result.ok && result.solution.selectedGroupIds.includes(group.id);
    const status = entry?.status ?? (selected ? (group.required ? 'required-selected' : 'selected') : 'unknown');
    const statusText = {
      'required-selected': '必选已保留',
      selected: '已选',
      'physical-rejected': '未获选：物理不可行',
      'not-selected-conflict': '未获选：字符争用',
      'not-selected-tie': '未获选：起点并列',
      'not-selected-score': '未获选：优先值较低',
      'not-selected': '未获选',
      unknown: '—',
    }[status] ?? status;
    const reason = entry?.reason ?? (result.ok ? '' : result.diagnostics.map(d => d.message).join(' '));
    return `<tr>
<td>${esc(group.id)}</td>
<td>${esc(group.columnId)}</td>
<td>${group.start + 1}–${group.end}</td>
<td class="digits">${esc(group.chars.join(''))}</td>
<td>${group.required ? '必须成组' : group.priority}</td>
<td><span class="badge ${selected ? 'ok' : status === 'physical-rejected' ? 'bad' : 'warn'}">${esc(statusText)}</span></td>
<td>${esc(reason)}</td>
</tr>`;
  }).join('');
  return `<table class="data"><thead><tr><th>组 ID</th><th>列</th><th>原文位置</th><th>数字</th><th>必选/优先</th><th>裁决</th><th>回查原因</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function tokenTable(model, result) {
  const lookup = blockLookup(result);
  const traces = originalTrace(model);
  const rows = traces.flatMap(trace => trace.rows.map(row => {
    const tokenId = `${row.columnId}#${row.sourceIndex}`;
    const block = lookup.get(tokenId);
    const vertical = block
      ? `${block.kind === 'group' ? `组 ${block.groupId} 共格` : '单字竖格'} / 槽 ${block.slotIndex + 1} / 墨迹中心 (${centerOfBounds(block.bounds).map(value => value.toFixed(2)).join(', ')})`
      : '未进入可行竖排（无解诊断）';
    const turn = row.orientation === 'cw' || row.orientation === 90
      ? '顺时针 90°'
      : row.orientation === 'ccw' || row.orientation === -90
        ? '逆时针 90°'
        : /[0-9]/.test(row.ch) ? '数字竖体正立' : '正立';
    return `<tr>
<td>${esc(row.columnId)}</td><td>${row.sourceIndex + 1}</td><td class="digits">${esc(row.ch)}</td>
<td>${row.originalXMm.toFixed(2)}</td><td>${row.adjustMm.toFixed(2)}</td><td>${row.advanceMm.toFixed(2)}</td>
<td>${esc(turn)}</td><td>${esc(vertical)}</td>
</tr>`;
  })).join('');
  return `<table class="data"><thead><tr><th>列</th><th>原文序号</th><th>字符</th><th>原横排起点 mm</th><th>横向字偶 mm</th><th>前进量 mm</th><th>竖向处理/转向</th><th>竖排落点</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function layoutTable(model) {
  const rows = model.columns.map(column => {
    const r = column.rect;
    return `<tr><td>${esc(column.id)}</td><td>右→左第 ${column.rtlOrder + 1}</td><td>${esc(column.text)}</td><td>${r.x.toFixed(2)}</td><td>${r.y.toFixed(2)}</td><td>${r.width.toFixed(2)}</td><td>${r.height.toFixed(2)}</td></tr>`;
  }).join('');
  return `<table class="data"><thead><tr><th>列</th><th>列序</th><th>原文</th><th>x mm</th><th>y mm</th><th>列宽</th><th>列高</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function diagnosticsList(result) {
  if (result.ok) return '<p class="muted">所有硬约束通过：必选组保留、墨迹在整版与原列界内、相邻列无接触。</p>';
  return `<ul class="diagnostics">${result.diagnostics.map(d => `<li><code>${esc(d.code)}</code> ${esc(d.message)}</li>`).join('')}</ul>`;
}

const reportCss = `
:root{--ink:#20201d;--muted:#666;--line:#d8d2c4;--paper:#fffdf4;--green:#166534;--red:#b91c1c;--orange:#c2410c}
#label-report{color:var(--ink);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
#label-report .lead{color:#444;max-width:980px}
#label-report .job{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:22px;margin:22px 0;box-shadow:0 2px 10px #00000008}
#label-report .job header{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
#label-report h2{font-size:21px;margin:0}
#label-report h3{font-size:16px;margin:24px 0 8px;border-left:4px solid #356a8c;padding-left:8px}
#label-report .desc{color:#555;margin:8px 0 0}
#label-report .badge{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;white-space:nowrap}
#label-report .badge.ok{background:#dcfce7;color:var(--green)}
#label-report .badge.bad{background:#fee2e2;color:var(--red)}
#label-report .badge.warn{background:#ffedd5;color:var(--orange)}
#label-report table.data{width:100%;border-collapse:collapse;font-size:12.5px;display:block;overflow-x:auto}
#label-report th,#label-report td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
#label-report th{background:#efe8d8}
#label-report .digits{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700}
#label-report .svg-frame{border:1px solid var(--line);border-radius:8px;background:#fff;overflow:auto;padding:8px}
#label-report .svg-frame svg{max-width:100%;height:auto;display:block;margin:0 auto}
#label-report details{margin-top:14px}
#label-report summary{cursor:pointer;font-weight:700;margin:8px 0}
#label-report .diagnostics{background:#fff1f2;border:1px solid #fecdd3;border-radius:8px;padding:12px 12px 12px 28px}
#label-report .diagnostics li{margin:6px 0}
#label-report .muted{color:var(--muted)}
#label-report code{background:#eee7d7;padding:1px 4px;border-radius:4px;font-size:12px}
`;

export function renderReportSections(entries) {
  const sections = entries.map(entry => {
    const {job, model, result, proofSvg, plateSvg, horizontalSvg, diagnosticSvg} = entry;
    const badge = result.ok
      ? `<span class="badge ok">竖排可行 · 优先值和 ${result.solution.score}</span>`
      : `<span class="badge bad">竖排无解 · ${esc(result.code)}</span>`;
    return `<section class="job">
<header><h2>${esc(job.title)}</h2>${badge}</header>
<p class="desc">${esc(job.description ?? '')}</p>
<h3>给定整版与固定列</h3>${layoutTable(model)}
<h3>无解/约束诊断</h3>${diagnosticsList(result)}
<h3>候选组裁决与未获选组</h3>${candidateTable(model, result)}
<h3>两位数字原文位置、字偶与标点转向</h3>${tokenTable(model, result)}
<h3>矢量校样 SVG（含回查台账）</h3><div class="svg-frame proof">${proofSvg ?? diagnosticSvg ?? ''}</div>
${result.ok ? `<details open><summary>干净竖排制版 SVG（仅墨迹与版框）</summary><div class="svg-frame">${plateSvg}</div></details>` : ''}
<details open><summary>原横排照常制版 SVG（横向字偶与候选范围）</summary><div class="svg-frame">${horizontalSvg}</div></details>
</section>`;
  }).join('\n');

  return `<style>${reportCss}</style><div id="label-report"><h1>馆藏标签固定列 · 两位数成组优化校样</h1>
<p class="lead">从右到左固定列分段；必选组保留，候选组按“优先值总和最大、并列按原文组起点”求解。SVG 中可悬停/检查每个数字的原文序号、横向字偶、标点转向和未获选组；无解时给出互相妨碍的原文组与物理限制，原横排仍输出。</p>
${sections}</div>`;
}

export function renderReportHtml(entries) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>馆藏标签竖排分组校样报告</title>
<style>${reportCss}
body{margin:0;background:#f3efe4}
main{max-width:1280px;margin:0 auto;padding:28px 22px 80px}
#label-report h1{font-size:28px;margin:0 0 8px}
</style></head><body><main>
${renderReportSections(entries)}
</main></body></html>`;
}
