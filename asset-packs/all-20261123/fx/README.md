# 游戏符号与动效源码

本目录提供20种符号组件、12种一次性动效。它们是原生DOM/CSS/JavaScript源码，不是PNG、视频或序列帧贴图。

引入game-fx.css与game-fx.js后：

```js
ZSYXAssetsFX.play(stageElement, 'release', {x:50,y:75});
ZSYXAssetsFX.play(stageElement, 'cheng', {x:70,y:40});
const symbol = ZSYXAssetsFX.symbol('hold', 'jade');
container.append(symbol);
```

- x/y为容器内百分比，自动限制0—100。
- 容器需要可见尺寸。play会加入zfx-stage类，容器采用relative与overflow:hidden。
- 最多16个同时存在的效果节点；每个效果在完成后自动清理。
- 加入zfx-reduced类可减少特效，系统prefers-reduced-motion也会生效。
- 只用于视觉反馈，不参与判定或计分。
- 音符Unicode字形可能随系统字体变化；G谱号使用字母G兼容提示，不是完整雕刻谱号；延长记号使用CSS弧线与点。正式发行需选定目标平台字体或另做矢量符号，不随包分发字体。
- 这些不是工尺谱，不冒充传统戏曲统一符号。

各效果独立演示见demos目录；总预览见根目录index.html。
