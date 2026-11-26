import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DIFFICULTIES, RhythmEngine, makeChart, newStats, score } from '../src/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const songs = JSON.parse(await readFile(join(root, 'assets/levels.json'), 'utf8'));

function chronologicalPlay(engine) {
  const events = engine.notes.flatMap(note => [
    { time: note.t, tail: false, note },
    ...(note.kind === 'hold' ? [{ time: note.end, tail: true, note }] : []),
  ]).sort((a, b) => a.time - b.time || Number(b.tail) - Number(a.tail) || a.note.lane - b.note.lane);

  for (const event of events) {
    const pointer = `pointer-${event.note.id}`;
    if (event.tail) {
      engine.release(pointer, event.time);
    } else {
      assert.equal(engine.press(event.note.lane, pointer, event.time), true,
        `failed to press lane ${event.note.lane} at ${event.time}`);
    }
    engine.update(event.time);
  }
  engine.update(engine.length + 1);
}

for (const song of songs) {
  for (const difficulty of DIFFICULTIES) {
    for (const encore of [false, true]) {
      const caseName = `${song.id}/${difficulty}${encore ? '/encore' : ''}`;
      test(`${caseName} is playable with at most two simultaneous inputs`, () => {
        const chart = makeChart(song, difficulty, encore);
        assert.ok(chart.notes.length > 0, 'chart has no notes');
        const timeTolerance = 1e-7;
        for (const note of chart.notes) {
          assert.ok(Number.isFinite(note.t) && Number.isFinite(note.end), 'timestamps must be finite');
          assert.ok(note.t >= 0 && note.end <= song.length, 'note must stay within the excerpt');
          assert.ok(Number.isInteger(note.lane) && note.lane >= 0 && note.lane < 4, 'lane outside the field');
          assert.ok(['tap', 'heavy', 'hold', 'cheng'].includes(note.kind), 'unknown note type');
          if (note.kind === 'hold') assert.ok(note.end > note.t, 'hold needs positive duration');
          const simultaneous = chart.notes.filter(other =>
            other.t <= note.t + timeTolerance && other.end >= note.t - timeTolerance);
          assert.ok(simultaneous.length <= 2, `more than two concurrent notes at ${note.t}`);
          const lanes = simultaneous.map(other => other.lane);
          assert.equal(new Set(lanes).size, lanes.length, `lane collision at ${note.t}`);
        }

        const engine = new RhythmEngine(song, difficulty, { encore, stats: newStats() });
        chronologicalPlay(engine);
        assert.equal(engine.finished, true);
        assert.equal(engine.stats.count, chart.nodes, 'all score nodes must settle');
        assert.equal(engine.stats.perfect, chart.nodes, 'exact player input must judge perfect');
        assert.equal(engine.stats.miss, 0);
        assert.equal(score(engine.stats).score, 1000000);
      });
    }

    test(`${song.id}/${difficulty} zero input settles all nodes as missed`, () => {
      const chart = makeChart(song, difficulty);
      const engine = new RhythmEngine(song, difficulty, { stats: newStats() });
      engine.update(song.length + 1);
      assert.equal(engine.finished, true);
      assert.equal(engine.stats.count, chart.nodes);
      assert.equal(engine.stats.miss, chart.nodes);
      assert.equal(score(engine.stats).score, 0);
    });
  }
}
