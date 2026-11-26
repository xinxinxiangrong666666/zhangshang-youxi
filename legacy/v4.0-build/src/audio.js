export class AudioPlayer {
  constructor(assets) {
    this.assets = assets;
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.effectGain = null;
    this.source = null;
    this.sourceKey = null;
    this.cache = new Map();
    this.decoding = new Map();
    this.clockOrigin = 0;
    this.playbackGeneration = 0;
    this.silent = false;
    this.lastSound = -1;
    this.previewTimer = null;
    this.startTimer = null;
    this.musicVolume = 0.8;
    this.effectVolume = 0.55;
  }

  unlock() {
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) { this.silent = true; return Promise.resolve(false); }
      try {
        this.context = new Context({ latencyHint: 'interactive' });
        this.master = this.context.createDynamicsCompressor();
        this.master.threshold.value = -10;
        this.master.knee.value = 15;
        this.master.ratio.value = 4;
        this.musicGain = this.context.createGain();
        this.effectGain = this.context.createGain();
        this.musicGain.connect(this.master);
        this.effectGain.connect(this.master);
        this.master.connect(this.context.destination);
      } catch { this.silent = true; return Promise.resolve(false); }
    }
    const resume = this.context.resume().then(() => this.context.state === 'running').catch(() => false);
    return Promise.race([resume, new Promise(resolve => setTimeout(() => resolve(false), 800))]);
  }

  setVolume(music, effects) {
    this.musicVolume = Math.max(0, Math.min(1, music));
    this.effectVolume = Math.max(0, Math.min(1, effects));
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
    if (this.effectGain) this.effectGain.gain.value = this.effectVolume;
  }

  async decode(key) {
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.decoding.has(key)) return this.decoding.get(key);
    if (!this.context) return null;
    const source = this.assets[key];
    if (!source) throw new Error(`没有找到音乐文件 ${key}`);
    const task = (async () => {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`音乐文件读取失败 ${key}`);
      const bytes = await response.arrayBuffer();
      const decoded = await this.context.decodeAudioData(bytes);
      if (this.cache.size >= 2) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, decoded);
      this.decoding.delete(key);
      return decoded;
    })().catch(error => { this.decoding.delete(key); throw error; });
    this.decoding.set(key, task);
    return task;
  }

  prepare(song) {
    const key = song.audioKey || song.id;
    const source = this.assets[key];
    if (!source) return Promise.reject(new Error(`没有找到音乐文件 ${song.title}`));
    const unlock = this.unlock();
    return unlock.then(running => {
      this.silent = !running;
      if (running && this.context) this.decode(key).catch(() => { this.silent = true; });
      return null;
    });
  }

  play(buffer, offset = 0, delay = 1.4, key = null) {
    this.stop();
    const generation = ++this.playbackGeneration;
    this.clockOrigin = performance.now() / 1000 + delay - offset;
    const start = decoded => {
      if (generation !== this.playbackGeneration || !this.context || this.context.state !== 'running') return;
      try {
        const target = this.clockOrigin + offset;
        const delta = performance.now() / 1000 - target;
        const seek = Math.max(0, offset + delta);
        if (seek >= decoded.duration) return;
        const sourceNode = this.context.createBufferSource();
        this.source = sourceNode;
        this.sourceKey = key;
        sourceNode.buffer = decoded;
        sourceNode.connect(this.musicGain);
        sourceNode.onended = () => { if (this.source === sourceNode) { this.source = null; this.sourceKey = null; } };
        sourceNode.start(this.context.currentTime + Math.max(0, -delta), seek);
      } catch { this.silent = true; this.source = null; this.sourceKey = null; }
    };
    if (buffer) start(buffer);
    else if (key && this.context?.state === 'running') {
      this.decode(key).then(start).catch(() => { if (generation === this.playbackGeneration) this.silent = true; });
    }
  }

  time() {
    return performance.now() / 1000 - this.clockOrigin;
  }

  stop() {
    clearTimeout(this.previewTimer);
    this.previewTimer = null;
    this.playbackGeneration++;
    if (this.source) {
      try { this.source.stop(); } catch { /* The source may already have ended. */ }
      this.source.disconnect();
      this.source = null;
      this.sourceKey = null;
    }
  }

  effect(kind, grade, combo = 0) {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    const now = context.currentTime;
    if (kind !== 'phrase' && now - this.lastSound < 0.018) return;
    this.lastSound = now;
    const tone = (frequency, duration, volume, type = 'sine', target = frequency) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(target, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(gain);
      gain.connect(this.effectGain);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.03);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    };
    if (grade === 'miss') { tone(130, 0.07, 0.025, 'sine', 80); return; }
    if (kind === 'phrase') {
      [220, 330, 495, 742].forEach((frequency, i) => tone(frequency, 0.6, 0.08 / (i + 1)));
    } else if (kind === 'release') {
      tone(780, 0.22, 0.07, 'triangle', 1250);
    } else if (kind === 'heavy' || kind === 'cheng') {
      tone(165, 0.15, 0.16, 'sine', 65);
      tone(1850, 0.045, 0.055, 'triangle', 1100);
    } else {
      tone(combo > 20 ? 1800 : 1450, 0.045, 0.075, 'triangle', 1000);
    }
  }
}
