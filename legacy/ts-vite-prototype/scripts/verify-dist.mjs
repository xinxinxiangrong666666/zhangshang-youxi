#!/usr/bin/env node
/**
 * dist 合规自检。
 *
 * 平台的 agent 会在提交前做一次 dist 合规检测，但检测项并未公开。
 * 因此这里把「能让一个静态产物在任意环境下跑起来」的条件全部前置检查，
 * 把不确定性从「提交时才发现」挪到「构建时就知道」。
 *
 * 检查项：
 *   1. 必须有 index.html，且在 dist 根目录
 *   2. 所有资源引用必须是相对路径（不能以 / 开头）
 *   3. 不能依赖任何外部 CDN / 域名（离线环境会白屏）
 *   4. 不能有 sourcemap 泄露
 *   5. 不能有 node_modules / 开发文件混入
 *   6. 总体积上限（平台通常有包体限制）
 *   7. 编码必须是 UTF-8，中文不能乱码
 *   8. 不能引用不存在的文件（死链）
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
const MAX_TOTAL_MB = 30;

const errors = [];
const warns = [];
const info = [];

function err(msg) {
  errors.push(msg);
}
function warn(msg) {
  warns.push(msg);
}

async function walk(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

if (!existsSync(DIST)) {
  console.error(`✗ 找不到产物目录：${DIST}`);
  process.exit(1);
}

const files = await walk(DIST);
const rels = files.map((f) => relative(DIST, f).replace(/\\/g, '/'));

// 1. index.html
if (!rels.includes('index.html')) err('缺少 dist/index.html —— 平台无法确定入口');

// 5. 不该出现的文件
for (const r of rels) {
  if (r.includes('node_modules')) err(`产物中混入了 node_modules：${r}`);
  if (r.endsWith('.map')) err(`产物中存在 sourcemap，会泄露源码：${r}`);
  if (/(^|\/)\.(env|git)/.test(r)) err(`产物中混入了敏感文件：${r}`);
  if (/\.(ts|tsx|vue|jsx)$/.test(r)) warn(`产物中存在未编译的源文件：${r}`);
}

// 6. 体积
let total = 0;
for (const f of files) total += (await stat(f)).size;
const mb = total / 1024 / 1024;
info.push(`总体积 ${(total / 1024).toFixed(1)} KB（${files.length} 个文件）`);
if (mb > MAX_TOTAL_MB) err(`产物 ${mb.toFixed(1)} MB 超过 ${MAX_TOTAL_MB} MB 上限`);

// 2 & 3 & 7 & 8. 扫描文本类文件
const TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.webmanifest']);

for (const f of files) {
  const r = relative(DIST, f).replace(/\\/g, '/');
  if (!TEXT_EXT.has(extname(f))) continue;

  const buf = await readFile(f);

  // 7. UTF-8 校验：非法序列会被替换成 U+FFFD
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) err(`文件编码不是合法 UTF-8，中文可能乱码：${r}`);

  // 3. 外部域名
  const urls = text.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [];
  const external = urls.filter((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u));
  if (external.length) {
    const uniq = [...new Set(external)].slice(0, 3);
    warn(`引用了外部地址（离线环境会失败）：${r} → ${uniq.join(', ')}`);
  }

  if (!r.endsWith('.html')) continue;

  // 2. 绝对路径
  const absRefs = [...text.matchAll(/(?:src|href)="(\/[^/][^"]*)"/g)].map((m) => m[1]);
  if (absRefs.length) {
    err(`index.html 使用了绝对路径，子目录托管会 404：${[...new Set(absRefs)].join(', ')}`);
  }

  // 8. 死链
  const refs = [...text.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(https?:|mailto:|data:|javascript:)/.test(ref)) continue;
    const clean = ref.replace(/^\.\//, '').replace(/^\//, '');
    if (!clean) continue;
    if (!existsSync(join(DIST, clean))) err(`index.html 引用了不存在的文件：${ref}`);
  }
}

// 报告
console.log('\n── dist 合规自检 ──');
for (const i of info) console.log(`  · ${i}`);

if (warns.length) {
  console.log('\n  警告：');
  for (const w of warns) console.log(`  ! ${w}`);
}

if (errors.length) {
  console.log('\n  错误：');
  for (const e of errors) console.log(`  ✗ ${e}`);
  console.log(`\n结果：不合格（${errors.length} 个错误）\n`);
  process.exit(1);
}

console.log(`\n结果：通过${warns.length ? `，有 ${warns.length} 条警告` : ''}\n`);
