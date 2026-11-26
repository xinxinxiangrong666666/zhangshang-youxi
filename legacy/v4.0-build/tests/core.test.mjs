import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DIFFICULTIES, RhythmEngine, ending, makeChart, newStats, judge } from '../src/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const songs = JSON.parse(await readFile(join(root, 'assets/levels.json'), 'utf8'));

test('seven BGM levels expose four measured charts', () => {
  assert.equal(songs.length, 7);
  for (const song of songs) {
    assert.equal(song.audio.startsWith('tracks/'), true);
    assert.ok(song.length >= 90 && song.length <= 100);
    assert.ok(song.bpm > 80 && song.bpm < 160);
    assert.ok(song.beats.length > 100);
    assert.equal(song.sections.length, 4);
    for (const difficulty of DIFFICULTIES) {
      const chart = song.charts[difficulty];
      assert.ok(chart.length > 80, `${song.id}/${difficulty} should have notes`);
      assert.ok(chart.some(note => note.kind === 'hold'), `${song.id}/${difficulty} needs hold notes`);
      assert.ok(chart.some(note => note.kind === 'cheng'), `${song.id}/${difficulty} needs phrase endings`);
      assert.ok(chart.every(note => note.t >= 2 && note.t < song.length - 1.4));
      for (let i = 1; i < chart.length; i++) assert.ok(chart[i].t >= chart[i - 1].t);
      assert.ok(chart.every(note => note.lane >= 0 && note.lane < 4));
    }
  }
});

test('chart copies mutable note state per playthrough', () => {
  const song = songs[0];
  const first = makeChart(song, 'normal');
  const second = makeChart(song, 'normal');
  first.notes[0].head = 'perfect';
  first.notes[0].done = true;
  assert.equal(second.notes[0].head, null);
  assert.equal(second.notes[0].done, false);
});

test('all-perfect and zero-input runs settle every node', () => {
  for (const song of songs) {
    const chart = makeChart(song, 'normal');
    const good = new RhythmEngine(song, 'normal', { stats: newStats() });
    for (const note of good.notes) {
      good.press(note.lane, `head-${note.id}`, note.t);
      if (note.kind === 'hold') good.release(`head-${note.id}`, note.end);
      good.update(note.t);
    }
    good.update(song.length + 1);
    assert.equal(good.finished, true);
    assert.equal(good.stats.miss, 0, `${song.id} perfect path should not miss`);
    assert.equal(good.stats.count, chart.nodes);

    const empty = new RhythmEngine(song, 'normal', { stats: newStats() });
    empty.update(song.length + 1);
    assert.equal(empty.finished, true);
    assert.equal(empty.stats.miss, chart.nodes, `${song.id} zero-input path should settle all nodes`);
  }
});

test('judgement boundaries are deterministic', () => {
  assert.equal(judge(0.060), 'perfect');
  assert.equal(judge(0.061), 'great');
  assert.equal(judge(0.105), 'great');
  assert.equal(judge(0.106), 'good');
  assert.equal(judge(0.155), 'good');
  assert.equal(judge(0.156), 'miss');
  assert.equal(judge(-0.155), 'good');
});

test('all three story endings remain reachable', () => {
  assert.equal(ending({ trust: 4, boss: 2 }), 'full');
  assert.equal(ending({ trust: 1, boss: 1 }), 'rush');
  assert.equal(ending({ trust: 0, boss: 3 }), 'side');
});
