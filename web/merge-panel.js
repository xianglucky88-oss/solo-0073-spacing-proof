import {solveMerge, kerningLookup} from '../typecase/merge.js';
import {pairKey} from '../typecase/pairs.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {saveProof} from './download.js';
import {mergeCase, mergeConflictCase} from '../typecase/merge-case.js';

const $ = id => document.getElementById(id);
const NUL = '\u0000';
const round1 = n => Math.round(n * 100) / 100;
const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
const prettyClass = key => String(key).split(NUL).map(esc).join(' × ');
const PROVENANCE_LABEL = {
  class: ['类对共享', 'badge-class'],
  exception: ['普通例外', 'badge-exc'],
  locked: ['锁定手调', 'badge-lock'],
  old: ['原逐字表', 'badge-old'],
  none: ['无规则（0）', 'badge-none'],
};

let state = null;

/* 把合并案例整理成可编译字库文档；只有前进量没有轮廓时返回 null（仅表格视图）。 */
function toFontDocument(raw) {
  if (!Array.isArray(raw.glyphs) || !raw.glyphs.some(g => g && Array.isArray(g.contours))) return null;
  return {
    units: raw.units ?? 1000,
    ascent: raw.ascent ?? 750,
    descent: raw.descent ?? 210,
    fallback: raw.fallback ?? '□',
    glyphs: raw.glyphs,
    pairs: (raw.pairs ?? []).map(p => ({left: p.left, right: p.right, adjustment: p.adjustment ?? p.value})),
  };
}

function loadCase(raw, label) {
  let solution;
  try {
    solution = solveMerge(raw);
  } catch (error) {
    $('merge-status').textContent = `案例求解失败：${error.message}`;
    return;
  }
  let font = null;
  let fontError = null;
  try {
    const doc = toFontDocument(raw);
    if (doc) font = compileFont(doc);
  } catch (error) {
    fontError = error.message;
  }
  state = {raw, label, solution, font, fontError, svg: null};
  $('merge-upload').value = '';
  renderAll();
}

function renderAll() {
  renderStatus();
  renderConflicts();
  renderPlan();
  renderSheet();
  renderLineage();
}

function renderStatus() {
  const {label, solution, fontError} = state;
  if (solution.ok) {
    const rows = solution.proof.length;
    $('merge-status').textContent =
      `案例：${label} · 已选方案：${solution.objective.exceptions} 个普通例外 · 相对原表总改变量 ${solution.objective.change} 字体单位 · ${rows} 行校样` +
      (fontError ? ` · 轮廓字库不可编译（${fontError}），仅显示间距表` : '');
  } else {
    $('merge-status').textContent =
      `案例：${label} · 保护条件无法兼顾（${solution.reason}），已保留逐字旧表校印，冲突见下。` +
      (fontError ? ` · ${fontError}` : '');
  }
}

function renderConflicts() {
  const box = $('merge-conflicts');
  const {solution} = state;
  if (solution.ok) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  const items = (solution.conflicts ?? []).map(c => {
    const li = document.createElement('li');
    li.textContent = c.message ?? JSON.stringify(c);
    if (c.type === 'width') li.classList.add('conflict-width');
    return li;
  });
  box.replaceChildren(...items);
}

function chip(text, cls) {
  const span = document.createElement('span');
  span.className = `chip ${cls ?? ''}`;
  span.textContent = text;
  return span;
}

function renderPlan() {
  const host = $('merge-plan');
  host.replaceChildren();
  const {raw, solution} = state;
  if (!solution.ok) {
    const p = document.createElement('p');
    p.className = 'plan-empty';
    p.textContent = '不存在同时满足锁定值、字偶区间与印宽上限的类别归属/共享偏移/例外组合。下方校样与谱系按原逐字旧表显示。';
    host.append(p);
    return;
  }

  const summary = document.createElement('div');
  summary.className = 'plan-summary';
  summary.append(
    chip(`普通例外 ${solution.objective.exceptions}`, 'chip-exc'),
    chip(`总改变量 ${solution.objective.change}`, 'chip-change'),
    chip(`类对规则 ${solution.classOffsetList.length}`, 'chip-class'),
    chip(`锁定 ${solution.locked.length}`, 'chip-lock'),
  );
  host.append(summary);

  // 类别归属表
  const assignTable = document.createElement('table');
  assignTable.className = 'mini-table';
  assignTable.innerHTML = '<thead><tr><th>字模</th><th>左侧类别</th><th>右侧类别</th></tr></thead>';
  const ab = document.createElement('tbody');
  for (const a of solution.assignmentList) {
    const tr = document.createElement('tr');
    for (const v of [a.ch === ' ' ? '空格' : a.ch, a.left ?? '—', a.right ?? '—']) {
      const td = document.createElement('td'); td.textContent = v; tr.append(td);
    }
    ab.append(tr);
  }
  assignTable.append(ab);
  const assignWrap = document.createElement('details');
  assignWrap.open = true;
  const assignSummary = document.createElement('summary');
  assignSummary.textContent = '字模侧类别归属（按输入次序裁决）';
  assignWrap.append(assignSummary, assignTable);
  host.append(assignWrap);

  // 类对共享偏移 + 覆盖的原字偶
  const classTable = document.createElement('table');
  classTable.className = 'mini-table';
  classTable.innerHTML = '<thead><tr><th>类对（左字右侧 × 右字左侧）</th><th>共享偏移</th><th>覆盖的原字偶</th></tr></thead>';
  const cb = document.createElement('tbody');
  const exceptionKeys = new Set(solution.exceptions);
  const lockedKeys = new Set(solution.locked.map(p => p.key));
  for (const rule of solution.classOffsetList) {
    const ck = `${rule.left}${NUL}${rule.right}`;
    const members = (raw.pairs ?? []).filter(p => {
      const lc = solution.assignments.get?.(p.left)?.right ?? solution.assignments[p.left]?.right;
      const rc = solution.assignments.get?.(p.right)?.left ?? solution.assignments[p.right]?.left;
      return lc === rule.left && rc === rule.right;
    });
    const tr = document.createElement('tr');
    const tdKey = document.createElement('td'); tdKey.textContent = `${rule.left} × ${rule.right}`;
    const tdOff = document.createElement('td'); tdOff.className = 'num'; tdOff.textContent = rule.offset;
    const tdMembers = document.createElement('td');
    if (!members.length) tdMembers.textContent = '（校样中出现的类对，原表无该项）';
    for (const p of members) {
      const key = pairKey(p.left, p.right);
      const oldValue = p.value ?? p.adjustment;
      const tag = document.createElement('span');
      tag.className = 'member-chip';
      if (lockedKeys.has(key)) { tag.textContent = `${p.left}${p.right} ${oldValue}（锁定）`; tag.classList.add('m-lock'); }
      else if (exceptionKeys.has(key)) { tag.textContent = `${p.left}${p.right} ${oldValue}（例外遮住类对）`; tag.classList.add('m-exc'); }
      else tag.textContent = `${p.left}${p.right} ${oldValue}→${rule.offset}`;
      tdMembers.append(tag);
    }
    tr.append(tdKey, tdOff, tdMembers);
    cb.append(tr);
  }
  classTable.append(cb);
  const classWrap = document.createElement('details');
  classWrap.open = true;
  const classSummary = document.createElement('summary');
  classSummary.textContent = '候选类对共享偏移的选中值与成员';
  classWrap.append(classSummary, classTable);
  host.append(classWrap);

  // 例外与锁定清单
  const protect = document.createElement('div');
  protect.className = 'protect-lists';
  const excBox = document.createElement('div');
  excBox.append(Object.assign(document.createElement('h4'), {textContent: `普通例外（${solution.exceptions.length}，只保留原偏移）`}));
  if (!solution.exceptionPairs.length) excBox.append(Object.assign(document.createElement('p'), {className:'plan-empty', textContent:'无'}));
  for (const p of solution.exceptionPairs) {
    const line = document.createElement('p');
    line.className = 'protect-item';
    line.append(chip(`${p.left}${p.right} = ${p.value}`, 'chip-exc'));
    excBox.append(line);
  }
  const lockBox = document.createElement('div');
  lockBox.append(Object.assign(document.createElement('h4'), {textContent: `不可变手调（${solution.locked.length}，显式零同样锁定）`}));
  for (const p of solution.locked) {
    const line = document.createElement('p');
    line.className = 'protect-item';
    line.append(chip(`${p.left}${p.right} = ${p.value}`, 'chip-lock'));
    lockBox.append(line);
  }
  protect.append(excBox, lockBox);
  host.append(protect);
}

function renderSheet() {
  const sheet = $('merge-sheet');
  const contactLine = $('merge-contacts');
  const tag = $('merge-mode-tag');
  const saveBtn = $('merge-save');
  const {raw, solution, font} = state;
  const useMerged = $('merge-mode').checked && solution.ok && font;
  tag.textContent = solution.ok ? (useMerged ? '发布合并表' : '逐字旧表') : '原校样（冲突回退）';
  sheet.replaceChildren();
  contactLine.textContent = '';
  state.svg = null;
  saveBtn.disabled = true;

  if (!font) {
    const pre = document.createElement('pre');
    pre.className = 'merge-data-only';
    const lines = solution.ok ? solution.proof : solution.originalProof ?? [];
    pre.textContent = lines.map(l =>
      `第 ${l.row + 1} 行 ${l.text}\n  印宽 ${l.widthOld}${solution.ok ? ` → ${l.widthNew}` : ''}${l.maxWidth != null ? ` / 上限 ${l.maxWidth}` : ''} ${l.widthOk ? '✓' : '✗ 超宽'}`
    ).join('\n');
    sheet.append(pre);
    contactLine.textContent = '该案例只提供前进量、没有轮廓，故仅显示间距谱系；预览 SVG、碰墨与导出需完整轮廓字库。';
    return;
  }
  try {
    const text = raw.proof?.text ?? raw.text ?? '';
    const settings = {text, kerning: true, spacing: 1.15, size: 92, align: 'left'};
    const result = useMerged
      ? layout(font, {...settings, kerningLookup: kerningLookup(solution)})
      : layout(font, settings);
    const svg = proofSvg(result, $('merge-guides').checked);
    state.svg = svg;
    sheet.innerHTML = svg;
    saveBtn.disabled = false;
    const contacts = result.contacts ?? [];
    contactLine.textContent = contacts.length
      ? `碰墨检测与预览/导出共用当前实际间距：${contacts.length} 处相邻轮廓接触（${contacts.slice(0, 6).map(c => `第 ${c.row + 1} 行 ${c.pair}`).join('、')}${contacts.length > 6 ? ' 等' : ''}）。`
      : '碰墨检测与预览/导出共用当前实际间距：相邻轮廓没有接触。';
  } catch (error) {
    const p = document.createElement('p');
    p.className = 'sheet-error';
    p.textContent = `校样渲染失败：${error.message}`;
    sheet.append(p);
  }
}

function renderLineage() {
  const edgeBody = $('merge-edges');
  const tokenBody = $('merge-tokens');
  edgeBody.replaceChildren();
  tokenBody.replaceChildren();
  const lines = state.solution.ok ? state.solution.proof : state.solution.originalProof ?? [];

  for (const line of lines) {
    for (const e of line.edges ?? []) {
      const tr = document.createElement('tr');
      const [label, cls] = PROVENANCE_LABEL[e.provenance] ?? ['—', ''];
      const mask = e.maskedClass
        ? `例外遮住类对 ${prettyClass(e.maskedClass.classKey)} = ${e.maskedClass.value}`
        : e.classKey ? prettyClass(e.classKey) : '—';
      const cells = [
        String(line.row + 1),
        `${e.left === ' ' ? '空格' : e.left}${e.right === ' ' ? '空格' : e.right}`,
        String(e.oldValue),
        String(e.newValue),
        `${e.change > 0 ? '+' : ''}${round1(e.change)}`,
      ];
      for (const v of cells) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
      const tdSrc = document.createElement('td');
      tdSrc.append(chip(label, cls));
      tr.append(tdSrc);
      const tdNote = document.createElement('td');
      tdNote.textContent = mask;
      if (e.maskedClass) tdNote.classList.add('mask-note');
      tr.append(tdNote);
      edgeBody.append(tr);
    }
    for (const t of line.tokens ?? []) {
      const tr = document.createElement('tr');
      const sign = t.deltaX > 0 ? '+' : '';
      for (const v of [String(line.row + 1), t.ch === ' ' ? '空格' : t.ch, round1(t.xOld), round1(t.xNew), `${sign}${round1(t.deltaX)}`, `${round1(t.adjustOld)} → ${round1(t.adjustNew)}`]) {
        const td = document.createElement('td'); td.textContent = v; tr.append(td);
      }
      if (Math.abs(t.deltaX) > 1e-9) tr.classList.add('token-pushed');
      tokenBody.append(tr);
    }
  }
}

export function initMergePanel() {
  $('merge-demo').onclick = () => loadCase(mergeCase, '内置复查案例');
  $('merge-conflict').onclick = () => loadCase(mergeConflictCase, '内置冲突案例');
  $('merge-upload').onchange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512000) { $('merge-status').textContent = '合并案例请控制在 512 KB 以内。'; return; }
    try {
      const raw = JSON.parse(await file.text());
      loadCase(raw, file.name);
    } catch (error) {
      $('merge-status').textContent = `案例 JSON 无法解析：${error.message}`;
    }
  };
  $('merge-mode').onchange = renderSheet;
  $('merge-guides').onchange = renderSheet;
  $('merge-save').onclick = () => { if (state?.svg) saveProof(state.svg, 'merge-proof.svg'); };
  loadCase(mergeCase, '内置复查案例');
}
