# 戏剧季 AI 黑客松 · 赛题一《掌上有戏》

图灵方舟 Vibe Coding 戏剧交互创新赛｜戏剧主题游戏：这次由你决定结局

## 目录

- `game/` —— **正式提交工程**（Node.js + TypeScript + Vite）
  - `src/core/` 时钟、判定、乐句成戏引擎、帧循环
  - `src/data/` 谱面（三岔口·夜行）、四种模式、构筑卡池
  - `src/render/` Canvas 戏台与角色
  - `dist/` 构建产物（file:// 可直接打开）
  - `release/` 提交压缩包
  - `封面_16x9.png` 作品封面
  - `平台提交材料.md` 名称、简介、交付清单、实测记录
- `00_研究/` —— 戏曲音乐游戏与非遗融合调研、方案配图、实机截图
- `docs/` —— 平台核查清单、机制设计、非遗方向评估、开发排期、赛题对齐

## 常用命令

```bash
cd game
npm test      # 离线回归（68 项）
npm run build # 类型检查 + 构建 + file:// 兼容后处理
npm run verify# dist 合规自检
npm run ship  # build + verify + 打包
```

## 时间线

- 开赛 2026-11-21 14:00
- 提交截止 2026-11-26 23:59
- 决赛 demo 2026-11-29 14:00 福田车公庙联泰大厦 26F
