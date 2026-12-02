export function resolve(font,text){
  if(typeof text!=='string'||text.length>160||text.split('\n').length>5)throw Error('样文最多五行及 160 个 UTF-16 字符单位。');
  return text.replace(/\r\n/g,'\n').split('\n').map(line=>[...line].map(source=>{
    const glyph=font.glyphs.get(source);
    return {source,glyph:glyph??font.glyphs.get(font.fallback),missing:!glyph};
  }));
}
