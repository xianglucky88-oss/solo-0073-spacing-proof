export function metrics(font){
  const {units,ascent,descent}=font;
  if(!Number.isInteger(units)||units<32||units>4096||!Number.isInteger(ascent)||ascent<1||ascent>units*2||
     !Number.isInteger(descent)||descent<0||descent>units)throw Error('字体度量无效。');
  return {units,ascent,descent};
}
