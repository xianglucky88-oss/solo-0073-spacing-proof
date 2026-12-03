#!/usr/bin/env node
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve, dirname, basename, join} from 'node:path';
import {buildLabelEntries} from '../labels/run.js';
import {renderReportHtml} from '../labels/report.js';
import {cleanResult} from '../labels/serialize.js';

function parseArgs(argv) {
  const positional = [];
  let outDir = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' || argv[i] === '-o') {
      outDir = argv[++i];
    } else if (argv[i].startsWith('--out=')) {
      outDir = argv[i].slice('--out='.length);
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      return {help: true};
    } else {
      positional.push(argv[i]);
    }
  }
  return {file: positional[0] ?? null, outDir};
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.file) {
  console.log(`馆藏标签竖排分组排版

用法:
  node tools/label-layout.js <job.json> [--out <输出目录>]

job.json 可为单个任务对象或任务数组。未提供 font 时使用内置数字/标点矢量字库；
任务字段示例见 labels/sample-jobs.js。输出 proof/diagnostic SVG、horizontal SVG、
plate SVG（可行时）、result.json 和 report.html。`);
  process.exit(args.help ? 0 : 1);
}

const inputPath = resolve(args.file);
const raw = JSON.parse(await readFile(inputPath, 'utf8'));
const jobs = Array.isArray(raw) ? raw : [raw];
const outputRoot = resolve(args.outDir ?? join(dirname(inputPath), `${basename(inputPath).replace(/\.json$/i, '')}-label-output`));
await mkdir(outputRoot, {recursive: true});

const entries = buildLabelEntries(jobs);
const summary = [];

for (const entry of entries) {
  const {job, result} = entry;
  const id = String(job.id ?? 'label');
  const jobDir = join(outputRoot, id);
  await mkdir(jobDir, {recursive: true});
  await writeFile(join(jobDir, 'result.json'), JSON.stringify(cleanResult(result), null, 2), 'utf8');
  await writeFile(join(jobDir, 'horizontal.svg'), entry.horizontalSvg, 'utf8');
  if (result.ok) {
    await writeFile(join(jobDir, 'proof.svg'), entry.proofSvg, 'utf8');
    await writeFile(join(jobDir, 'plate.svg'), entry.plateSvg, 'utf8');
  } else {
    await writeFile(join(jobDir, 'diagnostic.svg'), entry.diagnosticSvg, 'utf8');
  }
  summary.push({id, ok: result.ok, code: result.code, score: result.ok ? result.solution.score : null, selected: result.ok ? result.solution.selectedGroupIds : []});
  console.log(`${result.ok ? '可行' : '无解'} ${id}: ${result.ok ? `优先值和 ${result.solution.score}，选组 ${result.solution.selectedGroupIds.join(', ') || '无'}` : result.diagnostics.map(d => d.message).join(' ')}`);
}

await writeFile(join(outputRoot, 'report.html'), renderReportHtml(entries), 'utf8');
await writeFile(join(outputRoot, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`\n输出目录：${outputRoot}`);
console.log(`报告：${join(outputRoot, 'report.html')}`);
if (summary.some(item => !item.ok)) process.exitCode = 2;
