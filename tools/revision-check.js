import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {buildProofModel} from '../typecase/plates.js';
import {sameInk} from '../typecase/ink-signature.js';
import {createRevisionHistory} from '../typecase/revision.js';
import {renderRevisionProof} from '../typecase/revision-proof.js';
import {
  sharedAdvanceSample,
  extraHoleSample,
  crossLineRevisionSample,
} from '../typecase/revision-sample.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const outputDir=resolve(root,'output');
await mkdir(outputDir,{recursive:true});

const results={checks:[],samples:{},artifacts:{}};
function check(name,fn){
  try{
    fn();
    results.checks.push({name,ok:true});
    console.log(`通过 ${name}`);
  }catch(error){
    results.checks.push({name,ok:false,error:error?.message??String(error)});
    console.error(`失败 ${name}: ${error?.stack??error}`);
    throw error;
  }
}

// 1. Ink identity is independent of start, contour order, direction and splits.
check('奇偶墨迹规范：起笔/闭环顺序/反向/直边拆分仍同字模',()=>{
  const sample=sharedAdvanceSample();
  const [base,rewritten,reversed]=sample.representationVariants;
  assert.equal(sameInk(base,rewritten),true);
  assert.equal(sameInk(base,reversed),true);
  const extra=extraHoleSample();
  assert.equal(sameInk(extra.oneHole,[...extra.oneHole].reverse()),true);
  assert.equal(sameInk(extra.oneHole,extra.twoHoles),false);
});

// 2. Two different characters share one ink plate while keeping different advances.
const shared=sharedAdvanceSample();
const sharedFont=compileFont(shared.raw);
const sharedLayout=layout(sharedFont,shared.settings);
const sharedModel=buildProofModel(sharedLayout);
check('样本一：两个字符共享字模但进宽不同',()=>{
  assert.equal(sharedModel.plates.length,1);
  assert.deepEqual(sharedModel.plates[0].occurrenceIds,['r1c1','r1c2']);
  assert.equal(sharedModel.assignments.get('r1c1'),sharedModel.assignments.get('r1c2'));
  for(const expected of shared.cases){
    const instance=sharedModel.instances.find(item=>item.id===expected.id);
    assert.ok(instance,'缺少实例 '+expected.id);
    assert.equal(instance.char,expected.char);
    assert.equal(instance.advance,expected.advance);
    assert.equal(instance.x,expected.x);
    assert.equal(instance.plateId,sharedModel.plates[0].id);
  }
  results.samples.sharedAdvance={
    plateId:sharedModel.plates[0].id,
    instances:sharedModel.instances.map(({id,char,advance,x,plateId})=>({id,char,advance,x,plateId})),
  };
});

// 3. Nearly identical glyphs with an extra hole remain separate plates.
const extra=extraHoleSample();
const extraFont=compileFont(extra.raw);
const extraLayout=layout(extraFont,extra.settings);
const extraModel=buildProofModel(extraLayout);
check('样本二：几乎相同但多一个孔的字形独立保留',()=>{
  assert.equal(extraModel.plates.length,2);
  assert.notEqual(extraModel.assignments.get('r1c1'),extraModel.assignments.get('r1c2'));
  assert.equal(extraModel.instances[0].char,'甲');
  assert.equal(extraModel.instances[1].char,'由');
  results.samples.extraHole={
    plates:extraModel.plates.map(plate=>({id:plate.id,occurrenceIds:plate.occurrenceIds})),
    sameInk:false,
  };
});

// 4. A revision matching an existing plate reuses it; character/advance/position stay.
const matchHistory=createRevisionHistory();
matchHistory.apply(extra.removeExtraHoleTarget,extra.replacementContours,{note:'去掉“由”的额外孔，匹配已有“甲”字模'});
const matchedProof=renderRevisionProof(extraFont,extra.settings,matchHistory);
check('改印匹配旧字模时复用，且原字符/进宽/位置不变',()=>{
  assert.equal(matchedProof.model.assignments.get('r1c2'),matchedProof.model.assignments.get('r1c1'));
  const step=matchedProof.manifest.revisions[0];
  assert.equal(step.matchedExistingPlate,true);
  assert.equal(step.independentPlate,false);
  const target=matchedProof.layout.lines[0].glyphs[1];
  assert.equal(target.source,'由');
  assert.equal(target.glyph.advance,800);
  assert.equal(target.x,800);
  assert.equal(matchedProof.svg.match(/data-revision-id="rev-001"/g)?.length,1);
  matchHistory.undo();
  const matchRestored=renderRevisionProof(extraFont,extra.settings,matchHistory);
  assert.notEqual(matchRestored.model.assignments.get('r1c1'),matchRestored.model.assignments.get('r1c2'));
});

// 5. The chosen second-line revision creates real-ink contacts in both lines.
const cross=crossLineRevisionSample();
const crossFont=compileFont(cross.raw);
const baseCrossLayout=layout(crossFont,cross.settings);
const baseCrossModel=buildProofModel(baseCrossLayout);
check('样本三基线：第二行改印前无跨/本行接触',()=>{
  assert.deepEqual(baseCrossLayout.contacts,[]);
});

const revisionHistory=createRevisionHistory();
const revisionOperation=revisionHistory.apply(cross.target,cross.revisedContours,cross.note);
assert.equal(revisionOperation.id,'rev-001');
const revisedProof=renderRevisionProof(crossFont,cross.settings,revisionHistory,{
  guides:true,
  selectedInstanceId:cross.target.instanceId,
});

check('样本三改印：仅 r2c2 换墨，同时接触本行 r2c1 与上一行 r1c1',()=>{
  assert.equal(revisedProof.layout.contacts.length,2);
  const key=contact=>`${contact.instanceId}>${contact.otherInstanceId}`;
  const contacts=new Map(revisedProof.layout.contacts.map(contact=>[key(contact),contact]));
  const inline=contacts.get('r2c1>r2c2');
  const crossLine=contacts.get('r1c1>r2c2');
  assert.ok(inline,'缺少本行接触');
  assert.equal(inline.kind,'inline');
  assert.equal(inline.row,2);
  assert.equal(inline.char,'邻');
  assert.equal(inline.otherChar,'改');
  assert.ok(crossLine,'缺少上一行接触');
  assert.equal(crossLine.kind,'cross-line');
  assert.equal(crossLine.row,1);
  assert.equal(crossLine.otherRow,2);
  assert.equal(crossLine.char,'上');
  assert.equal(crossLine.otherChar,'改');

  const targetPlateId=revisedProof.model.assignments.get(cross.target.instanceId);
  const targetPlate=revisedProof.model.plates.find(plate=>plate.id===targetPlateId);
  assert.ok(targetPlate,'找不到修订字模');
  assert.deepEqual(targetPlate.occurrenceIds,['r2c2']);
  assert.equal(revisedProof.model.assignments.get('r1c1'),baseCrossModel.assignments.get('r1c1'));
  assert.equal(revisedProof.model.assignments.get('r2c1'),baseCrossModel.assignments.get('r2c1'));
  assert.notEqual(targetPlateId,baseCrossModel.assignments.get(cross.target.instanceId));

  const step=revisedProof.manifest.revisions[0];
  assert.equal(step.id,'rev-001');
  assert.equal(step.targetInstanceId,'r2c2');
  assert.equal(step.sourceChar,'改');
  assert.equal(step.advance,600);
  assert.deepEqual(step.position,{row:2,index:2,x:600,baseline:1600});
  assert.equal(step.independentPlate,true);
  assert.equal(step.matchedExistingPlate,false);
  assert.equal(step.toPlateId,targetPlateId);
  assert.equal(step.contactsBefore.length,0);
  assert.equal(step.contactsAfter.length,2);

  assert.match(revisedProof.svg,/href="#plate-[0-9a-f]{8}"/);
  assert.match(revisedProof.svg,/xlink:href="#plate-[0-9a-f]{8}"/);
  assert.match(revisedProof.svg,/<use[^>]*id="r2c2"[^>]*data-instance-id="r2c2"/);
  assert.match(revisedProof.svg,/data-row="2" data-index="2" data-char="改"/);
  assert.match(revisedProof.svg,/data-revision-id="rev-001"/);
  assert.match(revisedProof.svg,/data-revision-from-plate="plate-[0-9a-f]{8}"/);
  assert.match(revisedProof.svg,/data-revision-to-plate="plate-[0-9a-f]{8}"/);
  assert.match(revisedProof.svg,/<metadata id="revision-manifest"/);
  assert.equal((revisedProof.svg.match(/data-revision-id="/g)??[]).length,1);
});

const revisedSvgPath=resolve(outputDir,'revision-proof.svg');
await writeFile(revisedSvgPath,revisedProof.svg,'utf8');
results.artifacts.revisedSvg='output/revision-proof.svg';
results.samples.crossLineRevision={
  target:cross.target,
  note:cross.note,
  initialContacts:baseCrossLayout.contacts,
  revisedContacts:revisedProof.layout.contacts,
  revision:revisedProof.manifest.revisions[0],
  plates:revisedProof.manifest.plates.map(plate=>({
    id:plate.id,
    characters:plate.characters,
    occurrenceIds:plate.occurrenceIds,
  })),
};

// 6. Undo restores the prior plate sharing and exact contact state.
const undoneOperation=revisionHistory.undo();
const restoredProof=renderRevisionProof(crossFont,cross.settings,revisionHistory,{guides:true});
const restoredSvgPath=resolve(outputDir,'revision-proof-restored.svg');
await writeFile(restoredSvgPath,restoredProof.svg,'utf8');
results.artifacts.restoredSvg='output/revision-proof-restored.svg';
check('撤销后恢复旧共享关系及先前接触状态',()=>{
  assert.equal(undoneOperation?.id,'rev-001');
  assert.equal(revisionHistory.operations.length,0);
  assert.deepEqual(restoredProof.layout.contacts,[],'撤销后应回到无接触状态');
  assert.equal(
    restoredProof.model.assignments.get(cross.target.instanceId),
    baseCrossModel.assignments.get(cross.target.instanceId),
  );
  assert.deepEqual(
    [...restoredProof.model.assignments].sort(([a],[b])=>a.localeCompare(b)),
    [...baseCrossModel.assignments].sort(([a],[b])=>a.localeCompare(b)),
  );
  assert.equal(restoredProof.model.plates.length,baseCrossModel.plates.length);
  assert.ok(!restoredProof.svg.includes('data-revision-id='));
  assert.match(restoredProof.svg,/href="#plate-/);
});

// Redo keeps the same revision identity and contact result.
const redoneOperation=revisionHistory.redo();
const redoneProof=renderRevisionProof(crossFont,cross.settings,revisionHistory,{guides:true});
check('重做恢复同一改印与两处实际接触',()=>{
  assert.equal(redoneOperation?.id,'rev-001');
  assert.equal(redoneProof.layout.contacts.length,2);
  assert.match(redoneProof.svg,/data-revision-id="rev-001"/);
});

const reportPath=resolve(outputDir,'revision-report.json');
await writeFile(reportPath,JSON.stringify(results,null,2),'utf8');
results.artifacts.report='output/revision-report.json';
// Rewrite report once more so artifact paths included.
await writeFile(reportPath,JSON.stringify(results,null,2),'utf8');

console.log('\n修订核对全部通过：');
console.log(`- ${revisedSvgPath}`);
console.log(`- ${restoredSvgPath}`);
console.log(`- ${reportPath}`);
