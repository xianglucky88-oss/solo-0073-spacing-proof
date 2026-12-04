# 字距校样房

输入校样文字，调整字号、行距、对齐和字偶，审阅缺字、字形推进量以及相邻轮廓发生的实际接触。导出保留矢量字形的 SVG。

## 运行

需要 Node.js 20 或更高版本以及支持 ES Modules 的浏览器。项目可以在 Linux 上构建，应用使用浏览器本地计算。包无第三方依赖，构建无需从外网下载软件包。

```sh
npm run build
npm start
```

打开 `http://127.0.0.1:8073`。环境变量 `PORT` 和 `HOST` 可指定监听端口和地址。初次打开即可使用内置示例。

## 输入和使用

轮廓字库使用 JSON，字段为 `units`、`ascent`、`descent`、`fallback`、`glyphs`、`pairs`，支持 1–96 个字形。字符用单个 Unicode 标量，轮廓以 `M` 开始，再接 `L` 或 `Q`，预览自动闭合。字偶项目为 `{ "left": "A", "right": "V", "adjustment": -105 }`。

```json
{"units":1000,"ascent":750,"descent":210,"fallback":"□","glyphs":[{"ch":"□","advance":600,"contours":[[["M",40,25],["L",560,25],["L",560,580],["L",40,580]]]}],"pairs":[]}
```

初次打开会加载内置轮廓。文本上限为 160，字号范围 18–160，行距倍数为 0.8–2.2。

## 母稿路线与试印批发布

除通用校样外，项目内置一套“小/大母稿 → 中间字号试印批 → 整套路线发布”的核查子系统，入口模块：

- `typecase/route-sample.js`：规定样本。字标 `AV`、规定字偶 `A/V`；g72 档有 A 首选单字批 `bA1`、V 首选单字批 `bV1`（各取首选即混批，违反同档同批规则）与两字共享的次选批 `bS2`；另含删除 `bS2` 的无共同路线变体 `blockedProgram`（保留上一套 `REL-AV-2026-05`）。
- `typecase/route-model.js`：路线数据校验、相邻母稿控制点/字宽/字偶/竖向度量的连续均匀插值，`routeAt(route, size)` 与 `routeFont(route, size)` 产出冻结的发布字体。
- `typecase/interval-check.js`：对每条相邻母稿段扫描整个 `u∈[0,1]`（方向多项式根分区精确判定 + 稠密复核），检查外圈自交/自触、内孔碰外圈、内孔归属稳定，并给出最小间隙与坍缩字号窗口。
- `typecase/route-solve.js`：在“同档只选一批、全覆盖、规定字偶随批、必经档必选/非必经可跳、偏好名次最小”约束下做记忆化路线求解；无可行路线时输出字×字号区间冲突诊断与上一套发布字样。
- `typecase/route-proof.js`：混用临时字号同行共用基线排版；同字号相邻字取发布路线在该字号生效的字偶，跨字号不计字偶但按各自缩放后的实际墨迹查接触，并生成 SVG。
- `web/route-panel.js`：页面底部「母稿路线发布」面板，与命令行共用同一套模块；校样与 SVG 只使用发布路线冻结字体，不在排字时重挑每字首选稿。

运行样本核查并在 `out/` 生成 `route-release-report.md`、`route-release.json` 与各校样/证据 SVG：

```sh
node tools/route-check.js
```

`npm run check` 会依次运行既有五项工作流检查与路线核查。
