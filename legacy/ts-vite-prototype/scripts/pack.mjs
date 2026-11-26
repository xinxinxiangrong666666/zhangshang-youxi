#!/usr/bin/env node
/**
 * 打包 dist 为可提交的压缩包，并输出文件地址。
 *
 * 对应赛题要求第 4 步：「用 agent 将作品打包成压缩包，并获取文件地址」。
 *
 * 为什么不用 tar / Compress-Archive：
 *   实测 Git Bash 里的 tar 是 GNU tar，不支持 Windows 的 -a 参数；
 *   PowerShell 的 Compress-Archive 对中文路径和 UTF-8 文件名的处理不稳定。
 *   这里用 Node 原生 zlib 直接写 zip 结构，零依赖、跨平台、文件名编码可控。
 *
 * 关键约定：
 *   - 压缩包内 index.html 位于**根层级**（多数平台会直接解压到站点根）
 *   - 加 --nested 则套一层 dist/ 目录
 *   - 文件名保持 ASCII，避免平台解压时乱码
 */

import { existsSync } from 'node:fs';
import { readdir, readFile, stat, mkdir, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const OUT_DIR = join(ROOT, 'release');
const nested = process.argv.includes('--nested');

/** 压缩包名取自 package.json，避免与其它工程的产物混淆 */
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
const slug = String(pkg.name ?? 'game').replace(/[^a-z0-9-]/gi, '-');

const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const OUT = join(OUT_DIR, `${slug}-${stamp}.zip`);

/* ------------------------------ zip 实现 ------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * @param {{ name: string, data: Buffer }[]} files
 * @returns {Buffer}
 */
function buildZip(files) {
  const now = dosTime(new Date());
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const raw = deflateRawSync(f.data, { level: 9 });
    // 压缩后反而变大时改用 store，避免小文件膨胀
    const useDeflate = raw.length < f.data.length;
    const body = useDeflate ? raw : f.data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flag: UTF-8 文件名
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(now.time, 10);
    local.writeUInt16LE(now.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(now.time, 12);
    central.writeUInt16LE(now.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);

    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

/* ------------------------------ 主流程 ------------------------------ */

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

if (!existsSync(DIST)) {
  console.error('✗ 找不到 dist/，请先执行 npm run build');
  process.exit(1);
}

const all = await walk(DIST);
const hasIndex = all.some((f) => relative(DIST, f).replace(/\\/g, '/') === 'index.html');
if (!hasIndex) {
  console.error('✗ dist/ 根目录缺少 index.html，打包没有意义');
  process.exit(1);
}

const files = [];
for (const f of all) {
  const rel = relative(DIST, f).replace(/\\/g, '/');
  files.push({ name: nested ? `dist/${rel}` : rel, data: await readFile(f) });
}

await mkdir(OUT_DIR, { recursive: true });
if (existsSync(OUT)) await rm(OUT, { force: true });

const zipBuf = buildZip(files);
await import('node:fs/promises').then(({ writeFile }) => writeFile(OUT, zipBuf));

const size = (await stat(OUT)).size;
const url = `file:///${OUT.replace(/\\/g, '/')}`;

console.log('');
console.log('── 打包完成 ──');
console.log(`  文件：${OUT.split(/[\\/]/).pop()}`);
console.log(`  路径：${OUT}`);
console.log(`  体积：${(size / 1024).toFixed(1)} KB（${files.length} 个文件）`);
console.log(`  结构：${nested ? '压缩包内包含 dist/ 目录' : 'index.html 位于压缩包根层级'}`);
console.log('');
console.log('  交付方式（对应赛题第 4 步）：把下面这个地址交给平台的 agent，或后台上传该文件。');
console.log(`  ${url}`);
console.log('');
