import {demo} from '../typecase/demo.js';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {readSettings} from './settings.js';
import {readFont} from './font-file.js';
import {report} from './diagnostics.js';
import {showRuns} from './run-table.js';
import {saveProof} from './download.js';
import {initMergePanel} from './merge-panel.js';
const $=id=>document.getElementById(id);
let font=compileFont(demo),svg,load=0;
function render(){
  try{
    const result=layout(font,readSettings($('settings')));
    svg=proofSvg(result,$('guides').checked);$('sheet').innerHTML=svg;
    report(result,$('issues'));showRuns($('run'),result.lines);
    $('status').textContent=`${font.glyphs.size} 个字形 · ${result.lines.length} 行 · ${result.contacts.length} 处轮廓接触`;$('save').disabled=false;
  }catch(e){$('status').textContent=e.message;$('save').disabled=true;}
}
$('upload').onchange=async event=>{const id=++load;try{
  const input=await readFont(event.target.files[0]);if(id===load){font=input.font;$('font').textContent=input.label;render();}
}catch(error){if(id===load)$('status').textContent=error.message;}};
$('demo').onclick=()=>{++load;font=compileFont(demo);$('font').textContent='演示轮廓';render();};
$('settings').onsubmit=e=>{e.preventDefault();render();};
$('settings').onchange=render;
$('settings').oninput=()=>{$('save').disabled=true;$('status').textContent='更新校样后可下载。';};
$('save').onclick=()=>saveProof(svg);
render();
initMergePanel();
