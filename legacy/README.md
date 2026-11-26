# legacy/ · 历史版本存档

当前可玩版本是 `game-v5/`。这里放的是走到 5.1 之前的各代工程与成品，**只作存档与对拍用，不保证能直接跑**。

| 目录 | 原始位置 | 内容 | 状态 |
|---|---|---|---|
| `v3-github-source/` | `完整源码包 · 14.11 MB.zip` | 第一代 Vite + TypeScript 工程（`src/core/`·`src/data/`·`src/render/`），含 `dist/` 与 `release/` | 已被 5.1 取代；npm 依赖未锁定，跑起来需自行 `npm i` |
| `v4-project/` | `zhangshang-youxi-v4-project.zip` | 4.0「最后一张戏单」工程：剧情层 3 抉择 + 3 线索 + 4 结局的首个完整实现 | **5.1 的剧情层就是从这里移植的**（`src/story.js` 的注释写明） |
| `v4.0-build/` | `game-v4/` | 4.0 的构建产物与发布 zip（`dist/index.html` 21.8 MB、`release/zhangshang-youxi-4.0.0-*.zip`） | 回退基线，保留 |
| `ts-vite-prototype/` | `game/` | 最早的 68 项测试原型（TypeScript + Vite + 三岔口·夜行谱面） | 早期探索，非提交版本 |

## 为什么不进主目录

4 代工程各带一份 `dist/index.html`（3.5～21.8 MB）与 `release/` 目录，加起来 74.7 MB。放进 `game-v5/` 同级会让"哪个是要交的版本"变得含混 —— 这正是 5.1 交付阶段踩过的坑（`release/` 里 27 个 zip 混着 5 个未标记的作废包）。存档统一收在 `legacy/` 下，且 `release/` 子目录已剔除（原 zip 内容与 `dist/` 重复）。

## 与 5.1 的关系

- `v4-project` → 剧情层（`src/story.js`）、4 结局判定、角色肖像素材
- `v4.0-build` → 8 姿身段图（5.1 扩到 14 姿）
- `v3-github-source` → 最初的判定引擎思路（5.1 的 `src/core.js` 已重写）
