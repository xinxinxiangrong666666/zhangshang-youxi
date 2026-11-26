import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { promises as fs } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'src');
const assets = join(root, 'assets');
const dist = join(root, 'dist');

const mime = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.svg': 'image/svg+xml',
};

async function dataUrl(file) {
  const extension = file.slice(file.lastIndexOf('.')).toLowerCase();
  const type = mime[extension];
  if (!type) throw new Error(`Unsupported embedded asset: ${file}`);
  const bytes = await fs.readFile(file);
  return `data:${type};base64,${bytes.toString('base64')}`;
}

async function loadJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function bundleModules(modules) {
  const core = modules.core.replace(/^export\s+/gm, '');
  const audio = modules.audio.replace(/^export\s+/gm, '');
  const stage = modules.stage.replace(/\bclamp\b/g, 'stageClamp').replace(/^export\s+/gm, '');
  const app = modules.app.replace(/^import[^\n]+\n/gm, '');
  return [
    core, audio, stage, app,
  ].join('\n\n');
}

async function build() {
  const levels = await loadJson(join(assets, 'levels.json'));
  const legacy = await loadJson(join(assets, 'legacy-songs.json'));
  const characters = await loadJson(join(assets, 'characters.json'));
  for (const song of levels) song.audioKey = song.id;
  const assetNames = new Set([
    'stage', 'sister', 'master', 'phrase', 'sleeve', 'finale', 'focus', 'rescue', 'encore',
    ...Array.from({ length: 8 }, (_, index) => `pose${index}`),
    'actor-wusheng', 'actor-huadan',
    ...levels.map(song => song.id),
    ...legacy.flatMap((_, index) => [`music${index}a`, `music${index}r`]),
  ]);
  const embedded = {};
  for (const name of assetNames) {
    const candidates = [
      join(assets, `${name}.webp`), join(assets, `${name}.png`), join(assets, `${name}.jpg`),
      join(assets, `${name}.mp3`), join(assets, `${name}.wav`), join(assets, 'tracks', `${name}.mp3`),
    ];
    const file = candidates.find(candidate => false);
    let selected = null;
    for (const candidate of candidates) {
      try { await fs.access(candidate); selected = candidate; break; } catch { /* candidate does not exist */ }
    }
    if (!selected) throw new Error(`Missing asset for ${name}`);
    embedded[name] = await dataUrl(selected);
  }
  const html = await fs.readFile(join(source, 'shell.html'), 'utf8');
  const css = await fs.readFile(join(source, 'style.css'), 'utf8');
  const modules = {
    core: await fs.readFile(join(source, 'core.js'), 'utf8'),
    audio: await fs.readFile(join(source, 'audio.js'), 'utf8'),
    stage: await fs.readFile(join(source, 'stage.js'), 'utf8'),
    app: await fs.readFile(join(source, 'app.js'), 'utf8'),
  };
  const data = JSON.stringify({ assets: embedded, songs: levels, legacy, characters });
  const result = html
    .replace('__CSS__', css)
    .replace('__DATA__', data)
    .replace('__JS__', bundleModules(modules));
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(dist, { recursive: true });
  await fs.writeFile(join(dist, 'index.html'), result, 'utf8');
  const stat = await fs.stat(join(dist, 'index.html'));
  console.log(`built dist/index.html ${(stat.size / 1024 / 1024).toFixed(2)} MiB`);
  console.log(`embedded assets ${Object.keys(embedded).length}, songs ${levels.length}, characters ${characters.length}`);
}

build().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
