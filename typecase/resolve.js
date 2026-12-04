export function resolve(font,text){
  if(typeof text!=='string'||text.length>160||text.split('\n').length>5)throw Error('样文最多五行及 160 个 UTF-16 字符单位。');
  let index=0;
  return text.replace(/\r\n/g,'\n').split('\n').map((line,row)=>{
    let column=0;
    return [...line].map(source=>{
      const glyph=font.glyphs.get(source);
      const origin={index,row,column};
      index+=source.length;
      column+=1;
      return {source,glyph:glyph??font.glyphs.get(font.fallback),missing:!glyph,origin};
    });
  });
}
