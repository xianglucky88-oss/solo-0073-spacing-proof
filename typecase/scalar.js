export function scalar(value){
  if(typeof value!=='string'||[...value].length!==1||/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))throw Error('字形键必须是单个可排版字符。');
  return value;
}
