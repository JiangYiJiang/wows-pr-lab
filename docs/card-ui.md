# QQ 卡片设计规范

[模板](../app/cardui.js) 提供版心、字号、背景、分档色和功能图标。[渲染器](../app/card.js) 提供转义、评分颜色和 PNG 输出。新卡片使用以下结构。

```js
const {frame,layout,type,C}=require('./cardui');
const {esc,renderPng}=require('./card');
async function makeCard(name) {
  const title = `<text x="${layout.pad}" y="110" font-size="${type.title}"
    font-weight="700" fill="${C.text}">${esc(name)}</text>`;
  return renderPng(frame('port',220,title));
}
```

- 宽 1280px，按内容计算高度。左右留 48px，组件间隔 16px，圆角 20px。功能图标统一为 108 × 108px，上边距 32px，右边距 48px。长标题和对比卡右侧昵称需留出图标位置。
- 保持系统默认字体。标题 60、关键数字 48、分区标题 36、行文 28、注释 24px。常规字重 400，强调 700。已有密集表格沿用 F 紧凑字号。
- 顶部色带高 6px。图标在 glyphs 中新增，使用 96 × 96 坐标、5px 圆头线条，外框和渐变由 logo 绘制。已有 player、port、compare、assets、recent、daily、weekly、help。
- PR 使用 Q.score，分界为 600、900、1200、1600、1850、2100、2400、2800。依次为红、橙、黄、绿、深绿、蓝、紫、深紫、炫彩。其余连续指标先按适用范围归一化，再用 rainbow 映射，最高为深紫，炫彩仅用于 PR 及其评级。缺失值显示灰色破折号。类别、对比双方与趋势线使用固定识别色。
- 最高档使用 rb 渐变。渐变实底配深色文字。自定义 SVG 外框需要包含 ui.defs，避免引用空渐变。
- 默认按 2 倍分辨率栅格化后缩回 1280px。超长图片根据中间像素预算自动降低倍率。PNG 不再转 JPEG。
- 运行 node tools/card-preview.mjs 在 data 下生成模拟样张和三档局部对照。用 npm test 检查解析、渲染、空数据和发送回退。
