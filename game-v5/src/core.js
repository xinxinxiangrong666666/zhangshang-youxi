export const VERSION = '5.1.0';
export const RULE = 'zsyx4-bgm1';
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'challenge'];
export const GRADES = { perfect: 1, great: 0.78, good: 0.48, miss: 0 };
import { DECISIONS, ENDINGS, resolveEnding } from './story.js';
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function judge(offset, assist = false) {
  const error = Math.abs(offset);
  if (error <= 0.06) return 'perfect';
  if (error <= 0.105) return 'great';
  return error <= (assist ? 0.21 : 0.155) ? 'good' : 'miss';
}

export function score(stats) {
  const accuracy = stats.count ? stats.sum / stats.count : 0;
  return { accuracy: accuracy * 100, score: Math.round(accuracy * 1000000) };
}

export function newStats() {
  return {
    sum: 0, count: 0, perfect: 0, great: 0, good: 0, miss: 0,
    combo: 0, maxCombo: 0, heat: 45, marks: 0, build: 0, phrases: 0,
    phraseStreak: 0, maxPhraseStreak: 0, offsets: [], completed: 0, feverCount: 0,
  };
}

export function random(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6d2b79f5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export const CARDS = [
  { id: 'phrase', name: '一气呵成', route: '成句流', desc: '整句无失手，获得一枚演出印记。' },
  { id: 'sleeve', name: '袖里乾坤', route: '水袖流', desc: '长按首尾达到精准或漂亮，获得一枚印记。' },
  { id: 'finale', name: '压轴登场', route: '压轴流', desc: '本折收势时，每枚印记兑换400构筑奖励。' },
  { id: 'rescue', name: '圆场有方', route: '救场辅助', desc: '首次失手后的下一完整乐句，额外恢复15热度。' },
  { id: 'focus', name: '凝神听拍', route: '成句流', desc: '每句第一个精准获得80构筑奖励。' },
  { id: 'encore', name: '再接一折', route: '压轴流', desc: '下一折最后一句增加预告双指挑战，完成获得800奖励。' },
  { id: 'stage', name: '定场从容', route: '定场流', desc: '成势可蓄势，主动定场后 5 秒内成句额外获得 300 构筑奖励。' },
];

/**
 * Card offers obey three rules so a run cannot be handed a dead pick:
 *  1. round 0 always contains a mark source (phrase or sleeve);
 *  2. round 1 always contains something that interacts with what is owned;
 *  3. the last round never offers a card that only pays out later than the
 *     remaining performances (finale/encore need at least one act left).
 */
export function offers(seed, round, owned) {
  const available = CARDS.filter(card => card.id === 'encore' || !owned.includes(card.id));
  const next = random(seed + round * 12345);
  const shuffled = [...available];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked = shuffled.slice(0, 3);
  const has = id => picked.some(card => card.id === id);
  if (round === 0 && !has('phrase') && !has('sleeve')) {
    const source = shuffled.find(card => card.id === 'phrase' || card.id === 'sleeve');
    if (source) picked[picked.length - 1] = source;
  }
  if (round > 0 && owned.length) {
    const linked = shuffled.find(card => !owned.includes(card.id) && synergy(card.id, owned));
    if (linked && !picked.some(card => synergy(card.id, owned))) picked[picked.length - 1] = linked;
  }
  if (round >= 2) {
    for (let i = 0; i < picked.length; i++) {
      if (['finale', 'encore'].includes(picked[i].id)) {
        const replacement = shuffled.find(card => !['finale', 'encore'].includes(card.id) && !picked.some(item => item.id === card.id));
        if (replacement) picked[i] = replacement;
      }
    }
  }
  return picked.filter((card, index, list) => list.findIndex(item => item.id === card.id) === index);
}

/** Which owned cards make a new card meaningfully better. */
function synergy(id, owned) {
  const has = card => owned.includes(card);
  switch (id) {
    case 'finale': return has('phrase') || has('sleeve');
    case 'stage': return has('phrase') || has('focus');
    case 'rescue': return has('phrase') || has('sleeve') || has('finale');
    case 'focus': return has('phrase') || has('stage');
    case 'encore': return has('finale') || has('phrase');
    case 'phrase': return has('finale') || has('stage');
    case 'sleeve': return has('finale') || has('rescue');
    default: return false;
  }
}

export function makeChart(song, difficulty = 'normal', encore = false) {
  let notes;
  if (song.charts) {
    notes = song.charts[difficulty].map(note => ({ ...note }));
  } else {
    const secondsPerBeat = 60 / song.bpm;
    notes = [];
    for (const event of song.events) {
      if (difficulty === 'easy' && event.b % 1 !== 0) continue;
      const hold = event.dur >= 2;
      const lane = (event.d + event.p) % 4;
      notes.push({
        t: event.b * secondsPerBeat,
        end: (event.b + (hold ? event.dur * 0.9 : 0)) * secondsPerBeat,
        lane, kind: event.end ? 'cheng' : hold ? 'hold' : event.b % 4 === 2 ? 'heavy' : 'tap',
        release: hold && difficulty !== 'easy', p: event.p,
      });
      if (['hard', 'challenge'].includes(difficulty) && event.end) {
        notes.push({ t: event.b * secondsPerBeat, end: event.b * secondsPerBeat,
          lane: (lane + 2) % 4, kind: 'heavy', release: false, p: event.p });
      }
    }
  }
  if (encore) {
    const finalPhrase = Math.max(...notes.map(note => note.p));
    const additions = [];
    for (const note of notes.filter(note => note.p === finalPhrase && note.kind !== 'hold')) {
      const active = notes.filter(other => other !== note && other.t <= note.t + 0.001 && other.end >= note.t - 0.001);
      if (active.length) continue;
      const lane = (note.lane + 2) % 4;
      const conflict = notes.some(other => other.lane === lane && other.t < note.t + 0.22 && other.end > note.t - 0.22);
      if (conflict) continue;
      additions.push({ ...note, lane, kind: 'heavy' });
      if (additions.length === 3) break;
    }
    notes.push(...additions);
  }
  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  notes = notes.map((note, id) => ({
    ...note, id, head: null, tail: null, done: false, holding: false, startedAt: null,
    pointer: null, regrab: false,
  }));
  return {
    notes,
    nodes: notes.reduce((total, note) => total + (note.kind === 'hold' ? 2 : 1), 0),
    length: song.length,
    spb: 60 / song.bpm,
    phraseIds: [...new Set(notes.map(note => note.p))],
  };
}

export class RhythmEngine {
  constructor(song, difficulty, { assist = false, owned = [], encore = false, stats = newStats(), onEvent = () => {} } = {}) {
    Object.assign(this, makeChart(song, difficulty, encore));
    this.assist = assist;
    this.owned = owned;
    this.stats = stats;
    this.onEvent = onEvent;
    this.pointers = new Map();
    this.bad = new Set();
    this.settled = new Set();
    // Phrase ids that already paid the 凝神听拍 bonus. Named apart from focus()
    // on purpose: an instance field called `focus` would shadow the method.
    this.focusPhrases = new Set();
    this.events = [];
    this.rescueUsed = false;
    this.rescuePending = false;
    this.encore = encore;
    this.finished = false;
    this.lastTime = -2;
    this.fever = false;
    // 定场 (stage hold): a player-triggered "compose yourself" window. Charged
    // by perfect hits and completed phrases; release is manual so it stays a
    // decision rather than a free reward.
    this.charge = 0;
    this.focusUntil = -1;
    this.focusActive = false;
  }

  /** Charge 定场 by one hit. Only meaningful when the card is owned. */
  chargeFocus(grade) {
    if (!this.owned.includes('stage')) return;
    this.charge = clamp(this.charge + (grade === 'perfect' ? 6 : grade === 'great' ? 3 : 1), 0, 100);
  }

  /** Player pressed 定场. Returns true when the window actually opened. */
  focus(at, source = 'input') {
    this.expireFocus(at);
    if (!this.owned.includes('stage') || this.charge < 100 || this.focusActive) return false;
    this.charge = 0;
    this.focusActive = true;
    this.focusUntil = at + 5;
    this.onEvent({
      lane: 0, grade: 'good', kind: 'focus', combo: this.stats.combo, time: at,
      action: 'focus-open', outcome: 'opened', windowMs: 5000, source,
    });
    return true;
  }

  /** Close an expired 定场 window so the card can be charged and used again. */
  expireFocus(at) {
    if (this.focusActive && at > this.focusUntil) this.focusActive = false;
    return this.focusActive;
  }

  // Legacy fields (lane, grade, kind, combo, time) stay stable. The additive
  // fields describe timing, phrase momentum, hold progress and recovery so UI
  // layers can react without changing score or replay records.
  emit(note, grade, tail = false, at = this.lastTime, offset = 0, record = true, source = 'input') {
    this.expireFocus(at);
    if (tail ? note.tail !== null : note.head !== null) return;
    if (tail) note.tail = grade;
    else note.head = grade;
    const stats = this.stats;
    stats.count++;
    stats.sum += GRADES[grade];
    stats[grade]++;
    if (grade === 'miss') {
      stats.combo = 0;
      stats.heat = clamp(stats.heat - 5, 0, 100);
      this.bad.add(note.p);
      if (!this.rescueUsed && this.owned.includes('rescue')) {
        this.rescueUsed = true;
        this.rescuePending = true;
      }
    } else {
      stats.combo++;
      stats.maxCombo = Math.max(stats.combo, stats.maxCombo);
      stats.heat = clamp(stats.heat + 0.45, 0, 100);
      this.chargeFocus(grade);
      if (!tail) stats.offsets.push(offset * 1000);
      if (grade === 'perfect' && this.owned.includes('focus') && !this.focusPhrases.has(note.p)) {
        this.focusPhrases.add(note.p);
        stats.build += 80;
      }
    }
    if (tail) {
      note.holding = false;
      note.done = true;
      if (grade !== 'miss' && this.owned.includes('sleeve') &&
          ['perfect', 'great'].includes(note.head) && ['perfect', 'great'].includes(grade)) stats.marks++;
    } else if (note.kind !== 'hold') note.done = true;
    if (record) this.events.push({ id: note.id, j: grade, tail, t: at, dt: offset });
    const milestone = grade !== 'miss' && [10, 25, 50, 100].includes(stats.combo) ? stats.combo : null;
    const timing = offset < -0.015 ? 'early' : offset > 0.015 ? 'late' : 'on-time';
    const holdDuration = note.kind === 'hold' ? Math.max(0, note.end - note.t) : 0;
    const heldFor = tail && note.startedAt !== null ? Math.max(0, at - note.startedAt) : 0;
    const judgementEvent = {
      lane: note.lane, grade, kind: tail ? 'release' : note.kind, combo: stats.combo, time: at,
      action: tail ? (source === 'auto-release' ? 'hold-auto-release' : 'hold-release') : 'judgement',
      outcome: grade === 'miss' ? 'miss' : 'hit', nodeId: note.id, phraseId: note.p, tail,
      source, offsetMs: offset * 1000, timing,
      perfectWindowMs: tail ? (note.release ? 65 : 160) : 60,
      maxWindowMs: tail ? (note.release ? (this.assist ? 220 : 170) : null) : (this.assist ? 210 : 155),
      holdMode: note.kind === 'hold' ? (note.release ? 'timed-release' : 'sustain') : null,
      milestone,
      ...(note.kind === 'hold' ? {
        heldMs: heldFor * 1000,
        holdProgress: tail && holdDuration ? clamp(heldFor / holdDuration, 0, 1) : null,
      } : {}),
    };
    this.onEvent(judgementEvent);
    this.settlePhrase(note.p, at);
    const feverNow = stats.combo >= 20 && stats.heat >= 80;
    if (feverNow && !this.fever) stats.feverCount++;
    this.fever = feverNow;
  }

  settlePhrase(phrase, at) {
    if (this.settled.has(phrase)) return;
    const phraseNotes = this.notes.filter(note => note.p === phrase);
    if (!phraseNotes.every(note => note.done)) return;
    this.settled.add(phrase);
    const stats = this.stats;
    const success = !this.bad.has(phrase);
    const beforeHeat = stats.heat;
    const rescueConsumed = this.rescuePending && success;
    const rescueRequested = rescueConsumed ? 15 : 0;
    const previousPhraseStreak = Number(stats.phraseStreak) || 0;
    let phraseHeat = 0;
    if (success) {
      stats.phrases++;
      stats.phraseStreak = previousPhraseStreak + 1;
      stats.maxPhraseStreak = Math.max(Number(stats.maxPhraseStreak) || 0, stats.phraseStreak);
      phraseHeat = 5 + Math.min(4, stats.phraseStreak - 1);
      if (this.owned.includes('phrase')) stats.marks++;
      // 定场兑现：五秒窗口内成句给出构筑奖励，窗口自动关闭。
      if (this.focusActive && at <= this.focusUntil) {
        stats.build += 300;
        this.focusActive = false;
        this.onEvent({
          lane: phraseNotes.at(-1).lane, grade: 'perfect', kind: 'focus-cashed', combo: stats.combo, time: at,
          action: 'focus-cashed', outcome: 'rewarded', phraseId: phrase, buildGain: 300,
        });
      }
    } else {
      stats.phraseStreak = 0;
    }
    if (success) this.rescuePending = false;
    const afterPhraseHeat = clamp(beforeHeat + phraseHeat, 0, 100);
    stats.heat = clamp(afterPhraseHeat + rescueRequested, 0, 100);
    const rescueHeat = stats.heat - afterPhraseHeat;
    const heatDelta = stats.heat - beforeHeat;
    const failedNodes = phraseNotes.reduce((total, note) =>
      total + Number(note.head === 'miss') + Number(note.kind === 'hold' && note.tail === 'miss'), 0);
    const phraseEvent = {
      lane: phraseNotes.at(-1).lane, grade: success ? 'perfect' : 'miss',
      kind: success ? 'phrase' : 'phrase-break', combo: stats.combo, time: at,
      action: 'phrase-settled', outcome: success ? 'success' : 'break', phraseId: phrase,
      phraseStreak: stats.phraseStreak, previousPhraseStreak, failedNodes,
      heatDelta, momentumHeat: success ? afterPhraseHeat - beforeHeat : 0,
      rescueConsumed, rescueApplied: rescueHeat > 0, rescueHeat,
    };
    if (success && rescueHeat > 0) {
      this.onEvent({
        lane: phraseEvent.lane, grade: 'good', kind: 'recovery', combo: stats.combo, time: at,
        action: 'rescue-recovery', outcome: 'recovered', phraseId: phrase,
        source: 'phrase-settlement', heatDelta: rescueHeat,
      });
    }
    this.onEvent(phraseEvent);
    if (!success && rescueHeat > 0) {
      this.onEvent({
        lane: phraseEvent.lane, grade: 'good', kind: 'recovery', combo: stats.combo, time: at,
        action: 'rescue-recovery', outcome: 'recovered', phraseId: phrase,
        source: 'phrase-settlement', heatDelta: rescueHeat,
      });
    }
    if (phrase === this.phraseIds.at(-1)) {
      if (this.encore && success) stats.build += 800;
      if (this.owned.includes('finale')) {
        stats.build += stats.marks * 400;
        stats.marks = 0;
      }
    }
  }

  press(lane, pointer, at) {
    if (this.finished || this.pointers.has(pointer)) return false;
    const held = this.notes.find(note => note.holding && note.regrab && note.lane === lane);
    if (held) {
      if (at > (held.grace ?? Infinity)) {
        this.emit(held, 'miss', true, at, at - held.end, true, 'regrab-timeout');
      } else {
        held.regrab = false;
        held.pointer = pointer;
        this.pointers.set(pointer, held);
        this.onEvent({
          lane: held.lane, grade: 'good', kind: 'hold-regrab', combo: this.stats.combo, time: at,
          action: 'hold-regrab', outcome: 'recovered', nodeId: held.id, phraseId: held.p,
          source: 'input',
        });
        return true;
      }
    }
    if ([...this.pointers.values()].some(note => note?.lane === lane)) return false;
    const window = this.assist ? 0.21 : 0.155;
    const note = this.notes.find(note => note.head === null && note.lane === lane && Math.abs(note.t - at) <= window);
    if (!note) return false;
    this.emit(note, judge(at - note.t, this.assist), false, at, at - note.t);
    if (note.kind === 'hold') {
      note.holding = true;
      note.startedAt = at;
      note.pointer = pointer;
      this.pointers.set(pointer, note);
    }
    return true;
  }

  release(pointer, at, cancel = false) {
    const note = this.pointers.get(pointer);
    this.pointers.delete(pointer);
    if (!note?.holding || this.finished) return;
    const delta = at - note.end;
    let grade;
    if (cancel) grade = 'miss';
    else if (!note.release) grade = at >= note.end - 0.16 ? 'perfect' : 'miss';
    else grade = Math.abs(delta) <= 0.065 ? 'perfect' : Math.abs(delta) <= 0.12 ? 'great' :
      Math.abs(delta) <= (this.assist ? 0.22 : 0.17) ? 'good' : 'miss';
    this.emit(note, grade, true, at, delta, true, cancel ? 'cancel' : 'input');
  }

  suspend() {
    for (const note of this.notes.filter(note => note.holding)) {
      note.regrab = true;
      note.pointer = null;
    }
    this.pointers.clear();
  }

  resume(at) {
    for (const note of this.notes.filter(note => note.holding)) {
      note.grace = at + 0.5;
      this.onEvent({
        lane: note.lane, grade: 'good', kind: 'hold-recovery', combo: this.stats.combo, time: at,
        action: 'hold-resume-grace', outcome: 'recovered', nodeId: note.id, phraseId: note.p,
        source: 'resume', graceMs: 500,
      });
    }
  }

  update(at) {
    if (this.finished) return;
    this.lastTime = at;
    this.expireFocus(at);
    for (const note of this.notes) {
      if (note.head === null && at > note.t + (this.assist ? 0.21 : 0.155)) {
        this.emit(note, 'miss', false, at, at - note.t, true, 'timeout');
        if (note.kind === 'hold') this.emit(note, 'miss', true, at, at - note.end, true, 'timeout');
      }
      if (!note.holding) continue;
      if (note.regrab) {
        if (at > (note.grace ?? Infinity)) {
          this.emit(note, 'miss', true, at, at - note.end, true, 'regrab-timeout');
          this.pointers.delete(note.pointer);
        }
        continue;
      }
      if (at > note.end + (note.release ? (this.assist ? 0.22 : 0.17) : 0)) {
        const grade = note.release ? 'miss' : 'perfect';
        const source = note.release ? 'timeout' : 'auto-release';
        this.emit(note, grade, true, at, note.release ? at - note.end : 0, true, source);
        this.pointers.delete(note.pointer);
      }
    }
    if (at > this.length + 0.3) {
      // Every planned node must settle, including corrupted/missing input streams.
      for (const note of this.notes) {
        if (note.head === null) this.emit(note, 'miss', false, at, at - note.t, true, 'auto-complete');
        if (note.kind === 'hold' && note.tail === null) this.emit(note, 'miss', true, at, at - note.end, true, 'auto-complete');
      }
      this.finished = true;
      this.pointers.clear();
      this.stats.completed++;
    }
  }

  replay(event) {
    const note = this.notes[event.id];
    if (!note) return;
    this.emit(note, event.j, event.tail, event.t, event.dt || 0, false, 'replay');
    if (note.kind === 'hold' && !event.tail && event.j !== 'miss') {
      note.holding = true;
      note.startedAt = event.t;
    }
  }
}

export const EVENTS = DECISIONS;
export { ENDINGS };

export function ending(state) {
  return resolveEnding(state);
}
