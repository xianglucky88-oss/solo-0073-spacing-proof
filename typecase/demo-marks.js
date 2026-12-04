const box=(x0,y0,x1,y1)=>[[['M',x0,y0],['L',x1,y0],['L',x1,y1],['L',x0,y1]]];
// 自制字库：带上、下附标的排印示例。
// 'a' 的 top 类候选相接位置：(300,520) 最靠近；(140,800) 抬高并左移。
// 连续两个 'a'+◌̃ 时，第一簇取最靠近的位置会阻塞第二簇，须抬高第一簇才能两簇合规。
export const demoMarks={units:1000,ascent:800,descent:260,fallback:'□',
  glyphs:[
    {ch:'a',advance:560,contours:box(30,0,470,500),anchors:{top:[[300,520],[140,800]],bottom:[[360,-30]]}},
    {ch:'l',advance:240,contours:box(60,0,180,780)},
    {ch:'\u0303',advance:0,mark:'top',hang:[0,0],contours:box(-240,0,240,300),anchors:{top:[[0,320],[120,360]]}},
    {ch:'\u0301',advance:0,mark:'top',hang:[0,0],contours:box(-120,0,120,160)},
    {ch:'\u0328',advance:0,mark:'bottom',hang:[0,0],contours:box(-70,-190,70,0)},
    {ch:' ',advance:260,contours:[]},
    {ch:'□',advance:600,contours:box(40,25,560,580)},
  ],
  pairs:[['a','a',-100],['a','l',-100],['l','a',-60]].map(([left,right,adjustment])=>({left,right,adjustment})),
  compose:[['\u00e3',['a','\u0303']],['\u00e1',['a','\u0301']]].map(([ch,sequence])=>({ch,sequence})),
};
