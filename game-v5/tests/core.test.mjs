import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DIFFICULTIES, RULE, VERSION, RhythmEngine, ending, makeChart, newStats, judge, score } from '../src/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const songs = JSON.parse(await readFile(join(root, 'assets/levels.json'), 'utf8'));

function fixture(notes, length = 4) {
  return {
    id: 'core-fixture', bpm: 120, length,
    charts: { normal: notes.map(note => ({ end: note.end ?? note.t, ...note })) },
  };
}

function tap(t, lane, phrase) {
  return { t, lane, kind: 'tap', p: phrase };
}

function hold(t, end, lane, phrase, release = true) {
  return { t, end, lane, kind: 'hold', release, p: phrase };
}

test('six BGM levels expose four measured charts', () => {
  assert.equal(songs.length, 6);
  for (const song of songs) {
    assert.equal(song.audio.startsWith('tracks/'), true);
    assert.ok(song.length >= 50 && song.length <= 140);
    assert.ok(song.bpm > 80 && song.bpm < 160);
    assert.ok(song.beats.length > 100);
    assert.equal(song.sections.length, 4);
    for (const difficulty of DIFFICULTIES) {
      const chart = song.charts[difficulty];
      assert.ok(chart.length > 50, `${song.id}/${difficulty} should have notes`);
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

test('four story endings resolve from route plus relationship state', () => {
  // Route is the player's stated intent; the numbers decide whether the stage
  // can actually carry it, so a blocked route falls back instead of lying.
  assert.equal(ending({ trust: 4, boss: 2, route: 'partner' }), 'partner');
  assert.equal(ending({ trust: 4, boss: 2, route: null }), 'partner');
  assert.equal(ending({ trust: 1, boss: 1, route: 'solo' }), 'solo');
  assert.equal(ending({ trust: 0, boss: 3, route: 'yield' }), 'side');
  assert.equal(ending({ trust: 0, boss: 1, route: 'partner' }), 'side');
  assert.equal(ending({ trust: 3, boss: 1, route: 'truth', clues: ['bill', 'sleeve'] }), 'truth');
  // Opening the secret without the 戏单背面 clue degrades to the duet ending.
  assert.equal(ending({ trust: 3, boss: 1, route: 'truth', clues: [] }), 'partner');
});

test('v5 keeps the save rule and adds timing and combo feedback fields', () => {
  assert.equal(VERSION, '5.1.0');
  assert.equal(RULE, 'zsyx4-bgm1');
  const events = [];
  const song = fixture(Array.from({ length: 10 }, (_, index) => tap(0.5 + index * 0.1, index % 4, 'opening')));
  const engine = new RhythmEngine(song, 'normal', { stats: newStats(), onEvent: event => events.push(event) });

  for (const note of engine.notes) assert.equal(engine.press(note.lane, `pointer-${note.id}`, note.t), true);
  engine.update(song.length + 1);

  const hit = events.find(event => event.action === 'judgement' && event.nodeId === 9);
  assert.deepEqual(
    { lane: hit.lane, grade: hit.grade, kind: hit.kind, combo: hit.combo, time: hit.time },
    { lane: 1, grade: 'perfect', kind: 'tap', combo: 10, time: 1.4 },
  );
  assert.equal(hit.offsetMs, 0);
  assert.equal(hit.timing, 'on-time');
  assert.equal(hit.perfectWindowMs, 60);
  assert.equal(hit.maxWindowMs, 155);
  assert.equal(hit.milestone, 10);
  assert.equal(hit.outcome, 'hit');
  assert.equal(hit.phraseId, 'opening');
  assert.equal(events.filter(event => event.milestone === 10).length, 1);
  assert.equal(score(engine.stats).score, 1000000);
});

test('successful phrases build momentum and reset their streak after a break', () => {
  const events = [];
  const song = fixture([
    tap(0.5, 0, 'one'), tap(0.8, 1, 'one'),
    tap(1.5, 2, 'two'), tap(1.8, 3, 'two'),
    tap(2.5, 0, 'three'),
  ], 4);
  const engine = new RhythmEngine(song, 'normal', { stats: newStats(), onEvent: event => events.push(event) });

  for (const note of engine.notes.slice(0, 4)) engine.press(note.lane, `good-${note.id}`, note.t);
  const firstPhrase = events.find(event => event.kind === 'phrase' && event.phraseId === 'one');
  const secondPhrase = events.find(event => event.kind === 'phrase' && event.phraseId === 'two');
  assert.equal(firstPhrase.phraseStreak, 1);
  assert.equal(firstPhrase.momentumHeat, 5);
  assert.equal(secondPhrase.phraseStreak, 2);
  assert.equal(secondPhrase.previousPhraseStreak, 1);
  assert.equal(secondPhrase.momentumHeat, 6);
  assert.equal(engine.stats.phrases, 2);
  assert.equal(engine.stats.maxPhraseStreak, 2);

  engine.update(2.7);
  const broken = events.find(event => event.kind === 'phrase-break' && event.phraseId === 'three');
  assert.equal(broken.phraseStreak, 0);
  assert.equal(broken.previousPhraseStreak, 2);
  assert.equal(engine.stats.phraseStreak, 0);
});

test('the rescue card restores heat on the next complete successful phrase', () => {
  const events = [];
  const song = fixture([
    tap(0.5, 0, 'missed'), tap(0.8, 1, 'missed'), tap(1.5, 2, 'recovered'),
  ], 3);
  const engine = new RhythmEngine(song, 'normal', {
    owned: ['rescue'], stats: newStats(), onEvent: event => events.push(event),
  });

  engine.update(0.7);
  assert.equal(engine.press(1, 'second', 0.8), true);
  const broken = events.find(event => event.kind === 'phrase-break');
  assert.equal(broken.phraseId, 'missed');
  assert.equal(broken.rescueApplied, false);

  assert.equal(engine.press(2, 'recovery', 1.5), true);
  const recovered = events.find(event => event.kind === 'phrase' && event.phraseId === 'recovered');
  const recovery = events.find(event => event.kind === 'recovery');
  assert.equal(recovered.rescueApplied, true);
  assert.equal(recovered.rescueHeat, 15);
  assert.equal(recovery.phraseId, 'recovered');
  assert.equal(recovery.action, 'rescue-recovery');
  assert.equal(recovery.heatDelta, 15);
  assert.equal(engine.stats.phrases, 1);
});

test('hold judgement reports release timing and a missed head cannot leave a phantom hold', () => {
  const events = [];
  const song = fixture([hold(0.5, 1, 0, 'hold-phrase')], 3);
  const engine = new RhythmEngine(song, 'normal', { stats: newStats(), onEvent: event => events.push(event) });
  assert.equal(engine.press(0, 'hold-pointer', 0.5), true);
  engine.release('hold-pointer', 1);
  engine.update(song.length + 1);

  const head = events.find(event => event.action === 'judgement' && !event.tail);
  const tail = events.find(event => event.action === 'hold-release');
  assert.equal(head.holdMode, 'timed-release');
  assert.equal(head.holdProgress, null);
  assert.equal(tail.grade, 'perfect');
  assert.equal(tail.heldMs, 500);
  assert.equal(tail.holdProgress, 1);
  assert.equal(tail.perfectWindowMs, 65);
  assert.equal(tail.maxWindowMs, 170);
  assert.equal(engine.stats.miss, 0);
  assert.equal(engine.stats.count, 2);

  const missedEvents = [];
  const missed = new RhythmEngine(song, 'normal', { stats: newStats(), onEvent: event => missedEvents.push(event) });
  missed.update(0.7);
  assert.equal(missed.stats.count, 2);
  assert.equal(missed.stats.miss, 2);
  assert.equal(missed.notes[0].holding, false);
  assert.equal(missed.notes[0].tail, 'miss');
  assert.equal(missedEvents.find(event => event.tail)?.source, 'timeout');
});

test('paused holds can regrab during the recovery grace window and expire after it', () => {
  const events = [];
  const song = fixture([hold(0.5, 1, 0, 'hold-phrase')], 3);
  const engine = new RhythmEngine(song, 'normal', { stats: newStats(), onEvent: event => events.push(event) });
  assert.equal(engine.press(0, 'before-pause', 0.5), true);
  engine.suspend();
  engine.resume(0.7);
  assert.equal(engine.press(0, 'after-pause', 0.8), true);
  engine.release('after-pause', 1);
  engine.update(song.length + 1);
  assert.equal(engine.stats.miss, 0);
  assert.ok(events.some(event => event.kind === 'hold-recovery' && event.action === 'hold-resume-grace'));
  assert.ok(events.some(event => event.kind === 'hold-regrab' && event.outcome === 'recovered'));

  const expired = new RhythmEngine(song, 'normal', { stats: newStats() });
  expired.press(0, 'expired-before-pause', 0.5);
  expired.suspend();
  expired.resume(0.7);
  expired.update(1.21);
  assert.equal(expired.notes[0].holding, false);
  assert.equal(expired.notes[0].tail, 'miss');
  assert.equal(expired.stats.miss, 1);
});

test('legacy replay records still replay with the v5 engine', () => {
  const song = fixture([tap(0.5, 0, 'tap'), hold(1, 1.5, 1, 'hold')], 3);
  const source = new RhythmEngine(song, 'normal', { stats: newStats() });
  source.press(0, 'tap-pointer', 0.5);
  source.press(1, 'hold-pointer', 1);
  source.release('hold-pointer', 1.5);
  const records = source.events.map(event => ({ ...event }));
  assert.deepEqual(Object.keys(records[0]).sort(), ['dt', 'id', 'j', 't', 'tail']);

  const replay = new RhythmEngine(song, 'normal', { stats: newStats() });
  for (const record of records) replay.replay(record);
  replay.update(song.length + 1);
  assert.equal(replay.finished, true);
  assert.equal(replay.stats.count, 3);
  assert.equal(replay.stats.miss, 0);
  assert.equal(score(replay.stats).score, 1000000);
});

test('定场 opens, pays out once and can be charged again in the same act', () => {
  const song = fixture([
    tap(0.5, 0, 'a'), tap(0.8, 1, 'a'),
    tap(1.5, 2, 'b'), tap(1.8, 3, 'b'),
  ], 4);
  const events = [];
  const engine = new RhythmEngine(song, 'normal', {
    owned: ['stage'], stats: newStats(), onEvent: event => events.push(event),
  });
  // Regression guard: an instance field named `focus` used to shadow focus().
  assert.equal(typeof engine.focus, 'function', 'focus() must not be shadowed by instance state');

  engine.charge = 100;
  assert.equal(engine.focus(0.4), true);
  assert.equal(engine.charge, 0);
  assert.equal(engine.focusActive, true);
  const opened = events.find(event => event.action === 'focus-open');
  assert.equal(opened.source, 'input');
  assert.equal(opened.windowMs, 5000);

  engine.press(0, 'a0', 0.5);
  engine.press(1, 'a1', 0.8);
  assert.equal(engine.stats.build, 300, 'a phrase settled inside the window pays 300');
  assert.ok(events.some(event => event.action === 'focus-cashed'));
  assert.equal(engine.focusActive, false, 'cashing closes the window');

  engine.charge = 100;
  assert.equal(engine.focus(1.4, 'auto'), true, 'the card can be used again');
  assert.equal(events.filter(event => event.action === 'focus-open').at(-1).source, 'auto');

  engine.press(2, 'b0', 1.5);
  engine.press(3, 'b1', 1.8);
  assert.equal(engine.stats.build, 600);
});

test('an unspent 定场 window expires and unlocks instead of staying stuck', () => {
  const song = fixture([tap(1, 0, 'late')], 3);
  const engine = new RhythmEngine(song, 'normal', { owned: ['stage'], stats: newStats() });
  engine.charge = 100;
  assert.equal(engine.focus(0), true);
  engine.update(6);
  assert.equal(engine.focusActive, false, 'expired window must clear');
  assert.equal(engine.stats.build, 0, 'no phrase settled, so nothing is paid');
  engine.charge = 100;
  assert.equal(engine.focus(6.1), true, 'the card is usable after expiry');
});
