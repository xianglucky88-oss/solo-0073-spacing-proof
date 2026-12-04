// Deterministic acceptance samples for local plate revision.
// Coordinates are glyph units; y points upward in the font contract.

export function rectContour(x, y, width, height) {
  return [
    ['M', x, y],
    ['L', x + width, y],
    ['L', x + width, y + height],
    ['L', x, y + height],
  ];
}

const sharedShape = [rectContour(120, 120, 360, 560)];
// Same ink as sharedShape, but starts at a split point on the lower straight
// edge, traverses the contour, and closes through the remaining edge piece.
const sharedShapeRewritten = [[
  ['M', 300, 120],
  ['L', 480, 120],
  ['L', 480, 680],
  ['L', 120, 680],
  ['L', 120, 120],
  ['L', 300, 120],
]];
const sharedShapeReversed = [[
  ['M', 120, 120],
  ['L', 120, 680],
  ['L', 480, 680],
  ['L', 480, 120],
  ['L', 120, 120],
]];

export function sharedAdvanceSample() {
  const raw = {
    units: 1000,
    ascent: 760,
    descent: 200,
    fallback: '□',
    glyphs: [
      {ch: '同', advance: 420, contours: sharedShape},
      {ch: '形', advance: 760, contours: sharedShapeRewritten},
      {ch: '□', advance: 600, contours: [rectContour(40, 25, 520, 555)]},
    ],
    pairs: [],
  };
  const settings = {text: '同形', kerning: false, spacing: 1.15, align: 'left', size: 80};
  return {
    name: 'two-characters-one-ink-different-advances',
    raw,
    settings,
    cases: [
      {id: 'r1c1', char: '同', advance: 420, x: 0},
      {id: 'r1c2', char: '形', advance: 760, x: 420},
    ],
    representationVariants: [sharedShape, sharedShapeRewritten, sharedShapeReversed],
  };
}

export function extraHoleSample() {
  const outer = rectContour(100, 100, 600, 600);
  const sharedHole = rectContour(250, 250, 200, 200);
  const extraHole = rectContour(520, 520, 80, 80);
  const oneHole = [outer, sharedHole];
  const twoHoles = [outer, sharedHole, extraHole];
  const raw = {
    units: 1000,
    ascent: 760,
    descent: 200,
    fallback: '□',
    glyphs: [
      {ch: '甲', advance: 800, contours: oneHole},
      {ch: '由', advance: 800, contours: twoHoles},
      {ch: '□', advance: 600, contours: [rectContour(40, 25, 520, 555)]},
    ],
    pairs: [],
  };
  const settings = {text: '甲由', kerning: false, spacing: 1.15, align: 'left', size: 80};
  return {
    name: 'near-identical-glyphs-one-extra-hole',
    raw,
    settings,
    oneHole,
    twoHoles,
    removeExtraHoleTarget: {instanceId: 'r1c2', row: 1, index: 2, source: '由'},
    replacementContours: oneHole,
  };
}

export function crossLineRevisionSample() {
  const upper = rectContour(100, 100, 400, 600);       // row 1: x 100..500, y 100..700；SVG 下沿 Y=700
  const neighbor = rectContour(100, 100, 400, 600);     // row 2 first glyph；SVG 上沿 Y=900
  const oldTarget = rectContour(100, 100, 200, 200);    // small original second glyph
  // Added correction bridge in the target's local coordinates.  At pen x=600
  // and row-2 baseline=1600 it becomes SVG x=240..340 and Y=700..900, sharing
  // boundary segments with row-1 “上” at Y=700 and row-2 “邻” at Y=900.
  const correctionStroke = rectContour(-360, 700, 100, 200);
  const revisedContours = [oldTarget, correctionStroke];
  const raw = {
    units: 1000,
    ascent: 800,
    descent: 200,
    fallback: '□',
    glyphs: [
      {ch: '上', advance: 700, contours: [upper]},
      {ch: '邻', advance: 600, contours: [neighbor]},
      {ch: '改', advance: 600, contours: [oldTarget]},
      {ch: '□', advance: 600, contours: [rectContour(40, 25, 520, 555)]},
    ],
    pairs: [],
  };
  const settings = {text: '上\n邻改', kerning: false, spacing: 0.8, align: 'left', size: 100};
  return {
    name: 'second-line-revision-touches-current-and-previous-line',
    raw,
    settings,
    target: {instanceId: 'r2c2', row: 2, index: 2, source: '改'},
    revisedContours,
    note: '将第二行“改”的墨迹替换为带上行修正笔画的修订字模；该笔画按实际奇偶墨迹同时接触本行“邻”和上一行“上”。',
    expectedContactsAfter: [
      {kind: 'inline', instanceId: 'r2c1', otherInstanceId: 'r2c2'},
      {kind: 'cross-line', instanceId: 'r1c1', otherInstanceId: 'r2c2'},
    ],
  };
}
