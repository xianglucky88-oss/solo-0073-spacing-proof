export function resolve(font,text){
  if(typeof text!=='string'||text.length>160||text.split('\n').length>5)throw Error('样文最多五行及 160 个 UTF-16 字符单位。');
  return text.replace(/\r\n/g,'\n').split('\n').map(line=>{
    const tokens=[];
    let index=0;
    for(const source of line){
      const sequence=font.compose.get(source);
      if(sequence)for(const ch of sequence)tokens.push({source,glyph:font.glyphs.get(ch),missing:false,index});
      else{
        const glyph=font.glyphs.get(source);
        tokens.push({source,glyph:glyph??font.glyphs.get(font.fallback),missing:!glyph,index});
      }
      index++;
    }
    return tokens;
  });
}
