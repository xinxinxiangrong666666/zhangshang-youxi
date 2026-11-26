import type { Note } from './chart';

/**
 * 判定引擎。
 *
 * 三条硬约束，全部来自实测与既有教训：
 *   1. 判定只读主时钟，不读音频、不读帧数。任何"按帧推进"的写法都会在低帧设备上失准。
 *   2. 长按只在「按下」与「松开」两个预设节点各判定一次，不按帧累计——
 *      否则高刷设备天然占便宜，与"技术成绩不受设备影响"的原则冲突。
 *   3. 窗口边界必须精确到毫秒，且可离线回归（见 scripts/sim-judge.mjs）。
 */

export const WINDOW = {
  perfect: 60,
  good: 120,
} as const;

export type Grade = 'perfect' | 'good' | 'miss';

export interface Judgement {
  note: Note;
  /** 头部判定（tap 的全部，hold 的按下） */
  head: Grade;
  /** 尾部判定，仅 hold 有 */
  tail?: Grade;
  /** 头部时间偏差，毫秒。正数表示按晚了 */
  headOffset: number;
  tailOffset?: number;
}

export interface JudgeCounts {
  perfect: number;
  good: number;
  miss: number;
  total: number;
  combo: number;
  maxCombo: number;
}

function gradeOf(absOffset: number): Grade {
  if (absOffset <= WINDOW.perfect) return 'perfect';
  if (absOffset <= WINDOW.good) return 'good';
  return 'miss';
}

export class JudgeEngine {
  readonly counts: JudgeCounts;
  /** 判定回调，渲染层用它触发反馈 */
  onJudge: ((j: Judgement) => void) | null = null;

  private readonly notes: Note[];
  private readonly byNote = new Map<Note, Judgement>();
  private readonly active = new Map<number, Judgement>();
  /** 已经判定过的最右位置，用于把 update 的扫描限制在窗口附近 */
  private scanFrom = 0;

  constructor(notes: Note[]) {
    // 谱面必须按时间有序，判定依赖这个前提
    this.notes = [...notes].sort((a, b) => a.t - b.t);
    this.counts = {
      perfect: 0,
      good: 0,
      miss: 0,
      total: this.notes.length,
      combo: 0,
      maxCombo: 0,
    };
  }

  press(lane: number, timeMs: number): Judgement | null {
    // 同轨换音保护：如果该轨还有未松手的长音，先按当前时刻把它结算掉，
    // 否则新音符会覆盖 active 记录，上一个长音的尾判就永远丢失。
    if (this.active.has(lane)) this.release(lane, timeMs);

    const note = this.findHittable(lane, timeMs);
    if (!note) return null;

    const offset = timeMs - note.t;
    const grade = gradeOf(Math.abs(offset));
    if (grade === 'miss') return null;

    note.judged = true;
    note.hitAt = timeMs;
    const j: Judgement = { note, head: grade, headOffset: offset };
    this.byNote.set(note, j);

    if (note.kind === 'zhanxiu') {
      // hold 的头判先入账 combo，成绩等松开时结算
      this.active.set(lane, j);
      this.bumpCombo(grade);
      this.onJudge?.(j);
      return j;
    }

    this.commit(grade);
    this.onJudge?.(j);
    return j;
  }

  release(lane: number, timeMs: number): Judgement | null {
    const j = this.active.get(lane);
    if (!j) return null;
    this.active.delete(lane);

    const tailTarget = j.note.t + j.note.dur;
    const tailOffset = timeMs - tailTarget;
    const tail = gradeOf(Math.abs(tailOffset));

    j.tail = tail;
    j.tailOffset = tailOffset;
    this.commit(tail);
    this.onJudge?.(j);
    return j;
  }

  /** 推进时间：把超窗未接住的音符判 miss，以及按住超时未松开的 zhanxiu 判尾部 miss */
  update(timeMs: number): void {
    for (let i = this.scanFrom; i < this.notes.length; i += 1) {
      const note = this.notes[i];
      // 已经走到未来太远的音符，后面都不用看
      if (note.t > timeMs + WINDOW.good) break;
      if (note.judged) {
        this.scanFrom = i + 1;
        continue;
      }
      if (timeMs > note.t + WINDOW.good) {
        note.judged = true;
        note.hitAt = timeMs;
        const j: Judgement = { note, head: 'miss', headOffset: timeMs - note.t };
        this.byNote.set(note, j);
        this.commit('miss');
        this.onJudge?.(j);
        this.scanFrom = i + 1;
      }
    }

    for (const [lane, j] of this.active) {
      const tailTarget = j.note.t + j.note.dur;
      if (timeMs > tailTarget + WINDOW.good) {
        this.active.delete(lane);
        j.tail = 'miss';
        j.tailOffset = timeMs - tailTarget;
        this.commit('miss');
        this.onJudge?.(j);
      }
    }
  }

  get allJudgements(): Judgement[] {
    return [...this.byNote.values()];
  }

  private findHittable(lane: number, timeMs: number): Note | null {
    let best: Note | null = null;
    let bestAbs = Infinity;
    for (const note of this.notes) {
      // 音符时间已超出窗口右侧，后面只会更远
      if (note.t > timeMs + WINDOW.good) break;
      if (note.judged || note.lane !== lane) continue;
      const abs = Math.abs(timeMs - note.t);
      if (abs > WINDOW.good) continue;
      if (abs < bestAbs) {
        bestAbs = abs;
        best = note;
      }
    }
    return best;
  }

  private commit(grade: Grade): void {
    if (grade === 'perfect') this.counts.perfect += 1;
    else if (grade === 'good') this.counts.good += 1;
    else this.counts.miss += 1;
    this.bumpCombo(grade);
  }

  private bumpCombo(grade: Grade): void {
    if (grade === 'miss') {
      this.counts.combo = 0;
      return;
    }
    this.counts.combo += 1;
    if (this.counts.combo > this.counts.maxCombo) this.counts.maxCombo = this.counts.combo;
  }
}

/** 准确率：perfect 记满分，good 记七成，miss 记零。技术分只认这个，不受构筑影响。 */
export function accuracy(c: JudgeCounts): number {
  const total = c.perfect + c.good + c.miss;
  if (total === 0) return 0;
  return (c.perfect + c.good * 0.7) / total;
}

/** 技术评级。最高档是一个汉字，不是 SSS。 */
export function rankOf(acc: number, counts: JudgeCounts): string {
  if (counts.miss === 0 && counts.total > 0) return '神';
  if (acc >= 0.95) return '绝';
  if (acc >= 0.88) return '合';
  if (acc >= 0.75) return '偏';
  return '散';
}
