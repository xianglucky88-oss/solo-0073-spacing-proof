// 制版核对样本（一个样本集，旗舰字形「版」在同一字框内分区包含三种规定构造，
// 另有「孔/共/切/套/小」五个聚焦字形用于逐条规则的精确断言）。
//
// 分区（「版」字，字库单位，y 向上）：
//   A 区 x 20–390   环带（二次曲线内外圈）穿进二次曲线叶形块，多处相交；
//   B 区 x 410–790  单条旧轮廓沿同一桥边异向重走，围出真实内孔；
//   C 区 x 780–1200 二次曲线弧与矩形边仅在曲线切点 T 相碰的两块墨。
//
// 聚焦字形：
//   孔 —— 同边异向重走留孔（桥边消去，外/孔两圈）；
//   共 —— 两个方块共边且异向，两侧皆墨，共边不得成为刀线；
//   切 —— 两块只在二次曲线切点相碰，必须分别走刀；
//   套 —— 小孔内的三角墨块只与保留的孔边在一点相触（套印核对）；
//   小 —— 小面策略矩阵：批准可删 / 未批准 / 相触不分离 / 接触孔 / 超面积。

const M = (x, y) => ['M', x, y];
const L = (x, y) => ['L', x, y];
const Q = (cx, cy, x, y) => ['Q', cx, cy, x, y];

export function rectContour(x0, y0, x1, y1) {
  return [M(x0, y0), L(x1, y0), L(x1, y1), L(x0, y1)];
}

// 二次曲线“椭圆”环：四个 Q，控制点在包围盒四角，切点在四边中点。
function qEllipse(x0, y0, x1, y1) {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return [
    M(x0, my),
    Q(x0, y1, mx, y1),
    Q(x1, y1, x1, my),
    Q(x1, y0, mx, y0),
    Q(x0, y0, x0, my),
  ];
}

// —— B 区 / 「孔」：桥边 P(580,620)–Q(580,460) 被同一条轮廓正反各走一次 ——
export const BRIDGE_OUTER = {x0: 420, y0: 80, x1: 740, y1: 620};
export const BRIDGE_HOLE = {x0: 520, y0: 260, x1: 640, y1: 460};
export const BRIDGE_P = [580, 620]; // 桥在外圈顶边的端点
export const BRIDGE_Q = [580, 460]; // 桥在内孔顶边中点
export const BRIDGE_ZONE = [580, 540];

export function bridgeContour() {
  const {x0, y0, x1, y1} = BRIDGE_OUTER;
  const h = BRIDGE_HOLE;
  const P = BRIDGE_P, Qq = BRIDGE_Q;
  return [
    M(x0, y0),          // (420,80) 外圈左下
    L(x1, y0),          // 外圈底边
    L(x1, y1),          // 外圈右边
    L(P[0], P[1]),      // 外圈顶边 → 桥外端 P
    L(Qq[0], Qq[1]),    // 桥 P→Q（下行，第一次）
    L(h.x1, h.y1),      // 内孔顶边右半 → (640,460)
    L(h.x1, h.y0),      // 内孔右边下行 → (640,260)
    L(h.x0, h.y0),      // 内孔底边 → (520,260)
    L(h.x0, h.y1),      // 内孔左边上行 → (520,460)
    L(Qq[0], Qq[1]),    // 内孔顶边左半回到 Q
    L(P[0], P[1]),      // 桥 Q→P（上行，同边异向第二次）
    L(x0, y1),          // 外圈顶边 P→左上 (420,620)
    L(x0, y0),          // 外圈左边回到起点
  ];
}

// —— C 区 / 「切」：曲线弧终点 T 即与矩形底边相切的唯一点 ——
export const TANGENT_POINT = [380, 300];
export function tangentBlockA(shiftX = 0) {
  const t = TANGENT_POINT;
  return [
    M(120 + shiftX, 120),
    L(120 + shiftX, 200),
    Q(260 + shiftX, 300, t[0] + shiftX, t[1]), // 终点 T，末端切线水平
    L(t[0] + shiftX, 120),
    L(120 + shiftX, 120),
  ];
}
export function tangentBlockB(shiftX = 0) {
  return rectContour(320 + shiftX, 300, 540 + shiftX, 520); // 底边 y=300 经过 T
}
export const VERSION_C_SHIFT = 660; // 「版」字 C 区整体右移

// —— A 区 / 「版」：环带 + 穿进二次曲线叶形块 ——
export function ringBandContours() {
  return [
    qEllipse(40, 60, 360, 620),   // 环带外圈（二次曲线）
    qEllipse(120, 220, 280, 460), // 环带内孔
    [M(150, 0), L(150, 700), Q(330, 350, 150, 0)], // 二次曲线叶形穿带
  ];
}

// —— 「共」：两个共边方块，共享 x=500 边且走向相反 ——
export function sharedEdgeContours() {
  const left = rectContour(100, 100, 500, 500);            // 共享边上行
  const right = [                                          // 共享边下行（异向）
    M(500, 500), L(500, 100), L(900, 100), L(900, 500),
  ];
  return [left, right];
}
export const SHARED_EDGE_MID = [500, 300];

// —— 「套」：大框 + 保留孔 + 孔内三角块在孔底边一点相触 ——
export const HOLE_CONTACT_POINT = [500, 300];
export function holeContactContours() {
  return [
    rectContour(100, 100, 900, 900), // 外框
    rectContour(300, 300, 700, 700), // 真实孔（保留孔边）
    [M(500, 300), L(540, 360), L(460, 360)], // 孔内三角，顶点 T 触孔边
  ];
}

// —— 「小」：小面策略矩阵 ——
export const SMALL_GLYPH_FACES = {
  F1_APPROVED_ISOLATED: {bbox: [700, 700, 730, 730], areaUnits2: 900},
  F2_UNAPPROVED_ISOLATED: {bbox: [700, 400, 730, 430], areaUnits2: 900},
  F3_APPROVED_POINT_TOUCH_MAIN: {bbox: [300, 700, 330, 730], areaUnits2: 900},
  F4_APPROVED_TOUCHS_HOLE: {bbox: [150, 130, 190, 160], areaUnits2: 600},
  F5_APPROVED_OVER_AREA: {bbox: [700, 100, 800, 200], areaUnits2: 10000},
};
export function smallFaceContours() {
  const f = SMALL_GLYPH_FACES;
  return [
    rectContour(80, 300, 300, 700),                 // 主墨块 M1
    rectContour(80, 80, 260, 260),                  // 带孔主块 M2 外圈
    rectContour(130, 130, 210, 210),                 // M2 的孔 H2
    rectContour(...f.F1_APPROVED_ISOLATED.bbox),     // F1 孤立小面（批准可删）
    rectContour(...f.F2_UNAPPROVED_ISOLATED.bbox),   // F2 孤立但无批准
    rectContour(...f.F3_APPROVED_POINT_TOUCH_MAIN.bbox), // F3 与 M1 角点相触
    [M(170, 130), L(150, 160), L(190, 160)],         // F4 触 H2 孔边的三角
    rectContour(...f.F5_APPROVED_OVER_AREA.bbox),    // F5 面积超上限
  ];
}

// —— 超出可判容差的导入：两块竖边净缝 0.1 单位（< judgeTolerance 0.5）且无确切接触 ——
export const BAD_GAP = 0.1;
export function badToleranceContours() {
  return [
    rectContour(100, 100, 300, 300),
    rectContour(300 + BAD_GAP, 100, 500 + BAD_GAP, 300),
  ];
}

export const plateSamplePolicy = Object.freeze({
  unitsPerMm: 40,        // 1600 字库单位² = 1 mm²
  maxDeleteAreaMm2: 2,   // 实物面积上限 2 mm² → 3200 单位²
  minSeparationUnits: 0,
  judgeTolerance: 0.5,
  curveTolerance: 0.02,
});

export const plateSampleFont = {
  units: 1200,
  ascent: 800,
  descent: 200,
  fallback: '□',
  glyphs: [
    {ch: '版', advance: 1200, contours: [
      ...ringBandContours(),
      bridgeContour(),
      tangentBlockA(VERSION_C_SHIFT),
      tangentBlockB(VERSION_C_SHIFT),
    ]},
    {ch: '孔', advance: 800, contours: [bridgeContour()]},
    {ch: '共', advance: 1000, contours: sharedEdgeContours()},
    {ch: '切', advance: 700, contours: [tangentBlockA(0), tangentBlockB(0)]},
    {ch: '套', advance: 1000, contours: holeContactContours()},
    {ch: '小', advance: 1000, contours: smallFaceContours()},
    {ch: '□', advance: 600, contours: [
      rectContour(40, 25, 560, 580),
      rectContour(100, 85, 500, 520),
    ]},
  ],
  pairs: [],
};

export const badToleranceFont = {
  units: 1000, ascent: 750, descent: 210, fallback: '□',
  glyphs: [
    {ch: '险', advance: 700, contours: badToleranceContours()},
    {ch: '□', advance: 600, contours: [rectContour(40, 25, 560, 580), rectContour(100, 85, 500, 520)]},
  ],
  pairs: [],
};

// 构造一条工艺员审批记录。
export function engineerApproval(faceId, approvedBy = '工艺员·林师傅') {
  return {faceId, approvedBy, decision: 'delete', grantedAt: '2026-12-03T09:00:00+08:00', note: '校样核对允许删除该孤立小面'};
}
