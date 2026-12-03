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

## 旧字模制版轮廓整理

工作室旧字模用轮廓自交、共边重走和重叠表示墨迹，切版机只接受**无自交、不重走的闭合边界**。`typecase/plate-*.js` 以原稿 `evenodd` 奇偶填充为唯一准绳，把 M/L/Q 旧轮廓整理成可交付的内外圈刀路：

- 展平二次曲线（确定性容差），在相交、相触、共线重合、曲线切点处切分排列，合并几何重合的原子边；
- 按奇偶填充判定每条原子边两侧墨色，只保留两侧奇偶不同的边界；两侧同墨的共边与同边异向的重走桥一律消去，不成为刀线；
- 半角配对追踪边界环，单点相触的不同墨块在接触点拆成各自独立的简单环（不会得到自交的 8 字刀路）；
- 按有向面积区分外环（逆时针）与孔环（顺时针），用嵌套树确定每个孔的外圈归属；导出逐字保留全部内外圈，`cutOrder` 保证每个孔先于其所属外圈切割；
- 小面删除必须同时满足：工艺员审批记录明确允许（`approvedBy` 非空且 `faceId` 匹配）、与其他墨块和孔净距达标、实际墨面积小于给定实物上限（默认 `maxDeleteAreaMm2: 2`、`unitsPerMm: 40`）；被删字形写入 `marks`/`markedGlyphs`；
- 套印接触扫描把接触站点分为 `sweep-eliminated-shared-edge`（只扫过已消去共边/重走桥，端点接线不算接触）、`contact-retained-hole-edge`（真实接触保留孔边）、`point-contact-separate-cuts`（切点/点触分刀）、`crossing-resolved`；
- 导入轮廓在工艺可判容差内存在无法证实的近缝接触时抛 `PlateImportError`，错误带定位接触区（bbox、净缝、坐标）；`runPlateJob` 此时不写任何制版文件，原字库只读、`last.plate.json` 原样保留；成功时写时间戳制版文件并原子替换 `last.plate.json`。

核对样本在 `typecase/plate-sample.js`：旗舰字形「版」在同一字框内分区包含**环带穿进二次曲线叶形块（8 处相交）**、**同边异向重走留下的真实内孔（桥边消去，外/孔两圈）**、**两块只在二次曲线切点 T 相碰（拆成两个外圈）**；另有聚焦字形「孔/共/切/套/小」分别核对重走留孔、共边合并、切点分刀、孔边接触与小面策略矩阵，以及 `badToleranceFont`（0.1 单位近缝）触发容差保护。

```sh
npm run plate            # 运行 13 组断言并写出 plate-out/ 产物
node tools/preview-check.js plate   # 作为统一流程检查的 plate 场景
```

`plate-out/sample.plate.json` 是带审批删除（「小」字 F1 孤立小面 0.5625 mm²）、套印站点与先切孔顺序的交付文档；`plate-out/plate-proof.svg` 是左原稿奇偶填充、右整理刀路的核对校样；`plate-out/contact-audit.json` 是接触扫描结果。核对用 18,200 个确定性探针逐点比对原稿与交付奇偶（0 不一致），扫描线面积相对偏差 ≤ 0.0033%，裁剪后差异探针全部落在已批准删除面内且面积恰减 900 字库单位²。

编程入口：`normalizePlateFont(font, options)` 整理整部字库；`applySmallFacePolicy(plateFont, {approvals, maxDeleteAreaMm2, unitsPerMm})` 执行策略；`scanOverprint(plateFont)` 出套印站点；`buildPlateDocument(...)` 导出；`runPlateJob({libraryPath, plateDir, approvalsPath, options})` 走带保护的文件作业。
