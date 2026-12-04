/**
 * 任务规定的核查样本（确定性数据，无外部依赖）。
 *
 * 字标：AV；规定搭配字偶：A/V。
 *
 * 样本故事（几何均由 typecase/interval-check.js 对整个 u∈[0,1] 扫描确认）：
 *  - 小字号母稿 S(24) 与大字号母稿 L(144) 的控制点对应不同（外圈起点相位
 *    相差 2、内孔起点相位相差 1）。若跳过中间档直接线性插值，字 A 在区间
 *    中段 u≈0.486（字号约 82）发生内孔碰外圈的“中间坍缩”，早段 u≈0.19–0.22
 *    （字号约 47–50）还有一处接触窗口；不能只核对试印字号。
 *  - 关键中间档 g72（必经）有三批试印：
 *      bA1：只提供 A 的首选稿（A 对它偏好第 1，规范对应相位）；
 *      bV1：只提供 V 的首选稿（V 对它偏好第 1）；
 *      bS2：同时提供 A、V 的共享次选稿（两字偏好均为第 2），并携带 AV 字偶；
 *           其控制点采用过渡相位（外圈相位 1、内孔相位 0）与修正坐标。
 *    按印厂“同一字号只能选同一次试印批、受约束字都要用这一套批、规定字偶随批
 *    同用”的规则，A、V 各取首选必然混批，方案非法；唯一共同路线是共享次选批
 *    bS2。
 *  - 选中路线 S24 → g48/b48（与 S 同相位）→ g72/bS2（相位过渡）→ L144
 *    （规范相位）：每条相邻母稿段都通过全程几何核查，最小孔圈间隙 52+ 单位，
 *    绕过中间坍缩。非必经档 g36、g120 按偏好/规则被跳过。
 *  - blockedProgram 是去掉共享批 bS2 的变体：没有共同路线，求解器给出
 *    “哪些字在哪个字号区间不能兼顾”的诊断，并保留 previousRelease 旧发布字样。
 *
 * 相位（contour start rotation）是控制点对应关系的数据化表达：闭合轮廓从哪个
 * 控制点起笔决定逐点插值时的配对；试印批提供的新母稿可以重新对应，这正是
 * 中间批次能“绕过坍缩”的机制。
 */

const cmd = (code, x, y) => [code, x, y];
const line = (pts) => pts.map(([x, y], i) => cmd(i === 0 ? 'M' : 'L', x, y));
// 闭合轮廓循环移位起点（几何不变，改变逐点插值的控制点配对相位）。
const rot = (pts, k) => pts.slice(k).concat(pts.slice(0, k));

// ---------- 各字号规范几何（canonical 控制点，y 向上，units=1000） ----------
const A24 = {
  out: [[10, 0], [245, 705], [355, 705], [590, 0], [455, 0], [405, 175], [195, 175], [140, 0]],
  hole: [[175, 310], [425, 310], [300, 575]],
};
const A36 = {
  out: [[11, 0], [244, 702], [353, 702], [591, 0], [457, 0], [404, 178], [197, 178], [139, 0]],
  hole: [[176, 308], [423, 308], [300, 572]],
};
const A48 = {
  out: [[12, 0], [243, 700], [352, 700], [592, 0], [458, 0], [402, 180], [198, 180], [138, 0]],
  hole: [[178, 306], [422, 306], [300, 570]],
};
const A72 = {
  out: [[8, 0], [240, 695], [345, 695], [588, 0], [462, 0], [400, 185], [200, 185], [135, 0]],
  hole: [[182, 300], [418, 300], [300, 565]],
};
const A120 = {
  out: [[4, 0], [228, 700], [372, 700], [596, 0], [470, 0], [397, 190], [203, 190], [132, 0]],
  hole: [[188, 300], [412, 300], [300, 562]],
};
const A144 = {
  out: [[0, 0], [220, 700], [380, 700], [600, 0], [470, 0], [395, 190], [205, 190], [130, 0]],
  hole: [[190, 300], [410, 300], [300, 560]],
};

const V24 = [[0, 700], [128, 700], [300, 170], [472, 700], [600, 700], [350, 0], [250, 0]];
const V36 = [[1, 694], [124, 694], [298, 169], [471, 694], [592, 694], [347, 0], [248, 0]];
const V48 = [[1, 690], [120, 690], [296, 168], [471, 690], [588, 690], [344, 0], [246, 0]];
const V72 = [[2, 684], [112, 684], [290, 164], [470, 684], [578, 684], [336, 0], [241, 0]];
const V120 = [[2, 682], [110, 682], [288, 163], [470, 682], [575, 682], [333, 0], [240, 0]];
const V144 = [[2, 680], [108, 680], [286, 162], [470, 680], [573, 680], [330, 0], [238, 0]];

// 各锚点实际存储的轮廓命令（含对应相位）。
const A_S = [line(rot(A24.out, 2)), line(rot(A24.hole, 1))];
const A_36 = [line(rot(A36.out, 2)), line(rot(A36.hole, 1))];
const A_48 = [line(rot(A48.out, 2)), line(rot(A48.hole, 1))];
// g72 两个单字首选批：规范相位（与大母稿同对应，但只含单字，不能成批）。
const A_BA1 = [line(A72.out), line(A72.hole)];
const V_BV1 = line(V72);
// 共享次选批 bS2：过渡相位（外圈 1、内孔 0）。
const A_BS2 = [line(rot(A72.out, 1)), line(A72.hole)];
const V_BS2 = line(V72);
const A_120 = [line(A120.out), line(A120.hole)];
const V_120_STORE = line(V120);
const A_L = [line(A144.out), line(A144.hole)];
const V_L = line(V144);
const V_S = line(V24), V_36_STORE = line(V36), V_48 = line(V48), V_L_STORE = line(V144);

const ROLES_A = ['outer', 'hole'];
const ROLES_V = ['outer'];

// 上一套已发布字样（2026-05 版）：独立、完整、可直接编译排版。
const previousReleaseFont = {
  units: 1000, ascent: 750, descent: 210, fallback: '□',
  glyphs: [
    {ch: 'A', advance: 590, contours: [
      line([[0, 0], [235, 680], [333, 680], [575, 0], [470, 0], [407, 181], [165, 181], [105, 0]]),
      line([[197, 270], [370, 270], [284, 529]]),
    ]},
    {ch: 'V', advance: 590, contours: [line([[2, 680], [108, 680], [286, 162], [470, 680], [573, 680], [330, 0], [238, 0]])]},
    {ch: '□', advance: 600, contours: [
      line([[40, 25], [560, 25], [560, 580], [40, 580]]),
      line([[100, 85], [500, 85], [500, 520], [100, 520]]),
    ]},
  ],
  pairs: [{left: 'A', right: 'V', adjustment: -100}],
};

export const sampleProgram = {
  id: 'av-wordmark',
  title: 'AV 字标 · 小/大母稿中间字号路线样本',
  units: 1000,
  releaseId: 'REL-AV-2026-12',
  wordmark: ['A', 'V'],
  requiredPairs: [{left: 'A', right: 'V'}],
  small: {
    id: 'master-small-24', size: 24,
    metrics: {ascent: 720, descent: 200},
    roles: {A: ROLES_A, V: ROLES_V},
    glyphs: {
      A: {advance: 600, contours: A_S},
      V: {advance: 600, contours: [V_S]},
    },
    pairs: [{left: 'A', right: 'V', adjustment: -70}],
  },
  large: {
    id: 'master-large-144', size: 144,
    metrics: {ascent: 760, descent: 240},
    roles: {A: ROLES_A, V: ROLES_V},
    glyphs: {
      A: {advance: 590, contours: A_L},
      V: {advance: 590, contours: [V_L_STORE]},
    },
    pairs: [{left: 'A', right: 'V', adjustment: -105}],
  },
  grades: [
    {
      id: 'g36', size: 36, mandatory: false,
      prefer: {A: ['b36'], V: ['b36']},
      batches: [{
        id: 'b36',
        metrics: {ascent: 726, descent: 185},
        roles: {A: ROLES_A, V: ROLES_V},
        glyphs: {
          A: {advance: 598, contours: A_36},
          V: {advance: 598, contours: [V_36_STORE]},
        },
        pairs: [{left: 'A', right: 'V', adjustment: -78}],
      }],
    },
    {
      id: 'g48', size: 48, mandatory: true,
      prefer: {A: ['b48'], V: ['b48']},
      batches: [{
        id: 'b48',
        metrics: {ascent: 730, descent: 190},
        roles: {A: ROLES_A, V: ROLES_V},
        glyphs: {
          A: {advance: 596, contours: A_48},
          V: {advance: 596, contours: [V_48]},
        },
        pairs: [{left: 'A', right: 'V', adjustment: -88}],
      }],
    },
    {
      id: 'g72', size: 72, mandatory: true,
      prefer: {A: ['bA1', 'bS2'], V: ['bV1', 'bS2']},
      batches: [
        {
          id: 'bA1',
          metrics: {ascent: 742, descent: 205},
          roles: {A: ROLES_A},
          glyphs: {A: {advance: 590, contours: A_BA1}},
          pairs: [],
        },
        {
          id: 'bV1',
          metrics: {ascent: 742, descent: 205},
          roles: {V: ROLES_V},
          glyphs: {V: {advance: 590, contours: [V_BV1]}},
          pairs: [],
        },
        {
          id: 'bS2',
          metrics: {ascent: 742, descent: 205},
          roles: {A: ROLES_A, V: ROLES_V},
          glyphs: {
            A: {advance: 592, contours: A_BS2},
            V: {advance: 592, contours: [V_BS2]},
          },
          pairs: [{left: 'A', right: 'V', adjustment: -96}],
        },
      ],
    },
    {
      id: 'g120', size: 120, mandatory: false,
      prefer: {A: ['b120'], V: ['b120']},
      batches: [{
        id: 'b120',
        metrics: {ascent: 752, descent: 225},
        roles: {A: ROLES_A, V: ROLES_V},
        glyphs: {
          A: {advance: 591, contours: A_120},
          V: {advance: 591, contours: [V_120_STORE]},
        },
        pairs: [{left: 'A', right: 'V', adjustment: -102}],
      }],
    },
  ],
  previousRelease: {
    id: 'REL-AV-2026-05',
    title: '上一套已发布 AV 字样（2026-05 版）',
    releasedAt: '2026-05-18',
    note: '新路线无共同可行批次时继续使用该已发布字样；校样与 SVG 不得改用未发布的每字首选稿。',
    font: previousReleaseFont,
  },
};

// 无共同路线变体：删掉共享次选批 bS2，g72 只剩两个互斥的单字首选批。
export const blockedProgram = (() => {
  const clone = structuredClone(sampleProgram);
  clone.id = 'av-wordmark-blocked';
  clone.releaseId = 'REL-AV-2026-12-BLOCKED';
  const g72 = clone.grades.find(g => g.id === 'g72');
  g72.batches = g72.batches.filter(b => b.id !== 'bS2');
  g72.prefer = {A: ['bA1'], V: ['bV1']};
  return clone;
})();
