import assert from 'node:assert/strict';
import {compileFont} from '../typecase/font.js';
import {demo} from '../typecase/demo.js';
import {layout} from '../typecase/layout.js';
import {reflow} from '../typecase/reflow.js';
import {proofSvg} from '../typecase/proof-svg.js';
import {tokenize,SOFT_BREAK} from '../typecase/tokenize.js';

const font=compileFont(demo);
const scale=92/font.units;
const base={kerning:true,spacing:1.15,size:92,align:'left'};
const px=units=>units*scale;     // 字体单位栏宽换算成像素
const measureUnits=valuePx=>valuePx/scale; // 像素栏宽换算成字体单位
const place=(text,measurePx,extra={})=>layout(font,{...base,mode:'reflow',measurePx,text,...extra});

const scenarios={
  // 只在空格/零宽空格处软换行；硬换行与空行保留；软换行空格行末不占宽。
  wrap(){
    const r=place('AVAVA TO VA',320);
    assert.equal(r.ok,true);
    assert.equal(r.lines.length,2);
    assert(r.lines[0].width<=measureUnits(320)+1e-9);
    // 第一行在空格处断，空格不归任何一行：行末是 A，下一行以 T 开头
    assert.equal(r.lines[0].glyphs.at(-1).source,'A');
    assert.equal(r.lines[1].glyphs[0].source,'T');
    assert(r.breaks.some(b=>b.kind==='space'));
    // 每个字都能回溯到重排前的原文位置
    const all=r.lines.flatMap(l=>l.glyphs);
    assert(all.every(g=>g.origin&&Number.isInteger(g.origin.index)));
    assert.equal(all[0].origin.index,0);
  },
  hardLines(){
    const r=place('AVAVA\n\nTO VA',560); // 宽到本可一行，但硬换行与空行必须保留
    assert.equal(r.ok,true);
    assert.equal(r.lines.length,3);
    assert.equal(r.lines[1].glyphs.length,0); // 空行
    assert.equal(r.lines[0].glyphs[0].source,'A');
    assert.equal(r.lines[2].glyphs[0].source,'T');
    // 固定基线步距
    const step=(font.ascent+font.descent)*1.15;
    assert.equal(r.lines[1].baseline,step);
    assert.equal(r.lines[2].baseline,2*step);
  },
  zwsp(){
    const r=place(`AV${SOFT_BREAK}AVA`,200);
    assert.equal(r.ok,true);
    assert.equal(r.lines.length,2);
    assert.equal(r.lines[0].glyphs.map(g=>g.source).join(''),'AV');
    assert.equal(r.lines[1].glyphs.map(g=>g.source).join(''),'AVA');
    assert(r.breaks.some(b=>b.kind==='mark'));
  },
  // 行末软换行空格不占宽：去掉它后行宽必须等于纯字形宽度
  trailingSpaceFree(){
    const r=place('AVAVA TO VA',320);
    const first=r.lines[0];
    assert(Math.abs(first.width-first.glyphs.at(-1).x-first.glyphs.at(-1).glyph.advance)<1e-9);
    assert(!first.glyphs.some(g=>g.source===' '));
  },
  // 优先行数最少
  fewestLines(){
    const tight=place('AVAVA TO VA',320),loose=place('AVAVA TO VA',760);
    assert.equal(tight.lines.length,2);
    assert.equal(loose.lines.length,1);
  },
  // 字偶关闭时位置回退到纯前进量
  kerningOff(){
    const on=place('AVAVA',520,{kerning:true}),off=place('AVAVA',520,{kerning:false});
    assert.equal(on.lines[0].glyphs[1].x,485);
    assert.equal(off.lines[0].glyphs[1].x,590);
  },
  // 缺字占位照旧参与排版并记录来源
  fallback(){
    const r=place('A🤲V',520);
    const [,missing]=r.lines[0].glyphs;
    assert(missing.missing);
    assert.equal(missing.glyph.ch,'□');
    assert.equal(missing.source,'🤲');
    assert.equal(missing.origin.column,1);
    assert.equal(missing.origin.index,1); // UTF-16 偏移；emoji 占两个码元故下一字 index 为 3
  },
  // 不可断片段超栏：指出是哪段文字放不下
  overflow(){
    const r=place('AVAVA',120); // 宽度远小于一个字也放不下的栏
    assert.equal(r.ok,false);
    assert.equal(r.reason,'overflow');
    assert(r.overflows.length>=1);
    assert(r.overflows[0].text.includes('A'));
  },
  // 宽度都能排下但需要超过五行
  tooManyLines(){
    const text='A A A A A A'; // 6 个 A 被空格隔开，窄栏每行一个
    const r=place(text,90);
    assert.equal(r.ok,false);
    assert.equal(r.reason,'overflow');
    assert(r.minimum>5);
  },
  // 宽度够但行间墨迹碰撞：构造上下伸很长、任何允许的基线步距内都必碰的字体
  collision(){
    const tall={units:1000,ascent:750,descent:210,fallback:'□',
      glyphs:[
        {ch:'X',advance:300,contours:[[['M',10,720],['L',290,720],['L',290,-720],['L',10,-720]]]},
        {ch:' ',advance:200,contours:[]},
        {ch:'□',advance:300,contours:[[['M',10,10],['L',290,10],['L',290,290],['L',10,290]]]},
      ],pairs:[]};
    const f2=compileFont(tall);
    const r=layout(f2,{...base,mode:'reflow',measurePx:px(300),text:'X X'});
    assert.equal(r.ok,false);
    assert.equal(r.reason,'collision');
    assert(r.collisions.length>=1);
    // 行距拉大到不再碰撞时恢复合法
    const fine=layout(f2,{...base,mode:'reflow',measurePx:px(300),spacing:2.2,text:'X X'});
    assert.equal(fine.ok,true);
    assert.equal(fine.lines.length,2);
  },
  // 失败结果仍可生成带版心框的 SVG；成功 SVG 含栏框
  svg(){
    const ok=place('AVAVA TO VA',320);
    const svg=proofSvg(ok,true);
    assert(svg.includes('stroke="#bf5b33"'));
    const fail=place('AVAVA',120);
    assert.equal(fail.ok,false);
    assert.doesNotThrow(()=>proofSvg(fail,true));
  },
  // 墨迹越界判定：带外伸的字即使推进量有余量也不能压出右边
  inkMargin(){
    const stick={units:1000,ascent:750,descent:210,fallback:'□',
      glyphs:[
        {ch:'P',advance:300,contours:[[['M',0,600],['L',360,600],['L',360,500],['L',0,500]]]}, // 墨迹右伸到 360
        {ch:'□',advance:300,contours:[[['M',0,0],['L',10,0],['L',10,10],['L',0,10]]]},
      ],pairs:[]};
    const f3=compileFont(stick);
    // 栏宽取推进量 300 对应的像素：advance 放得下，但墨迹 360 越界，必须判失败
    const r=layout(f3,{...base,mode:'reflow',measurePx:px(300),text:'P'});
    assert.equal(r.reason,'overflow');
    const r2=layout(f3,{...base,mode:'reflow',measurePx:px(360),text:'P'});
    assert.equal(r2.ok,true);
  },
  // 分词器记录原文位置并识别零宽空格
  tokenizer(){
    const sections=tokenize(font,`A V${SOFT_BREAK}A\nB`);
    assert.equal(sections.length,2);
    const marks=sections[0].filter(a=>a.type==='mark');
    assert.equal(marks.length,1);
    const glyphs=sections[0].filter(a=>a.type==='glyph');
    assert.equal(glyphs[0].origin.index,0);
    assert.equal(glyphs[1].source,' ');
    assert(glyphs[1].breakable);
  },
  // 手工分行旧用法在关闭重排时完全不变
  manualLegacy(){
    const r=layout(font,{...base,mode:'manual',text:'AVAVA\nTO VA'});
    assert.equal(r.ok,true);
    assert.equal(r.lines.length,2);
    assert.equal(r.lines[0].glyphs[1].x,485);
    assert.equal(r.measure,null);
  },
  // 边界：连续空格、硬换行后行首空格、空文本、纯空格、段首零宽空格、多个空行
  edges(){
    const L=(t,m)=>layout(font,{...base,mode:'reflow',measurePx:px(m),text:t});
    // 连续空格：在第一个空格断行后，第二个空格作为下一行行首保留
    const dbl=L('AVAVA  TO',2600);
    assert.equal(dbl.ok,true);
    assert.equal(dbl.lines[0].glyphs.at(-1).source,'A');
    assert.equal(dbl.lines[1].glyphs[0].source,' ');
    // 硬换行后的行首空格保留
    const lead=L('AVAVA\n TO',9000);
    assert.equal(lead.lines[1].glyphs[0].source,' ');
    // 空文本产生一个空行，高度仍为一个行盒
    const empty=L('',9000);
    assert.equal(empty.lines.length,1);
    assert.equal(empty.lines[0].glyphs.length,0);
    assert.equal(empty.height,font.ascent+font.descent);
    // 纯空格保留为可见空白字形并计宽
    const spaces=L('   ',9000);
    assert.equal(spaces.lines[0].glyphs.length,3);
    assert(spaces.lines[0].width>0);
    // 段首零宽空格被忽略，不产生空行
    const zwspHead=L(`${SOFT_BREAK}AVAVA`,9000);
    assert.equal(zwspHead.lines.length,1);
    assert.equal(zwspHead.lines[0].glyphs.length,5);
    // 多个空行都保留，基线按固定步距排布
    const blanks=L('A\n\n\nB',9000);
    assert.deepEqual(blanks.lines.map(l=>l.glyphs.length),[1,0,0,1]);
    const step=(font.ascent+font.descent)*1.15;
    assert.deepEqual(blanks.lines.map(l=>l.baseline),[0,step,2*step,3*step]);
    // 连续空格断行不产生空白行：一个空格留作行内空白，另一个承担断行被消费
    const dbl2=L('A  B',1000);
    assert.equal(dbl2.ok,true);
    assert(dbl2.lines.every(l=>l.glyphs.some(g=>g.source!==' ')));
    assert.equal(dbl2.lines.length,2);
  },
  // 等宽字体：验证剩余宽度平方和（SSE）选优与平局时靠前行在更靠后位置断
  optimization(){
    const mono=(ch,adv=100)=>({ch,advance:adv,contours:[[['M',10,10],['L',adv-10,10],['L',adv-10,90],['L',10,90]]]});
    const mf=compileFont({units:1000,ascent:750,descent:210,fallback:'#',
      glyphs:[mono('a'),mono('b'),mono('c'),mono('d'),{ch:' ',advance:100,contours:[]},mono('#')],pairs:[]});
    // 栏宽 300：'a b c d' 排成两行 a b | c d，每行宽 300（含一个内部空格）。
    const r=layout(mf,{...base,mode:'reflow',measurePx:px(300),text:'a b c d'});
    assert.equal(r.ok,true);
    assert.equal(r.lines.length,2);
    assert.equal(r.lines[0].glyphs.map(g=>g.source).join(''),'a b');
    assert.equal(r.lines[1].glyphs.map(g=>g.source).join(''),'c d');
    // SSE：两行各宽 300，栏 300 => 0
    const sse=r.lines.reduce((s,l)=>s+(r.measure-l.width)**2,0);
    assert(Math.abs(sse)<1e-6);
    // 更窄栏宽 250：每个空格都必须断，分隔空格移除 => 每字一行
    const tight=layout(mf,{...base,mode:'reflow',measurePx:px(250),text:'a b c d'});
    assert.equal(tight.lines.length,4);
    assert.deepEqual(tight.lines.map(l=>l.glyphs[0].source),['a','b','c','d']);
  },
  // 居中/右对齐时墨迹仍不得越出栏框（按对齐偏移后的实际墨迹判定，而非只看前进量）
  alignedInk(){
    const stick={units:1000,ascent:750,descent:210,fallback:'□',
      glyphs:[
        // 墨迹范围 0..360，左沿正好在 0、右沿超出 advance 300
        {ch:'P',advance:300,contours:[[['M',0,600],['L',360,600],['L',360,500],['L',0,500]]]},
        {ch:'□',advance:300,contours:[[['M',0,0],['L',10,0],['L',10,10],['L',0,10]]]},
      ],pairs:[]};
    const f3=compileFont(stick);
    // 左对齐：栏宽 300 装得下 advance 但墨迹右伸 360 越界；360 恰好放下
    assert.equal(layout(f3,{...base,align:'left',mode:'reflow',measurePx:px(300),text:'P'}).reason,'overflow');
    assert.equal(layout(f3,{...base,align:'left',mode:'reflow',measurePx:px(360),text:'P'}).ok,true);
    // 居中：偏移 m/2 后墨迹左沿变负，需要 m>=720 才不越界
    assert.equal(layout(f3,{...base,align:'center',mode:'reflow',measurePx:px(400),text:'P'}).reason,'overflow');
    assert.equal(layout(f3,{...base,align:'center',mode:'reflow',measurePx:px(720),text:'P'}).ok,true);
    // 右对齐：右移 (m-300) 后墨迹左沿 0 变负，任意正栏宽都越界
    assert.equal(layout(f3,{...base,align:'right',mode:'reflow',measurePx:px(420),text:'P'}).reason,'overflow');
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的重排检查 ${key}`);
  scenarios[key]();
  console.log(`reflow:${key} 通过`);
}
