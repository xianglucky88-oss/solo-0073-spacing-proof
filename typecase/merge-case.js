/*
 * 字偶合并的内置复查案例。
 *
 * 主案例 `mergeCase` 同时是一份可编译的轮廓字库（font 字段）和一份合并规格（其余字段）：
 *   - O 与 0 同形（轮廓、前进量完全相同），字偶 O V / 0 V 原表都是 -120；
 *     区间要求 0 V 精确落在 [-120,-120]，而可分配类对只给 -115/-110，
 *     因此最优解里 0 V 是唯一普通例外，并被同形共享类对 R-Round×L-V=-115 遮住；
 *     O V 则真正走类对得到 -115。
 *   - K X 的显式偏移 0 在 locked 中锁定（显式零同样不可改）。
 *   - 第一行 AVTO 中 A V 由 -105 改为 -100（+5）、T O 由 -55 改为 -60（-5），
 *     两处改动互相抵消，行印宽新旧都是 2184；中间字形能看出被前文推移。
 *
 * `mergeConflictCase` 构造保护条件不可兼顾：锁定的 K X=0 无法满足 [10,20]，
 * 且 AVTO 行上限 2000 小于任何方案可达印宽；求解必须失败并回退原校样、列出冲突。
 */

const outline = (...pts) => pts.map(([x, y], i) => [i ? 'L' : 'M', x, y]);

const A = [outline([0, 0], [235, 680], [333, 680], [575, 0], [470, 0], [407, 181], [165, 181], [105, 0]),
  outline([197, 270], [370, 270], [284, 529])];
const V = [outline([2, 680], [108, 680], [286, 162], [470, 680], [573, 680], [330, 0], [238, 0])];
const T = [outline([15, 680], [544, 680], [544, 584], [332, 584], [332, 0], [230, 0], [230, 584], [15, 584])];
const Round = [
  [['M', 20, 340], ['Q', 20, 699, 303, 699], ['Q', 584, 699, 584, 340], ['Q', 584, -18, 303, -18], ['Q', 20, -18, 20, 340]],
  [['M', 128, 340], ['Q', 128, 595, 303, 595], ['Q', 477, 595, 477, 340], ['Q', 477, 86, 303, 86], ['Q', 128, 86, 128, 340]],
];
const K = [outline([60, 0], [180, 0], [180, 250], [290, 250], [470, 0], [600, 0], [380, 330], [590, 680],
  [460, 680], [260, 380], [180, 470], [180, 680], [60, 680])];
const X = [outline([40, 0], [170, 0], [560, 680], [430, 680]),
  outline([430, 0], [560, 0], [170, 680], [40, 680])];
const box = (x, y, w, h) => [outline([x, y], [x + w, y], [x + w, y + h], [x, y + h])];

/* 原逐字表，按输入次序排列；规格与字库共用同一份，避免漂移。 */
export const mergeOldPairs = [
  ['A', 'V', -105],
  ['V', 'A', -100],
  ['T', 'O', -55],
  ['T', 'A', -91],
  ['O', 'V', -120],
  ['0', 'V', -120],
  ['K', 'X', 0],
  ['A', 'O', -40],
  ['X', 'A', -30],
  ['A', '0', -60],
];

const glyphs = [
  ['A', 590, A],
  ['V', 590, V],
  ['T', 560, T],
  ['O', 604, Round],
  ['0', 604, Round], // 与 O 同形同宽
  ['K', 600, K],
  ['X', 600, X],
  [' ', 260, []],
  ['□', 600, box(40, 25, 520, 555).concat([outline([100, 85], [500, 85], [500, 520], [100, 520])])],
].map(([ch, advance, contours]) => ({ ch, advance, contours }));

const fontBase = { units: 1000, ascent: 750, descent: 210, fallback: '□', glyphs };

const sides = {
  A: { left: ['L-A'], right: ['R-A'] },
  V: { left: ['L-V'], right: ['R-V'] },
  T: { left: ['L-T'], right: ['R-T'] },
  O: { left: ['L-Round'], right: ['R-Round'] },
  '0': { left: ['L-Round'], right: ['R-Round', 'R-0'] }, // 同形字可加入共享圆类，也可另立类
  K: { left: ['L-K'], right: ['R-K'] },
  X: { left: ['L-X'], right: ['R-X'] },
};

const classes = [
  { left: 'R-A', right: 'L-V', offset: -100 },        // A V：+5
  { left: 'R-V', right: 'L-A', offset: -95 },           // V A：+5
  { left: 'R-T', right: 'L-Round', offset: -60 },       // T O：-5（与 A V 抵消）
  { left: 'R-T', right: 'L-A', offset: -90 },         // T A：+1
  { left: 'R-Round', right: 'L-V', offset: -115 },    // O V 走此值；0 V 被例外遮住
  { left: 'R-A', right: 'L-Round', offset: -45 },     // A O / A 0 共享
  { left: 'R-X', right: 'L-A', offset: -30 },          // X A：零改变
  { left: 'R-0', right: 'L-V', offset: -110 },         // 0 另立类的候选，仍不满足精确区间
];

const proof = {
  text: 'AVTO\nOV0V\nKX\nKXA',
  intervals: [
    { left: 'A', right: 'V', min: -110, max: -95 },
    { left: 'V', right: 'A', min: -105, max: -90 },
    { left: 'T', right: 'O', min: -70, max: -50 },
    { left: 'T', right: 'A', min: -100, max: -85 },
    { left: 'O', right: 'V', min: -120, max: -110 },
    { left: '0', right: 'V', min: -120, max: -120 }, // 精确区间：只有原偏移 -120 可行
    { left: 'A', right: 'O', min: -60, max: -30 },
    { left: 'A', right: '0', min: -70, max: -40 },
    { left: 'X', right: 'A', min: -40, max: -20 },
    { left: 'K', right: 'X', min: 0, max: 0 },        // 显式零锁定且满足区间
  ],
  maxWidths: [2184, 2160, 1200, 1760], // 第 1 行上限恰为两处改动抵消后的印宽
};

export const mergeCase = {
  ...fontBase,
  pairs: mergeOldPairs.map(([left, right, value]) => ({ left, right, value })),
  sides,
  classes,
  locked: [{ left: 'K', right: 'X', value: 0 }],
  proof,
};

/* 供字库编译使用的原始字体文档（pairs 字段名 adjustment）。 */
export const mergeFontDocument = {
  ...fontBase,
  pairs: mergeOldPairs.map(([left, right, adjustment]) => ({ left, right, adjustment })),
  merge: { sides, classes, locked: mergeCase.locked, proof },
};

/* 不可兼顾的冲突样例：锁定零与区间冲突 + 印宽上限低于可达最小值。 */
export const mergeConflictCase = {
  ...mergeCase,
  proof: {
    ...proof,
    text: 'AVTO\nKX',
    intervals: [
      ...proof.intervals.filter(i => !(i.left === 'K' && i.right === 'X')),
      { left: 'K', right: 'X', min: 10, max: 20 }, // 锁定值 0 不可能满足
    ],
    maxWidths: [2000, 1200], // AVTO 任何方案至少 2184
  },
};

/* 最小无解样例：区间把类候选与原偏移同时排除，且印宽上限不可达。 */
export const mergeTinyConflictCase = {
  units: 1000,
  advances: { A: 100, B: 100 },
  pairs: [{ left: 'A', right: 'B', value: -10 }],
  sides: { A: { right: ['RA'] }, B: { left: ['LB'] } },
  classes: [{ left: 'RA', right: 'LB', offset: -5 }],
  locked: [],
  proof: {
    text: 'AB',
    intervals: [{ left: 'A', right: 'B', min: -20, max: -15 }],
    maxWidths: [150], // 最小印宽为 190（原表 -10 / 类 -5 都只能到 190/195）
  },
};

/* 一个纯约束单元样例：宽度上限迫使在类偏移候选中选择更负的 -40。 */
export const mergeWidthChoiceCase = {
  units: 1000,
  advances: { A: 500, B: 500 },
  pairs: [{ left: 'A', right: 'B', value: -20 }],
  sides: { A: { right: ['RA'] }, B: { left: ['LB'] } },
  classes: [{ left: 'RA', right: 'LB', offsets: [-10, -40] }],
  locked: [],
  proof: { text: 'AB', intervals: [], maxWidths: [960] }, // 500+500+(-40)=960；-10 与例外原值 -20 都超宽
};
