// 制版样本核对（可独立运行：node tools/plate-check.js；也被 preview-check 的 plate 场景调用）。
// 覆盖：
//  1) 规定样本三构造（环带穿二次曲线 / 同边异向留孔 / 曲线切点相碰）；
//  2) 整理墨迹与原稿奇偶填充逐点+面积一致（除已批准删除小面）；
//  3) 输出环无自交、无重走，内孔与外圈归属正确，点触分刀，共边消去；
//  4) 小面删除三条件与受影响字形标记；
//  5) 套印扫描区分“扫过已消去共边”与“接触保留孔边”；
//  6) 导出逐字内外圈与先切孔顺序；
//  7) 超容差导入定位接触区，并保留原字库与上次制版文件；
//  8) 产出 plate-out/ 下的制版 JSON 与核对校样 SVG。

import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import {compileFont} from '../typecase/font.js';
import {demo} from '../typecase/demo.js';
import {normalizePlateFont, normalizeGlyph, validateSimpleRing} from '../typecase/plate-normalize.js';
import {applySmallFacePolicy, listSmallFaceCandidates} from '../typecase/plate-policy.js';
import {scanOverprint} from '../typecase/plate-overprint.js';
import {buildPlateDocument} from '../typecase/plate-export.js';
import {plateProofSvg} from '../typecase/plate-proof-svg.js';
import {runPlateJob, hashFile} from '../typecase/plate-job.js';
import {verifyGlyphFill, scanlineArea} from '../typecase/plate-verify.js';
import {flattenGlyphContours} from '../typecase/plate-flatten.js';
import {segmentsIntersect, parityAt, makeProbes} from '../typecase/plate-geo.js';
import {
  plateSampleFont, plateSamplePolicy, badToleranceFont, engineerApproval,
  TANGENT_POINT, HOLE_CONTACT_POINT,
} from '../typecase/plate-sample.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const OUT_DIR = resolve(here, '..', 'plate-out');
const log = (...a) => { if (runPlateCheck.verbose) console.log(...a); };

const closeTo = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

function commonPoints(ringA, ringB, eps = 1e-6) {
  const out = [];
  for (const p of ringA) for (const q of ringB) {
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= eps) out.push(p);
  }
  return out;
}

// 求两环所有段相交的去重接触站点（同一物理点在多对邻边处只算一处）。
function ringCrossSites(ringA, ringB, clusterEps = 1e-4) {
  const pts = [];
  for (let i = 0; i < ringA.length; i++) {
    const a = ringA[i], b = ringA[(i + 1) % ringA.length];
    for (let j = 0; j < ringB.length; j++) {
      const c = ringB[j], d = ringB[(j + 1) % ringB.length];
      if (!segmentsIntersect(a, b, c, d, 1e-9)) continue;
      const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
      const den = r[0] * s[1] - r[1] * s[0];
      const qp = [c[0] - a[0], c[1] - a[1]];
      if (Math.abs(den) > 1e-12) {
        const t = Math.max(0, Math.min(1, (qp[0] * s[1] - qp[1] * s[0]) / den));
        pts.push([a[0] + t * r[0], a[1] + t * r[1]]);
      } else {
        // 共线/端点相触：收集四个端点中相互重合者。
        for (const p of [a, b]) for (const q of [c, d]) if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= clusterEps) pts.push(p);
      }
    }
  }
  const sites = [];
  for (const p of pts) {
    const hit = sites.find(s => Math.hypot(s[0] - p[0], s[1] - p[1]) <= clusterEps);
    if (hit) { hit[2]++; } else sites.push([p[0], p[1], 1]);
  }
  return sites.map(s => [s[0], s[1]]);
}

const TARGETED = {
  '孔': [
    [[579.2, 540], 1], [[580.8, 540], 1], // 重走桥两侧：桥已消去，两侧皆墨
    [[580, 360], 0],                        // 真实内孔
    [[480, 540], 1], [[500, 300], 1], [[580, 700], 0],
  ],
  '共': [
    [[499, 300], 1], [[501, 300], 1], // 共边两侧同属墨区
    [[500, 90], 0], [[500, 510], 0],
  ],
  '切': [
    [[200, 140], 1], [[450, 400], 1], // 两块各自内部
    [[450, 290], 0], [[300, 400], 0], // 块间空隙
  ],
  '套': [
    [[500, 500], 0],  // 保留孔心
    [[200, 500], 1],  // 外框墨区
    [[500, 330], 1],  // 孔内三角墨块
    [[500, 200], 1],
  ],
  '小': [
    [[715, 715], 1], [[715, 415], 1], [[315, 715], 1],
    [[170, 145], 1], [[750, 150], 1],
    [[170, 170], 0], [[170, 100], 1],
  ],
  '版': [
    [[579.2, 540], 1], [[580.8, 540], 1], [[580, 360], 0],
    [[1000, 400], 1], [[900, 160], 1], [[200, 340], null],
  ],
  '□': [[[300, 300], 0], [[300, 60], 1]],
};

export async function runPlateCheck(options = {}) {
  runPlateCheck.verbose = options.verbose !== false;
  const report = {sections: []};
  const section = async (name, fn) => {
    try { await fn(); report.sections.push({name, ok: true}); log(`  ✓ ${name}`); }
    catch (e) { report.sections.push({name, ok: false, error: e.message}); throw e; }
  };

  // 0) 样本字库同时满足既有字库合同（可被 compileFont 编译）。
  await section('样本字库兼容既有编译合同', () => {
    const font = compileFont(plateSampleFont);
    assert.equal(font.glyphs.size, plateSampleFont.glyphs.length);
    assert.ok(font.glyphs.has('版') && font.glyphs.has('小'));
  });

  // 1) 整理整部样本字库（超容差守卫不得误伤规定样本）。
  const plate = normalizePlateFont(plateSampleFont, plateSamplePolicy);
  const glyph = ch => plate.glyphs.find(g => g.ch === ch);
  await section('三构造样本整理成功且全部输出环简单无自交', () => {
    for (const g of plate.glyphs) {
      for (const r of g.rings) {
        assert.ok(r.valid, `「${g.ch}」${r.id} 环不简单：${r.issues.join('；')}`);
        assert.deepEqual(validateSimpleRing(r.points), []);
        assert.ok(r.inkOnLeft, `「${g.ch}」${r.id} 墨侧方向错误`);
      }
    }
    assert.equal(glyph('版').rings.length, 9);
    assert.equal(glyph('版').blocks.length, 8);
  });

  // 1b) 通用回归：既有内置字库、单轮廓蝴蝶结自交、重叠方块奇偶差。
  await section('通用几何回归：demo 字库/蝴蝶结自交/重叠奇偶差', () => {
    const demoPlate = normalizePlateFont(demo, plateSamplePolicy);
    const demoO = demoPlate.glyphs.find(g => g.ch === 'O');
    assert.equal(demoO.rings.length, 2);
    const demoOHole = demoO.rings.find(r => r.role === 'hole');
    assert.ok(demoOHole && demoOHole.ownerId === demoO.rings.find(r => r.role === 'outer').id);
    assert.ok(demoPlate.glyphs.find(g => g.ch === ' ').rings.length === 0);
    for (const g of demoPlate.glyphs) for (const r of g.rings) assert.ok(r.valid);

    const bow = {ch: '弓', advance: 100, contours: [
      [['M', 0, 0], ['L', 100, 100], ['L', 0, 100], ['L', 100, 0]],
    ]};
    const bowG = normalizeGlyph(bow, plateSamplePolicy);
    assert.equal(bowG.rings.length, 2);
    assert.ok(bowG.rings.every(r => r.role === 'outer' && r.valid && closeTo(Math.abs(r.area), 2500, 1e-6)));
    const bowV = verifyGlyphFill(bow, bowG, {probeCount: 3000});
    assert.equal(bowV.probeMismatches, 0);

    const overlap = {ch: '叠', advance: 100, contours: [
      [['M', 0, 0], ['L', 60, 0], ['L', 60, 60], ['L', 0, 60]],
      [['M', 40, 0], ['L', 100, 0], ['L', 100, 60], ['L', 40, 60]],
    ]};
    const ovG = normalizeGlyph(overlap, plateSamplePolicy);
    assert.equal(ovG.rings.length, 2);
    assert.ok(ovG.rings.every(r => closeTo(Math.abs(r.area), 2400, 1e-6) && r.valid));
    assert.equal(verifyGlyphFill(overlap, ovG, {probeCount: 3000}).probeMismatches, 0);
  });

  // 2) 墨迹一致性：逐点奇偶 + 扫描线面积 + 定点语义。
  const fillReports = [];
  await section('整理墨迹与原稿奇偶填充一致（探针/面积/定点）', () => {
    for (const g of plate.glyphs) {
      const gr = plateSampleFont.glyphs.find(x => x.ch === g.ch);
      const v = verifyGlyphFill(gr, g, {...plateSamplePolicy, probeCount: 2600, targeted: TARGETED[g.ch] ?? []});
      fillReports.push(v);
      assert.equal(v.probeMismatches, 0, `「${g.ch}」${v.probeMismatches} 个探针奇偶不一致：${JSON.stringify(v.mismatchSamples)}`);
      assert.ok(v.targetedFailed.length === 0, `「${g.ch}」定点核对失败：${JSON.stringify(v.targetedFailed)}`);
      assert.ok(v.areaRelDiff < 0.005, `「${g.ch}」面积相对偏差 ${v.areaRelDiff}`);
      log(`    「${g.ch}」探针 ${v.probeTotal} 全一致；面积 源=${v.areaSource.toFixed(1)} 交付=${v.areaPlate.toFixed(1)} 相对差=${(v.areaRelDiff * 100).toFixed(4)}%`);
    }
  });

  // 3) 「孔」：同边异向重走留下真实内孔，桥边消去，归属与先切孔顺序。
  await section('孔：同边异向重走留孔，桥边不作为刀线，孔归外圈且先切', () => {
    const k = glyph('孔');
    assert.equal(k.rings.length, 2);
    const outer = k.rings.find(r => r.role === 'outer');
    const hole = k.rings.find(r => r.role === 'hole');
    assert.ok(outer && hole);
    assert.ok(closeTo(outer.area, 172800, 1e-6));
    assert.ok(closeTo(hole.area, -24000, 1e-6));
    assert.equal(hole.ownerId, outer.id);
    assert.ok(k.cutOrder.indexOf(hole.id) < k.cutOrder.indexOf(outer.id));
    const bridgeVertical = k.rings.some(r => r.points.some((p, i) => {
      const q = r.points[(i + 1) % r.points.length];
      return closeTo(p[0], 580, 1e-6) && closeTo(q[0], 580, 1e-6) &&
        Math.min(p[1], q[1]) < 560 && Math.max(p[1], q[1]) > 500;
    }));
    assert.equal(bridgeVertical, false, '重走桥仍出现在交付刀线中');
    assert.ok(k.contactZones.some(z => z.kind === 'overlap-edge'));
  });

  // 4) 「共」：共边两侧同墨 → 合并为一个外圈，共边不成刀线。
  await section('共：两侧同墨的共边被消去，两块合成一个闭合外圈', () => {
    const g = glyph('共');
    assert.equal(g.rings.length, 1);
    const r = g.rings[0];
    assert.ok(closeTo(r.area, 320000, 1e-6));
    assert.deepEqual(r.bbox.map(v => Math.round(v)), [100, 100, 900, 500]);
    const sharedVertical = r.points.some((p, i) => {
      const q = r.points[(i + 1) % r.points.length];
      return closeTo(p[0], 500, 1e-6) && closeTo(q[0], 500, 1e-6) &&
        Math.min(p[1], q[1]) < 400 && Math.max(p[1], q[1]) > 200;
    });
    assert.equal(sharedVertical, false, '共边仍被切成刀线');
  });

  // 5) 「切」：两块只在二次曲线切点相碰 → 两个独立外圈、唯一公共点 T。
  await section('切：曲线切点单点相碰的两块分别走刀', () => {
    const q = glyph('切');
    assert.equal(q.rings.length, 2);
    assert.ok(q.rings.every(r => r.role === 'outer'));
    assert.ok(q.rings[0].area > 30000 && q.rings[0].area < 45000); // Q 弧块（展平面积）
    assert.ok(closeTo(q.rings[1].area, 48400, 1e-6));               // 矩形块
    const common = commonPoints(q.rings[0].points, q.rings[1].points, 1e-6);
    assert.equal(common.length, 1);
    assert.ok(closeTo(common[0][0], TANGENT_POINT[0], 1e-6) && closeTo(common[0][1], TANGENT_POINT[1], 1e-6));
    const sites = ringCrossSites(q.rings[0].points, q.rings[1].points);
    assert.equal(sites.length, 1, `两环应只在切点 T 接触，实际接触站点 ${JSON.stringify(sites)}`);
    assert.ok(closeTo(sites[0][0], TANGENT_POINT[0], 1e-4) && closeTo(sites[0][1], TANGENT_POINT[1], 1e-4));
    assert.ok(q.contactZones.some(z => z.kind === 'tangent' && z.point &&
      Math.hypot(z.point[0] - TANGENT_POINT[0], z.point[1] - TANGENT_POINT[1]) < 1e-6));
  });

  // 6) 「套」：真实保留孔边与孔内墨块一点接触，归属与顺序。
  await section('套：孔内三角与保留孔边单点接触，孔圈归属外框', () => {
    const t = glyph('套');
    assert.equal(t.rings.length, 3);
    const outer = t.rings.find(r => closeTo(Math.abs(r.area), 640000, 1e-6));
    const hole = t.rings.find(r => r.role === 'hole' && closeTo(Math.abs(r.area), 160000, 1e-6));
    const dot = t.rings.find(r => closeTo(Math.abs(r.area), 2400, 1e-6));
    assert.ok(outer && hole && dot);
    assert.equal(hole.ownerId, outer.id);
    assert.ok(t.cutOrder.indexOf(hole.id) < t.cutOrder.indexOf(outer.id));
    const common = commonPoints(hole.points, dot.points, 1e-6);
    assert.equal(common.length, 1);
    assert.ok(closeTo(common[0][0], HOLE_CONTACT_POINT[0]) && closeTo(common[0][1], HOLE_CONTACT_POINT[1]));
  });

  // 7) 旗舰「版」分区结构：B 区桥孔 + C 区切点对与聚焦字形一致。
  await section('版：同一样本内三构造分区结构与全局填充一致', () => {
    const bZone = glyph('版').rings.filter(r => r.bbox[0] >= 400 && r.bbox[2] <= 790);
    assert.equal(bZone.length, 2);
    const bOuter = bZone.find(r => r.role === 'outer');
    const bHole = bZone.find(r => r.role === 'hole');
    assert.ok(closeTo(bOuter.area, 172800, 1e-6) && closeTo(bHole.area, -24000, 1e-6));
    assert.equal(bHole.ownerId, bOuter.id);
    const cZone = glyph('版').rings.filter(r => r.bbox[0] >= 780 && r.bbox[2] <= 1200 && r.bbox[1] >= 100);
    assert.equal(cZone.length, 2);
    const shiftedT = [TANGENT_POINT[0] + 660, TANGENT_POINT[1]];
    const common = commonPoints(cZone[0].points, cZone[1].points, 1e-6);
    assert.equal(common.length, 1);
    assert.ok(closeTo(common[0][0], shiftedT[0]) && closeTo(common[0][1], shiftedT[1]));
  });

  // 8) 套印扫描分类：消去共边扫过 vs 保留孔边真实接触 vs 切点分刀。
  const audit = scanOverprint(plate);
  await section('套印扫描：区分扫过已消去共边与实际接触保留孔边', () => {
    const sitesOf = ch => audit.sites.filter(s => s.glyph === ch);
    const kongSites = sitesOf('孔');
    assert.ok(kongSites.length >= 1);
    assert.ok(kongSites.every(s => s.verdict === 'sweep-eliminated-shared-edge'),
      `孔字形应全部判为扫过已消去桥边：${JSON.stringify(kongSites.map(s => s.verdict))}`);
    const gongSites = sitesOf('共');
    assert.ok(gongSites.every(s => s.verdict === 'sweep-eliminated-shared-edge'));
    const qieSites = sitesOf('切');
    const tangentSite = qieSites.find(s => s.verdict === 'point-contact-separate-cuts');
    assert.ok(tangentSite, `切应有切点分刀站点：${JSON.stringify(qieSites.map(s => s.verdict))}`);
    assert.ok(tangentSite.tangent && tangentSite.ringIds.length === 2);
    const taoSites = sitesOf('套');
    const holeSite = taoSites.find(s => s.verdict === 'contact-retained-hole-edge');
    assert.ok(holeSite, `套应有保留孔边接触站点：${JSON.stringify(taoSites.map(s => s.verdict))}`);
    const holeRingId = glyph('套').rings.find(r => r.role === 'hole').id;
    assert.ok(holeSite.ringIds.includes(holeRingId));
    assert.equal(holeSite.actionable, true);
    // 汇总中两类语义都存在且计数自洽。
    assert.ok(audit.summary.sweptEliminatedSharedEdges >= 2);
    assert.ok(audit.summary.retainedHoleEdgeContacts >= 1);
    assert.ok(audit.summary.pointContactSeparateCuts >= 1);
    // 旗舰「版」A 区环带穿二次曲线：8 处相交站点全部落在 A 区（x<400）。
    const banCross = audit.sites.filter(s => s.glyph === '版' && s.verdict === 'crossing-resolved');
    assert.equal(banCross.length, 8);
    assert.ok(banCross.every(s => s.point && s.point[0] < 400));
    const banSweep = audit.sites.find(s => s.glyph === '版' && s.verdict === 'sweep-eliminated-shared-edge');
    assert.ok(banSweep && banSweep.span);
    const banTangent = audit.sites.find(s => s.glyph === '版' && s.verdict === 'point-contact-separate-cuts');
    assert.ok(banTangent && banTangent.tangent && closeTo(banTangent.point[0], 1040, 1e-4) && closeTo(banTangent.point[1], 300, 1e-4));
    log(`    站点汇总 ${JSON.stringify(audit.summary)}`);
  });

  // 9) 小面策略矩阵。
  const xiao = normalizeGlyph(plateSampleFont.glyphs.find(g => g.ch === '小'), plateSamplePolicy);
  const xiaoFont = {glyphs: [xiao]};
  const candidates = listSmallFaceCandidates(xiaoFont, plateSamplePolicy);
  const findC = (x0, y0) => candidates.find(c => c.bbox[0] === x0 && c.bbox[1] === y0);
  const f1 = findC(700, 700), f2 = findC(700, 400), f3 = findC(300, 700), f4 = findC(150, 130);
  await section('小面策略：仅批准+分离+面积达标可删，受影响字形标记', () => {
    assert.ok(f1 && f2 && f3 && f4, '四个面积达标候选应被列出');
    assert.ok(closeTo(f1.areaMm2, 0.5625, 1e-6));
    assert.equal(f1.separated, true);
    assert.equal(f2.separated, true);
    assert.equal(f3.separated, false);
    assert.equal(f3.clearanceUnits, 0);
    assert.equal(f4.separated, false);
    // F5 超面积：审批了也必须保留（通过审批面决定体现）。
    const f5Approval = engineerApproval('小:R7');
    const policyRun = applySmallFacePolicy(xiaoFont, {
      ...plateSamplePolicy,
      approvals: [engineerApproval(f1.faceId), engineerApproval(f3.faceId), engineerApproval(f4.faceId), f5Approval],
    });
    const dec = Object.fromEntries(policyRun.decisions.map(d => [d.faceId, d]));
    assert.equal(dec[f1.faceId].decision, 'delete');
    assert.equal(dec[f2.faceId].decision, 'retain');
    assert.equal(dec[f2.faceId].reason, 'no-engineer-approval');
    assert.equal(dec[f3.faceId].reason, 'contacts-other-block-or-hole');
    assert.equal(dec[f4.faceId].reason, 'contacts-other-block-or-hole');
    assert.equal(dec['小:R7'].reason, 'area-limit');
    assert.deepEqual(policyRun.markedGlyphs, ['小']);
    assert.equal(policyRun.deletedCount, 1);
    assert.equal(policyRun.plateFont.glyphs[0].rings.length, 7);
    const mark = policyRun.marks[0];
    assert.equal(mark.glyph, '小');
    assert.equal(mark.deletedFaces[0].approvedBy, '工艺员·林师傅');
    // 只批准未审批的 F2 → 删 F2 并标记。
    const runF2 = applySmallFacePolicy(xiaoFont, {...plateSamplePolicy, approvals: [engineerApproval(f2.faceId)]});
    assert.equal(runF2.deletedCount, 1);
    assert.equal(runF2.plateFont.glyphs[0].rings.length, 7);
    assert.ok(!runF2.plateFont.glyphs[0].rings.some(r => r.id === f2.ringId));
    // 无工艺员批准 → 一个不删。
    const runNone = applySmallFacePolicy(xiaoFont, {...plateSamplePolicy, approvals: []});
    assert.equal(runNone.deletedCount, 0);
  });

  // 10) 导出文档：逐字内外圈、归属、先切孔顺序；JSON 往返后仍简单。
  const approvedF1 = applySmallFacePolicy(plate, {
    ...plateSamplePolicy, approvals: [engineerApproval(f1.faceId)],
  });
  const auditPruned = scanOverprint(approvedF1.plateFont);
  const doc = buildPlateDocument(approvedF1.plateFont, {policyResult: approvedF1, audit: auditPruned, options: plateSamplePolicy});
  await section('导出：plate-cut/v1 逐字保留内外圈且孔先于所属外圈', () => {
    assert.equal(doc.format, 'plate-cut/v1');
    assert.equal(doc.glyphs.length, plate.glyphs.length);
    for (const g of doc.glyphs) {
      const idRole = new Map(g.rings.map(r => [r.id, r]));
      for (const r of g.rings) {
        assert.ok(['outer', 'hole'].includes(r.role));
        if (r.role === 'hole') {
          assert.ok(r.ownerId && idRole.get(r.ownerId)?.role === 'outer', `「${g.ch}」孔 ${r.id} 缺少外圈归属`);
          assert.ok(g.cutOrder.indexOf(r.id) < g.cutOrder.indexOf(r.ownerId), `「${g.ch}」未先切孔 ${r.id}`);
        }
        assert.equal(g.cutPaths.find(p => p.ringId === r.id).order, g.cutOrder.indexOf(r.id) + 1);
        const reparsed = r.points.map(p => [...p]);
        assert.deepEqual(validateSimpleRing(reparsed), []);
      }
      assert.equal(g.cutOrder.length, g.rings.length);
    }
    const xiaoDoc = doc.glyphs.find(g => g.ch === '小');
    assert.equal(xiaoDoc.rings.length, 7);
    assert.ok(xiaoDoc.marks.some(m => m.glyph === '小'));
    assert.deepEqual(doc.markedGlyphs, ['小']);
    const roundTrip = JSON.parse(JSON.stringify(doc));
    assert.equal(roundTrip.format, 'plate-cut/v1');
  });

  // 10b) 裁剪后交付墨迹与原稿的差异只能是已批准删除的 F1 小面。
  await section('裁剪后交付墨迹仅比原稿少已批准的 F1 小面', () => {
    const xiaoRaw = plateSampleFont.glyphs.find(g => g.ch === '小');
    const prunedXiao = approvedF1.plateFont.glyphs.find(g => g.ch === '小');
    const sourceRings = flattenGlyphContours(xiaoRaw.contours, {curveTolerance: plateSamplePolicy.curveTolerance}).map(r => r.points);
    const plateRings = prunedXiao.rings.map(r => r.points);
    const probes = makeProbes([60, 60, 940, 940], 6000, 777);
    const diffs = [];
    for (const p of probes) {
      if (parityAt(sourceRings, p) !== parityAt(plateRings, p)) diffs.push(p);
    }
    assert.ok(diffs.length > 0, '应能探到 F1 删除造成的填充差异');
    for (const [x, y] of diffs) {
      assert.ok(x >= 700 - 0.5 && x <= 730 + 0.5 && y >= 700 - 0.5 && y <= 730 + 0.5,
        `差异点 (${x.toFixed(2)},${y.toFixed(2)}) 落在批准删除面 F1 之外`);
    }
    const areaBefore = scanlineArea(sourceRings, {step: 0.25});
    const areaAfter = scanlineArea(plateRings, {step: 0.25});
    assert.ok(Math.abs((areaBefore - areaAfter) - 900) < 2, `面积差 ${(areaBefore - areaAfter).toFixed(2)} 应等于 F1 的 900 单位²`);
    log(`    探针差异 ${diffs.length} 个全部位于 F1；面积减少 ${(areaBefore - areaAfter).toFixed(2)} 单位²（F1=900）`);
  });

  // 11) 产物落盘：制版 JSON + 核对校样 SVG + 审计 JSON。
  await mkdir(OUT_DIR, {recursive: true});
  await writeFile(join(OUT_DIR, 'sample.plate.json'), `${JSON.stringify(doc, null, 2)}\n`);
  const proofSvg = plateProofSvg({
    sampleFont: plateSampleFont, plateDocument: doc, normalizedFont: plate,
    policyResult: approvedF1, audit: auditPruned,
  });
  await writeFile(join(OUT_DIR, 'plate-proof.svg'), proofSvg);
  await writeFile(join(OUT_DIR, 'contact-audit.json'), `${JSON.stringify(auditPruned, null, 2)}\n`);
  await section('核对产物已写入 plate-out/', () => {
    assert.ok(proofSvg.includes('fill-rule="evenodd"'));
    assert.ok(proofSvg.includes('原稿奇偶填充'));
    assert.ok(proofSvg.includes('曲线切点'));
    log(`    ${join(OUT_DIR, 'sample.plate.json')}`);
    log(`    ${join(OUT_DIR, 'plate-proof.svg')}`);
  });

  // 12) 超容差导入：定位接触区 + 保留原字库与上次制版文件（作业级）。
  await section('超容差导入定位接触区并保留原字库与上次制版文件', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'plate-check-'));
    try {
      const goodDir = join(tmp, 'good-plate');
      const badDir = join(tmp, 'bad-plate');
      await mkdir(goodDir, {recursive: true});
      await mkdir(badDir, {recursive: true});
      const libraryPath = join(tmp, 'font-library.json');
      const badLibraryPath = join(tmp, 'bad-library.json');
      const approvalsPath = join(tmp, 'approvals.json');
      await writeFile(libraryPath, JSON.stringify(plateSampleFont));
      await writeFile(badLibraryPath, JSON.stringify(badToleranceFont));
      await writeFile(approvalsPath, JSON.stringify({approvals: [engineerApproval(f1.faceId)]}));

      // 成功作业：生成上次制版文件。
      const goodJob = await runPlateJob({
        libraryPath, plateDir: goodDir, approvalsPath, policy: {}, options: plateSamplePolicy,
        now: new Date('2026-12-03T10:00:00+08:00'),
      });
      assert.equal(goodJob.ok, true, goodJob.error);
      // 审批文件中的 F1 经作业链路生效：仅删 F1，「小」字被标记，导出 7 圈。
      assert.equal(goodJob.policyResult.deletedCount, 1);
      assert.deepEqual(goodJob.document.markedGlyphs, ['小']);
      assert.equal(goodJob.document.glyphs.find(g => g.ch === '小').rings.length, 7);
      const lastGoodPath = join(goodDir, 'last.plate.json');
      const lastGoodHash = await hashFile(lastGoodPath);
      const libraryHash = await hashFile(libraryPath);
      const goodFilesBefore = (await readdir(goodDir)).sort();

      // 失败作业 A：坏字库 + 独立坏目录（内置哨兵上次制版）。
      const sentinelLast = join(badDir, 'last.plate.json');
      await writeFile(sentinelLast, JSON.stringify({format: 'sentinel-last-plate', preserved: true}));
      const sentinelHash = await hashFile(sentinelLast);
      const badLibHash = await hashFile(badLibraryPath);
      const badJob = await runPlateJob({
        libraryPath: badLibraryPath, plateDir: badDir, policy: {}, options: plateSamplePolicy,
        now: new Date('2026-12-03T11:00:00+08:00'),
      });
      assert.equal(badJob.ok, false);
      assert.equal(badJob.code, 'CONTACT_BEYOND_JUDGE_TOLERANCE');
      assert.ok(badJob.zones.length >= 1);
      const z = badJob.zones[0];
      assert.equal(z.kind, 'near-gap');
      assert.ok(z.gap > 0 && z.gap < plateSamplePolicy.judgeTolerance);
      assert.ok(z.bbox && z.bbox.length === 4);
      assert.ok(Math.abs(z.bbox[0] - 300) < 1 || Math.abs(z.bbox[2] - 300.1) < 1);
      log(`    接触区 ${JSON.stringify(z.bbox)} 净缝=${z.gap.toFixed(4)}`);
      assert.equal(await hashFile(badLibraryPath), badLibHash, '原字库被改动');
      assert.equal(await hashFile(sentinelLast), sentinelHash, '独立目录上次制版被覆盖');
      const badFiles = await readdir(badDir);
      assert.ok(!badFiles.some(f => f.startsWith('plate-')), '失败后不应产生新制版文件');

      // 失败作业 B：坏字库写入“已有成功上次制版”的好目录，上次制版必须原样保留。
      const badJobOnGood = await runPlateJob({
        libraryPath: badLibraryPath, plateDir: goodDir, policy: {}, options: plateSamplePolicy,
        now: new Date('2026-12-03T12:00:00+08:00'),
      });
      assert.equal(badJobOnGood.ok, false);
      assert.equal(await hashFile(lastGoodPath), lastGoodHash, '上次成功制版文件被失败作业覆盖');
      assert.equal(await hashFile(libraryPath), libraryHash, '好字库被改动');
      const goodFilesAfter = (await readdir(goodDir)).sort();
      assert.deepEqual(goodFilesAfter, goodFilesBefore, '失败作业在制版目录新增/删除了文件');
    } finally {
      await rm(tmp, {recursive: true, force: true});
    }
  });

  report.fill = fillReports.map(v => ({ch: v.ch, probes: v.probeTotal, mismatches: v.probeMismatches, areaRelDiff: v.areaRelDiff}));
  report.auditSummary = audit.summary;
  report.ok = true;
  return report;
}

runPlateCheck.verbose = true;

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  runPlateCheck().then(report => {
    console.log('\n──────── 制版样本核对结果 ────────');
    for (const s of report.sections) console.log(`${s.ok ? '通过' : '失败'}  ${s.name}`);
    console.log(`\n填充核对：${report.fill.map(f => `${f.ch}(${f.probes}探针,${f.mismatches}不一致,面积差${(f.areaRelDiff * 100).toFixed(4)}%)`).join('；')}`);
    console.log(`套印站点：${JSON.stringify(report.auditSummary)}`);
    console.log('\n全部制版核对通过：整理墨迹与原稿奇偶填充一致（除已批准删除的 F1 小面）。');
  }).catch(error => {
    console.error('\n制版核对失败：', error.message);
    console.error(error.stack);
    process.exit(1);
  });
}
