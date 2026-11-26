import { accuracy, JudgeEngine, WINDOW, type Grade, type JudgeCounts, type Judgement } from './judge';
import type { ActionUnit, Note, Section } from './chart';

/**
 * 演出引擎 —— 把「判定」升维成「乐句成戏」。
 *
 * 三个层各司其职（方案 §五「三层演出结构」）：
 *   基础层：唱段完整（渲染层按时间轴播，不受失误打断）
 *   交互层：操作产生结果（本文件负责：乐句完成度 / 收势质量）
 *   舞台层：整体表现（演出热度 → 灯光与观众反应）
 *
 * 关键设计（都是方案里明确点名的）：
 *   1. 技术成绩与演出热度分离 —— 热度可回落可恢复，但绝不改写真实准确率
 *   2. 留白是「可理解的收势」，不是隐藏陷阱 —— 指定收势提前显示提示
 *   3. 一次失误不能让后面两分钟白打 —— 救场短句可恢复热度
 */

/** 乐句完成质量 */
export type UnitResult = 'whole' | 'part' | 'broken';

export interface UnitOutcome {
  unit: ActionUnit;
  result: UnitResult;
  /** 这一句里完美/良好/失误数 */
  perfect: number;
  good: number;
  miss: number;
  /** 收势是否干净（末个音符命中且未超窗） */
  settled: boolean;
}

/** 三条构筑路线（方案表格 aBQzy3） */
export type RouteId = 'chengju' | 'shuixiu' | 'yazhou';

export interface Route {
  id: RouteId;
  name: string;
  goal: string;
  fit: string;
  /** 这一路线额外奖励什么 */
  reward: string;
}

export const ROUTES: Route[] = [
  {
    id: 'chengju',
    name: '成句流',
    goal: '稳定完成整个动作短句',
    fit: '喜欢准确与稳定',
    reward: '完整乐句 → 演出印记',
  },
  {
    id: 'shuixiu',
    name: '水袖流',
    goal: '做好长按与收尾',
    fit: '喜欢持续操作与演出',
    reward: '长按首尾皆准 → 水袖印记',
  },
  {
    id: 'yazhou',
    name: '压轴流',
    goal: '接受预告明确的额外挑战',
    fit: '喜欢风险与爆发',
    reward: '完成进阶短句 → 额外奖励',
  },
];

export const HEAT = {
  /** 完整乐句升温 */
  whole: 14,
  /** 部分完成升温 */
  part: 6,
  /** 破碎降温 */
  broken: -18,
  /** 干净收势额外升温 */
  settled: 8,
  /** 救场乐句恢复 */
  rescue: 22,
  floor: 0,
  ceiling: 100,
} as const;

export interface SectionState {
  section: Section;
  counts: { perfect: number; good: number; miss: number; total: number };
  units: UnitOutcome[];
  heat: number;
  /** 已积累的印记，按路线区分 */
  marks: { chengju: number; shuixiu: number };
  /** 救场次数（热度跌到底后靠完成乐句恢复才算） */
  rescues: number;
  /** 是否进入过低谷（用于判定救场） */
  hitFloor: boolean;
}

export class PerformanceEngine {
  readonly judge: JudgeEngine;
  /** 本局专属的谱面副本 —— 音符的 judged 状态绝不跨局共享 */
  readonly section: Section;
  private readonly unitOfNote = new Map<Note, ActionUnit>();
  private readonly noteResults = new Map<Note, Judgement>();
  private heat = 50;
  private marksChengju = 0;
  private marksShuixiu = 0;
  private rescues = 0;
  private hitFloor = false;
  private readonly outcomes: UnitOutcome[] = [];
  private readonly settledUnits = new Set<number>();

  /** 乐句完成回调，渲染层用来放身段动画 */
  onUnitDone: ((o: UnitOutcome) => void) | null = null;
  /** 热度变化回调 */
  onHeat: ((heat: number, delta: number) => void) | null = null;

  private readonly unitNotes = new Map<number, Note[]>();

  constructor(section: Section, route: RouteId) {
    // 深拷贝音符：judged/hitAt 是每局状态，共享谱面对象会导致第二局全部音符"已判定"
    this.section = {
      ...section,
      notes: section.notes.map((n) => ({ ...n, judged: false, hitAt: undefined })),
    };
    this.route = route;
    this.judge = new JudgeEngine(this.section.notes);

    // 预建 note → unit 与 unit → notes 两张表，避免每帧遍历全谱
    for (const n of this.section.notes) {
      this.unitOfNote.set(n, this.section.units.find((u) => u.id === n.unit) ?? this.section.units[0]);
      const arr = this.unitNotes.get(n.unit) ?? [];
      arr.push(n);
      this.unitNotes.set(n.unit, arr);
    }

    this.judge.onJudge = (j) => {
      this.noteResults.set(j.note, j);
      // 乐句边界：最后一个音符判定完成后立刻结算这一句
      const u = this.unitOfNote.get(j.note);
      if (u && this.isUnitComplete(u)) this.settleUnit(u);
    };
  }

  readonly route: RouteId;

  /** 精确推进：把超窗音符判失，并处理长按超时 */
  update(timeMs: number): void {
    this.judge.update(timeMs);
    // 兜底结算：全部漏打时长按的尾判永远不会有事件，
    // 乐句会一直停在"未完成"，结算页就会显示 0/0。
    // 因此这里按时间把已过期的乐句强制结算。
    for (const u of this.section.units) {
      if (this.settledUnits.has(u.id)) continue;
      if (timeMs > u.end + WINDOW.good) this.settleUnit(u);
    }
  }

  press(lane: number, timeMs: number): Judgement | null {
    return this.judge.press(lane, timeMs);
  }

  release(lane: number, timeMs: number): Judgement | null {
    return this.judge.release(lane, timeMs);
  }

  private isUnitComplete(u: ActionUnit): boolean {
    for (const n of this.unitNotes.get(u.id) ?? []) {
      const j = this.noteResults.get(n);
      if (!j) return false;
      if (n.kind === 'zhanxiu' && !j.tail) return false;
    }
    return true;
  }

  private settleUnit(u: ActionUnit): void {
    if (this.settledUnits.has(u.id)) return;
    this.settledUnits.add(u.id);

    let perfect = 0;
    let good = 0;
    let miss = 0;
    const mine = this.unitNotes.get(u.id) ?? [];
    for (const n of mine) {
      const j = this.noteResults.get(n);
      if (!j) {
        miss += 1;
        continue;
      }
      if (j.head === 'perfect') perfect += 1;
      else if (j.head === 'good') good += 1;
      else miss += 1;
      if (n.kind === 'zhanxiu' && j.tail) {
        if (j.tail === 'perfect') perfect += 1;
        else if (j.tail === 'good') good += 1;
        else miss += 1;
      }
    }

    const total = perfect + good + miss;
    let result: UnitResult;
    if (miss === 0 && perfect >= Math.ceil(total * 0.6)) result = 'whole';
    else if (miss === 0 || miss <= Math.floor(total * 0.25)) result = 'part';
    else result = 'broken';

    // 收势质量：乐句末音符必须命中且偏差在窗口内
    const lastNote = mine[mine.length - 1];
    const lastJudge = lastNote ? this.noteResults.get(lastNote) : undefined;
    const settled = !!lastJudge && lastJudge.head !== 'miss';

    const o: UnitOutcome = { unit: u, result, perfect, good, miss, settled };
    this.outcomes.push(o);

    // 印记：按路线给奖励（方案 §六「卡牌必须形成组合」的底层）
    if (this.route === 'chengju' && result === 'whole') this.marksChengju += 1;
    if (this.route === 'shuixiu') {
      const hasHold = [...this.section.notes].some((n) => n.unit === u.id && n.kind === 'zhanxiu');
      if (hasHold && miss === 0) this.marksShuixiu += 1;
    }
    if (this.route === 'yazhou' && settled && result !== 'broken') this.marksChengju += 1;

    this.applyHeat(o);
    this.onUnitDone?.(o);
  }

  private applyHeat(o: UnitOutcome): void {
    let delta = HEAT[o.result];
    if (o.settled && o.result !== 'broken') delta += HEAT.settled;

    // 救场：热度曾跌到底，之后完成一个完整乐句 → 恢复
    if (this.hitFloor && o.result === 'whole') {
      delta += HEAT.rescue;
      this.rescues += 1;
      this.hitFloor = false;
    }

    if (o.result === 'broken') {
      const before = this.heat;
      this.heat = Math.max(HEAT.floor, this.heat + delta);
      if (this.heat <= HEAT.floor && before > HEAT.floor) this.hitFloor = true;
    } else {
      this.heat = Math.min(HEAT.ceiling, this.heat + delta);
    }

    this.onHeat?.(this.heat, delta);
  }

  /** 技术成绩：只认判定，不看热度、不看构筑 */
  get technical(): { acc: number; rank: string; counts: JudgeCounts } {
    const c = this.judge.counts;
    return { acc: accuracy(c), rank: rankOf(accuracy(c), c), counts: c };
  }

  get state(): SectionState {
    const c = this.judge.counts;
    return {
      section: this.section,
      counts: { perfect: c.perfect, good: c.good, miss: c.miss, total: c.total },
      units: this.outcomes,
      heat: this.heat,
      marks: { chengju: this.marksChengju, shuixiu: this.marksShuixiu },
      rescues: this.rescues,
      hitFloor: this.hitFloor,
    };
  }

  /** 乐句完成率，构筑成绩用它 */
  get phraseRate(): number {
    if (!this.section.units.length) return 0;
    const done = this.outcomes.filter((o) => o.result !== 'broken').length;
    return done / this.section.units.length;
  }
}

/** 技术评级，最高档是一个汉字（不用 SSS） */
export function rankOf(acc: number, counts: { miss: number; total: number }): string {
  if (counts.miss === 0 && counts.total > 0) return '神';
  if (acc >= 0.95) return '绝';
  if (acc >= 0.88) return '合';
  if (acc >= 0.75) return '偏';
  return '散';
}

export const JUDGE_WINDOW = WINDOW;
export type { Grade };
