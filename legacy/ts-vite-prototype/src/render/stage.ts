import type { ActionUnit, Note, Section } from '../core/chart';
import type { Judgement } from '../core/judge';

/**
 * 演出层 —— 对应方案 §五「三层演出结构」。
 *
 *   基础层：唱段完整 —— 角色躯干与头部跟随时间轴呼吸，Miss 不打断
 *   交互层：操作产生结果 —— 水袖展开、收袖、亮相全部由乐句完成驱动
 *   舞台层：整体表现 —— 灯光、观众由演出热度驱动
 *
 * 三层各司其职：一次 Miss 只让交互层塌掉一个动作，绝不让角色停唱，
 * 也绝不在 Perfect 时重播整段动画。
 *
 * 全部 Canvas 2D 程序化绘制，零图片资源。
 */

const LANE_COUNT = 4;

const C = {
  bgDeep: '#0a0706',
  bg: '#160f0b',
  ink: '#f2e6d2',
  inkDim: 'rgba(242,230,210,0.44)',
  inkFaint: 'rgba(242,230,210,0.14)',
  gold: '#e8b04b',
  vermilion: '#c8462f',
  jade: '#5e9283',
  lane: 'rgba(232,176,75,0.07)',
};

const SCROLL_MS = 1650;
const LINGER_MS = 140;

export interface StageState {
  t: number;
  heat: number;
  section: Section;
  lastUnit: ActionUnit | null;
  lastUnitAt: number;
  lastUnitResult: 'whole' | 'part' | 'broken' | null;
  upcoming: ActionUnit | null;
  practice: boolean;
}

/** 分句练习模式开关：开启时判定文字附带提前/延后反馈（方案 §八） */
let practiceMode = false;
export function setPractice(v: boolean): void {
  practiceMode = v;
}

export class Stage {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;

  private judgeTexts: { text: string; color: string; at: number; lane: number; offset: number }[] = [];
  private ripples: { lane: number; at: number; grade: 'perfect' | 'good' | 'miss' }[] = [];

  private pose = { sleeve: 0, lift: 0, turn: 0, pose: 0 };
  private target = { sleeve: 0, lift: 0, turn: 0, pose: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 不可用');
    this.ctx = ctx;
    this.resize();
    requestAnimationFrame(() => this.resize());
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = rect.width || 1;
    this.h = rect.height || 1;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private get judgeY(): number {
    return this.h * 0.78;
  }

  private laneX(lane: number): number {
    const pad = this.w * 0.09;
    const usable = this.w - pad * 2;
    return pad + (usable / LANE_COUNT) * (lane + 0.5);
  }

  private laneW(): number {
    return (this.w - this.w * 0.18) / LANE_COUNT;
  }

  laneAt(clientX: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const pad = this.w * 0.09;
    const usable = this.w - pad * 2;
    const idx = Math.floor(((x - pad) / usable) * LANE_COUNT);
    return Math.max(0, Math.min(LANE_COUNT - 1, idx));
  }

  pushJudge(j: Judgement): void {
    const text = j.head === 'perfect' ? '准' : j.head === 'good' ? '偏' : '失';
    const color = j.head === 'perfect' ? C.gold : j.head === 'good' ? C.ink : C.vermilion;
    this.judgeTexts.push({ text, color, at: performance.now(), lane: j.note.lane, offset: j.headOffset });
    this.ripples.push({ lane: j.note.lane, at: performance.now(), grade: j.head });
    if (this.judgeTexts.length > 10) this.judgeTexts.shift();
    if (this.ripples.length > 10) this.ripples.shift();

    // 交互层：命中抬袖，失误塌袖
    if (j.head === 'miss') this.target.lift = Math.max(0, this.target.lift - 0.5);
    else this.target.lift = Math.min(1, this.target.lift + 0.3);
  }

  /** 乐句完成时调用 —— 「我完成了一个身段」的唯一驱动点 */
  pushUnit(u: ActionUnit, result: 'whole' | 'part' | 'broken'): void {
    if (result === 'whole') {
      if (u.phrase === 'chengshi') this.target.pose = 1;
      else if (u.phrase === 'zhanxiu') this.target.turn = 1;
      else this.target.lift = 1;
    } else if (result === 'part') {
      this.target.lift = Math.max(0, this.target.lift - 0.2);
    } else {
      this.target.lift = 0;
      this.target.pose = 0;
    }
  }

  setSleeve(v: number): void {
    this.target.sleeve = Math.max(0, Math.min(1, v));
  }

  draw(state: StageState): void {
    const k = 0.18;
    for (const key of ['sleeve', 'lift', 'turn', 'pose'] as const) {
      this.pose[key] += (this.target[key] - this.pose[key]) * k;
      if ((key === 'pose' || key === 'turn') && this.pose[key] > 0.02) {
        this.target[key] *= 0.94;
      }
    }

    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    this.drawBackdrop(state);
    this.drawCurtain(state);
    this.drawPerformer(state);
    this.drawLanes();
    this.drawNotes(state);
    this.drawJudgeLine(state);
    this.drawJudgeTexts();
    this.drawUnitLabel(state);
  }

  /* ---------------- 舞台层 ---------------- */

  private drawBackdrop(state: StageState): void {
    const { ctx, w, h } = this;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, C.bgDeep);
    g.addColorStop(0.5, C.bg);
    g.addColorStop(1, '#070504');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const alpha = 0.08 + state.heat * 0.3;
    const beam = ctx.createRadialGradient(w * 0.5, h * 0.1, 8, w * 0.5, h * 0.34, h * 0.66);
    beam.addColorStop(0, `rgba(232,176,75,${alpha})`);
    beam.addColorStop(0.5, `rgba(200,70,47,${alpha * 0.24})`);
    beam.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 0, w, h);

    // 观众：热度低时稀落，高时成排亮起 —— 舞台层的「人被看见了」
    for (let r = 0; r < 3; r += 1) {
      const y = h * 0.87 + r * 12;
      for (let i = 0; i < 14; i += 1) {
        const x = (w / 14) * (i + 0.5) + (r % 2 ? w / 28 : 0);
        const lit = state.heat > (i / 14) * 0.85;
        ctx.fillStyle = lit ? `rgba(232,176,75,${0.22 + state.heat * 0.4})` : 'rgba(242,230,210,0.05)';
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawCurtain(state: StageState): void {
    const { ctx, w, h } = this;
    const cw = w * 0.13;
    for (const side of [0, 1]) {
      const x0 = side ? w - cw : 0;
      const grd = ctx.createLinearGradient(x0, 0, x0 + cw, 0);
      const red = Math.round(66 + state.heat * 40);
      grd.addColorStop(0, `rgba(${red},22,14,0.85)`);
      grd.addColorStop(0.5, `rgba(${red + 30},30,18,0.6)`);
      grd.addColorStop(1, 'rgba(10,6,4,0.9)');
      ctx.fillStyle = grd;
      ctx.fillRect(x0, 0, cw, h * 0.84);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1.5;
      for (let i = 1; i < 5; i += 1) {
        const x = x0 + (cw / 5) * i;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h * 0.84);
        ctx.stroke();
      }
    }
  }

  /* ---------------- 交互层（角色） ---------------- */

  private drawPerformer(state: StageState): void {
    const { ctx, w, h } = this;
    const cx = w * 0.5;
    const cy = h * 0.36;
    const breathe = Math.sin(state.t / 860) * 3;

    ctx.save();
    ctx.translate(cx, cy + breathe - this.pose.pose * 10);
    ctx.rotate(this.pose.turn * 0.1);

    const sleeveLen = 44 + this.pose.sleeve * 96 + this.pose.lift * 18;
    const drop = 26 + this.pose.sleeve * 30;
    const sleeveAlpha = 0.42 + state.heat * 0.42;

    ctx.strokeStyle = `rgba(242,230,210,${sleeveAlpha})`;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-18, 6);
    ctx.quadraticCurveTo(-44 - this.pose.turn * 16, drop, -18 - sleeveLen * 0.52, drop + 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(18, 6);
    ctx.quadraticCurveTo(44 + this.pose.turn * 16, drop, 18 + sleeveLen * 0.52, drop + 20);
    ctx.stroke();

    ctx.fillStyle = 'rgba(242,230,210,0.13)';
    ctx.beginPath();
    ctx.moveTo(-15, -10);
    ctx.lineTo(15, -10);
    ctx.lineTo(29, 60);
    ctx.lineTo(-29, 60);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(242,230,210,0.2)';
    ctx.beginPath();
    ctx.arc(0, -28, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(232,176,75,${0.36 + state.heat * 0.45})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -28, 18, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // 翎子：热度越高越挺
    ctx.strokeStyle = `rgba(232,140,72,${0.3 + state.heat * 0.4})`;
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 10, -40);
      ctx.quadraticCurveTo(s * 30, -74 - state.heat * 16, s * 44, -52);
      ctx.stroke();
    }

    // 亮相高光
    const gl = Math.max(this.pose.pose, Math.max(0, state.heat - 0.66) * 1.6);
    if (gl > 0.05) {
      const glow = ctx.createRadialGradient(0, -28, 2, 0, -28, 64);
      glow.addColorStop(0, `rgba(232,176,75,${Math.min(0.75, gl * 0.9)})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(-72, -100, 144, 144);
    }

    ctx.restore();
  }

  /* ---------------- 轨道层 ---------------- */

  private drawLanes(): void {
    const { ctx } = this;
    const laneW = this.laneW();
    const labels = ['一', '二', '三', '四'];
    for (let i = 0; i < LANE_COUNT; i += 1) {
      const x = this.laneX(i);
      ctx.fillStyle = C.lane;
      ctx.fillRect(x - laneW * 0.44, 0, laneW * 0.88, this.judgeY);
      ctx.strokeStyle = C.inkFaint;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - laneW * 0.44, 0);
      ctx.lineTo(x - laneW * 0.44, this.judgeY);
      ctx.stroke();

      ctx.fillStyle = 'rgba(242,230,210,0.16)';
      ctx.font = '500 11px "Songti SC","Noto Serif SC",serif';
      ctx.textAlign = 'center';
      ctx.fillText(labels[i], x, this.judgeY + 18);
    }
  }

  private drawNotes(state: StageState): void {
    const { ctx } = this;
    const laneW = this.laneW();
    const noteW = laneW * 0.62;
    const noteH = 32;

    for (const note of state.section.notes) {
      const delta = note.t - state.t;

      if (note.judged) {
        const age = state.t - (note.hitAt ?? state.t);
        if (age > LINGER_MS) continue;
        const fade = 1 - age / LINGER_MS;
        const shrink = 1 + age / LINGER_MS;
        ctx.save();
        ctx.globalAlpha = fade * 0.65;
        ctx.strokeStyle = C.inkDim;
        ctx.lineWidth = 1.5;
        roundRect(ctx, this.laneX(note.lane) - (noteW * shrink) / 2, this.judgeY - noteH / 2, noteW * shrink, noteH, 7);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      if (delta > SCROLL_MS) continue;
      if (delta < -LINGER_MS) continue;

      const y = this.judgeY - (delta / SCROLL_MS) * this.judgeY;
      const x = this.laneX(note.lane);
      const unit = state.section.units.find((u) => u.id === note.unit);
      const color =
        unit?.phrase === 'zhanxiu' ? C.jade : unit?.phrase === 'chengshi' ? C.vermilion : C.gold;

      if (note.kind === 'zhanxiu') {
        // 长按：明确的首尾两个端点 ——「留白变成可理解的收势」
        const tailY = this.judgeY - ((note.t + note.dur - state.t) / SCROLL_MS) * this.judgeY;
        const top = Math.min(y, tailY);
        const height = Math.max(2, Math.abs(y - tailY));
        ctx.fillStyle = 'rgba(94,146,131,0.22)';
        ctx.fillRect(x - noteW * 0.3, top, noteW * 0.6, height);
        ctx.strokeStyle = 'rgba(94,146,131,0.6)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - noteW * 0.3, top, noteW * 0.6, height);
        // 尾部独立标记：让「收袖」看得见
        ctx.fillStyle = 'rgba(94,146,131,0.95)';
        roundRect(ctx, x - noteW * 0.3, tailY - 3, noteW * 0.6, 6, 3);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 13;
      ctx.fillStyle = color;
      roundRect(ctx, x - noteW / 2, y - noteH / 2, noteW, noteH, noteH * 0.3);
      ctx.fill();
      ctx.restore();

      // 音符上写的是动作，不是抽象符号
      ctx.fillStyle = 'rgba(12,8,6,0.88)';
      ctx.font = `600 ${Math.round(noteH * 0.5)}px "Songti SC","Noto Serif SC",serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(note.kind === 'zhanxiu' ? '袖' : '拍', x, y + 1);
    }
  }

  private drawJudgeLine(state: StageState): void {
    const { ctx, w } = this;
    const y = this.judgeY;
    const pulse = 0.3 + state.heat * 0.4;
    const g = ctx.createLinearGradient(0, y, w, y);
    g.addColorStop(0, 'rgba(232,176,75,0)');
    g.addColorStop(0.5, `rgba(232,176,75,${pulse})`);
    g.addColorStop(1, 'rgba(232,176,75,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 1.5, w, 3);

    for (const r of this.ripples) {
      const age = (performance.now() - r.at) / 460;
      if (age > 1) continue;
      const x = this.laneX(r.lane);
      const radius = 11 + age * 52;
      ctx.strokeStyle =
        r.grade === 'perfect'
          ? `rgba(232,176,75,${(1 - age) * 0.75})`
          : r.grade === 'good'
            ? `rgba(242,230,210,${(1 - age) * 0.4})`
            : `rgba(200,70,47,${(1 - age) * 0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.ripples = this.ripples.filter((r) => performance.now() - r.at <= 460);
  }

  private drawJudgeTexts(): void {
    const { ctx } = this;
    const now = performance.now();
    for (const j of this.judgeTexts) {
      const age = (now - j.at) / 640;
      if (age > 1) continue;
      const x = this.laneX(j.lane);
      const y = this.judgeY - 42 - age * 38;
      ctx.save();
      ctx.globalAlpha = 1 - age;
      ctx.fillStyle = j.color;
      ctx.font = '600 28px "Songti SC","Noto Serif SC",serif';
      ctx.textAlign = 'center';
      ctx.fillText(j.text, x, y);
      if (practiceMode) {
        ctx.font = '500 11px "Songti SC",serif';
        ctx.fillStyle = 'rgba(242,230,210,0.6)';
        const dir =
          j.offset > 0 ? `延后 ${Math.round(j.offset)}` : j.offset < 0 ? `提前 ${Math.round(-j.offset)}` : '准确';
        ctx.fillText(dir, x, y + 13);
      }
      ctx.restore();
    }
    this.judgeTexts = this.judgeTexts.filter((j) => now - j.at <= 640);
  }

  private drawUnitLabel(state: StageState): void {
    const { ctx, w, h } = this;
    // 提前提示当前乐句（不是事后告知）
    if (state.upcoming) {
      const u = state.upcoming;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(242,230,210,0.34)';
      ctx.font = '500 13px "Songti SC","Noto Serif SC",serif';
      const kind = u.phrase === 'zhanxiu' ? '水袖' : u.phrase === 'chengshi' ? '收势' : '动作';
      ctx.fillText(`${kind} · ${u.label}`, w * 0.5, h * 0.09);
      ctx.restore();
    }

    // 刚完成的动作：中央大字 ——「我打出了这个身段」
    if (state.lastUnit && performance.now() - state.lastUnitAt < 900) {
      const age = (performance.now() - state.lastUnitAt) / 900;
      const u = state.lastUnit;
      const ok = state.lastUnitResult === 'whole';
      ctx.save();
      ctx.globalAlpha = (1 - age) * 0.9;
      ctx.textAlign = 'center';
      ctx.fillStyle = ok ? C.gold : state.lastUnitResult === 'part' ? C.ink : C.vermilion;
      ctx.font = '700 46px "Songti SC","Noto Serif SC",serif';
      ctx.fillText(u.label, w * 0.5, h * 0.2);
      ctx.font = '500 13px "Songti SC",serif';
      ctx.fillStyle = 'rgba(242,230,210,0.55)';
      const sub = ok ? '整句完成' : state.lastUnitResult === 'part' ? '半句成型' : '这句塌了';
      ctx.fillText(sub, w * 0.5, h * 0.2 + 22);
      ctx.restore();
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export type { Note, ActionUnit };
