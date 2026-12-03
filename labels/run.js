import {sampleJobs} from './sample-jobs.js';
import {solveLabelJob, representativeGroupBlock} from './solver.js';
import {
  renderProofSvg,
  renderPlateSvg,
  renderHorizontalSvg,
  renderDiagnosticSvg,
} from './svg.js';

function ghostForGroup(model, groupId) {
  const representative = representativeGroupBlock(model, groupId);
  return representative?.block ? {groupId, block: representative.block} : null;
}

// Node 检查脚本和浏览器页面共用同一套样例裁决/SVG 构造逻辑。
export function buildLabelEntries(jobs = sampleJobs) {
  return jobs.map(job => {
    const result = solveLabelJob(job);
    const model = result.model;
    const horizontalSvg = renderHorizontalSvg(model);

    let proofSvg = null;
    let plateSvg = null;
    let diagnosticSvg = null;
    let ghostBlocks = [];

    if (result.ok) {
      ghostBlocks = (result.audit ?? [])
        .filter(entry => entry.status === 'physical-rejected'
          && entry.diagnostics?.some(diagnostic => diagnostic.code === 'cross-column-ink-contact'))
        .map(entry => ghostForGroup(model, entry.groupId))
        .filter(Boolean);
      proofSvg = renderProofSvg(model, result, {ghostBlocks});
      plateSvg = renderPlateSvg(model, result);
    } else {
      ghostBlocks = model.groups
        .map(group => ghostForGroup(model, group.id))
        .filter(Boolean);
      diagnosticSvg = renderDiagnosticSvg(model, result, ghostBlocks);
    }

    return {job, model, result, proofSvg, plateSvg, horizontalSvg, diagnosticSvg, ghostBlocks};
  });
}
