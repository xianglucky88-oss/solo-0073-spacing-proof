import {pairKey} from './pairs.js';
export function placeLine(font,tokens,kerning,kerningLookup){
  let pen=0;
  const glyphs=tokens.map((token,i)=>{
    const previous=tokens[i-1];
    const key=previous?pairKey(previous.glyph.ch,token.glyph.ch):null;
    const adjust=kerning&&previous&&!previous.missing&&!token.missing
      ? (kerningLookup ? (kerningLookup(previous.glyph.ch,token.glyph.ch) ?? 0) : (font.pairs.get(key)??0))
      : 0;
    pen+=adjust;
    const item={...token,x:pen,adjust};
    pen+=token.glyph.advance;
    return item;
  });
  return {glyphs,width:pen};
}
