import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AudioPlayer } from '../src/audio.js';

const savedGlobals = new Map();
let nowMs = 1000;
let fetchHandler;
let contexts;

function saveGlobal(name, value) {
  if (!savedGlobals.has(name)) {
    savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

function restoreGlobals() {
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  savedGlobals.clear();
}

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(value, time) { this.events.push(['set', value, time]); }
  exponentialRampToValueAtTime(value, time) { this.events.push(['ramp', value, time]); }
}

class FakeNode {
  constructor() {
    this.connections = [];
    this.disconnected = false;
  }
  connect(node) { this.connections.push(node); }
  disconnect() { this.disconnected = true; }
}

class FakeBufferSource extends FakeNode {
  constructor(context) {
    super();
    this.context = context;
    this.startArgs = null;
    this.stopped = false;
    this.buffer = null;
    this.onended = null;
  }
  start(when, offset) { this.startArgs = { when, offset }; }
  stop() { this.stopped = true; }
}

class FakeOscillator extends FakeNode {
  constructor(context) {
    super();
    this.context = context;
    this.frequency = new FakeParam();
    this.startTime = null;
    this.stopTime = null;
    this.onended = null;
  }
  start(time) { this.startTime = time; }
  stop(time) { this.stopTime = time; }
}

class FakeAudioContext {
  constructor() {
    this.state = 'suspended';
    this.destination = new FakeNode();
    this.sources = [];
    this.oscillators = [];
    this.decodeAudioData = async () => ({ duration: 90 });
    contexts.push(this);
  }
  get currentTime() { return 10 + (nowMs - 1000) / 1000; }
  createDynamicsCompressor() {
    const node = new FakeNode();
    node.threshold = new FakeParam();
    node.knee = new FakeParam();
    node.ratio = new FakeParam();
    node.attack = new FakeParam();
    node.release = new FakeParam();
    return node;
  }
  createGain() {
    const node = new FakeNode();
    node.gain = new FakeParam(1);
    return node;
  }
  createBufferSource() {
    const source = new FakeBufferSource(this);
    this.sources.push(source);
    return source;
  }
  createOscillator() {
    const oscillator = new FakeOscillator(this);
    this.oscillators.push(oscillator);
    return oscillator;
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function flush() {
  await new Promise(resolve => setImmediate(resolve));
}

async function makePlayer(assets = {}) {
  const player = new AudioPlayer(assets);
  assert.equal(await player.unlock(), true);
  return player;
}

beforeEach(() => {
  nowMs = 1000;
  contexts = [];
  fetchHandler = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  saveGlobal('window', { AudioContext: FakeAudioContext });
  saveGlobal('performance', { now: () => nowMs });
  saveGlobal('fetch', (...args) => fetchHandler(...args));
});

afterEach(() => restoreGlobals());

test('future-scheduled previews retain the requested positive read offset', async () => {
  const player = await makePlayer();
  const buffer = { duration: 60 };
  player.play(buffer, 15, 0.35, 'preview');
  await flush();

  const [source] = player.context.sources;
  assert.deepEqual(source.startArgs, { when: 10.35, offset: 15 });
  assert.equal(source.buffer, buffer);
});

test('negative read offsets schedule at zero without an early start', async () => {
  const player = await makePlayer();
  player.play({ duration: 60 }, -0.12, 0.08, 'track');
  await flush();

  const [source] = player.context.sources;
  assert.deepEqual(source.startArgs, { when: 10.08, offset: 0 });
  assert.ok(Math.abs(player.time() + 0.2) < 1e-9);
  nowMs += 80;
  assert.ok(Math.abs(player.time() + 0.12) < 1e-9);
});

test('a decode that finishes before the target keeps its offset and waits', async () => {
  const response = deferred();
  fetchHandler = () => response.promise;
  const player = await makePlayer({ track: '/track.mp3' });
  player.play(null, 12, 0.5, 'track');
  await flush();

  nowMs += 200;
  response.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await flush();

  const [source] = player.context.sources;
  assert.ok(Math.abs(source.startArgs.when - 10.5) < 1e-9);
  assert.equal(source.startArgs.offset, 12);
  assert.equal(player.cache.has('track'), true);
});

test('a decode that finishes late advances the read head by lateness only', async () => {
  const response = deferred();
  fetchHandler = () => response.promise;
  const player = await makePlayer({ track: '/track.mp3' });
  player.play(null, 12, 0.05, 'track');
  await flush();

  nowMs += 300;
  response.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await flush();

  const [source] = player.context.sources;
  assert.deepEqual(source.startArgs, { when: 10.3, offset: 12.25 });
});

test('pause and resume with either calibration sign preserve chart time', async t => {
  const cases = [
    { pauseAt: 8, calibration: 0.12, expectedAudioOffset: 8.12 },
    { pauseAt: 0.05, calibration: -0.12, expectedAudioOffset: -0.07 },
  ];
  for (const { pauseAt, calibration, expectedAudioOffset } of cases) {
    await t.test(`calibration ${calibration > 0 ? 'positive' : 'negative'}`, async () => {
      const player = await makePlayer();
      const resumedOffset = pauseAt + calibration;
      player.play({ duration: 60 }, resumedOffset, 0.08, 'track');
      await flush();

      const [source] = player.context.sources;
      assert.deepEqual(source.startArgs, {
        when: 10.08,
        offset: Math.max(0, expectedAudioOffset),
      });
      nowMs += 80;
      assert.ok(Math.abs(player.time() - calibration - pauseAt) < 1e-9);
    });
  }
});

test('a late decode with a negative offset compensates only elapsed lateness', async () => {
  const response = deferred();
  fetchHandler = () => response.promise;
  const player = await makePlayer({ track: '/track.mp3' });
  player.play(null, -0.12, 0.05, 'track');
  await flush();

  nowMs += 300;
  response.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await flush();

  const [source] = player.context.sources;
  assert.ok(Math.abs(source.startArgs.when - 10.3) < 1e-9);
  assert.ok(Math.abs(source.startArgs.offset - 0.13) < 1e-9);
});

test('pause-resume remains aligned when decoding finishes after the countdown target', async () => {
  const response = deferred();
  fetchHandler = () => response.promise;
  const player = await makePlayer({ track: '/track.mp3' });
  const pausedAt = 4;
  const calibration = 0.12;
  player.play(null, pausedAt + calibration, 0.08, 'track');
  await flush();

  nowMs += 300;
  response.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await flush();

  const [source] = player.context.sources;
  assert.ok(Math.abs(source.startArgs.when - 10.3) < 1e-9);
  assert.ok(Math.abs(source.startArgs.offset - 4.34) < 1e-9);
  assert.ok(Math.abs(player.time() - calibration - (pausedAt + 0.22)) < 1e-9);
});

test('stop invalidates a pending decode so an old song cannot start', async () => {
  const response = deferred();
  fetchHandler = () => response.promise;
  const player = await makePlayer({ oldTrack: '/old.mp3' });
  player.play(null, 0, 0, 'oldTrack');
  await flush();
  player.stop();
  response.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await flush();

  assert.equal(player.context.sources.length, 0);
  assert.equal(player.source, null);
});

test('the game clock never moves backward within a playback generation', async () => {
  const player = await makePlayer();
  player.play({ duration: 60 }, 0, 0.1, 'track');
  await flush();
  nowMs += 250;
  const later = player.time();
  nowMs -= 100;
  assert.equal(player.time(), later);
});

test('grade, combo and phrase feedback vary while zero volume stays silent', async () => {
  const player = await makePlayer();
  player.effect('tap', 'perfect', 1);
  const firstFrequency = player.context.oscillators[0].frequency.events[0][1];
  const firstPeak = Math.max(...player.effectNodes.values().map(item => item.gain.gain.events[1][1]));
  player.context.currentTime;
  player.lastSound = -1;
  player.effect('tap', 'good', 12);
  const laterFrequency = player.context.oscillators.at(-1).frequency.events[0][1];
  assert.notEqual(laterFrequency, firstFrequency);
  assert.ok(firstPeak <= 0.14);

  player.lastSound = -1;
  player.effect('phrase', 'perfect', 50);
  assert.equal(player.effectNodes.size, 7);
  player.stop();
  assert.equal(player.effectNodes.size, 0);

  player.setVolume(0, 0);
  player.effect('tap', 'perfect', 100);
  assert.equal(player.effectNodes.size, 0);
  assert.equal(player.musicGain.gain.value, 0);
  assert.equal(player.effectGain.gain.value, 0);
});

test('missing AudioContext remains a playable silent fallback', async () => {
  saveGlobal('window', {});
  const player = new AudioPlayer({ track: '/track.mp3' });
  assert.equal(await player.prepare({ id: 'track', title: '测试曲目' }), null);
  assert.equal(player.silent, true);
  player.play({ duration: 60 }, 0, 0, 'track');
  assert.equal(player.context, null);
});
