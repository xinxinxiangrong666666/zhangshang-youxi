# asset-packs/ · 美术素材包存档

五个外部交付的美术/动效包，每个都是"浏览器打开 `index.html` 可预览 + 素材文件"的独立小程序。**它们是素材来源，不是可玩游戏** —— 5.1 只接入了其中一部分。

| 包 | 原文件名 | 内容 | 5.1 是否接入 |
|---|---|---|---|
| `all-20261123/` | `zhangshang-youxi-assets-all-20261123.zip` | 三套配色（jade/cinnabar/indigo）、14 幅身段、4 表情、2 NPC、6 卡面、4 舞台布局、姿态图集 + JSON | **部分**：14 姿中的 6 幅新姿态已接入（`assets/pose8-13.webp`） |
| `materials/` | `1.zip` | 素材整合包（`actors/`·`audio/`·`data/`·`motion/`·`ui/`·`visual/`） | 未整体接入 |
| `visual-expansion/` | `下载《掌上有戏》视觉与动效补齐包` | 6 张透明分件、6 张道具、6 张 NPC 反应图、18 个矢量 UI 件、motion-map | **部分**：3 张线索道具已接入（`clue-cuff`·`clue-playbill-back`·`clue-cue-tag`） |
| `hd-visual/` | `通过附件下载` / `zsyx-hd-visual-expansion` | 道具/装饰/vfx 各 6 张，3 张 1536×1024 原生图集，透明 PNG + WebP 双份 | 未接入（vfx 为 CSS 动效，与 Canvas 渲染层不兼容） |
| `performance-kit/` | `zhangshang-youxi-performance-kit.zip` | 6 幅新身段、6 张 vfx、10 帧图集、6 张奖励贴纸、1080×1920 + 1600×900 封面、8 个 44.1k WAV、开屏时间轴 | **部分**：6 个打击音效 + 6 个 UI 音效已接入 |

## 为什么不全接

5.1 的验收报告里逐条记了取舍理由：

- **姿态图偏小**：新包身段 291–392px，现有 `pose*.webp` 是 680×560，替换会降清晰度；
- **封面偏小**：包内 1600×900，现有 `cover-16x9.jpg` 是 1920×1080；
- **vfx 是 DOM/CSS 层**：`effects.js` 用绝对定位的透明贴图做 CSS 动画，游戏舞台是 Canvas，直接引入会出现两层不同步；
- **新配乐 60s + 36 谱需整曲替换**：会打掉已经对齐实测起音的 24 套谱面。

每个包内的 `README` / `START-HERE` 都写明了"这些素材的能力边界"（不是骨骼动画、不是逐帧手绘、不是三套独立角色），与主 README 的"已知边界"一致，保留原文不覆盖。
