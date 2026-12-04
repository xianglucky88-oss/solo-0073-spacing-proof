# 字距校样房产品规格

导入带轮廓和度量的字形集，排版验证字距修正、字线定位、轮廓重叠和缺字替换，导出矢量校样。

浏览器入口为 `web/app.js`，负责绑定交互和更新结果。`typecase/` 按各自业务职责组织计算模块。`server/` 只提供构建后的静态文件。`tools/build.js` 将可发布文件写入 `dist/`。用户导入的数据由浏览器处理。

## 工作流

| 操作 | 结果 | 边界行为 | 单独执行的流程检查 |
| --- | --- | --- | --- |
| 编译轮廓字库 | 校验度量与轮廓命令，构造可排版索引 | 重复非法字形或不合法坐标会拒绝导入 | `node tools/preview-check.js import` |
| 排版及字偶调整 | 组合字符推进宽度与字偶变化，计算行内位置 | 忽略字偶会错移后续字形 | `node tools/preview-check.js position` |
| 处理缺字 | 以约定的替补轮廓参与排版并保存来源字符 | 无法把替补字误当原字无声消失 | `node tools/preview-check.js fallback` |
| 检查相邻轮廓 | 将曲线近似成轮廓，检测字形交叉与包含 | 单靠边界矩形会误报真实间隙 | `node tools/preview-check.js contours` |
| 定位附标相接位置 | 附标在字库给出的候选位置中择一，可接在基字或附标上，同簇不互穿并避开隔壁字墨迹 | 选不出时指明是哪几个原标记及相邻字造成的 | `node tools/preview-check.js marks` |
| 输出可审阅的矢量校样 | 把当前字形位置和可选基线冻结成 SVG | 去掉引导时轮廓位置保持不动 | `node tools/preview-check.js export` |

可运行 `node tools/preview-check.js` 一次检查上表全部操作。数据合同和显示限制见 `README.md`。
