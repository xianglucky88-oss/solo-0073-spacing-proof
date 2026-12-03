import {labelFont, labelTurns} from './label-font.js';

// 三个指定核查标签 + 并列规则/无解诊断样例。
// 几何坐标单位均为 mm；列序数组按从右到左排列，rtlOrder=0 是最右列。
export const sampleJobs = [
  {
    id: '01-competing-triple',
    title: '核查一：三位数 123 中两组互相争用',
    description: '产品号 123 的相邻两位窗口 G_12 与 G_23 共用数字 2；优先值不同，应选 G_12。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 120, height: 100},
    typography: {size: 8, pitch: 8},
    layout: {
      columnCount: 1,
      columnWidth: 20,
      columnHeight: 82,
      columnGap: 0,
      margin: {top: 10, right: 12, bottom: 8, left: 12},
      columnIds: ['C_PRODUCT'],
    },
    columns: [
      {
        id: 'C_PRODUCT',
        rtlOrder: 0,
        text: '123-45-2024',
        fields: [
          {name: '产品号', range: '0-2', text: '123'},
          {name: '旧编号', range: '4-5', text: '45'},
          {name: '年份', range: '7-10', text: '2024'},
        ],
      },
    ],
    groups: [
      {id: 'G_12', column: 'C_PRODUCT', start: 0, priority: 12, note: '三位数前两位，优先值较高'},
      {id: 'G_23', column: 'C_PRODUCT', start: 1, priority: 9, note: '三位数后两位，与 G_12 争用字符 2'},
    ],
  },
  {
    id: '02-tail-must-group',
    title: '核查二：列尾年份 24 必须成组才能装入列高',
    description: '7 个原文字符逐字竖排需要 7 格；列高只允许不分组时末格墨迹越界。尾组 G_YEAR_24 占一格后为 6 格。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 100, height: 70},
    typography: {size: 7, pitch: 8},
    layout: {
      columnCount: 1,
      columnWidth: 16,
      columnHeight: 52,
      columnGap: 0,
      margin: {top: 8, right: 10, bottom: 6, left: 10},
      columnIds: ['C_YEAR'],
    },
    columns: [
      {
        id: 'C_YEAR',
        rtlOrder: 0,
        text: '45/2024',
        fields: [
          {name: '旧编号', range: '0-1', text: '45'},
          {name: '年份', range: '3-6', text: '2024'},
        ],
      },
    ],
    groups: [
      {id: 'G_YEAR_24', column: 'C_YEAR', start: 5, required: true, note: '列尾两位必须成组'},
    ],
  },
  {
    id: '03-cross-boundary-punctuation',
    title: '核查三：高优先组省高度但横跨到隔壁标点',
    description: '右列 G_HIGH_20 可把 20 合为一竖格，但其横排墨迹超出窄列并与左列旋转标点 “/” 相交；优化必须拒绝该组。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 120, height: 80},
    typography: {size: 12, pitch: 12},
    columns: [
      {
        id: 'C_RIGHT',
        rtlOrder: 0,
        rect: {x: 100, y: 12, width: 10, height: 52},
        text: '202',
      },
      {
        id: 'C_LEFT',
        rtlOrder: 1,
        rect: {x: 90.8, y: 12, width: 8.2, height: 52},
        text: '/',
      },
    ],
    groups: [
      {id: 'G_HIGH_20', column: 'C_RIGHT', start: 0, priority: 100, note: '省一个竖格且优先值高，但物理上横跨邻列标点'},
      {id: 'G_LOW_02', column: 'C_RIGHT', start: 1, priority: 1, note: '另一争用组，同样超出窄列'},
    ],
  },
  {
    id: '04-tie-source-order',
    title: '并列规则：同优先值按原文组起点选择',
    description: 'G_EARLY_12 与 G_LATE_23 优先值均为 8；应按原文起点选择更靠左、更先出现的 G_EARLY_12。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 90, height: 60},
    typography: {size: 8, pitch: 8},
    layout: {
      columnCount: 1,
      columnWidth: 16,
      columnHeight: 30,
      margin: {top: 8, right: 12, bottom: 6, left: 12},
      columnIds: ['C_TIE'],
    },
    columns: [{id: 'C_TIE', rtlOrder: 0, text: '123'}],
    groups: [
      {id: 'G_EARLY_12', column: 'C_TIE', start: 0, priority: 8},
      {id: 'G_LATE_23', column: 'C_TIE', start: 1, priority: 8},
    ],
  },
  {
    id: '05-unsat-mandatory-group-conflict',
    title: '无解诊断 A：两个必选组在三位数中互相妨碍',
    description: 'G_REQ_12 与 G_REQ_23 都标记必须成组并共用数字 2；求解器应指出互相妨碍的原文组和字符，同时仍输出原横排。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 90, height: 60},
    typography: {size: 8, pitch: 8},
    layout: {
      columnCount: 1,
      columnWidth: 16,
      columnHeight: 30,
      margin: {top: 8, right: 12, bottom: 6, left: 12},
      columnIds: ['C_CONFLICT'],
    },
    columns: [{id: 'C_CONFLICT', rtlOrder: 0, text: '123'}],
    groups: [
      {id: 'G_REQ_12', column: 'C_CONFLICT', start: 0, required: true},
      {id: 'G_REQ_23', column: 'C_CONFLICT', start: 1, required: true},
    ],
  },
  {
    id: '06-unsat-physical-cross-tail',
    title: '无解诊断 B：列尾必选组既需省高度又横跨标点',
    description: '右列 2020 的列高使尾组 G_TAIL_20 必须成组；但该组横排越界并与左列第三槽旋转标点 “/” 相碰，故竖排无解。',
    font: labelFont,
    turns: labelTurns,
    plate: {width: 120, height: 80},
    typography: {size: 12, pitch: 12},
    columns: [
      {
        id: 'C_RIGHT',
        rtlOrder: 0,
        rect: {x: 100, y: 12, width: 10, height: 34},
        text: '2020',
      },
      {
        id: 'C_LEFT',
        rtlOrder: 1,
        rect: {x: 90.8, y: 12, width: 8.2, height: 52},
        text: '11/',
      },
    ],
    groups: [
      {id: 'G_EARLY_20', column: 'C_RIGHT', start: 0, priority: 5},
      {id: 'G_TAIL_20', column: 'C_RIGHT', start: 2, required: true, note: '列尾必须成组才能装入 34mm 列高'},
    ],
  },
];
