import {demo} from '../typecase/demo.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {readSettings} from './settings.js';
import {readFont} from './font-file.js';
import {report} from './diagnostics.js';
import {showRuns} from './run-table.js';
import {saveProof, saveFontJson} from './download.js';
import {readSourceFonts} from './merge-files.js';
import {readMergeRequest} from './merge-ui.js';
import {runMerge, renderMergeReport} from './merge-control.js';

const $ = id => document.getElementById(id);
let font = compileFont(demo);
let rawFont = demo;
let sourceFiles = [];
let lastMerge = null;
let svg, load = 0;

function render() {
  try {
    const result = layout(font, readSettings($('settings')));
    svg = proofSvg(result, $('guides').checked);
    $('sheet').innerHTML = svg;
    report(result, $('issues'));
    showRuns($('run'), result.lines, font);
    $('status').textContent = `${font.glyphs.size} 个字形 · ${result.lines.length} 行 · ${result.contacts.length} 处轮廓接触`;
    $('save').disabled = false;
  } catch (e) {
    $('status').textContent = e.message;
    $('save').disabled = true;
  }
}

$('upload').onchange = async event => {
  const id = ++load;
  try {
    const input = await readFont(event.target.files[0]);
    if (id === load) {
      font = input.font;
      rawFont = input.raw;
      lastMerge = null;
      $('save-font').disabled = true;
      $('font').textContent = input.label;
      render();
    }
  } catch (error) {
    if (id === load) $('status').textContent = error.message;
  }
};

$('demo').onclick = () => {
  ++load;
  font = compileFont(demo);
  rawFont = demo;
  lastMerge = null;
  sourceFiles = [];
  $('sources').value = '';
  $('source-list').replaceChildren();
  $('save-font').disabled = true;
  $('font').textContent = '演示轮廓';
  render();
};

$('sources').onchange = async event => {
  try {
    sourceFiles = await readSourceFonts(event.target.files);
    $('source-list').replaceChildren(...sourceFiles.map((entry, index) =>
      Object.assign(document.createElement('li'),
        {textContent: `${index + 1}. ${entry.label} → 标识 ${entry.id}`})));
  } catch (error) {
    sourceFiles = [];
    $('source-list').replaceChildren();
    $('status').textContent = error.message;
  }
};

$('merge-form').onsubmit = event => {
  event.preventDefault();
  try {
    const request = readMergeRequest($('merge-form'), rawFont, sourceFiles);
    lastMerge = runMerge(request);
    font = lastMerge.font;
    rawFont = lastMerge.rawFont;
    $('font').textContent = '合成字库（含字源谱系）';
    $('save-font').disabled = false;
    renderMergeReport(lastMerge, $('merge-report'));
    render();
  } catch (error) {
    $('status').textContent = error.message;
  }
};

$('save-font').onclick = () => { if (lastMerge) saveFontJson(lastMerge.rawFont); };

$('settings').onsubmit = e => { e.preventDefault(); render(); };
$('settings').onchange = render;
$('settings').oninput = () => { $('save').disabled = true; $('status').textContent = '更新校样后可下载。'; };
$('save').onclick = () => saveProof(svg);
render();
