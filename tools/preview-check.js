import assert from 'node:assert/strict';
import {compileFont} from '../typecase/font.js';
import {demo} from '../typecase/demo.js';
import {sourceAlpha, sourceBeta} from '../typecase/demo-sources.js';
import {layout} from '../typecase/layout.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {contact} from '../typecase/contact.js';
import {buildMergeModel} from '../typecase/merge-model.js';
import {solveMerge} from '../typecase/merge-solve.js';
import {mergeFonts} from '../typecase/merge-build.js';
const font=compileFont(demo), values={text:'AVAVA\nTO VA',kerning:true,spacing:1.15,size:92,align:'left'};

function runMerge(request){
  const model=buildMergeModel(request);
  const solution=solveMerge(model);
  assert(solution.found,'补字需求存在可行解。');
  return mergeFonts(model,solution);
}

const scenarios={
  import(){assert.equal(font.glyphs.size,6);assert.throws(()=>compileFont({...demo,fallback:'?'}));},
  position(){const normal=layout(font,values),plain=layout(font,{...values,kerning:false});assert.equal(normal.lines[0].glyphs[1].x,485);assert.equal(plain.lines[0].glyphs[1].x,590);assert(layout(font,{...values,align:'right'}).lines.some(l=>l.offset>0));},
  fallback(){const result=layout(font,{...values,text:'A🤲V'});const [,missing,v]=result.lines[0].glyphs;assert.equal(missing.glyph.ch,'□');assert(missing.missing);assert.equal(v.adjust,0);},
  contours(){const rect=(x,y,w)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w]];assert(!contact([rect(0,0,20),rect(3,3,14)],[rect(6,6,2)]));assert(contact([rect(0,0,20),rect(3,3,14)],[rect(2,2,2)]));},
  export(){const result=layout(font,values), guides=proofSvg(result,true);assert(guides.includes('stroke-dasharray'));assert(!proofSvg(result,false).includes('stroke-dasharray'));assert(guides.includes('fill-rule="evenodd"'));},
  merge(){
    // 主库缺 B C D E；alpha 优先覆盖 B C D，beta 补 E；锁 B C 保证同源；跨源字偶按主库单位。
    const result=runMerge({
      main:demo,
      sources:[{id:'alpha',font:sourceAlpha},{id:'beta',font:sourceBeta}],
      missing:['B','C','D','E'],
      locks:[['B','C']],
      crossPairs:[{left:'A',right:'B',adjustment:-40}],
    });
    const merged=result.compiled;
    assert.equal(result.assignment.B,'alpha');
    assert.equal(result.assignment.C,'alpha');
    assert.equal(result.assignment.D,'alpha');
    assert.equal(result.assignment.E,'beta');
    assert.deepEqual(result.coverage.map(c=>c.count),[3,1]);
    // 单位换算：alpha 500 单位的 B 前进量 300 -> 主库 600；轮廓 250 -> 500。
    assert.equal(merged.glyphs.get('B').advance,600);
    assert.equal(merged.glyphs.get('B').contours[0][2][1],500);
    // beta 2000 单位的 E 前进量 1200 -> 主库 600。
    assert.equal(merged.glyphs.get('E').advance,600);
    // 主库字形、占位与字偶原样保留。
    assert.equal(merged.glyphs.size,demo.glyphs.length+4);
    // 同源源字偶换算：-45/500*1000 = -90；跨来源字偶 -40 仅在 A、B 不同源时生效。
    const sep=String.fromCharCode(0);
    assert.equal(merged.pairs.get(`B${sep}C`),-90);
    assert.equal(merged.pairs.get(`A${sep}B`),-40);
    assert.equal(merged.pairs.get(`A${sep}V`),-105);
    // 谱系随字库保留，重开后仍可核对字源。
    assert.equal(merged.lineage.glyphs.B.source,'alpha');
    assert.equal(merged.lineage.glyphs.E.source,'beta');
    const reopened=compileFont(JSON.parse(JSON.stringify(result.font)));
    const settings={text:'ABCDE',kerning:true,spacing:1.1,size:90,align:'left'};
    const a=layout(merged,settings),b=layout(reopened,settings);
    assert.equal(JSON.stringify(a.lines),JSON.stringify(b.lines));
    assert.equal(JSON.stringify(a.contacts),JSON.stringify(b.contacts));
    assert.equal(proofSvg(a,true),proofSvg(b,true));
    // 无法保留的锁必须报告涉及的字，且字库仍可编译、校样仍可用。
    // 静态情形：锁引用了既不在主库也不在补字列表的字。
    const broken=runMerge({
      main:demo,
      sources:[{id:'alpha',font:sourceAlpha},{id:'beta',font:sourceBeta}],
      missing:['B','C'],
      locks:[['C','E']], // E 不在补字列表，主库也没有
    });
    assert(broken.conflicts.some(c=>c.kind==='lock-unknown'&&c.pair.join('')==='CE'));
    assert(proofSvg(layout(broken.compiled,{...settings,text:'BC'}),false).includes('<svg'));
    // 合成阶段情形：两个缺字没有任何共同字源，锁无法保留。
    const split=runMerge({
      main:demo,
      sources:[{id:'alpha',font:sourceAlpha},{id:'beta',font:sourceBeta}],
      missing:['C','E'], // C 仅 alpha 提供，E 仅 beta 提供
      locks:[['C','E']],
    });
    assert(split.conflicts.some(c=>c.kind==='lock-unpreserved'&&c.pair.join('')==='CE'));
    assert(proofSvg(layout(split.compiled,{...settings,text:'CE'}),false).includes('<svg'));
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
