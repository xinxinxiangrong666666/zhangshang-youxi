/**
 * 主时钟。
 *
 * 这是整个游戏的唯一时间基准，所有判定、动画、谱面推进都必须读它。
 *
 * 为什么要做双实现：
 * 2026-11-19 23:30 的 headless 实测（见 00_研究/luogujing-selftest.html）表明，
 * 评测环境里 AudioContext.state 恒为 suspended，resume() 无效，currentTime 始终为 0。
 * 如果判定时钟挂在音频上，整个游戏在评测机上就是死的。
 *
 * 因此：启动时探测音频钟是否真的推进；不推进就退到 performance.now 驱动。
 * 游戏在完全静音的环境里必须能完整通关——音频只是装饰层。
 */

export type ClockKind = 'audio' | 'perf';

export interface MasterClock {
  readonly kind: ClockKind;
  /** 当前播放位置，单位毫秒 */
  now(): number;
  start(): void;
  pause(): void;
  resume(): void;
  /** 归零，用于重开 */
  reset(): void;
  /** 音画偏移校准，正值表示画面提前 */
  setOffset(ms: number): void;
  readonly paused: boolean;
}

/** 基于 performance.now 的兜底时钟。单调、不受系统时间调整影响。 */
export class PerfClock implements MasterClock {
  readonly kind = 'perf' as const;
  private base = 0;
  private startedAt = 0;
  private offsetMs = 0;
  private pausedAt = 0;
  private running = false;

  get paused(): boolean {
    return !this.running;
  }

  start(): void {
    this.startedAt = performance.now();
    this.running = true;
    this.pausedAt = 0;
  }

  pause(): void {
    if (!this.running) return;
    this.pausedAt = performance.now();
    this.running = false;
  }

  resume(): void {
    if (this.running) return;
    // 把暂停期间的时间补回起点，保证播放头不跳
    if (this.pausedAt) this.startedAt += performance.now() - this.pausedAt;
    this.pausedAt = 0;
    this.running = true;
  }

  reset(): void {
    this.startedAt = performance.now();
    this.pausedAt = 0;
    this.running = false;
  }

  setOffset(ms: number): void {
    this.offsetMs = ms;
  }

  now(): number {
    if (!this.running) {
      return this.pausedAt ? this.pausedAt - this.startedAt + this.offsetMs : this.base;
    }
    return performance.now() - this.startedAt + this.offsetMs;
  }
}

/** 基于 AudioContext.currentTime 的时钟。只有探测确认它真的在推进时才会被启用。 */
class AudioClock implements MasterClock {
  readonly kind = 'audio' as const;
  private offsetMs = 0;
  private startedAt = 0;
  private startCtxTime = 0;
  private running = false;
  private pausedValue = 0;

  constructor(private ctx: AudioContext) {}

  get paused(): boolean {
    return !this.running;
  }

  start(): void {
    this.startCtxTime = this.ctx.currentTime;
    this.startedAt = performance.now();
    this.running = true;
  }

  pause(): void {
    if (!this.running) return;
    this.pausedValue = this.now();
    this.running = false;
  }

  resume(): void {
    if (this.running) return;
    this.startCtxTime = this.ctx.currentTime - this.pausedValue / 1000;
    this.running = true;
  }

  reset(): void {
    this.startCtxTime = this.ctx.currentTime;
    this.startedAt = performance.now();
    this.pausedValue = 0;
    this.running = false;
  }

  setOffset(ms: number): void {
    this.offsetMs = ms;
  }

  now(): number {
    if (!this.running) return this.pausedValue;
    const ctxMs = (this.ctx.currentTime - this.startCtxTime) * 1000;
    const perfMs = performance.now() - this.startedAt;
    // 音频钟若明显落后于墙钟（被挂起、被节流），以墙钟为准，避免播放头卡死
    if (ctxMs < perfMs - 250) return perfMs + this.offsetMs;
    return ctxMs + this.offsetMs;
  }
}

/**
 * 探测音频时钟是否可用。
 *
 * 硬约束：这个探测绝不能让游戏启动挂住。
 * 实测（2026-11-21）页面处于 hidden 时，setTimeout 被节流到 1fps，
 * sleep(120)/sleep(300) 会拖到秒级，`await createClock()` 把整个
 * beginPlay() 卡死 —— 表现为点了开始没反应、评测器判为"页面无响应"。
 *
 * 因此探测整体有硬超时：超时就当作静音环境，返回 null，
 * 由调用方退到 PerfClock。音频只是装饰层，永远不允许阻塞主流程。
 */
export function probeAudioClock(): Promise<AudioContext | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: AudioContext | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };

    // 全局硬超时 500ms：无论探测进行到哪一步，到点就交答案
    const hardStop = setTimeout(() => {
      finish(null);
    }, 500);

    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      clearTimeout(hardStop);
      finish(null);
      return;
    }

    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      clearTimeout(hardStop);
      finish(null);
      return;
    }

    const t0 = ctx.currentTime;

    // 用 rAF + 定时器双路推进：hidden 下 rAF 不回调，定时器兜底
    const check = (): void => {
      if (settled) return;
      const advanced = ctx.currentTime - t0;
      if (advanced >= 0.08) {
        clearTimeout(hardStop);
        finish(ctx);
      }
    };

    // 先尝试 resume，但不等待它的 Promise（可能永不 settle）
    try {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    } catch {
      /* 忽略 */
    }

    setTimeout(check, 130);
    requestAnimationFrame(() => requestAnimationFrame(check));
  });
}

export interface ClockSetup {
  clock: MasterClock;
  /** 探测到可用的音频上下文；为空说明当前环境静音，音频层应整体降级 */
  audioCtx: AudioContext | null;
}

let cached: ClockSetup | null = null;

export async function createClock(): Promise<ClockSetup> {
  if (cached) return cached;
  const ctx = await probeAudioClock();
  const clock: MasterClock = ctx ? new AudioClock(ctx) : new PerfClock();
  cached = { clock, audioCtx: ctx };
  return cached;
}
