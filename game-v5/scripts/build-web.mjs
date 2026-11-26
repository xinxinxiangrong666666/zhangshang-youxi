/**
 * Web build for GitHub Pages: same game code as `dist/index.html`, but the
 * assets stay as real files instead of base64 data URLs.
 *
 * Why this exists: `dist/index.html` is a 19.8 MiB single file, which is the
 * right shape for a downloadable submission but a bad shape for a web page
 * (one 20 MB response before the first frame, no caching, no parallel fetch).
 * Here the page loads a ~120 KB bundle first, then pulls images and the
 * requested song on demand — the music of a song is only fetched when that
 * song is actually selected.
 *
 * Game logic is untouched: the modules are bundled with the exact same
 * transform as scripts/build.mjs, and `window.GAME_DATA` carries the same
 * songs/charts/characters, with asset keys mapped to relative file URLs.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { promises as fs } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'src');
const assets = join(root, 'assets');
const out = join(root, 'web');

const mime = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

async function loadJson(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
async function read(file) { return fs.readFile(file, 'utf8'); }

function bundleModules(modules) {
  const story = modules.story.replace(/^export\s+/gm, '');
  const core = modules.core.replace(/^import[^\n]+\n/gm, '').replace(/^export\s*\{[^}]*\};\s*\n/gm, '').replace(/^export\s+/gm, '');
  const audio = modules.audio.replace(/^import[^\n]+\n/gm, '').replace(/^export\s+/gm, '');
  const stage = modules.stage.replace(/^import[^\n]+\n/gm, '').replace(/\bclamp\b/g, 'stageClamp').replace(/^export\s+/gm, '');
  const app = modules.app.replace(/^import[^\n]+\n/gm, '');
  return [story, core, audio, stage, app].join('\n\n');
}

async function main() {
  const levels = await loadJson(join(assets, 'levels.json'));
  const legacy = await loadJson(join(assets, 'legacy-songs.json'));
  const characters = await loadJson(join(assets, 'characters.json'));
  for (const song of levels) song.audioKey = song.id;

  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(join(out, 'assets'), { recursive: true });

  // --- assets: copy every file the game actually references ---
  const names = new Set([
    'stage', 'sister', 'master', 'phrase', 'sleeve', 'finale', 'focus', 'rescue', 'encore',
    'face0', 'face1', 'face2', 'face3', 'npc0', 'npc1',
    ...Array.from({ length: 14 }, (_, i) => `pose${i}`),
    'ui-menu-confirm', 'ui-menu-back', 'ui-card-select', 'ui-clue-found', 'ui-curtain-open', 'ui-focus-ready',
    'clue-cuff', 'clue-playbill-back', 'clue-cue-tag',
    'fx-tap-star', 'fx-heavy-slash', 'fx-chord-ring', 'fx-sleeve-arc', 'fx-phrase-bloom', 'fx-spotlight',
    'sfx-tap', 'sfx-heavy', 'sfx-hold', 'sfx-release', 'sfx-phrase', 'sfx-miss',
    'ending-truth', 'ending-duet', 'ending-solo', 'ending-side',
    'actor-wusheng', 'actor-huadan',
    ...levels.map(song => song.id),
    ...legacy.flatMap((_, i) => [`music${i}a`, `music${i}r`]),
  ]);

  const embedded = {};
  let bytes = 0;
  for (const name of names) {
    let found = null;
    for (const [dir, ext] of [['', '.webp'], ['', '.png'], ['', '.jpg'], ['', '.mp3'], ['', '.wav'], ['tracks', '.mp3']]) {
      const candidate = join(assets, dir, `${name}${ext}`);
      try { await fs.access(candidate); found = { file: candidate, ext }; break; } catch { /* next */ }
    }
    if (!found) throw new Error(`Missing asset for ${name}`);
    const rel = `assets/${name}${found.ext}`;
    const sub = await fs.readFile(found.file);
    await fs.writeFile(join(out, rel), sub);
    embedded[name] = rel;
    bytes += sub.length;
  }

  // --- page + styles + bundle ---
  const shell = await read(join(source, 'shell.html'));
  const css = await read(join(source, 'style.css'));
  const js = bundleModules({
    story: await read(join(source, 'story.js')),
    core: await read(join(source, 'core.js')),
    audio: await read(join(source, 'audio.js')),
    stage: await read(join(source, 'stage.js')),
    app: await read(join(source, 'app.js')),
  });

  const data = JSON.stringify({ assets: embedded, songs: levels, legacy, characters });
  const page = shell
    .replace('<style>__CSS__</style>', '<link rel="stylesheet" href="./style.css">')
    .replace('<script>window.GAME_DATA=__DATA__;</script>', '<script src="./game-data.js"></script>')
    .replace('<script>__JS__</script>', '<script src="./game.js"></script>');

  await fs.writeFile(join(out, 'style.css'), css, 'utf8');
  await fs.writeFile(join(out, 'game-data.js'), `window.GAME_DATA = ${data};\n`, 'utf8');
  await fs.writeFile(join(out, 'game.js'), js, 'utf8');
  await fs.writeFile(join(out, 'index.html'), page, 'utf8');
  await fs.writeFile(join(out, '.nojekyll'), '', 'utf8');

  const pageBytes = (await fs.stat(join(out, 'index.html'))).size
    + (await fs.stat(join(out, 'game.js'))).size
    + (await fs.stat(join(out, 'game-data.js'))).size
    + (await fs.stat(join(out, 'style.css'))).size;
  console.log(`web build → ${out}`);
  console.log(`  first-load (html+js+css+data) ${(pageBytes / 1024).toFixed(1)} KiB`);
  console.log(`  assets ${Object.keys(embedded).length} files / ${(bytes / 1048576).toFixed(2)} MiB (fetched on demand)`);
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
