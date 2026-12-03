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
| 输出可审阅的矢量校样 | 把当前字形位置和可选基线冻结成 SVG | 去掉引导时轮廓位置保持不动 | `node tools/preview-check.js export` |
| 旧字模制版轮廓整理 | 按原稿奇偶填充把自交/重叠/重走轮廓重建为无自交闭合内外圈，点触分刀、共边消去、孔归属与先切孔顺序正确，并用规定三构造样本核对 | 超可判容差的接触区定位并拒绝制版，原字库与上次制版文件保留；小面无工艺员批准或不分离/超面积不得删除 | `node tools/preview-check.js plate` |

可运行 `node tools/preview-check.js` 一次检查上表全部操作。数据合同和显示限制见 `README.md`。制版整理的样本、策略、套印区分与文件保护详见 README「旧字模制版轮廓整理」与 `tools/plate-check.js`。
