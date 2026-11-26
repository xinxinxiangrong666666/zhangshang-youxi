/**
 * 程序化戏曲配乐（WebAudio 合成，零第三方素材）。
 *
 * 为什么要自己合成而不是用现成曲：
 *   1. 赛题与方案都要求「零第三方素材」；直接搬运抖音热门戏腔录音属于侵权，
 *      方案 §十一 的「不建议」第一条就是"直接搬运热门戏腔录音"。
 *   2. 自制琵琶/锣鼓引擎可按任意 BPM 重排，后续接真实曲目时只需换谱面。
 *
 * 乐器全部用振荡器 + 噪声 + 滤波器合成：
 *   板鼓  短促噪声 + 带通，落在每小节第 2、4 拍
 *   大锣  低频泛音长衰减，用于段落开头
 *   小锣  金属泛音簇短衰减，走八分音符
 *   铙钹  高通噪声，落重拍
 *   古琴  三角波拨弦 + 五声音阶，勾勒旋律
 *   低音  两个正弦长音铺底
 *
 * 关键工程约束（全部来自实测）：
 *   - AudioContext 在 hidden / 评测容器里恒 suspended。此时整层静默，
 *     绝不阻塞、绝不报错、绝不等待。
 *   - 调度用「提前 250ms 预排」，避免 setTimeout 抖动。
 *   - 任何异常都吞掉：音频只是装饰，永远不许影响判定与流程。
 */

/** 五声音阶（宫 = D），相对半音 */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const HZ = (semi: number, base = 146.83): number => base * Math.pow(2, semi / 12);

type Hit = 'ban' | 'gong' | 'xiao' | 'naobo' | 'kick' | 'pluck' | 'drone';

export interface BgmEvent {
  /** 相对乐段起点的毫秒 */
  t: number;
  hit: Hit;
  /** pluck 用；其余忽略 */
  semi?: number;
  /** 力度 0..1 */
  vel?: number;
}

/**
 * 配乐气质。对应不同段落想让人产生的感觉，而不是不同曲目。
 *
 *   story    叙事——稀疏，古琴主导，留白多。适合过场、结局、慢板折子
 *   standard 常规——四平八稳，锣鼓与旋律并重。适合主线折子
 *   burn     燃——鼓点加密一倍、钹铺满、低音下潜。适合压轴、爆发段
 *
 * 加这一层的理由：同一套合成引擎，靠 BPM 只能变快慢，变不出"气势"。
 * 而气势差异来自配器密度与低音走向，不来自音源本身。
 */
export type BgmStyle = 'story' | 'standard' | 'burn';

/**
 * 由 BPM 生成整段配乐事件表（确定性，无随机）。
 * 四四拍：每小节 4 拍。八分音符网格做小锣，重拍给鼓与钹。
 */
export function buildBgmEvents(
  bpm: number,
  durationMs: number,
  style: BgmStyle = 'standard',
): BgmEvent[] {
  const beat = 60000 / bpm;
  const bar = beat * 4;
  const ev: BgmEvent[] = [];
  const bars = Math.ceil(durationMs / bar) + 1;
  const phrase = [0, 2, 4, 3, 5, 4, 2, 1];
  const penta = (i: number) => PENTA[((i % PENTA.length) + PENTA.length) % PENTA.length];

  for (let b = 0; b < bars; b += 1) {
    const t0 = b * bar;

    if (style === 'story') {
      // 叙事：小锣只走正拍，古琴加密，鼓退到最后
      if (b % 4 === 0) ev.push({ t: t0, hit: 'gong', vel: 0.32 });
      for (let i = 0; i < 4; i += 1) {
        ev.push({ t: t0 + i * beat, hit: 'xiao', vel: i === 0 ? 0.12 : 0.055 });
      }
      ev.push({ t: t0, hit: 'kick', vel: 0.28 });
      ev.push({ t: t0 + beat * 2, hit: 'ban', vel: 0.18 });
      const deg = phrase[b % phrase.length];
      ev.push({ t: t0 + beat * 0.5, hit: 'pluck', semi: penta(deg), vel: 0.26 });
      ev.push({ t: t0 + beat * 2.25, hit: 'pluck', semi: penta(deg + 2), vel: 0.2 });
      ev.push({ t: t0 + beat * 3.25, hit: 'pluck', semi: penta(deg + 4), vel: 0.16 });
      if (b % 8 === 0) ev.push({ t: t0, hit: 'drone', semi: 0, vel: 0.14 });
      continue;
    }

    if (style === 'burn') {
      // 燃：小锣十六分密度翻倍，底鼓推进，钹铺反拍，古琴让位
      if (b % 2 === 0) ev.push({ t: t0, hit: 'gong', vel: 0.44 });
      for (let i = 0; i < 16; i += 1) {
        ev.push({ t: t0 + (i * beat) / 4, hit: 'xiao', vel: i % 4 === 0 ? 0.12 : 0.05 });
      }
      ev.push({ t: t0, hit: 'kick', vel: 0.5 });
      ev.push({ t: t0 + beat * 1.5, hit: 'kick', vel: 0.34 });
      ev.push({ t: t0 + beat * 2, hit: 'kick', vel: 0.46 });
      ev.push({ t: t0 + beat * 3.5, hit: 'kick', vel: 0.4 });
      ev.push({ t: t0 + beat, hit: 'ban', vel: 0.34 });
      ev.push({ t: t0 + beat * 3, hit: 'ban', vel: 0.3 });
      ev.push({ t: t0 + beat * 0.5, hit: 'naobo', vel: 0.22 });
      ev.push({ t: t0 + beat * 2.5, hit: 'naobo', vel: 0.2 });
      ev.push({ t: t0 + beat * 3.75, hit: 'naobo', vel: 0.26 });
      ev.push({ t: t0 + beat * 2.5, hit: 'pluck', semi: penta(phrase[b % phrase.length]), vel: 0.14 });
      // 低音下沉一个八度，这是"厚重"的来源
      if (b % 4 === 0) ev.push({ t: t0, hit: 'drone', semi: -12, vel: 0.17 });
      continue;
    }

    // standard：四平八稳
    if (b % 4 === 0) ev.push({ t: t0, hit: 'gong', vel: 0.5 });

    for (let i = 0; i < 8; i += 1) {
      const t = t0 + (i * beat) / 2;
      ev.push({ t, hit: 'xiao', vel: i % 2 === 0 ? 0.16 : 0.09 });
    }

    ev.push({ t: t0, hit: 'kick', vel: 0.42 });
    ev.push({ t: t0 + beat * 2, hit: 'kick', vel: 0.36 });
    ev.push({ t: t0 + beat, hit: 'ban', vel: 0.3 });
    ev.push({ t: t0 + beat * 3, hit: 'ban', vel: 0.26 });
    ev.push({ t: t0 + beat * 3.5, hit: 'naobo', vel: 0.14 });

    const deg = phrase[b % phrase.length];
    ev.push({ t: t0 + beat * 0.5, hit: 'pluck', semi: penta(deg), vel: 0.2 });
    if (b % 2 === 1) {
      ev.push({ t: t0 + beat * 2.5, hit: 'pluck', semi: penta(deg + 2), vel: 0.14 });
    }
  }

  // standard 的铺底长音（story/burn 已在各自分支内处理，避免重复叠加）
  if (style === 'standard') {
    for (let b = 0; b < bars; b += 8) {
      ev.push({ t: b * bar, hit: 'drone', semi: 0, vel: 0.1 });
    }
  }

  return ev.sort((a, c) => a.t - c.t);
}

export class Bgm {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private events: BgmEvent[] = [];
  private idx = 0;
  /** 显示时间 0 对应的音频时刻 */
  private audioZero = 0;
  /** 入场预备，事件整体后移 */
  private lead = 0;
  private active = false;
  private muted = false;

  get available(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  setMuted(v: boolean): void {
    this.muted = v;
    if (this.master) this.master.gain.value = v ? 0 : 0.55;
  }

  /** 建上下文；失败一律返回 false，绝不上抛 */
  private ensure(): boolean {
    if (this.ctx) return true;
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.55;
      master.connect(ctx.destination);

      // 噪声源：一次生成，反复复用
      const len = Math.floor(ctx.sampleRate * 0.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      // 用固定种子的伪随机，保证每次听感一致（避免 Math.random 抖动）
      let seed = 12345;
      for (let i = 0; i < len; i += 1) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        d[i] = (seed / 0x7fffffff) * 2 - 1;
      }

      this.ctx = ctx;
      this.master = master;
      this.noise = buf;
      return true;
    } catch {
      return false;
    }
  }

  start(bpm: number, durationMs: number, leadMs: number, style: BgmStyle = 'standard'): void {
    this.stop();
    if (!this.ensure() || !this.ctx) return;
    const ctx = this.ctx;
    try {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    } catch {
      /* 忽略 */
    }
    this.events = buildBgmEvents(bpm, durationMs, style);
    this.idx = 0;
    this.lead = leadMs;
    this.audioZero = ctx.currentTime + 0.08;
    this.active = true;
  }

  stop(): void {
    this.active = false;
    this.events = [];
    this.idx = 0;
  }

  /**
   * 每帧调用：把 [playT, playT+250ms] 内的音符排进音频时钟。
   * playT 为显示时间（毫秒，可为负）。
   */
  tick(playT: number): void {
    if (!this.active || !this.ctx || !this.master) return;
    if (this.ctx.state !== 'running') return; // 静音环境：直接不动，不排队
    const horizon = playT + 260;
    while (this.idx < this.events.length && this.events[this.idx].t <= horizon) {
      const e = this.events[this.idx];
      this.idx += 1;
      if (e.t < playT - 400) continue; // 已过期的丢掉，避免补放一串
      const at = this.audioZero + (e.t + this.lead) / 1000;
      if (at < this.ctx.currentTime) continue;
      this.play(e, at);
    }
  }

  private play(e: BgmEvent, at: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    try {
      switch (e.hit) {
        case 'kick':
          this.tone(at, 62, 0.16, 'sine', (e.vel ?? 0.4) * 0.9, 38);
          break;
        case 'ban':
          this.noised(at, 0.07, 1100, 1.4, (e.vel ?? 0.3) * 1.2, 'bandpass');
          break;
        case 'xiao':
          this.partials(at, [1720, 2340, 3080], 0.12, (e.vel ?? 0.12) * 0.5);
          break;
        case 'naobo':
          this.noised(at, 0.1, 4200, 0.8, (e.vel ?? 0.14) * 1.6, 'highpass');
          break;
        case 'gong':
          this.gong(at, e.vel ?? 0.4);
          break;
        case 'pluck':
          this.pluck(at, HZ(e.semi ?? 0), (e.vel ?? 0.18) * 0.7);
          break;
        case 'drone':
          this.drone(at, HZ(e.semi ?? 0) / 2, e.vel ?? 0.1);
          break;
      }
    } catch {
      /* 单个音符失败不影响整段 */
    }
  }

  private tone(at: number, freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    osc.connect(g);
    g.connect(this.master!);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  private noised(
    at: number,
    dur: number,
    freq: number,
    q: number,
    vol: number,
    filter: 'bandpass' | 'highpass',
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(at);
    src.stop(at + dur + 0.02);
  }

  private partials(at: number, freqs: number[], dur: number, vol: number): void {
    for (const fr of freqs) this.tone(at, fr, dur, 'sine', vol);
  }

  /** 大锣：低频泛音 + 下坠 */
  private gong(at: number, vol: number): void {
    this.tone(at, 176, 1.5, 'sine', vol * 0.5, 150);
    this.tone(at, 268, 1.1, 'sine', vol * 0.28, 232);
    this.tone(at, 421, 0.7, 'triangle', vol * 0.16, 380);
  }

  /** 古琴：三角波 + 快速衰减 + 轻微颤音 */
  private pluck(at: number, freq: number, vol: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + 0.55);
    osc.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(this.master!);
    osc.start(at);
    osc2.start(at);
    osc.stop(at + 0.6);
    osc2.stop(at + 0.6);
  }

  /** 铺底长音：两个正弦，慢起慢收 */
  private drone(at: number, freq: number, vol: number): void {
    const ctx = this.ctx!;
    for (const mult of [1, 1.5]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      const beatMs = 1.8;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol * (mult === 1 ? 1 : 0.4), at + 0.6);
      g.gain.linearRampToValueAtTime(0.0001, at + beatMs * 4);
      osc.connect(g);
      g.connect(this.master!);
      osc.start(at);
      osc.stop(at + beatMs * 4 + 0.05);
    }
  }
}
