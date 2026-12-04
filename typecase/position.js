import {pairKey} from './pairs.js';
export function placeLine(font,tokens,kerning){
  let pen=0,previous=null;
  const glyphs=tokens.map(token=>{
    const adjust=kerning&&previous&&!previous.missing&&!token.missing&&!token.glyph.mark ? (font.pairs.get(pairKey(previous.glyph.ch,token.glyph.ch))??0) : 0;
    pen+=adjust;
    const item={...token,x:pen,adjust};
    pen+=token.glyph.advance;
    if(!token.glyph.mark)previous=token;
    return item;
  });
  return {glyphs,width:pen};
}
