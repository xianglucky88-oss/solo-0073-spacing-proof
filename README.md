# 字距校样房

输入校样文字，调整字号、行距、对齐和字偶，审阅缺字、字形推进量以及相邻轮廓发生的实际接触。导出保留矢量字形的 SVG。

## 馆藏标签竖排分组核查

`labels/` 增加了从右到左固定列的标签排版求解器，入口页面为 `labels.html`（首页右上角有链接）。它处理：

- 必须成组的两位数和带优先值的候选两位组；每个字符最多属于一个组。
- 组内保持原文从左到右次序，套用字库横向字偶，整组只占一个竖向格。
- 未入组数字按竖体逐字竖向推进；无竖体标点读取字库 `turns` 指定的顺时针/逆时针转向；竖向邻字不套用横向字偶。
- 按整版、列矩形、列高、列距检查实际墨迹：不得越版、不得越过原列界、不同列轮廓不得接触。
- 先最大化已选候选优先值之和；同分按候选组在原文中的起点顺序选择更早起点的集合。
- 输出 `proof.svg`（含原文序号、字偶、转向、未获选组和被拦截假设组）、干净 `plate.svg`、`horizontal.svg`（原横排照常制版）、`result.json` 和 `report.html`。

运行内置六个核查标签（三个指定场景、同分并列、必选组冲突、物理碰撞无解）：

```sh
npm run label:check
```

产物在 `out/labels/report.html` 与 `out/labels/<任务 id>/`。也可以处理自己的 JSON 任务：

```sh
node tools/label-layout.js examples/label-job.example.json --out out/custom-label
```

任务 JSON 的核心字段为 `plate{width,height}`、`typography{size,pitch}`、`layout{columnCount,columnWidth,columnHeight,columnGap,margin}` 或显式 `columns[{id,rtlOrder,rect:{x,y,width,height},text}]`，以及 `groups[{id,column,start,required,priority}]`。`start` 是列原文中两位相邻数字的首字符下标；省略 `font` 时使用 `labels/label-font.js` 的数字、标点轮廓、字偶和转向表。无解时 CLI 会写出诊断 SVG/JSON/原横排，并以退出码 `2` 表示竖排无解。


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
