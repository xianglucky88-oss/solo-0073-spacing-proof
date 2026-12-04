// 补字流程的示例补充字库。两套字库使用不同 units，验证按主库单位换算轮廓与前进量。
const outline = (...pts) => pts.map(([x, y], i) => [i ? 'L' : 'M', x, y]);
const box = (w, h) => [outline([0, 0], [w, 0], [w, h], [0, h])];

// 优先字源 alpha：500 单位，提供 B、C、D 与源内字偶 B C。
export const sourceAlpha = {
  units: 500, ascent: 400, descent: 110, fallback: '#',
  glyphs: [
    ['B', 300, box(250, 360)],
    ['C', 310, box(260, 360)],
    ['D', 290, box(240, 360)],
    ['#', 300, box(200, 200)],
  ].map(([ch, advance, contours]) => ({ch, advance, contours})),
  pairs: [{left: 'B', right: 'C', adjustment: -45}],
};

// 次优先字源 beta：2000 单位，提供 B、D、E（无 C），验证按源顺序回退与平局规则。
export const sourceBeta = {
  units: 2000, ascent: 1500, descent: 420, fallback: '#',
  glyphs: [
    ['B', 1200, box(1000, 1440)],
    ['D', 1200, box(1000, 1440)],
    ['E', 1200, box(1000, 1440)],
    ['#', 1200, box(800, 800)],
  ].map(([ch, advance, contours]) => ({ch, advance, contours})),
  pairs: [],
};
