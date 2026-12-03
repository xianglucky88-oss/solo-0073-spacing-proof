// 馆藏标签竖排分组所用的内置矢量字库。
// 坐标单位为字体单位（em=1000），轮廓只使用 M/L，便于 Node 与浏览器共用。
// turns 是“字库指定转向”：标点没有独立竖体时，按这里的角度旋转后进入竖向推进。

const rect = (x0, y0, x1, y1) => [
  ['M', x0, y0],
  ['L', x1, y0],
  ['L', x1, y1],
  ['L', x0, y1],
];

const segment = {
  top: [80, 610, 520, 700],
  middle: [80, 355, 520, 445],
  bottom: [80, 60, 520, 150],
  upperLeft: [80, 445, 170, 610],
  upperRight: [430, 445, 520, 610],
  lowerLeft: [80, 150, 170, 355],
  lowerRight: [430, 150, 520, 355],
};

const digitSegments = {
  0: ['top', 'bottom', 'upperLeft', 'upperRight', 'lowerLeft', 'lowerRight'],
  1: ['upperRight', 'lowerRight'],
  2: ['top', 'middle', 'bottom', 'upperRight', 'lowerLeft'],
  3: ['top', 'middle', 'bottom', 'upperRight', 'lowerRight'],
  4: ['middle', 'upperLeft', 'upperRight', 'lowerRight'],
  5: ['top', 'middle', 'bottom', 'upperLeft', 'lowerRight'],
  6: ['top', 'middle', 'bottom', 'upperLeft', 'lowerLeft', 'lowerRight'],
  7: ['top', 'upperRight', 'lowerRight'],
  8: ['top', 'middle', 'bottom', 'upperLeft', 'upperRight', 'lowerLeft', 'lowerRight'],
  9: ['top', 'middle', 'bottom', 'upperLeft', 'upperRight', 'lowerRight'],
};

const digitGlyphs = Object.entries(digitSegments).map(([ch, names]) => ({
  ch,
  advance: 620,
  contours: names.map(name => rect(...segment[name])),
}));

const slash = [
  ['M', 90, 98],
  ['L', 470, 738],
  ['L', 530, 702],
  ['L', 150, 62],
];

const glyphs = [
  ...digitGlyphs,
  { ch: '-', advance: 520, contours: [rect(120, 330, 500, 410)] },
  { ch: '/', advance: 620, contours: [slash] },
  { ch: '.', advance: 420, contours: [rect(250, 60, 350, 160)] },
  {
    ch: ':',
    advance: 420,
    contours: [rect(250, 230, 350, 330), rect(250, 500, 350, 600)],
  },
  {
    ch: '□',
    advance: 600,
    contours: [rect(40, 40, 560, 720), rect(110, 120, 490, 640)],
  },
];

export const labelTurns = {
  '-': 'cw',
  '/': 'cw',
  '.': 'cw',
  ':': 'ccw',
  '、': 'cw',
  '，': 'cw',
  '。': 'upright',
};

export const labelFont = {
  units: 1000,
  ascent: 900,
  descent: 120,
  fallback: '□',
  turns: labelTurns,
  glyphs,
  pairs: [
    ['1', '2', -70],
    ['2', '3', -50],
    ['2', '0', -40],
    ['2', '4', -60],
    ['0', '2', -30],
    ['2', '1', -20],
    ['4', '2', -25],
  ].map(([left, right, adjustment]) => ({ left, right, adjustment })),
};
