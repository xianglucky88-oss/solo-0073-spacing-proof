import {buildLabelEntries} from '../labels/run.js';
import {renderReportSections} from '../labels/report.js';

try {
  const entries = buildLabelEntries();
  const report = document.getElementById('report');
  report.innerHTML = renderReportSections(entries);
  const feasible = entries.filter(entry => entry.result.ok).length;
  document.getElementById('label-status').textContent =
    `已载入 ${entries.length} 个核查标签：${feasible} 个竖排可行，${entries.length - feasible} 个给出无解诊断；SVG 可悬停/检查原文位置与转向。`;
} catch (error) {
  document.getElementById('label-status').textContent = `计算失败：${error.message}`;
  throw error;
}
