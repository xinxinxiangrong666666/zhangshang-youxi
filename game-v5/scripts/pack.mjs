/**
 * Pure-Node release packer (no external dependencies, no Python).
 *
 *   node scripts/pack.mjs
 *
 * Emits two archives under release/pack-<timestamp>/:
 *   zhangshang-youxi-<version>-playable.zip   dist/index.html + 打开说明.txt (root level)
 *   zhangshang-youxi-<version>-source.zip     full project + product docs + cover
 *
 * ZIP is written here on top of node:zlib so the whole
 * build -> verify -> pack chain stays inside the Node.js toolchain the
 * contest mandates. `node scripts/verify-archive.mjs` reads the archives
 * back to prove they are intact (CRC + size + sha256).
 */
import { deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, sep, posix, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const prefix = `zhangshang-youxi-${version}`;

const SOURCE_DIRS = ['assets', 'docs', 'scripts', 'src', 'tests'];
const SOURCE_FILES = ['README.md', 'FINAL-QA-REPORT.md', 'PRODUCT.md', 'package.json'];
// 交付目录里平铺给评审看的文件：源 → 交付名。它们都在 zip 之外
// （playable 必须只有 index.html；source 里另有 PRODUCT.md / 报告 / 封面的副本）。
const EXTRA_FILES = [
  ['PRODUCT.md', 'PRODUCT.md'],
  ['FINAL-QA-REPORT.md', 'FINAL-QA-REPORT.md'],
  ['assets/cover-16x9.jpg', '作品封面-16x9.jpg'],
];
const EXCLUDED_DIRS = new Set(['node_modules', '__pycache__', '.git', 'dist', 'release']);
const EXCLUDED_FILES = /\.(pyc|tmp|log)$/;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/* ---------------------------------------------------------------- zip writer */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | (Math.floor(date.getSeconds() / 2) & 0x1f);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/** Build a stored/deflated ZIP archive from [{ name, data }] entries. */
function zipArchive(entries, level = 6) {
  const now = new Date();
  const { time, day } = dosDateTime(now);
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(raw);
    const deflated = deflateRawSync(raw, { level });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);              // version needed
    local.writeUInt16LE(0x0800, 6);          // UTF-8 filename flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, nameBytes, payload);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);             // version made by
    header.writeUInt16LE(20, 6);             // version needed
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(time, 12);
    header.writeUInt16LE(day, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(payload.length, 20);
    header.writeUInt32LE(raw.length, 24);
    header.writeUInt16LE(nameBytes.length, 28);
    header.writeUInt16LE(0, 30);             // extra length
    header.writeUInt16LE(0, 32);             // comment length
    header.writeUInt16LE(0, 34);             // disk number
    header.writeUInt16LE(0, 36);             // internal attributes
    header.writeUInt32LE(0, 38);             // external attributes
    header.writeUInt32LE(offset, 42);
    central.push(header, nameBytes);

    offset += local.length + nameBytes.length + payload.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, centralBuf, end]);
}

/* -------------------------------------------------------------- file walking */

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (EXCLUDED_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walk(full));
    } else if (st.isFile() && !EXCLUDED_FILES.test(name)) {
      const rel = relative(root, full).split(sep).join(posix.sep);
      out.push({ name: rel, data: readFileSync(full) });
    }
  }
  return out;
}

function collectSource() {
  const entries = [];
  for (const dir of SOURCE_DIRS) {
    const base = join(root, dir);
    if (!existsSync(base)) throw new Error(`missing source directory: ${dir}`);
    for (const file of walk(base)) entries.push({ name: `${prefix}/${file.name}`, data: file.data });
  }
  for (const name of SOURCE_FILES) {
    const full = join(root, name);
    if (!existsSync(full)) throw new Error(`missing source file: ${name}`);
    entries.push({ name: `${prefix}/${name}`, data: readFileSync(full) });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------------------------------------------------------------------- main */

function main() {
  const distHtml = join(root, 'dist', 'index.html');
  if (!existsSync(distHtml)) throw new Error('run `npm run build` first: dist/index.html is missing');
  const html = readFileSync(distHtml);

  const levels = JSON.parse(readFileSync(join(root, 'assets', 'levels.json'), 'utf8'));
  for (const song of levels) {
    const audio = join(root, 'assets', 'tracks', song.audio.replace(/^tracks\//, ''));
    if (!existsSync(audio)) throw new Error(`missing audio for ${song.id}: ${song.audio}`);
  }

  const instruction = Buffer.from(
    `掌上有戏 ${version}\n\n`
    + '先解压，再用浏览器打开 index.html（也可直接把 index.html 拖进浏览器）。\n'
    + '电脑操作 D、F、J、K，触屏点击四轨，长条按住并按提示松手。\n'
    + '六首曲目采用用户提供的本地音频，公开发布或商业使用前请确认各曲目的授权。\n'
    + '完整项目与产品文档在源码包内，构建命令见 README.md。\n',
    'utf8',
  );

  const sourceEntries = collectSource();
  // The playable archive mirrors dist/ exactly: one file, index.html, at the
  // archive root. Any extra member would contradict the single-file dist
  // contract that verify.mjs enforces.
  const playable = zipArchive([{ name: 'index.html', data: html }]);
  const source = zipArchive(sourceEntries);

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const outDir = join(root, 'release', `pack-${stamp}`);
  mkdirSync(outDir, { recursive: true });

  const playablePath = join(outDir, `${prefix}-playable.zip`);
  const sourcePath = join(outDir, `${prefix}-source.zip`);
  const readmePath = join(outDir, '打开说明.txt');
  writeFileSync(playablePath, playable);
  writeFileSync(sourcePath, source);
  writeFileSync(readmePath, instruction);

  // 交付目录平铺产品文档 / 验收报告 / 16:9 封面，评审不必解压源码包就能读。
  // 缺件直接失败：宁可打包报错，也不要发出一个"文档看起来齐了但其实是空的"的目录。
  const extras = [];
  for (const [from, to] of EXTRA_FILES) {
    const file = join(root, from);
    if (!existsSync(file)) throw new Error(`missing delivery file: ${from} (copy the 1920x1080 cover to assets/cover-16x9.jpg first)`);
    const target = join(outDir, to);
    writeFileSync(target, readFileSync(file));
    extras.push({ path: target, bytes: statSync(target).size });
  }

  // 哈希清单只列两个 zip。SHA256SUMS.txt 自己不进任何 zip（release/ 在打包排除表里），
  // 所以"报告里写哈希"那种自包裹漂移在这里不会发生。
  const sumsPath = join(outDir, 'SHA256SUMS.txt');
  writeFileSync(sumsPath, `${sha256(playable)}  ${basename(playablePath)}\n${sha256(source)}  ${basename(sourcePath)}\n`);

  console.log(JSON.stringify({
    version,
    output: outDir,
    playable: { path: playablePath, bytes: playable.length, sha256: sha256(playable), files: 1 },
    source: { path: sourcePath, bytes: source.length, sha256: sha256(source), files: sourceEntries.length },
    readme: readmePath,
    extras,
    sums: { path: sumsPath, entries: 2 },
    distSha256: sha256(html),
    distBytes: html.length,
  }, null, 2));
}

main();
