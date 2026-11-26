# 掌上有戏 · 在线版构建与发布说明

`game-v5/web/` 是给 GitHub Pages 用的**分文件产物**，与 `dist/index.html`（20.79 MB 单文件离线版）跑的是**同一份游戏代码**，只是资产的装载方式不同。

## 为什么需要两个产物

| | `dist/index.html` | `web/` |
|---|---|---|
| 形态 | 单文件，音频/图片/谱面全 base64 内嵌 | `index.html` + `style.css` + `game.js` + `game-data.js` + `assets/*` |
| 体积 | 20,793,190 B（19.83 MiB） | 首屏 577 KiB，资产 14.45 MiB **按需拉取** |
| 适用 | 交付/下载/离线演示，`file://` 双击即玩 | 网上试玩：首帧不等 20 MB，浏览器可缓存单曲与贴图 |
| 外部请求 | **0**（合规自检强制） | 同源相对路径，无第三方域名 |

线上试玩的体验瓶颈是首帧：单文件版必须先把 20 MB 解析完才能出画面；分文件版先给 577 KiB 的代码与数据，舞台贴图与所选曲目随后并行拉取，**选哪首才下哪首**。

## 构建

```sh
cd game-v5
npm run build-web      # → game-v5/web/
```

`scripts/build-web.mjs` 复用 `build.mjs` 的模块打包变换（剥 `import`/`export`、`stage.js` 的 `clamp` 改名），把 `window.GAME_DATA` 里的资产键映射成相对文件路径 `assets/<name>.<ext>`，然后把 68 个资产按原扩展名拷进 `web/assets/`。

## 发布

```sh
npm run deploy-pages   # 构建 → 提交 web/ → subtree split → 推 gh-pages
```

### 为什么不用 Pages 官方 Action

`.github/workflows/pages.yml` 用 `actions/upload-pages-artifact` + `actions/deploy-pages` 的 artifact 流程，在本仓库**连续两次失败**：

```
##[error] Fetching artifact metadata failed. Is githubstatus.com reporting issues
##[error] Error: No artifacts named "github-pages" were found for this workflow run
```

上传步骤本身是成功的（`Artifact github-pages has been successfully uploaded! Final size is 14895341 bytes`），失败的是 deploy 侧取 artifact 元数据 —— GitHub 侧 flake，与代码无关。同一份字节改用**分支型 Pages**（`source: gh-pages`, `build_type: legacy`）一次就发布成功，因此仓库改为分支发布，并把 Action 文件删除，避免留下必然失败的红叉。

`scripts/deploy-pages.mjs` 做三件事：

1. `node scripts/build-web.mjs`（可用 `--no-build` 跳过）
2. `git subtree split --prefix=game-v5/web -b gh-pages-deploy` —— 把 `web/` 单独拆成一条只含部署文件的提交历史
3. `git push --force origin <sha>:refs/heads/gh-pages`

`gh-pages` 分支根层级就是站点根（`.nojekyll` + `index.html` + `assets/`），与 `metro-brigade-breakout` 等既有仓库的部署形态一致。

## 线上校验

```sh
curl -I https://xinxinxiangrong666666.github.io/zhangshang-youxi/
curl -I https://xinxinxiangrong666666.github.io/zhangshang-youxi/assets/track07.mp3
```

`.nojekyll` 必须在分支根，否则下划线开头的文件会被 Jekyll 过滤掉。
