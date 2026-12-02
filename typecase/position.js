import {pairKey} from './pairs.js';
export function placeLine(font,tokens,kerning){
  let pen=0;
  const glyphs=tokens.map((token,i)=>{
    const previous=tokens[i-1];
    const adjust=kerning&&previous&&!previous.missing&&!token.missing ? (font.pairs.get(pairKey(previous.glyph.ch,token.glyph.ch))??0) : 0;
    pen+=adjust;
    const item={...token,x:pen,adjust};
    pen+=token.glyph.advance;
    return item;
  });
  return {glyphs,width:pen};
}
