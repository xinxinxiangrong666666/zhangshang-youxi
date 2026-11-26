const clamp01 = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const wallSeconds = () => {
  const clock = globalThis.performance;
  return typeof clock?.now === 'function' ? clock.now() / 1000 : Date.now() / 1000;
};

export class AudioPlayer {
  constructor(assets) {
    this.assets = assets || {};
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.effectGain = null;
    this.source = null;
    this.sourceKey = null;
    this.cache = new Map();
    this.decoding = new Map();
    this.uiCache = new Map();
    this.uiPending = null;
    this.sfxCache = new Map();
    this.sfxPending = null;
    this.sfxPlays = 0;
    this.uiPlays = 0;
    this.clockOrigin = 0;
    this.playbackGeneration = 0;
    this.silent = false;
    this.lastSound = -1;
    this.previewTimer = null;
    this.startTimer = null;
    this.musicVolume = 0.8;
    this.effectVolume = 0.55;

    this.resumePromise = null;
    this.prepareGeneration = 0;
    this.effectNodes = new Set();
    this.clockGeneration = -1;
    this.lastClockTime = -Infinity;
  }

  unlock() {
    if (!this.context) {
      const host = typeof window === 'undefined' ? globalThis : window;
      const Context = host?.AudioContext || host?.webkitAudioContext;
      if (typeof Context !== 'function' || !this.createGraph(Context)) {
        this.silent = true;
        return Promise.resolve(false);
      }
    }

    const context = this.context;
    if (!context || context.state === 'closed') {
      this.silent = true;
      return Promise.resolve(false);
    }
    this.applyVolumes();
    if (context.state === 'running') {
      this.silent = false;
      return Promise.resolve(true);
    }

    if (!this.resumePromise) {
      let resumed;
      try {
        resumed = typeof context.resume === 'function' ? context.resume() : false;
      } catch {
        resumed = false;
      }
      const attempt = Promise.resolve(resumed)
        .then(() => context.state === 'running')
        .catch(() => false);
      let tracked;
      tracked = attempt.finally(() => {
        if (this.resumePromise === tracked) this.resumePromise = null;
      });
      this.resumePromise = tracked;
    }

    const resume = this.resumePromise;
    let timeoutId = null;
    const timeout = new Promise(resolve => {
      timeoutId = setTimeout(() => resolve(false), 800);
    });
    return Promise.race([resume, timeout]).then(running => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (running) this.silent = false;
      return running;
    });
  }

  createGraph(Context) {
    let context;
    try {
      try {
        context = new Context({ latencyHint: 'interactive' });
      } catch {
        context = new Context();
      }
      const master = context.createDynamicsCompressor();
      const musicGain = context.createGain();
      const effectGain = context.createGain();
      master.threshold.value = -12;
      master.knee.value = 12;
      master.ratio.value = 6;
      if (master.attack) master.attack.value = 0.003;
      if (master.release) master.release.value = 0.25;
      musicGain.connect(master);
      effectGain.connect(master);
      master.connect(context.destination);
      this.context = context;
      this.master = master;
      this.musicGain = musicGain;
      this.effectGain = effectGain;
      this.applyVolumes();
      return true;
    } catch {
      try { context?.close?.(); } catch { /* The partially created context is unusable. */ }
      this.context = null;
      this.master = null;
      this.musicGain = null;
      this.effectGain = null;
      return false;
    }
  }

  applyVolumes() {
    if (this.musicGain?.gain) this.musicGain.gain.value = this.musicVolume;
    if (this.effectGain?.gain) this.effectGain.gain.value = this.effectVolume;
  }

  setVolume(music, effects) {
    if (Number.isFinite(music)) this.musicVolume = clamp01(music);
    if (Number.isFinite(effects)) this.effectVolume = clamp01(effects);
    this.applyVolumes();
  }

  touchCache(key) {
    if (!this.cache.has(key)) return null;
    const buffer = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, buffer);
    return buffer;
  }

  cacheBuffer(key, buffer) {
    this.cache.delete(key);
    this.cache.set(key, buffer);
    while (this.cache.size > 2) {
      const candidate = this.cache.keys().next().value;
      if (candidate === this.sourceKey) {
        const evictable = [...this.cache.keys()].find(item => item !== this.sourceKey);
        if (evictable === undefined) break;
        this.cache.delete(evictable);
      } else {
        this.cache.delete(candidate);
      }
    }
  }

  decode(key) {
    const cached = this.touchCache(key);
    if (cached) return Promise.resolve(cached);
    if (this.decoding.has(key)) return this.decoding.get(key);
    if (!this.context || this.context.state === 'closed') return Promise.resolve(null);
    const source = this.assets[key];
    if (!source) return Promise.reject(new Error(`没有找到音乐文件 ${key}`));

    const context = this.context;
    let task;
    task = (async () => {
      try {
        const response = await fetch(source);
        if (!response?.ok) throw new Error(`音乐文件读取失败 ${key}`);
        const bytes = await response.arrayBuffer();
        const decoded = await context.decodeAudioData(bytes);
        if (this.context === context && context.state !== 'closed') this.cacheBuffer(key, decoded);
        return decoded;
      } finally {
        if (this.decoding.get(key) === task) this.decoding.delete(key);
      }
    })();
    this.decoding.set(key, task);
    return task;
  }

  /**
   * Decode the optional UI one-shots once. They are deliberately independent
   * of the two-entry music cache, so navigating menus never evicts a song.
   */
  loadUi() {
    if (this.uiPending) return this.uiPending;
    if (!this.context || this.context.state === 'closed') return Promise.resolve();
    const keys = Object.keys(this.assets).filter(key => key.startsWith('ui-'));
    this.uiPending = Promise.all(keys.map(async key => {
      if (this.uiCache.has(key)) return;
      try {
        const response = await fetch(this.assets[key]);
        if (!response?.ok) return;
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        if (this.context?.state !== 'closed') this.uiCache.set(key, buffer);
      } catch { /* UI samples are optional; silence is a valid fallback. */ }
    })).catch(() => {});
    return this.uiPending;
  }

  /** Decode the optional judgement one-shots once. */
  loadSfx() {
    if (this.sfxPending) return this.sfxPending;
    if (!this.context || this.context.state === 'closed') return Promise.resolve();
    const keys = Object.keys(this.assets).filter(key => key.startsWith('sfx-'));
    this.sfxPending = Promise.all(keys.map(async key => {
      if (this.sfxCache.has(key)) return;
      try {
        const response = await fetch(this.assets[key]);
        if (!response?.ok) return;
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        if (this.context?.state !== 'closed') this.sfxCache.set(key, buffer);
      } catch { /* Samples are optional; the synth layer remains. */ }
    })).catch(() => {});
    return this.sfxPending;
  }

  /** Play a decoded hit sample through the effect bus. */
  playSample(buffer, gain, rate = 1) {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.effectGain || this.effectVolume <= 0) return false;
    const source = context.createBufferSource();
    const node = context.createGain();
    const item = { source, gain: node };
    const cleanup = () => {
      if (!this.effectNodes.delete(item)) return;
      try { source.disconnect(); } catch { /* The source may already be disconnected. */ }
      try { node.disconnect(); } catch { /* The gain may already be disconnected. */ }
    };
    try {
      source.buffer = buffer;
      if (source.playbackRate) source.playbackRate.value = Math.max(0.94, Math.min(1.06, rate));
      node.gain.value = Math.max(0.001, Math.min(0.9, gain));
      source.connect(node);
      node.connect(this.effectGain);
      source.onended = cleanup;
      this.effectNodes.add(item);
      source.start();
      this.sfxPlays += 1;
      return true;
    } catch {
      cleanup();
      return false;
    }
  }

  /** Play a short UI/event sample. Missing or undecoded samples stay silent. */
  ui(kind) {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.effectGain || this.effectVolume <= 0) return false;
    const buffer = this.uiCache.get(`ui-${kind}`);
    if (!buffer) {
      this.loadUi();
      return false;
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    const item = { source, gain };
    const cleanup = () => {
      if (!this.effectNodes.delete(item)) return;
      try { source.disconnect(); } catch { /* The source may already be disconnected. */ }
      try { gain.disconnect(); } catch { /* The gain may already be disconnected. */ }
    };
    try {
      source.buffer = buffer;
      gain.gain.value = 0.55;
      source.connect(gain);
      gain.connect(this.effectGain);
      source.onended = cleanup;
      this.effectNodes.add(item);
      source.start();
      this.uiPlays += 1;
      return true;
    } catch {
      cleanup();
      return false;
    }
  }

  prepare(song) {
    const key = song.audioKey || song.id;
    const source = this.assets[key];
    if (!source) return Promise.reject(new Error(`没有找到音乐文件 ${song.title}`));
    const request = ++this.prepareGeneration;
    return this.unlock().then(running => {
      const beginDecode = () => {
        if (request !== this.prepareGeneration || this.context?.state !== 'running') return;
        this.decode(key).catch(() => {
          if (request === this.prepareGeneration) this.silent = true;
        });
      };
      if (running || this.context?.state === 'running') {
        this.silent = false;
        this.loadUi();
        this.loadSfx();
        beginDecode();
      } else if (this.resumePromise) {
        const pending = this.resumePromise;
        pending.then(lateRunning => {
          if (lateRunning) {
            this.silent = false;
            this.loadUi();
            this.loadSfx();
            beginDecode();
          }
        }).catch(() => { /* Audio stays disabled after a failed resume. */ });
      } else {
        this.silent = true;
      }
      return null;
    });
  }

  play(buffer, offset = 0, delay = 1.4, key = null) {
    this.stop();
    const generation = ++this.playbackGeneration;
    const requestedOffset = Number.isFinite(offset) ? offset : 0;
    const requestedDelay = Number.isFinite(delay) ? Math.max(0, delay) : 0;
    this.clockOrigin = wallSeconds() + requestedDelay - requestedOffset;
    this.clockGeneration = generation;
    this.lastClockTime = -Infinity;

    let startClaimed = false;
    let decodeRequested = false;
    const start = decoded => {
      const context = this.context;
      if (startClaimed || generation !== this.playbackGeneration || !context || context.state !== 'running' || !decoded) return;
      const wall = wallSeconds();
      const targetWall = this.clockOrigin + requestedOffset;
      const delta = wall - targetWall;
      const late = Math.max(0, delta);
      // Before the target, keep the requested read position. After it, only
      // compensate for elapsed lateness so the game clock and audio stay aligned.
      const seek = Math.max(0, requestedOffset + late);
      const wait = Math.max(0, -delta);
      if (!Number.isFinite(seek) || (Number.isFinite(decoded.duration) && seek >= decoded.duration)) return;

      let sourceNode;
      try {
        sourceNode = context.createBufferSource();
        sourceNode.buffer = decoded;
        sourceNode.connect(this.musicGain);
        this.source = sourceNode;
        this.sourceKey = key;
        startClaimed = true;
        sourceNode.onended = () => {
          if (this.source === sourceNode) {
            this.source = null;
            this.sourceKey = null;
          }
          try { sourceNode.disconnect(); } catch { /* The node may already be disconnected. */ }
        };
        const currentTime = Number.isFinite(context.currentTime) ? context.currentTime : 0;
        sourceNode.start(currentTime + wait, seek);
      } catch {
        this.releaseSource(sourceNode, true);
        this.silent = true;
      }
    };
    const resolveStart = () => {
      if (startClaimed || generation !== this.playbackGeneration) return;
      if (buffer) {
        start(buffer);
        return;
      }
      if (!key || decodeRequested || this.context?.state !== 'running') return;
      decodeRequested = true;
      this.decode(key).then(start).catch(() => {
        if (generation === this.playbackGeneration) this.silent = true;
      });
    };
    const ready = this.context?.state === 'running' ? Promise.resolve(true) : this.unlock();
    ready.then(running => {
      if (running) resolveStart();
      if (!running && this.resumePromise) {
        const pending = this.resumePromise;
        pending.then(lateRunning => { if (lateRunning) resolveStart(); }).catch(() => { /* Silent fallback remains playable. */ });
      }
    }).catch(() => { /* Silent fallback remains playable. */ });
  }

  /** Best-effort output latency, so the visual clock follows what the player hears. */
  latency() {
    const context = this.context;
    if (!context) return 0;
    let latency = Math.max(Number(context.outputLatency) || 0, Number(context.baseLatency) || 0);
    if (typeof context.getOutputTimestamp === 'function') {
      try {
        const stamp = context.getOutputTimestamp();
        if (stamp?.performanceTime > 0 && stamp?.contextTime > 0 && Number.isFinite(context.currentTime)) {
          const measured = (performance.now() - stamp.performanceTime) / 1000 + (context.currentTime - stamp.contextTime);
          if (measured > 0 && measured < 0.35) latency = Math.max(latency, measured);
        }
      } catch { /* Timestamp APIs are optional. */ }
    }
    return Math.max(0, Math.min(0.35, latency));
  }

  time() {
    const value = wallSeconds() - this.clockOrigin;
    if (this.clockGeneration !== this.playbackGeneration) {
      this.clockGeneration = this.playbackGeneration;
      this.lastClockTime = value;
      return value;
    }
    if (value < this.lastClockTime) return this.lastClockTime;
    this.lastClockTime = value;
    return value;
  }

  releaseSource(sourceNode, stop = false) {
    if (!sourceNode) return;
    if (this.source === sourceNode) {
      this.source = null;
      this.sourceKey = null;
    }
    sourceNode.onended = null;
    if (stop) {
      try { sourceNode.stop(); } catch { /* The source may already have ended. */ }
    }
    try { sourceNode.disconnect(); } catch { /* The node may already be disconnected. */ }
  }

  releaseEffects() {
    for (const item of [...this.effectNodes]) {
      const node = item.oscillator || item.source;
      if (node) {
        node.onended = null;
        try { node.stop(); } catch { /* The node may already have ended. */ }
        try { node.disconnect(); } catch { /* The node may already be disconnected. */ }
      }
      try { item.gain.disconnect(); } catch { /* The node may already be disconnected. */ }
      this.effectNodes.delete(item);
    }
  }

  stop() {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    if (this.startTimer !== null) clearTimeout(this.startTimer);
    this.previewTimer = null;
    this.startTimer = null;
    this.playbackGeneration++;
    this.prepareGeneration++;
    this.releaseSource(this.source, true);
    this.releaseEffects();
    this.lastSound = -1;
  }

  tone(context, now, frequency, duration, volume, type, target, startOffset = 0) {
    if (volume <= 0) return;
    const when = now + Math.max(0, startOffset);
    const length = Math.max(0.018, Math.min(0.8, duration));
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const item = { oscillator, gain };
    const cleanup = () => {
      if (!this.effectNodes.delete(item)) return;
      try { oscillator.disconnect(); } catch { /* The node may already be disconnected. */ }
      try { gain.disconnect(); } catch { /* The node may already be disconnected. */ }
    };
    try {
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(20, frequency), when);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, target), when + length);
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, Math.min(0.14, volume)), when + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
      oscillator.connect(gain);
      gain.connect(this.effectGain);
      oscillator.onended = cleanup;
      this.effectNodes.add(item);
      oscillator.start(when);
      oscillator.stop(when + length + 0.025);
    } catch {
      cleanup();
      try { oscillator.stop(); } catch { /* The oscillator may not have started. */ }
    }
  }

  effect(kind, grade, combo = 0) {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.effectGain || this.effectVolume <= 0) return;
    const now = Number.isFinite(context.currentTime) ? context.currentTime : 0;
    if (kind !== 'phrase' && now - this.lastSound < 0.018) return;
    this.lastSound = now;

    const gradeName = ['perfect', 'great', 'good', 'miss'].includes(grade) ? grade : 'great';
    const profiles = {
      perfect: { pitch: 1.08, gain: 1.00, duration: 1.06 },
      great: { pitch: 1.03, gain: 0.82, duration: 1.00 },
      good: { pitch: 0.96, gain: 0.67, duration: 0.92 },
      miss: { pitch: 0.78, gain: 0.52, duration: 0.88 },
    };
    const profile = profiles[gradeName];
    const comboCount = Number.isFinite(Number(combo)) ? Math.max(0, Number(combo)) : 0;
    const cycle = ((Math.trunc(comboCount) % 7) + 7) % 7 - 3;
    const variation = Math.pow(2, cycle / 360);
    const pitch = profile.pitch * variation;
    const comboGain = Math.min(1.1, 1 + comboCount * 0.002);
    // Designed judgement one-shots replace the synth layer when available;
    // the oscillator path remains the fallback for older browsers or failed decodes.
    const sampleMap = { tap: 'sfx-tap', heavy: 'sfx-heavy', hold: 'sfx-hold', release: 'sfx-release', phrase: 'sfx-phrase', cheng: 'sfx-phrase', miss: 'sfx-miss' };
    const sampleKind = gradeName === 'miss' ? 'miss' : kind;
    const sample = this.sfxCache.get(sampleMap[sampleKind] || '');
    if (sample) {
      const baseGain = { tap: 0.30, heavy: 0.38, hold: 0.28, release: 0.30, phrase: 0.35, cheng: 0.35, miss: 0.28 }[sampleKind] || 0.3;
      const gradeGain = { perfect: 1, great: 0.9, good: 0.78, miss: 0.62 }[gradeName] || 1;
      this.playSample(sample, baseGain * gradeGain * comboGain, pitch);
      return;
    }
    const tone = (frequency, duration, volume, type, target, startOffset = 0) => {
      this.tone(context, now, frequency * pitch, duration * profile.duration, volume * profile.gain * comboGain, type, target * pitch, startOffset);
    };

    if (gradeName === 'miss') {
      tone(130, 0.075, 0.035, 'sine', 80);
      return;
    }
    if (kind === 'phrase') {
      const frequencies = [220, 330, 495, 660];
      const volumes = [0.070, 0.052, 0.041, 0.031];
      frequencies.forEach((frequency, index) => tone(frequency, 0.46, volumes[index], 'triangle', frequency * 1.015, index * 0.045));
    } else if (kind === 'release') {
      tone(780, 0.22, 0.055, 'triangle', 1250);
    } else if (kind === 'heavy' || kind === 'cheng') {
      const low = kind === 'cheng' ? 165 : 145;
      const high = kind === 'cheng' ? 1850 : 1550;
      tone(low, 0.15, kind === 'cheng' ? 0.095 : 0.085, 'sine', low * 0.42);
      tone(high, 0.045, 0.045, 'triangle', high * 0.59, 0.004);
      if (gradeName === 'perfect' && kind === 'cheng') tone(2350, 0.032, 0.018, 'sine', 1800, 0.018);
    } else {
      const high = gradeName === 'perfect' ? 1700 : gradeName === 'great' ? 1500 : 1280;
      tone(high, 0.045, gradeName === 'perfect' ? 0.060 : gradeName === 'great' ? 0.050 : 0.038, 'triangle', high * 0.68);
      if (gradeName === 'perfect') tone(high * 1.35, 0.022, 0.018, 'sine', high, 0.006);
    }
  }
}

