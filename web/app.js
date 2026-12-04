import {demo} from '../typecase/demo.js';
import {compileFont} from '../typecase/font.js';
import {renderRevisionProof} from '../typecase/revision-proof.js';
import {createRevisionHistory} from '../typecase/revision.js';
import {findLayoutInstance} from '../typecase/plates.js';
import {contours as parseContours} from '../typecase/outline-input.js';
import {sharedAdvanceSample, extraHoleSample, crossLineRevisionSample} from '../typecase/revision-sample.js';
import {readSettings} from './settings.js';
import {readFont} from './font-file.js';
import {report} from './diagnostics.js';
import {showRuns} from './run-table.js';
import {saveProof} from './download.js';

const $=id=>document.getElementById(id);
let font=compileFont(demo),svg='',load=0;
const history=createRevisionHistory();
let selectedId=null;
let currentProof=null;
let renderedText=$('settings').elements.text.value;

function selectionItem(){
  if(!selectedId||!currentProof)return null;
  return findLayoutInstance(currentProof.layout,selectedId);
}

function updateRevisionPanel(){
  const selection=$('revision-selection');
  const state=$('revision-state');
  const applyButton=$('apply-revision');
  const undoButton=$('undo-revision');
  const redoButton=$('redo-revision');
  const found=selectionItem();
  const instance=found?currentProof.model.instances.find(record=>record.id===selectedId):null;

  applyButton.disabled=!found;
  undoButton.disabled=history.operations.length===0;
  redoButton.disabled=history.undone.length===0;

  if(instance&&found){
    selection.textContent=`已选：第 ${instance.row} 行第 ${instance.index} 字「${instance.char}」（实例 ${instance.id}）\n当前字模 ${instance.plateId} · 进宽 ${instance.advance} · 字偶调整 ${instance.adjust} · 位置 x=${instance.x}，基线=${instance.baseline}`;
  }else{
    selection.textContent='点击校样中的任意字形，选择本次局部改印实例。';
  }

  const latest=history.operations.at(-1);
  const lines=[];
  if(latest&&currentProof){
    const step=currentProof.manifest.revisions.at(-1);
    lines.push(`本次改印 ${latest.id} → ${step?.toPlateId ?? '新字模'}（${step?.matchedExistingPlate?'匹配旧字模并复用':'未匹配，独立制版'}），目标 ${latest.targetId}。`);
  }else{
    lines.push('当前为原始字模共享状态；同一奇偶墨迹的实例共用字模。');
  }
  if(currentProof){
    lines.push(`按实际轮廓报告接触 ${currentProof.layout.contacts.length} 处；撤销栈 ${history.operations.length}，重做栈 ${history.undone.length}。`);
  }
  state.textContent=lines.join('\n');
}

function render(){
  try{
    const settings=readSettings($('settings'));
    if(settings.text!==renderedText){
      history.clear();
      selectedId=null;
      renderedText=settings.text;
      $('revision-contours').value='';
    }
    currentProof=renderRevisionProof(font,settings,history,{
      guides:$('guides').checked,
      selectedInstanceId:selectedId,
    });
    svg=currentProof.svg;
    $('sheet').innerHTML=svg;
    report(currentProof.layout,$('issues'));
    showRuns($('run'),currentProof.layout.lines);
    $('status').textContent=`${font.glyphs.size} 个字形 · ${currentProof.layout.lines.length} 行 · ${currentProof.layout.contacts.length} 处轮廓接触 · ${currentProof.model.plates.length} 块矢量字模 · ${history.operations.length} 次改印`;
    $('save').disabled=false;
    updateRevisionPanel();
  }catch(e){
    $('status').textContent=e.message;
    $('save').disabled=true;
    updateRevisionPanel();
  }
}

function resetRevisionState(){
  history.clear();
  selectedId=null;
  $('revision-contours').value='';
}

$('upload').onchange=async event=>{
  const id=++load;
  try{
    const input=await readFont(event.target.files[0]);
    if(id===load){
      font=input.font;
      $('font').textContent=input.label;
      resetRevisionState();
      renderedText=readSettings($('settings')).text;
      render();
    }
  }catch(error){if(id===load)$('status').textContent=error.message;}
};
$('demo').onclick=()=>{
  ++load;
  font=compileFont(demo);
  $('font').textContent='演示轮廓';
  resetRevisionState();
  renderedText=readSettings($('settings')).text;
  render();
};
$('settings').onsubmit=e=>{e.preventDefault();render();};
$('settings').onchange=render;
$('settings').oninput=()=>{
  $('save').disabled=true;
  $('status').textContent='更新校样后可下载。';
};
$('save').onclick=()=>saveProof(svg);

$('sheet').addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target:null;
  const use=target?.closest?.('use.glyph-instance');
  if(!use)return;
  selectedId=use.getAttribute('data-instance-id');
  const found=selectionItem() ?? (currentProof?findLayoutInstance(currentProof.layout,selectedId):null);
  if(found){
    $('revision-contours').value=JSON.stringify(found.item.glyph.contours,null,2);
  }
  render();
});

$('apply-revision').onclick=()=>{
  const found=selectionItem();
  if(!found){$('revision-state').textContent='请先在成片中选择一个字形实例。';return;}
  try{
    const raw=JSON.parse($('revision-contours').value);
    const contours=parseContours(raw,font.units*3);
    history.apply(found.item,contours,'浏览器局部改印');
    render();
  }catch(error){
    $('revision-state').textContent=`修订轮廓无效：${error.message}`;
  }
};

$('undo-revision').onclick=()=>{
  history.undo();
  render();
};
$('redo-revision').onclick=()=>{
  history.redo();
  render();
};

function writeSettingsToForm(settings){
  const form=$('settings');
  form.elements.text.value=settings.text;
  form.elements.size.value=settings.size;
  form.elements.spacing.value=settings.spacing;
  form.elements.align.value=settings.align;
  form.elements.kerning.checked=settings.kerning;
  $('guides').checked=true;
}

function loadSample(kind){
  const form=$('settings');
  if(kind==='shared'){
    const sample=sharedAdvanceSample();
    writeSettingsToForm(sample.settings);
    font=compileFont(sample.raw);
    $('font').textContent='核对样本一：同奇偶墨迹共享字模，“同”进宽 420、“形”进宽 760';
    history.clear();
    selectedId='r1c2';
    renderedText=sample.settings.text;
    const shape=sample.raw.glyphs.find(glyph=>glyph.ch==='形')?.contours ?? sample.representationVariants[1];
    $('revision-contours').value=JSON.stringify(shape,null,2);
    render();
    return;
  }
  if(kind==='hole'){
    const sample=extraHoleSample();
    writeSettingsToForm(sample.settings);
    font=compileFont(sample.raw);
    $('font').textContent='核对样本二：“甲”一孔、“由”两孔；可撤销去掉额外孔的改印';
    history.clear();
    selectedId=sample.removeExtraHoleTarget.instanceId;
    renderedText=sample.settings.text;
    $('revision-contours').value=JSON.stringify(sample.replacementContours,null,2);
    history.apply(sample.removeExtraHoleTarget,sample.replacementContours,'样本：删除选中“由”的额外孔，匹配已有“甲”字模');
    render();
    return;
  }

  const sample=crossLineRevisionSample();
  writeSettingsToForm(sample.settings);
  font=compileFont(sample.raw);
  $('font').textContent='核对样本三：第二行“改”的修订笔画同时接触本行“邻”和上一行“上”';
  history.clear();
  selectedId=sample.target.instanceId;
  renderedText=sample.settings.text;
  $('revision-contours').value=JSON.stringify(sample.revisedContours,null,2);
  history.apply(sample.target,sample.revisedContours,sample.note);
  render();
}

$('load-revision-sample').onclick=()=>{
  try{
    loadSample($('revision-sample').value ?? 'cross');
  }catch(error){
    $('revision-state').textContent=`样本载入失败：${error.message}`;
  }
};

// Expose the deterministic samples for console-driven review if needed.
window.typecaseRevisionSamples={sharedAdvanceSample,extraHoleSample,crossLineRevisionSample};

render();
