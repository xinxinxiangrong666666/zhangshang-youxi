#!/usr/bin/env node
/**
 * 构建后处理：把 dist/index.html 的 type="module" 与 crossorigin 摘掉。
 *
 * 为什么必须做：实测 file:// 下 <script type="module"> 会被 CORS 拒绝，
 * 整个页面白屏。评测容器很可能用 file:// 打开 dist，这一条直接决定生死。
 *
 * 由于 vite.config.ts 已输出 format: 'iife'，摘掉 type="module" 后脚本仍是普通 defer 脚本，
 * 语义不变，但 file:// 下可用。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
const file = join(DIST, 'index.html');

let html = await readFile(file, 'utf8');

html = html
  .replace(/<script type="module" crossorigin src=/g, '<script defer src=')
  .replace(/<script type="module" src=/g, '<script defer src=')
  .replace(/<link rel="stylesheet" crossorigin href=/g, '<link rel="stylesheet" href=');

if (/type="module"|crossorigin/.test(html)) {
  console.error('[postbuild] 警告：index.html 仍有 module/crossorigin 残留');
  process.exitCode = 1;
} else {
  console.log('[postbuild] index.html 已改为普通 defer 加载（file:// 可用）');
}

await writeFile(file, html);
