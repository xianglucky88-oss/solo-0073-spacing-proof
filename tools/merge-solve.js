#!/usr/bin/env node
/*
 * 字偶合并求解 CLI：
 *   node tools/merge-solve.js <案例.json> [--out 结果.json]
 * 案例可以是扁平合并规格，也可以是带 merge 字段的完整轮廓字库 JSON。
 * 无解时以退出码 2 输出 { ok:false, conflicts:[...] }，原校样不受影响。
 */
import {readFile, writeFile} from 'node:fs/promises';
import {solveMerge, solutionToJSON} from '../typecase/merge.js';

const argv = process.argv.slice(2);
const file = argv.find(a => !a.startsWith('--'));
const outIndex = argv.indexOf('--out');
const outFile = outIndex >= 0 ? argv[outIndex + 1] : null;
if (!file) {
  console.error('用法：node tools/merge-solve.js <案例.json> [--out 结果.json]');
  process.exit(64);
}
const raw = JSON.parse(await readFile(file, 'utf8'));
const result = solveMerge(raw);
const payload = result.ok ? solutionToJSON(result) : {
  ok: false,
  reason: result.reason,
  conflicts: result.conflicts ?? [],
  originalProof: (result.originalProof ?? []).map(line => ({
    row: line.row, text: line.text, widthOld: line.widthOld, maxWidth: line.maxWidth, widthOk: line.widthOk,
  })),
};
const text = JSON.stringify(payload, null, 2);
if (outFile) await writeFile(outFile, `${text}\n`, 'utf8');
else process.stdout.write(`${text}\n`);
if (!result.ok) process.exitCode = 2;
