import test from 'node:test';
import assert from 'node:assert/strict';
import { RhythmEngine, newStats } from '../src/core.js';

function songWith(notes, length = 8) {
  return { id: 'test-song', bpm: 120, length, charts: { normal: notes } };
}

function tap(time, lane, phrase = 0) {
  return { t: time, end: time, lane, kind: 'tap', release: false, p: phrase };
}

function hold(time, end, lane, phrase = 0) {
  return { t: time, end, lane, kind: 'hold', release: true, p: phrase };
}

function engineFor(notes) {
  return new RhythmEngine(songWith(notes), 'normal', { stats: newStats() });
}

test('a press outside the judgement window never counts as a hit', () => {
  const engine = engineFor([tap(1, 0)]);
  assert.equal(engine.press(0, 'early', 0.7), false);
  assert.equal(engine.press(1, 'wrong-lane', 1), false);
  assert.equal(engine.stats.count, 0);
  engine.update(1.2);
  assert.equal(engine.stats.miss, 1);
});

test('a held lane cannot be stolen by another pointer', () => {
  const engine = engineFor([hold(1, 2, 0), tap(1.25, 0)]);
  assert.equal(engine.press(0, 'finger-a', 1), true);
  assert.equal(engine.press(0, 'finger-b', 1.25), false);
  assert.equal(engine.pointers.get('finger-a').lane, 0);
  engine.release('finger-a', 2);
  assert.equal(engine.stats.perfect, 2);
});

test('hold release accuracy and early-release failure are counted separately', () => {
  const exact = engineFor([hold(1, 2, 0)]);
  assert.equal(exact.press(0, 'finger', 1), true);
  exact.release('finger', 2);
  assert.equal(exact.stats.perfect, 2);
  assert.equal(exact.stats.miss, 0);
  assert.equal(exact.stats.count, 2);

  const early = engineFor([hold(1, 2, 0)]);
  assert.equal(early.press(0, 'finger', 1), true);
  early.release('finger', 1.5);
  assert.equal(early.stats.perfect, 1);
  assert.equal(early.stats.miss, 1);
  assert.equal(early.stats.count, 2);
});

test('two fingers can press independent lanes at the same beat', () => {
  const engine = engineFor([tap(1, 0), tap(1, 3)]);
  assert.equal(engine.press(0, 'left', 1), true);
  assert.equal(engine.press(3, 'right', 1), true);
  assert.equal(engine.stats.perfect, 2);
  assert.equal(engine.stats.miss, 0);
});

test('a held note can be re-grabbed after pause without duplicating its head', () => {
  const engine = engineFor([hold(1, 3, 0)]);
  assert.equal(engine.press(0, 'before-pause', 1), true);
  engine.suspend();
  engine.resume(1.5);
  assert.equal(engine.press(0, 'after-pause', 1.6), true);
  assert.equal(engine.stats.count, 1);
  engine.release('after-pause', 3);
  assert.equal(engine.stats.perfect, 2);
  assert.equal(engine.stats.miss, 0);
});

test('an abandoned held note misses its tail after the resume grace period', () => {
  const engine = engineFor([hold(1, 3, 0)]);
  engine.press(0, 'before-pause', 1);
  engine.suspend();
  engine.resume(1.5);
  engine.update(2.01);
  assert.equal(engine.stats.perfect, 1);
  assert.equal(engine.stats.miss, 1);
  assert.equal(engine.stats.count, 2);
});

test('a complete recorded performance replays the same judgement totals', () => {
  const notes = [tap(1, 0, 0), hold(2, 3, 1, 1), tap(4, 3, 2)];
  const played = engineFor(notes);
  played.press(0, 'first', 1);
  played.update(1);
  played.press(1, 'long', 2);
  played.update(2);
  played.release('long', 3);
  played.update(3);
  played.update(4.2);
  played.update(9);

  const replay = engineFor(notes);
  for (const event of played.events) {
    replay.replay(event);
    replay.update(event.t);
  }
  replay.update(9);
  for (const field of ['sum', 'count', 'perfect', 'great', 'good', 'miss', 'maxCombo', 'phrases']) {
    assert.equal(replay.stats[field], played.stats[field], `replay changed ${field}`);
  }
});
