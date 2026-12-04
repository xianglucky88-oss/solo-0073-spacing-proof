import {compileRouteProgram, routeFont, routeMetricTable} from './route-model.js';
import {checkInterval} from './interval-check.js';

export {routeFont, routeMetricTable};

/**
 * 整套路线求解。
 *
 * 图节点：小母稿 S、大母稿 L，以及每个中间档的每个试印批 (grade,batch)。
 * 边 = 沿字号轴相邻（允许跳过非必经档后跨越）的两个锚点；每条边都要通过
 * 【整个 u∈[0,1] 区间】的几何核查。
 *
 * 印厂规则：
 *  - 同一字号档只能选一个批次（节点），不能把 A 的首选批与 V 的首选批拼成一档；
 *  - 所选批次必须覆盖字标全部受约束字，且携带全部规定字偶；
 *  - 必经档必须选一个批；非必经档可整体跳过。
 * 偏好目标：所选各档中每个字对该批的偏好名次之和最小（首选=1，次选=2……），
 * 同分时保留档数更少者（体现“允许跳过非必经档”），再按路线 id 字典序定胜负。
 */

function batchAnchor(program, grade, batch) {
  const metrics = batch.metrics ?? (() => {
    // 批次未给竖向度量时，按全局字号参数在小/大母稿间均匀取值。
    const t = (grade.size - program.small.size) / (program.large.size - program.small.size);
    return {
      ascent: Math.round(program.small.metrics.ascent + (program.large.metrics.ascent - program.small.metrics.ascent) * t),
      descent: Math.round(program.small.metrics.descent + (program.large.metrics.descent - program.small.metrics.descent) * t),
    };
  })();
  return {size: grade.size, metrics, glyphs: batch.glyphs, pairs: batch.pairs, roles: batch.roles};
}

function preferenceRank(grade, ch, batchId) {
  const order = grade.prefer[ch];
  if (order) {
    const i = order.indexOf(batchId);
    if (i >= 0) return i + 1;
  }
  return (order?.length ?? 0) + 1;
}

function mergedRoles(a, b, chars) {
  return new Map(chars.map(ch => [ch, a.roles.get(ch) ?? b.roles.get(ch) ?? null]));
}

export function auditGradeAssignment(program, gradeId, picks) {
  const grade = program.grades.find(g => g.id === gradeId);
  if (!grade) throw Error(`未知档位 ${gradeId}`);
  const byChar = {};
  for (const ch of program.wordmark) {
    const batchId = picks[ch] ?? grade.prefer[ch]?.[0];
    if (!grade.batches.some(b => b.id === batchId)) throw Error(`档位 ${gradeId} 没有批次 ${batchId}`);
    byChar[ch] = batchId;
  }
  const distinct = [...new Set(Object.values(byChar))];
  const common = grade.batches.filter(b =>
    program.wordmark.every(ch => b.glyphs.has(ch)) &&
    program.requiredPairs.every(p => b.pairs.has(p.key)));
  return {
    gradeId, size: grade.size, picks: byChar, distinctBatches: distinct,
    mixed: distinct.length > 1,
    commonBatchIds: common.map(b => b.id),
    legalSingleBatch: distinct.length === 1 && common.some(b => b.id === distinct[0]),
    rule: '同一字号的中间稿只能选同一次试印批；规定字偶须随该批左右字同用。',
  };
}

export function firstChoiceAssignments(program) {
  const compiled = program?.small?.glyphs instanceof Map ? program : compileRouteProgram(program);
  return firstChoiceAssignmentsCompiled(compiled);
}

function firstChoiceAssignmentsCompiled(program) {
  return program.grades.map(g => {
    const picks = Object.fromEntries(program.wordmark.map(ch => [ch, g.prefer[ch]?.[0] ?? g.batches[0].id]));
    return auditGradeAssignment(program, g.id, picks);
  });
}

export function publishRoute(rawProgram, options = {}) {
  const program = compileRouteProgram(rawProgram);
  const chars = program.wordmark;
  const checkOptions = options.check ?? {};

  const start = {id: '__small__', kind: 'end', ref: 'small', which: 'small', size: program.small.size, anchor: program.small, cost: 0};
  const end = {id: '__large__', kind: 'end', ref: 'large', which: 'large', size: program.large.size, anchor: program.large, cost: 0};

  const gradeNodes = program.grades.flatMap(g => g.batches.map(b => {
    const coveredChars = chars.filter(ch => b.glyphs.has(ch));
    const missingChars = chars.filter(ch => !b.glyphs.has(ch));
    const missingPairs = program.requiredPairs.filter(p => !b.pairs.has(p.key)).map(p => p.key);
    const covered = missingChars.length === 0 && missingPairs.length === 0;
    const cost = chars.reduce((sum, ch) => sum + preferenceRank(g, ch, b.id), 0);
    return {
      id: `${g.id}/${b.id}`, kind: 'grade', ref: `${g.id}/${b.id}`,
      gradeId: g.id, grade: g, batchId: b.id, batch: b,
      size: g.size, anchor: batchAnchor(program, g, b), cost,
      covered, missingChars, missingPairs,
    };
  }));

  const edgeCache = new Map();
  function edgeReport(a, b) {
    const key = `${a.id}>${b.id}`;
    if (!edgeCache.has(key)) {
      const roles = mergedRoles(a.anchor, b.anchor, chars);
      const report = checkInterval(a.anchor, b.anchor, chars, {...checkOptions, roles});
      edgeCache.set(key, {from: a.ref, to: b.ref, fromSize: a.size, toSize: b.size, ...report});
    }
    return edgeCache.get(key);
  }

  // 记忆化搜索：按档位顺序决定“选一个覆盖批”或（仅非必经）跳过。
  const memo = new Map();
  function dp(gi, last) {
    if (gi === program.grades.length) {
      const rep = edgeReport(last, end);
      if (!rep.ok) return null;
      return {cost: 0, nodes: []};
    }
    const key = `${gi}|${last.id}`;
    if (memo.has(key)) return memo.get(key);
    const grade = program.grades[gi];
    const choices = [];
    if (!grade.mandatory) choices.push({node: null, cost: 0}); // 跳过非必经档
    for (const node of gradeNodes.filter(n => n.gradeId === grade.id && n.covered)) {
      const rep = edgeReport(last, node);
      if (rep.ok) choices.push({node, cost: node.cost});
    }
    let best = null;
    for (const choice of choices) {
      const nextLast = choice.node ?? last;
      const sub = dp(gi + 1, nextLast);
      if (!sub) continue;
      const cost = choice.cost + sub.cost;
      const nodes = choice.node ? [choice.node, ...sub.nodes] : sub.nodes;
      const retained = nodes.filter(n => n.kind === 'grade').length;
      const routeKey = nodes.map(n => n.ref).join('|');
      const candidate = {cost, retained, routeKey, nodes};
      if (!best || cost < best.cost ||
          (cost === best.cost && (retained < best.retained ||
           (retained === best.retained && routeKey < best.routeKey)))) {
        best = candidate;
      }
    }
    memo.set(key, best);
    return best;
  }

  const solution = dp(0, start);

  if (!solution) {
    return diagnose(program, gradeNodes, edgeReport, firstChoiceAssignments(program));
  }

  const pathNodes = [start, ...solution.nodes, end];
  const edgeReports = [];
  for (let i = 0; i < pathNodes.length - 1; i++) {
    edgeReports.push(edgeReport(pathNodes[i], pathNodes[i + 1]));
  }
  const decisions = program.grades.map(g => {
    const chosen = solution.nodes.find(n => n.gradeId === g.id);
    const allBatches = g.batches.map(b => {
      const node = gradeNodes.find(n => n.gradeId === g.id && n.batchId === b.id);
      return {
        batchId: b.id, covered: node.covered,
        missingChars: node.missingChars, missingPairs: node.missingPairs,
        preferenceCost: node.cost,
        ranks: Object.fromEntries(chars.map(ch => [ch, preferenceRank(g, ch, b.id)])),
      };
    });
    return {
      gradeId: g.id, size: g.size, mandatory: g.mandatory,
      selectedBatchId: chosen?.batchId ?? null,
      skipped: !chosen,
      batches: allBatches,
      reason: chosen
        ? `同档唯一满足全覆盖且全程几何通过的偏好最优批次（偏好名次合计 ${chosen.cost}）。`
        : '非必经档：跳过可在不破坏区间几何与偏好目标的情况下缩短路线。',
    };
  });

  const releaseId = program.releaseId ?? `REL-${program.id}-ROUTE`;
  const route = {
    id: `${program.id}-route`, releaseId, programId: program.id, program,
    cost: solution.cost,
    nodes: pathNodes.map(n => ({
      ref: n.ref, kind: n.kind, gradeId: n.gradeId ?? null, batchId: n.batchId ?? null,
      size: n.size, anchor: n.anchor,
    })),
    decisions, edgeReports,
    intervalOk: edgeReports.every(r => r.ok),
  };

  return {status: 'published', releaseId, route, program};
}

function diagnose(program, gradeNodes, edgeReport, firstChoices) {
  const conflicts = [];

  // 1) 批次共同覆盖冲突（印厂同批规则）。
  for (const g of program.grades) {
    const covered = gradeNodes.filter(n => n.gradeId === g.id && n.covered);
    if (covered.length === 0) {
      const perChar = Object.fromEntries(program.wordmark.map(ch => [
        ch, g.batches.filter(b => b.glyphs.has(ch)).map(b => ({
          batchId: b.id, rank: preferenceRank(g, ch, b.id),
          carriesPair: program.requiredPairs.every(p => b.pairs.has(p.key)),
        })),
      ]));
      const fc = firstChoices.find(a => a.gradeId === g.id);
      conflicts.push({
        kind: 'batch-coverage', gradeId: g.id, size: g.size, mandatory: g.mandatory,
        chars: program.wordmark,
        message: g.mandatory
          ? `必经档 ${g.id}（字号 ${g.size}）没有任何一次试印批能同时覆盖字标全部受约束字并携带规定字偶；各字首选分属不同批次（${JSON.stringify(fc?.picks ?? {})}），按印厂规则不能混批。`
          : `非必经档 ${g.id}（字号 ${g.size}）无共同批次。`,
        perChar, firstChoice: fc,
      });
    }
  }

  // 2) 整个字号区间的几何冲突：以直连小→大母稿的全程核查为主证据，
  //    另核查所有“覆盖合法”节点与其两端的边；单字批的缺字由覆盖冲突说明。
  const start = {id: '__small__', kind: 'end', ref: 'small', size: program.small.size, anchor: program.small};
  const end = {id: '__large__', kind: 'end', ref: 'large', size: program.large.size, anchor: program.large};
  const geometryEdges = [edgeReport(start, end)];
  for (const n of gradeNodes.filter(n => n.covered)) {
    geometryEdges.push(edgeReport(start, n));
    geometryEdges.push(edgeReport(n, end));
  }
  const seen = new Set();
  for (const rep of geometryEdges) {
    if (rep.ok) continue;
    for (const ev of rep.hardEvents) {
      if (ev.kind === 'missing-glyph' || ev.kind === 'topology') continue;
      const key = `${rep.from}>${rep.to}|${ev.kind}|${ev.ch}|${ev.u.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const win = rep.events.find(e => e.kind === 'collapse-window' && e.ch === ev.ch && Math.abs(e.u - ev.u) < 0.02)?.window;
      conflicts.push({
        kind: 'interval-geometry', edge: [rep.from, rep.to],
        chars: [ev.ch], eventKind: ev.kind, u: ev.u,
        interval: win ? [Math.round(win.size0 * 10) / 10, Math.round(win.size1 * 10) / 10]
                      : [Math.round(ev.size * 10) / 10, Math.round(ev.size * 10) / 10],
        message: `沿 ${rep.from}→${rep.to} 的整个插值区间，字「${ev.ch}」在字号约 ${ev.size?.toFixed?.(1) ?? ev.size} 处发生 ${ev.kind}${win ? `，坍缩窗口约 [${win.size0.toFixed(1)}, ${win.size1.toFixed(1)}]` : ''}。`,
        detail: ev.detail,
      });
    }
  }

  // 3) 汇总“哪些字在哪个字号区间不能兼顾”：以小→大母稿的整条 canonical 区间
  //    为准，把接触事件与坍缩窗口合并成连续字号区间（辅助边的明细仍在 conflicts）。
  const directRep = geometryEdges[0];
  const charRangeMap = new Map();
  for (const ev of directRep.hardEvents) {
    // 归属失效是孔圈接触的派生结果，区间以接触/自交事件与坍缩窗口为准。
    if (ev.kind === 'missing-glyph' || ev.kind === 'topology' || ev.kind === 'hole-ownership') continue;
    const win = directRep.events.find(e => e.kind === 'collapse-window' && e.ch === ev.ch && Math.abs(e.u - ev.u) < 0.02)?.window;
    const range = win ? [Math.round(win.size0 * 10) / 10, Math.round(win.size1 * 10) / 10]
                      : [Math.round(ev.size * 10) / 10, Math.round(ev.size * 10) / 10];
    if (!charRangeMap.has(ev.ch)) charRangeMap.set(ev.ch, []);
    charRangeMap.get(ev.ch).push(range);
  }
  const mergeRanges = (ranges) => {
    const sorted = ranges.map(r => [...r]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi] of sorted) {
      const last = merged.at(-1);
      if (last && lo <= last[1] + 4) last[1] = Math.max(last[1], hi);
      else merged.push([lo, hi]);
    }
    return merged.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]);
  };
  const summary = [...charRangeMap.entries()].map(([ch, ranges]) => ({ch, intervals: mergeRanges(ranges)}));

  return {
    status: 'blocked',
    conflicts,
    charIntervals: summary,
    firstChoiceMix: firstChoices.filter(a => a.mixed),
    previousRelease: program.previousRelease ?? null,
    message: program.previousRelease
      ? `没有共同发布路线：保留上一套已发布字样 ${program.previousRelease.id}，本次不发布新路线。`
      : '没有共同发布路线，且无上一套已发布字样可保留。',
  };
}

/** 便捷：发布并返回某字号下可直接排版的冻结字体（成功时）。 */
export function publishAndFont(rawProgram, size, fallback = '□') {
  const result = publishRoute(rawProgram);
  if (result.status !== 'published') return result;
  return {...result, font: routeFont(result.route, size, fallback)};
}
