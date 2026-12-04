import assert from 'node:assert/strict';
import {compileFont} from '../typecase/font.js';
import {demo} from '../typecase/demo.js';
import {demoMarks} from '../typecase/demo-marks.js';
import {layout} from '../typecase/layout.js';
import {resolve} from '../typecase/resolve.js';
import {placeLine} from '../typecase/position.js';
import {greedy,locate} from '../typecase/attach.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {contact} from '../typecase/contact.js';
const font=compileFont(demo), values={text:'AVAVA\nTO VA',kerning:true,spacing:1.15,size:92,align:'left'};
const scenarios={
  import(){assert.equal(font.glyphs.size,6);assert.throws(()=>compileFont({...demo,fallback:'?'}));},
  position(){const normal=layout(font,values),plain=layout(font,{...values,kerning:false});assert.equal(normal.lines[0].glyphs[1].x,485);assert.equal(plain.lines[0].glyphs[1].x,590);assert(layout(font,{...values,align:'right'}).lines.some(l=>l.offset>0));},
  fallback(){const result=layout(font,{...values,text:'A🤲V'});const [,missing,v]=result.lines[0].glyphs;assert.equal(missing.glyph.ch,'□');assert(missing.missing);assert.equal(v.adjust,0);},
  contours(){const rect=(x,y,w)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w]];assert(!contact([rect(0,0,20),rect(3,3,14)],[rect(6,6,2)]));assert(contact([rect(0,0,20),rect(3,3,14)],[rect(2,2,2)]));},
  export(){const result=layout(font,values), guides=proofSvg(result,true);assert(guides.includes('stroke-dasharray'));assert(!proofSvg(result,false).includes('stroke-dasharray'));assert(guides.includes('fill-rule="evenodd"'));},
  marks(){
    const mf=compileFont(demoMarks);
    const split=layout(mf,{...values,text:'a\u0303a\u0303'}), pre=layout(mf,{...values,text:'\u00e3\u00e3'});
    const where=l=>l.lines[0].glyphs.map(g=>[g.glyph.ch,g.x,g.y??0]);
    // 预组合与分解序列经字库组合关系得到同一可印字形位置
    assert.deepEqual(where(pre),where(split));
    // 选得出：两簇都得到合规位置（第一簇抬高到候选 2，第二簇保持最靠近）
    assert.deepEqual(split.lines[0].choices,[[1],[0]]);
    assert.equal(split.contacts.length,0);
    // 附标不加横向推进，基字两侧仍用原字偶
    assert.equal(split.lines[0].width,layout(mf,{...values,text:'aa'}).lines[0].width);
    assert.equal(split.lines[0].glyphs[2].x,460);
    // 先给第一簇选最靠近的位置会阻塞第二簇
    const g=greedy(mf,placeLine(mf,resolve(mf,'a\u0303a\u0303')[0],true));
    assert(!g.ok&&g.group===1&&g.tries.length===2&&g.tries.every(t=>t.hits.some(h=>h.index===1)));
    // 校样定位原输入字符
    assert.equal(locate(mf,split.lines[0],700,600).index,3);
    assert.equal(locate(mf,pre.lines[0],700,600).index,1);
    // 选不出：明确指出是哪几个原标记及相邻字造成的
    assert.throws(()=>layout(mf,{...values,text:'a\u0303a\u0303l'}),e=>/第 2 字/.test(e.message)&&/第 4 字/.test(e.message)&&/相邻字 l（第 5 字）/.test(e.message));
    // 附标接在附标上；下方附标
    assert.equal(layout(mf,{...values,text:'a\u0303\u0301'}).lines[0].glyphs[2].y,840);
    assert.equal(layout(mf,{...values,text:'a\u0328'}).contacts.length,0);
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
