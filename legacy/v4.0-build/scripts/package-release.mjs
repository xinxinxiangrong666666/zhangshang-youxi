import { createHash } from 'node:crypto';
import { createWriteStream, copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const release = join(root, 'release');
const stage = join(release, 'stage');
const playableStage = join(stage, 'playable');
const sourceStage = join(stage, 'source', 'zhangshang-youxi-4.0.0');
const playableZip = join(release, 'zhangshang-youxi-4.0.0-playable.zip');
const sourceZip = join(release, 'zhangshang-youxi-4.0.0-source.zip');
const firstRead = readFileSync(join(release, 'README-FIRST.txt'));
const excludes = new Set(['node_modules', '.git', 'release', 'dist']);

mkdirSync(playableStage, { recursive: true });
mkdirSync(sourceStage, { recursive: true });
copyFileSync(join(root, 'dist', 'index.html'), join(playableStage, 'index.html'));
copyFileSync(join(release, 'README-FIRST.txt'), join(playableStage, 'README-FIRST.txt'));

function copyTree(source, destination) {
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (excludes.has(entry.name) || entry.name === '__pycache__') continue;
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile() && !entry.name.endsWith('.pyc')) copyFileSync(from, to);
  }
}

copyTree(root, sourceStage);

function createZip(source, target) {
  const result = spawnSync('python', ['-c', [
    'from pathlib import Path',
    'from zipfile import ZipFile, ZIP_DEFLATED',
    'import sys',
    'root=Path(sys.argv[1])',
    'target=Path(sys.argv[2])',
    'files=sorted(p for p in root.rglob("*") if p.is_file())',
    'with ZipFile(target, "w", ZIP_DEFLATED, compresslevel=6) as z:',
    '  for p in files: z.write(p, p.relative_to(root).as_posix())',
    'print(f"files={len(files)} bytes={target.stat().st_size}")',
  ].join('\n'), source, target], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'zip creation failed');
  return result.stdout.trim();
}

const playableInfo = createZip(playableStage, playableZip);
const sourceInfo = createZip(join(stage, 'source'), sourceZip);

function digest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function countFiles(path) {
  let count = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    count += entry.isDirectory() ? countFiles(child) : 1;
  }
  return count;
}

const result = {
  playable: { path: relative(root, playableZip), ...parseInfo(playableInfo), sha256: digest(playableZip) },
  source: { path: relative(root, sourceZip), ...parseInfo(sourceInfo), sha256: digest(sourceZip) },
  staged: { playableFiles: countFiles(playableStage), sourceFiles: countFiles(sourceStage) },
};
console.log(JSON.stringify(result, null, 2));

function parseInfo(info) {
  const match = info.match(/files=(\d+) bytes=(\d+)/);
  if (!match) throw new Error(`Unexpected zip output: ${info}`);
  return { files: Number(match[1]), bytes: Number(match[2]) };
}
