// 零宽空格（U+200B）：用户标记的可断位置，本身不排版、不占宽。
export const SOFT_BREAK='​';
// 把样文按硬换行切成段，逐字记录原文位置，识别软断点。
export function tokenize(font,text){
  if(typeof text!=='string'||text.length>160)throw Error('样文最多 160 个 UTF-16 字符单位。');
  const clean=text.replace(/\r\n/g,'\n');
  if(clean.split('\n').length>5)throw Error('样文最多五行。');
  let index=0;
  return clean.split('\n').map((line,row)=>{
    const atoms=[],spread=[...line];
    let column=0;
    for(const source of spread){
      const origin={index,row,column};
      index+=source.length;
      column+=1;
      if(source===SOFT_BREAK){atoms.push({type:'mark',origin});continue;}
      const glyph=font.glyphs.get(source);
      atoms.push({type:'glyph',source,breakable:source===' ',
        glyph:glyph??font.glyphs.get(font.fallback),missing:!glyph,origin});
    }
    return atoms;
  });
}
// 一段之内抽出字形序列与字形间隙上的可断边界。
// gaps[e] 表示 glyphs[e] 之前的间隙。space 型断行时该空格字形留在前行并在行末不占宽，
// 因此空格之后的间隙同样标记为可断（space 型），断行点取在空格之后。
export function prepareSection(atoms){
  const glyphs=[],gaps=[];
  let pending=null;
  for(const atom of atoms){
    if(atom.type==='mark'){
      if(glyphs.length&&!pending)pending={type:'mark',origin:atom.origin};
      continue;
    }
    if(glyphs.length)gaps[glyphs.length]=pending;
    glyphs.push(atom);
    if(atom.breakable){
      // 空格本身：当前间隙（空格之前）与下一间隙（空格之后）都可断
      gaps[glyphs.length-1]=gaps[glyphs.length-1]??{type:'space',origin:atom.origin};
      pending={type:'space',origin:atom.origin};
    }else{
      pending=null;
    }
  }
  return {glyphs,gaps};
}
