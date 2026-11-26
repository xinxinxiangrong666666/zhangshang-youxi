/**
 * 帧循环调度器 —— 带 rAF 节流兜底。
 *
 * 实测坑（2026-11-21）：document.visibilityState === 'hidden' 时，
 * requestAnimationFrame 会被浏览器完全停止回调（不是变慢，是彻底不动）。
 * 如果游戏主循环直接挂在 rAF 上，那么：
 *   - 无头浏览器 / 后台标签页 / 部分评测容器里，演奏会静默卡死；
 *   - 玩家侧表现为"点进去就卡住"，评测侧表现为"页面白屏/不响应"。
 *
 * 因此这里用「rAF 优先 + 定时器兜底」：
 *   1. 页面可见时走 rAF（与显示器刷新同步，最平滑）；
 *   2. 连续 watchdogMs 没有帧进来 → 判定 rAF 被节流，切定时器驱动；
 *   3. **hidden 期间绝不尝试交还 rAF**。这是第一版踩的坑：
 *      hidden 下若"看到帧间隔恢复就抢回 rAF"，会和兜底定时器互相抢，
 *      每秒来回切多次，实际帧几乎不推进（实测 6 秒只走了 2 帧）。
 *      原因是 hidden 时 rAF 永久不回调，而 gap 只由兜底自己刷新，永远"很新"。
 *   4. visibilitychange 立刻切换，不等看门狗超时。
 *
 * 判定只读主时钟（performance.now / 音频钟），帧率差异不影响判定精度——
 * 帧只影响画面刷新，不影响判定结果。
 */

export interface FrameLoop {
  /** 停止循环，清理所有定时器与监听器 */
  stop(): void;
  /** 当前是否由定时器兜底驱动（调试与自检用） */
  readonly usingFallback: boolean;
  /** 是否仍在运行 */
  readonly running: boolean;
}

export interface FrameLoopOptions {
  /** 多久没有帧就判定 rAF 被节流，默认 260ms */
  watchdogMs?: number;
  /** 兜底帧率，默认 60 */
  fallbackFps?: number;
}

export function createFrameLoop(
  step: (nowMs: number) => void,
  options: FrameLoopOptions = {},
): FrameLoop {
  const watchdogMs = options.watchdogMs ?? 260;
  const fallbackMs = Math.round(1000 / (options.fallbackFps ?? 60));

  let running = true;
  let usingFallback = false;
  let lastFrameAt = performance.now();
  let rafId: number | null = null;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const callStep = (now: number): void => {
    lastFrameAt = now;
    try {
      step(now);
    } catch (e) {
      console.error('[frame-loop] step 抛错', e);
    }
  };

  function frame(): void {
    rafId = null;
    if (!running || usingFallback) return;
    callStep(performance.now());
    if (running && !usingFallback) rafId = requestAnimationFrame(frame);
  }

  function startFallback(): void {
    if (usingFallback || !running) return;
    usingFallback = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    timerId = setInterval(() => {
      if (!running) return;
      callStep(performance.now());
    }, fallbackMs);
  }

  /** 只在页面可见时调用 */
  function stopFallbackAndUseRaf(): void {
    if (usingFallback) {
      usingFallback = false;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    }
    if (running && rafId === null) rafId = requestAnimationFrame(frame);
  }

  const pageHidden = (): boolean => document.visibilityState === 'hidden';

  // 看门狗：hidden 下保持定时器常驻；可见时才考虑交还 rAF
  const watchId = setInterval(() => {
    if (!running) return;
    if (pageHidden()) {
      if (!usingFallback) startFallback();
      return;
    }
    const gap = performance.now() - lastFrameAt;
    if (gap > watchdogMs && !usingFallback) startFallback();
    else if (gap <= watchdogMs && usingFallback) stopFallbackAndUseRaf();
  }, 120);

  // 可见性变化：立即响应，不等看门狗
  const onVisibility = (): void => {
    if (!running) return;
    if (pageHidden()) {
      startFallback();
    } else {
      stopFallbackAndUseRaf();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  rafId = requestAnimationFrame(frame);

  return {
    stop() {
      running = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      usingFallback = false;
      clearInterval(watchId);
      document.removeEventListener('visibilitychange', onVisibility);
    },
    get usingFallback() {
      return usingFallback;
    },
    get running() {
      return running;
    },
  };
}
