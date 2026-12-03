import assert from 'node:assert/strict';
import {compileFont} from '../typecase/font.js';
import {demo} from '../typecase/demo.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {contact} from '../typecase/contact.js';
import {runPlateCheck} from './plate-check.js';
const font=compileFont(demo), values={text:'AVAVA\nTO VA',kerning:true,spacing:1.15,size:92,align:'left'};
const scenarios={
  import(){assert.equal(font.glyphs.size,6);assert.throws(()=>compileFont({...demo,fallback:'?'}));},
  position(){const normal=layout(font,values),plain=layout(font,{...values,kerning:false});assert.equal(normal.lines[0].glyphs[1].x,485);assert.equal(plain.lines[0].glyphs[1].x,590);assert(layout(font,{...values,align:'right'}).lines.some(l=>l.offset>0));},
  fallback(){const result=layout(font,{...values,text:'A🤲V'});const [,missing,v]=result.lines[0].glyphs;assert.equal(missing.glyph.ch,'□');assert(missing.missing);assert.equal(v.adjust,0);},
  contours(){const rect=(x,y,w)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w]];assert(!contact([rect(0,0,20),rect(3,3,14)],[rect(6,6,2)]));assert(contact([rect(0,0,20),rect(3,3,14)],[rect(2,2,2)]));},
  export(){const result=layout(font,values), guides=proofSvg(result,true);assert(guides.includes('stroke-dasharray'));assert(!proofSvg(result,false).includes('stroke-dasharray'));assert(guides.includes('fill-rule="evenodd"'));},
  async plate(){await runPlateCheck({verbose:false});},
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  await scenarios[key]();
  console.log(`${key} 通过`);
}
