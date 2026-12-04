import {demo} from '../typecase/demo.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {readSettings} from './settings.js';
import {readFont} from './font-file.js';
import {report,describeFailure} from './diagnostics.js';
import {showRuns} from './run-table.js';
import {saveProof} from './download.js';
const $=id=>document.getElementById(id);
let font=compileFont(demo),svg,load=0;
// 栏宽输入仅在固定栏宽重排模式下可用。
function syncMeasure(){
  $('measure').disabled=!$('mode').checked;
}
function render(){
  syncMeasure();
  let result;
  try{result=layout(font,readSettings($('settings')));}
  catch(e){$('status').textContent=e.message;$('save').disabled=!svg;return;}
  if(result.ok){
    svg=proofSvg(result,$('guides').checked);
    $('sheet').innerHTML=svg;
    report(result,$('issues'));
    showRuns($('run'),result.lines);
    $('status').textContent=`${font.glyphs.size} 个字形 · ${result.lines.length} 行 · ${result.contacts.length} 处轮廓接触 · ${result.crossContacts.length} 处行间碰撞`;
    $('save').disabled=false;
  }else{
    // 合法排法不存在：保留上一版可印 SVG，仍可下载；诊断区说明失败原因。
    $('issues').replaceChildren(...describeFailure(result).map(text=>
      Object.assign(document.createElement('li'),{textContent})));
    $('run').replaceChildren();
    $('status').textContent=result.reason==='overflow'?'栏宽内没有合法排法（宽度不足）。':'栏宽内没有合法排法（行间墨迹碰撞）。';
    $('save').disabled=!svg;
  }
}
$('upload').onchange=async event=>{const id=++load;try{
  const input=await readFont(event.target.files[0]);if(id===load){font=input.font;$('font').textContent=input.label;render();}
}catch(error){if(id===load)$('status').textContent=error.message;}};
$('demo').onclick=()=>{++load;font=compileFont(demo);$('font').textContent='演示轮廓';render();};
$('settings').onsubmit=e=>{e.preventDefault();render();};
$('settings').onchange=render;
$('settings').oninput=()=>{$('status').textContent='更新校样后可下载。';};
$('save').onclick=()=>saveProof(svg);
render();
