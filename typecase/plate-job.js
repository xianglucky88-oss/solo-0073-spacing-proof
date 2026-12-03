// 制版作业：读取原字库 → 整理 → 策略裁剪 → 导出制版文件。
// 安全约定：
//  - 原字库文件只读，任何失败都不修改；
//  - 遇到超出可判容差的导入轮廓（PlateImportError 带接触区）或任何整理错误时，
//    不写新制版文件，上次制版文件 last.plate.json 保持原样；
//  - 成功时先写带时间戳的制版文件，再原子替换 last.plate.json。

import {readFile, writeFile, mkdir, rename} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {normalizePlateFont} from './plate-normalize.js';
import {applySmallFacePolicy} from './plate-policy.js';
import {scanOverprint} from './plate-overprint.js';
import {buildPlateDocument} from './plate-export.js';

export async function readJsonFile(path) {
  return JSON.parse((await readFile(path, 'utf8')).toString());
}

// 计算文件字节哈希（检查脚本用于验证原字库/上次制版文件未被改动）。
export async function hashFile(path) {
  const buf = await readFile(path);
  return createHash('sha256').update(buf).digest('hex');
}

export async function runPlateJob(config) {
  const {
    libraryPath,
    plateDir,
    approvalsPath = null,
    policy = {},
    options = {},
    now = new Date(),
  } = config;
  const lastPlatePath = join(plateDir, 'last.plate.json');

  // 1) 原字库只读载入。
  let rawFont;
  try {
    rawFont = JSON.parse((await readFile(libraryPath, 'utf8')).toString());
  } catch (error) {
    return {ok: false, stage: 'read-library', error: error.message, code: 'LIBRARY_UNREADABLE', zones: [], libraryPath, lastPlatePath};
  }

  // 2) 整理（含超出可判容差守卫，失败带接触区）。
  let plateFont;
  try {
    plateFont = normalizePlateFont(rawFont, options);
  } catch (error) {
    return {
      ok: false,
      stage: 'normalize',
      error: error.message,
      code: error.name === 'PlateImportError' ? 'CONTACT_BEYOND_JUDGE_TOLERANCE' : 'NORMALIZE_FAILED',
      zones: error.zones ?? [],
      libraryPath,
      lastPlatePath,
      preserved: {libraryPath, lastPlatePath},
    };
  }

  // 3) 工艺员审批与小面策略。
  let approvals = policy.approvals ?? [];
  if (approvalsPath) {
    try {
      const parsed = JSON.parse((await readFile(approvalsPath, 'utf8')).toString());
      approvals = Array.isArray(parsed) ? parsed : (parsed.approvals ?? []);
    } catch (error) {
      return {ok: false, stage: 'read-approvals', error: error.message, code: 'APPROVALS_UNREADABLE', zones: [], libraryPath, lastPlatePath};
    }
  }
  const policyResult = applySmallFacePolicy(plateFont, {...policy, approvals, ...options});

  // 4) 套印接触扫描与导出文档。
  const audit = scanOverprint(policyResult.plateFont);
  const document = buildPlateDocument(policyResult.plateFont, {
    policyResult, audit, rawFont, options, createdAt: now.toISOString(),
  });

  // 5) 落盘：时间戳文件 + 原子更新 last。
  await mkdir(plateDir, {recursive: true});
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const hash = createHash('sha1').update(JSON.stringify(document)).digest('hex').slice(0, 8);
  const platePath = join(plateDir, `plate-${stamp}-${hash}.json`);
  const bytes = `${JSON.stringify(document, null, 2)}\n`;
  await writeFile(platePath, bytes);
  const tmpPath = join(dirname(lastPlatePath), `.last.plate.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tmpPath, bytes);
  await rename(tmpPath, lastPlatePath);

  return {ok: true, platePath, lastPlatePath, document, policyResult, audit};
}
