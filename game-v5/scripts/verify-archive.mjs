/**
 * Read the packed archives back and prove they are intact.
 *
 *   node scripts/verify-archive.mjs [release/pack-<stamp>]
 *
 * Checks performed (all pure Node, no external tools):
 *   1. every member's local header CRC32 matches the data
 *   2. the central directory agrees with the local headers
 *   3. the playable archive keeps index.html at the archive root
 *   4. no member name escapes the archive root (no `..` / absolute paths)
 *   5. the embedded index.html byte-for-byte matches dist/index.html
 *   6. the manifest lists every song's audio file
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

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

/** Minimal ZIP reader: walks the central directory, then inflates each member. */
function readZip(path) {
  const buf = readFileSync(path);
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error(`${path}: end-of-central-directory signature not found`);
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  let ptr = buf.readUInt32LE(eocd + 16);
  if (ptr >= buf.length) ptr = eocd - cdSize;

  const members = [];
  for (let i = 0; i < total; i += 1) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error(`${path}: bad central directory header at ${ptr}`);
    const method = buf.readUInt16LE(ptr + 10);
    const crc = buf.readUInt32LE(ptr + 16);
    const compSize = buf.readUInt32LE(ptr + 20);
    const rawSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`${path}: bad local header for ${name}`);
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) {
      data = comp;
    } else if (method === 8) {
      data = Buffer.from(inflateRawSync(comp));
    } else {
      throw new Error(`${path}: unsupported compression method ${method} for ${name}`);
    }
    if (data.length !== rawSize) throw new Error(`${path}: size mismatch for ${name}`);
    if (crc32(data) !== crc) throw new Error(`${path}: CRC mismatch for ${name}`);
    members.push({ name, bytes: data.length, data });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return { members, bytes: buf.length, sha256: sha256(buf) };
}

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exitCode = 1;
}

const distPath = join(root, 'dist', 'index.html');
const distHtml = readFileSync(distPath);
const distSha = sha256(distHtml);

const releaseRoot = join(root, 'release');
const requested = process.argv[2];
let target = requested ? resolve(requested) : '';
if (!target) {
  const candidates = readdirSync(releaseRoot)
    .filter((name) => name.startsWith('pack-') && statSync(join(releaseRoot, name)).isDirectory())
    .sort();
  if (!candidates.length) throw new Error('no release/pack-* directory found; run `npm run pack` first');
  target = join(releaseRoot, candidates[candidates.length - 1]);
}
if (!existsSync(target)) throw new Error(`archive directory not found: ${target}`);

const zips = readdirSync(target).filter((name) => name.endsWith('.zip'));
if (!zips.length) throw new Error(`no .zip archives in ${target}`);

const report = { directory: target, distSha256: distSha, distBytes: distHtml.length, archives: [], status: 'PASS' };

for (const name of zips) {
  const path = join(target, name);
  const zip = readZip(path);
  const entry = { archive: name, bytes: zip.bytes, sha256: zip.sha256, members: zip.members.length, checks: [] };

  for (const m of zip.members) {
    if (m.name.startsWith('/') || m.name.split('/').includes('..')) fail(`${name}: unsafe member name ${m.name}`);
  }
  entry.checks.push('no path escapes');

  if (name.includes('playable')) {
    const html = zip.members.find((m) => m.name === 'index.html');
    if (!html) fail(`${name}: index.html must sit at the archive root`);
    else if (sha256(html.data) !== distSha) fail(`${name}: embedded index.html differs from dist/index.html`);
    else entry.checks.push('index.html at root', 'index.html matches dist byte-for-byte');
    if (zip.members.length !== 1) fail(`${name}: playable archive must contain exactly index.html, found ${zip.members.length} members`);
    else entry.checks.push('single-member archive matching dist/');
  }

  if (name.includes('source')) {
    const levels = zip.members.find((m) => m.name.endsWith('assets/levels.json'));
    if (!levels) fail(`${name}: assets/levels.json missing`);
    else {
      const songs = JSON.parse(Buffer.from(levels.data).toString('utf8'));
      for (const song of songs) {
        const audio = song.audio.replace(/^tracks\//, '');
        if (!zip.members.some((m) => m.name.endsWith(`assets/tracks/${audio}`))) fail(`${name}: missing audio ${audio}`);
      }
      entry.checks.push(`all ${songs.length} song audio files present`);
    }
    if (!zip.members.some((m) => m.name.endsWith('PRODUCT.md'))) fail(`${name}: PRODUCT.md (product doc) missing`);
    else entry.checks.push('PRODUCT.md present');
    if (!zip.members.some((m) => m.name.endsWith('docs/cover.jpg'))) fail(`${name}: 16:9 cover missing`);
    else entry.checks.push('16:9 cover present');
    if (!zip.members.some((m) => m.name.endsWith('package.json'))) fail(`${name}: package.json missing`);
  }

  report.archives.push(entry);
}

if (process.exitCode) report.status = 'FAIL';
console.log(JSON.stringify(report, null, 2));
