import { fileURLToPath } from 'node:url';
import { readFile, stat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(root, 'dist');
const htmlPath = join(dist, 'index.html');
const html = await readFile(htmlPath, 'utf8');
const dataScript = html.match(/window\.GAME_DATA=([\s\S]*?);<\/script>/);
if (!dataScript) throw new Error('GAME_DATA is missing from dist');
const data = JSON.parse(dataScript[1]);
const files = await readdir(dist);
const size = (await stat(htmlPath)).size;
const external = [...html.matchAll(/(?:src|href)=["'](https?:|\/\/|\.\/|\.\.\/|\/assets\/)/gi)].map(match => match[0]);
const sourceUrls = [...html.matchAll(/https?:\/\//gi)].length;
const counts = {
  songs: data.songs.length,
  characters: data.characters.length,
  assets: Object.keys(data.assets).length,
  tracks: data.songs.filter(song => data.assets[song.id]?.startsWith('data:audio/')).length,
  charts: data.songs.reduce((sum, song) => sum + Object.keys(song.charts).length, 0),
};
if (files.length !== 1 || files[0] !== 'index.html') throw new Error(`dist must contain only index.html, found ${files.join(', ')}`);
if (external.length || sourceUrls) throw new Error(`external references found: ${external.join(', ')} urls=${sourceUrls}`);
if (counts.songs !== 7 || counts.tracks !== 7 || counts.characters < 3 || counts.charts !== 28) throw new Error(`unexpected embedded data ${JSON.stringify(counts)}`);
if (size < 15_000_000 || size > 40_000_000) throw new Error(`unexpected dist size ${size}`);
for (const song of data.songs) {
  for (const difficulty of ['easy', 'normal', 'hard', 'challenge']) {
    const chart = song.charts[difficulty];
    if (!chart.length || !chart.some(note => note.kind === 'hold') || !chart.some(note => note.kind === 'cheng')) {
      throw new Error(`chart incomplete ${song.id}/${difficulty}`);
    }
  }
}
console.log(JSON.stringify({ dist: 'index.html', bytes: size, MiB: +(size / 1048576).toFixed(2), files, counts, external: 0, status: 'PASS' }, null, 2));
