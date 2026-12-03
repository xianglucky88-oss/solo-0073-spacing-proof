import {prepareJob} from './model.js';
import {
  placeGroup,
  placeSingleton,
  blockGeometryIssues,
  blocksContact,
} from './geometry.js';

const fmt = value => (Math.abs(value) < 0.005 ? '0' : Number(value).toFixed(2));

function groupPositionLabel(model, group) {
  const column = model.columns.find(column => column.id === group.columnId);
  return `组 ${group.id}（${column.id} 原文第 ${group.start + 1}–${group.end} 位「${group.chars.join('')}」${group.required ? '，必须成组' : `，优先值 ${group.priority}`}）`;
}

function tokenPositionLabel(model, tokenId) {
  const token = model.tokenIndex.get(tokenId);
  if (!token) return tokenId;
  return `${token.columnId} 原文第 ${token.sourceIndex + 1} 位「${token.ch}」`;
}

function findRequiredConflicts(model) {
  const owners = new Map();
  const diagnostics = [];
  for (const group of model.groups.filter(group => group.required)) {
    for (const tokenId of group.memberIds) {
      const previous = owners.get(tokenId);
      if (previous && previous.id !== group.id) {
        diagnostics.push({
          code: 'mutually-obstructing-required-groups',
          severity: 'error',
          tokenId,
          token: model.tokenIndex.get(tokenId) ? {
            columnId: model.tokenIndex.get(tokenId).columnId,
            sourceIndex: model.tokenIndex.get(tokenId).sourceIndex,
            ch: model.tokenIndex.get(tokenId).ch,
          } : null,
          groups: [previous.id, group.id],
          message: `无解：必选 ${groupPositionLabel(model, previous)} 与 ${groupPositionLabel(model, group)} 共用 ${tokenPositionLabel(model, tokenId)}；每个字符最多属于一组，两个原文组互相妨碍。`,
        });
      } else {
        owners.set(tokenId, group);
      }
    }
  }
  return diagnostics;
}

function finalizePlan(column, blocks, selectedGroups, score, mask, model) {
  const issues = [];
  for (const block of blocks) {
    issues.push(...blockGeometryIssues(block, column, model.plate));
  }
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      if (blocksContact(blocks[i], blocks[j])) {
        issues.push({
          code: 'same-column-ink-contact',
          columnId: column.id,
          blocks: [blocks[i].id, blocks[j].id],
          tokenIds: [blocks[i].tokenIds, blocks[j].tokenIds],
          message: `物理限制：${column.id} 竖向邻格墨迹接触（${blocks[i].tokenIds.join(', ')} ↔ ${blocks[j].tokenIds.join(', ')}），竖向推进格距不足。`,
        });
      }
    }
  }
  return {
    columnId: column.id,
    blocks,
    selectedGroupIds: selectedGroups.map(group => group.id),
    selectedGroups,
    score,
    tieMask: mask,
    slotCount: blocks.length,
    issues,
    valid: issues.length === 0,
  };
}

export function enumerateColumnPlans(model, column, mustSelectIds = [], options = {}) {
  const must = new Set(mustSelectIds);
  const forceRequired = options.forceRequired !== false;
  const plans = [];
  const tokens = column.tokens;

  function walk(index, slotIndex, blocks, selectedGroups, score, mask) {
    if (index >= tokens.length) {
      plans.push(finalizePlan(column, blocks, selectedGroups, score, mask, model));
      return;
    }

    const token = tokens[index];
    const group = model.groupsByColumnStart.get(`${column.id}:${index}`);
    const forcedGroup = Boolean(group && ((group.required && forceRequired) || must.has(group.id)));

    // 不把当前字符与下一位成组：未入组数字按竖体逐格推进。
    if (!forcedGroup) {
      const block = placeSingleton(token, slotIndex, column, model);
      walk(index + 1, slotIndex + 1, [...blocks, block], selectedGroups, score, mask);
    }

    // 把相邻两位作为一个横排字偶组，只占一个竖格。
    if (group) {
      const block = placeGroup(group, slotIndex, column, model);
      walk(
        index + 2,
        slotIndex + 1,
        [...blocks, block],
        [...selectedGroups, group],
        score + (group.required ? 0 : group.priority),
        mask | model.tieMaskOf(group),
      );
    }
  }

  walk(0, 0, [], [], 0, 0n);
  return plans;
}

export function representativeGroupBlock(model, groupId) {
  const group = model.groups.find(item => item.id === groupId);
  if (!group) throw new Error(`未知组 ${groupId}`);
  const column = model.columns.find(item => item.id === group.columnId);
  const plans = enumerateColumnPlans(model, column, [groupId])
    .filter(plan => plan.selectedGroupIds.includes(groupId));
  const plan = plans[0] ?? enumerateColumnPlans(model, column, []).find(candidate =>
    candidate.blocks.some(block => block.groupId === groupId),
  );
  if (!plan) return null;
  return {
    plan,
    block: plan.blocks.find(block => block.groupId === groupId) ?? null,
  };
}

function contactEvidence(blockA, blockB, columnA, columnB) {
  return {
    code: 'cross-column-ink-contact',
    severity: 'error',
    columns: [columnA.id, columnB.id],
    a: {
      blockId: blockA.id,
      columnId: blockA.columnId,
      groupId: blockA.groupId ?? null,
      tokenIds: blockA.tokenIds,
      chars: blockA.chars.join(''),
      orientation: blockA.orientation.code,
      bounds: blockA.bounds,
    },
    b: {
      blockId: blockB.id,
      columnId: blockB.columnId,
      groupId: blockB.groupId ?? null,
      tokenIds: blockB.tokenIds,
      chars: blockB.chars.join(''),
      orientation: blockB.orientation.code,
      bounds: blockB.bounds,
    },
    message: `物理限制：${blockLabel(blockA)} 与相邻列 ${blockLabel(blockB)} 的实际墨迹相碰；列距和整版边界不能容纳该组位置。`,
  };
}

function blockLabel(block) {
  const source = block.tokenIds.map(id => {
    const token = modelToken(block);
    return token ? `${token.ch}@${token.sourceIndex + 1}` : id;
  }).join('+');
  if (block.kind === 'group') return `${block.groupId}「${block.chars.join('')}」（原文位置 ${block.sourceIndices.map(i => i + 1).join('–')}，${source}）`;
  const orientation = block.orientation.code === 'cw' || block.orientation.code === 'ccw'
    ? `，标点按字库${block.orientation.label}`
    : '';
  return `字符「${block.chars[0]}」（原文第 ${block.sourceIndices[0] + 1} 位${orientation}）`;
}

function modelToken(block) {
  // block 不直接保留 model；调用处可通过全局 token map 无法访问。这里仅在 evidence 构造后由 message 生成器替换。
  return null;
}

function issueDiagnostic(model, column, issue) {
  if (issue.code === 'ink-outside-column') {
    const overflowParts = Object.entries(issue.overflowMm)
      .map(([side, value]) => `${{left: '左', right: '右', top: '上', bottom: '下'}[side]}溢 ${fmt(value)}mm`)
      .join('、');
    const groupText = issue.groupId
      ? groupPositionLabel(model, model.groups.find(group => group.id === issue.groupId))
      : tokenPositionLabel(model, issue.tokenIds[0]);
    return {
      ...issue,
      severity: 'error',
      message: `物理限制：${groupText} 的实际墨迹越过原列界 ${column.id}=[x ${fmt(column.rect.x)}, y ${fmt(column.rect.y)}, 宽 ${fmt(column.rect.width)}, 高 ${fmt(column.rect.height)}]mm；${overflowParts}。`,
    };
  }
  if (issue.code === 'ink-outside-plate') {
    return {
      ...issue,
      severity: 'error',
      message: `物理限制：${issue.groupId ? groupPositionLabel(model, model.groups.find(g => g.id === issue.groupId)) : tokenPositionLabel(model, issue.tokenIds[0])} 的墨迹越出整版 ${fmt(model.plate.width)}×${fmt(model.plate.height)}mm。`,
    };
  }
  return {...issue, severity: 'error', message: issue.message};
}

function dedupeDiagnostics(diagnostics) {
  const seen = new Set();
  const result = [];
  for (const diagnostic of diagnostics) {
    const key = JSON.stringify({
      code: diagnostic.code,
      groups: diagnostic.groups ?? null,
      tokenId: diagnostic.tokenId ?? null,
      issue: diagnostic.code.startsWith('ink-') ? {
        columnId: diagnostic.columnId,
        groupId: diagnostic.groupId,
        tokenIds: diagnostic.tokenIds,
        overflowMm: diagnostic.overflowMm ?? null,
      } : null,
      contact: diagnostic.code === 'cross-column-ink-contact'
        ? [diagnostic.a?.tokenIds, diagnostic.b?.tokenIds].map(x => [...x].sort()).join('|')
        : null,
    });
    if (!seen.has(key)) {
      seen.add(key);
      result.push(diagnostic);
    }
  }
  return result;
}

function collectAllCrossContacts(model, plansByColumn) {
  const contacts = [];
  for (let i = 0; i < model.columns.length; i += 1) {
    for (let j = i + 1; j < model.columns.length; j += 1) {
      const columnA = model.columns[i];
      const columnB = model.columns[j];
      for (const planA of plansByColumn.get(columnA.id) ?? []) {
        for (const planB of plansByColumn.get(columnB.id) ?? []) {
          for (const blockA of planA.blocks) {
            for (const blockB of planB.blocks) {
              if (blocksContact(blockA, blockB)) {
                contacts.push(contactEvidence(blockA, blockB, columnA, columnB));
              }
            }
          }
        }
      }
    }
  }
  return contacts;
}

function buildDiagnostics(model, plansByColumn, crossContacts, mustSelect) {
  const diagnostics = [];
  for (const column of model.columns) {
    const plans = plansByColumn.get(column.id) ?? [];
    const relevant = plans.filter(plan => [...mustSelect].every(id => plan.selectedGroupIds.includes(id)));
    const sourcePlans = relevant.length ? relevant : plans;
    for (const plan of sourcePlans) {
      for (const issue of plan.issues) diagnostics.push(issueDiagnostic(model, column, issue));
    }
  }
  const allContacts = [...crossContacts, ...collectAllCrossContacts(model, plansByColumn)];
  for (const contact of allContacts) {
    // contactEvidence 已带消息，但 blockLabel 缺少 model 上下文；用 source 信息重建可读消息。
    const a = contact.a;
    const b = contact.b;
    const describe = side => {
      const column = model.columns.find(c => c.id === side.columnId);
      const position = side.tokenIds.map(id => model.tokenIndex.get(id)?.sourceIndex ?? '?').map(i => Number.isInteger(i) ? i + 1 : i);
      if (side.groupId) {
        const group = model.groups.find(g => g.id === side.groupId);
        return `${groupPositionLabel(model, group)}（列 ${column.id}，竖格槽位 ${side.bounds ? '' : ''}${contactSlot(side)}，原文位置 ${position.join('–')}）`;
      }
      const token = model.tokenIndex.get(side.tokenIds[0]);
      const turn = model.turns[token?.ch];
      const turnText = turn && turn !== 'upright' ? `，字库转向 ${turn === 'cw' || turn === 90 ? '顺时针 90°' : '逆时针 90°'}` : '';
      return `标点/字符「${side.chars}」（列 ${column.id} 原文第 ${position[0]} 位${turnText}）`;
    };
    diagnostics.push({
      ...contact,
      message: `物理限制：${describe(a)} 与相邻列的 ${describe(b)} 实际轮廓相碰；给定列距下不能同时保住该组和相邻列墨迹。`,
    });
  }
  const unique = dedupeDiagnostics(diagnostics);
  if (!unique.length) {
    unique.push({
      code: 'no-feasible-combination',
      severity: 'error',
      message: '所有组选择与列内排版组合都不满足列高、原列界、整版边界或相邻列不碰撞约束。',
    });
  }
  return unique;
}

function contactSlot(side) {
  return '';
}

export function solveModel(model, options = {}) {
  const force = new Set(options.force ?? []);
  for (const id of force) {
    if (!model.groups.some(group => group.id === id)) throw new Error(`强制组不存在：${id}`);
  }

  const requiredConflicts = findRequiredConflicts(model);
  if (requiredConflicts.length) {
    return {ok: false, code: 'mandatory-group-conflict', diagnostics: dedupeDiagnostics(requiredConflicts)};
  }

  const mustSelect = new Set(model.groups.filter(group => group.required).map(group => group.id));
  for (const id of force) mustSelect.add(id);

  const plansByColumn = new Map();
  for (const column of model.columns) {
    const columnMust = [...mustSelect].filter(id =>
      model.groups.find(group => group.id === id)?.columnId === column.id,
    );
    const allPlans = enumerateColumnPlans(model, column, columnMust);
    // 强制组（必选或审计中的“假设选择”）必须出现在本列候选方案中；
    // 与强制组争用字符的其他分支会在过滤中排除。其他列不受本列强制组过滤。
    const plans = allPlans.filter(plan => columnMust.every(id => plan.selectedGroupIds.includes(id)));
    plansByColumn.set(column.id, plans);
  }

  const crossContacts = [];
  let best = null;
  let combinationsEvaluated = 0;

  function dfs(columnIndex, chosenPlans, blocks, score, tieMask) {
    if (columnIndex === model.columns.length) {
      combinationsEvaluated += 1;
      if (!best || score > best.score || (score === best.score && tieMask > best.tieMask)) {
        best = {plans: [...chosenPlans], blocks, score, tieMask};
      }
      return;
    }

    const column = model.columns[columnIndex];
    for (const plan of plansByColumn.get(column.id)) {
      if (!plan.valid) continue;
      const collisions = [];
      for (const block of plan.blocks) {
        for (const oldBlock of blocks) {
          if (blocksContact(block, oldBlock)) {
            const oldColumn = model.columns.find(c => c.id === oldBlock.columnId);
            const newColumn = column;
            collisions.push(contactEvidence(block, oldBlock, newColumn, oldColumn));
          }
        }
      }
      if (collisions.length) {
        crossContacts.push(...collisions);
        continue;
      }
      dfs(
        columnIndex + 1,
        [...chosenPlans, plan],
        [...blocks, ...plan.blocks],
        score + plan.score,
        tieMask | plan.tieMask,
      );
    }
  }

  dfs(0, [], [], 0, 0n);

  if (!best) {
    return {
      ok: false,
      code: 'no-feasible-layout',
      diagnostics: buildDiagnostics(model, plansByColumn, crossContacts, mustSelect),
      plansByColumn,
      combinationsEvaluated,
    };
  }

  const planByColumn = Object.fromEntries(best.plans.map(plan => [plan.columnId, plan]));
  const selectedGroupIds = best.plans.flatMap(plan => plan.selectedGroupIds);
  const solution = {
    score: best.score,
    tieMask: best.tieMask,
    tieMaskText: best.tieMask.toString(),
    selectedGroupIds,
    selectedGroups: model.groups.filter(group => selectedGroupIds.includes(group.id)),
    planByColumn,
    blocks: best.blocks,
    slotCounts: Object.fromEntries(best.plans.map(plan => [plan.columnId, plan.slotCount])),
    combinationsEvaluated,
  };
  return {ok: true, code: 'ok', solution, diagnostics: []};
}

function auditEntry(model, group, mainResult) {
  const selected = mainResult.solution.selectedGroupIds.includes(group.id);
  if (selected) {
    return {
      groupId: group.id,
      status: group.required ? 'required-selected' : 'selected',
      priority: group.priority,
      required: group.required,
      reason: group.required ? '必选组已保留。' : `候选组已选，优先值 ${group.priority} 计入总和。`,
    };
  }

  const conflicts = model.groups.filter(other =>
    mainResult.solution.selectedGroupIds.includes(other.id) &&
    other.memberIds.some(id => group.memberIds.includes(id)),
  );
  const forced = solveModel(model, {force: [group.id]});
  const base = {
    groupId: group.id,
    priority: group.priority,
    required: group.required,
    sourceOrder: model.sourceOrderGroups.indexOf(group),
    conflictsWithSelected: conflicts.map(other => other.id),
  };

  if (!forced.ok) {
    return {
      ...base,
      status: 'physical-rejected',
      reasonCode: forced.code,
      reason: `强制选择该组后无可行排版：${forced.diagnostics.map(d => d.message).join(' ')}`,
      diagnostics: forced.diagnostics,
    };
  }

  const forcedScore = forced.solution.score;
  const mainScore = mainResult.solution.score;
  const tieWins = forcedScore === mainScore && forced.solution.tieMask < mainResult.solution.tieMask;
  if (conflicts.length) {
    return {
      ...base,
      status: tieWins ? 'not-selected-tie' : 'not-selected-conflict',
      reasonCode: tieWins ? 'source-order-tie' : 'character-contention',
      reason: tieWins
        ? `与已选组 ${conflicts.map(other => other.id).join('、')} 共用原文数字，且优先值总和并列；按原文组起点顺序选择起点更早的 ${conflicts[0].id}。强制本组的最优优先值为 ${forcedScore}。`
        : `与已选组 ${conflicts.map(other => other.id).join('、')} 共用原文数字；每字符最多一组。强制本组的最优优先值为 ${forcedScore}，主解为 ${mainScore}。`,
      forcedScore,
    };
  }
  if (forcedScore < mainScore) {
    return {
      ...base,
      status: 'not-selected-score',
      reasonCode: 'lower-priority',
      reason: `未获选：选择该组后的最高优先值总和为 ${forcedScore}，低于最优解 ${mainScore}。`,
      forcedScore,
    };
  }
  if (forcedScore === mainScore && forced.solution.tieMask < mainResult.solution.tieMask) {
    return {
      ...base,
      status: 'not-selected-tie',
      reasonCode: 'source-order-tie',
      reason: `优先值总和并列；按原文组起点顺序，选择起点更早的组。`,
      forcedScore,
    };
  }
  return {
    ...base,
    status: 'not-selected',
    reasonCode: 'optimization',
    reason: '未进入全局最优组合。',
    forcedScore,
  };
}

export function attachAudit(model, result) {
  if (!result.ok) return result;
  result.audit = model.sourceOrderGroups.map(group => auditEntry(model, group, result));
  return result;
}

export function solveLabelJob(rawJob, options = {}) {
  const model = prepareJob(rawJob);
  const result = solveModel(model, options);
  result.model = model;
  return attachAudit(model, result);
}
