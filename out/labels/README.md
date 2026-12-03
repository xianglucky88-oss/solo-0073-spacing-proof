# 馆藏标签分组校样输出

运行 `node tools/label-check.js` 后生成。

- `report.html`：全部核查标签的校样、SVG、原文位置/转向/未获选组台账。
- 各任务目录：`proof.svg` 或 `diagnostic.svg`、`plate.svg`、`horizontal.svg`、`result.json`。
- `results.json`：裁决摘要。

裁决规则：必选组必须保留；候选组互斥（每字符最多一组）；按全局优先值总和最大化；同分按所有候选组原文起点的字典序选择更早起点集合。所有可行解都经过整版边界、原列界和跨列实际轮廓接触检查。
