export const VERSION = '4.0.0';
export const RULE = 'zsyx4-bgm1';
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'challenge'];
export const GRADES = { perfect: 1, great: 0.78, good: 0.48, miss: 0 };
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
    offsets: [], completed: 0, feverCount: 0,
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
];

export function offers(seed, round, owned) {
  const available = CARDS.filter(card => card.id === 'encore' || !owned.includes(card.id));
  const next = random(seed + round * 12345);
  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [available[i], available[j]] = [available[j], available[i]];
  }
  return available.slice(0, 3);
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
    ...note, id, head: null, tail: null, done: false, holding: false,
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
    this.focus = new Set();
    this.events = [];
    this.rescueUsed = false;
    this.rescuePending = false;
    this.encore = encore;
    this.finished = false;
    this.lastTime = -2;
    this.fever = false;
  }

  emit(note, grade, tail = false, at = this.lastTime, offset = 0, record = true) {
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
      if (!tail) stats.offsets.push(offset * 1000);
      if (grade === 'perfect' && this.owned.includes('focus') && !this.focus.has(note.p)) {
        this.focus.add(note.p);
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
    this.onEvent({ lane: note.lane, grade, kind: tail ? 'release' : note.kind, combo: stats.combo, time: at });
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
    if (success) {
      stats.phrases++;
      stats.heat = clamp(stats.heat + 5 + (this.rescuePending ? 15 : 0), 0, 100);
      this.rescuePending = false;
      if (this.owned.includes('phrase')) stats.marks++;
      this.onEvent({ lane: phraseNotes.at(-1).lane, grade: 'perfect', kind: 'phrase', combo: stats.combo, time: at });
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
      held.regrab = false;
      held.pointer = pointer;
      this.pointers.set(pointer, held);
      return true;
    }
    if ([...this.pointers.values()].some(note => note?.lane === lane)) return false;
    const window = this.assist ? 0.21 : 0.155;
    const note = this.notes.find(note => note.head === null && note.lane === lane && Math.abs(note.t - at) <= window);
    if (!note) return false;
    this.emit(note, judge(at - note.t, this.assist), false, at, at - note.t);
    if (note.kind === 'hold') {
      note.holding = true;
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
    this.emit(note, grade, true, at, delta);
  }

  suspend() {
    for (const note of this.notes.filter(note => note.holding)) {
      note.regrab = true;
      note.pointer = null;
    }
    this.pointers.clear();
  }

  resume(at) {
    for (const note of this.notes.filter(note => note.holding)) note.grace = at + 0.5;
  }

  update(at) {
    if (this.finished) return;
    this.lastTime = at;
    for (const note of this.notes) {
      if (note.head === null && at > note.t + (this.assist ? 0.21 : 0.155)) {
        this.emit(note, 'miss', false, at);
        if (note.kind === 'hold') this.emit(note, 'miss', true, at);
      }
      if (!note.holding) continue;
      if (note.regrab && at > (note.grace ?? Infinity)) this.emit(note, 'miss', true, at);
      else if (at > note.end + (note.release ? (this.assist ? 0.22 : 0.17) : 0)) {
        this.emit(note, note.release ? 'miss' : 'perfect', true, at);
        this.pointers.delete(note.pointer);
      }
    }
    if (at > this.length + 0.3) {
      // Every planned node must settle, including corrupted/missing input streams.
      for (const note of this.notes) {
        if (note.head === null) this.emit(note, 'miss', false, at);
        if (note.kind === 'hold' && note.tail === null) this.emit(note, 'miss', true, at);
      }
      this.finished = true;
      this.pointers.clear();
      this.stats.completed++;
    }
  }

  replay(event) {
    const note = this.notes[event.id];
    if (!note) return;
    this.emit(note, event.j, event.tail, event.t, event.dt || 0, false);
    if (note.kind === 'hold' && !event.tail && event.j !== 'miss') note.holding = true;
  }
}

export const EVENTS = [
  { title: '序 / 开锣之前', who: 'sister', text: '梅园戏台今夜演原创小戏《月下折梅》。师姐嗓音沙哑，班主望向刚入班半年的你。这一折，谁来接？',
    choices: [['我来接，师姐在侧幕帮我提着。', '主动担当', 2, 1], ['陪师姐再走一遍，再一起上台。', '共同排练', 1, 0], ['听班主安排，我先做好自己的事。', '听从安排', -1, 1]] },
  { title: '幕间 / 水袖去了哪里', who: 'sister', text: '第一折落幕，备用水袖不见了。有人说看见师姐拿着它去了后院。你会怎样做？',
    choices: [['当面问师姐，先听她解释。', '坦诚沟通', 2, 0], ['直接告诉班主，请班主处理。', '交给班主', -2, 1], ['先用旧水袖，演完再问。', '稳住演出', 0, 0]] },
  { title: '压轴之前 / 最后一场琴', who: 'master', text: '班主告诉你，今晚操琴的许先生，演完这一场便要封琴。压轴这一折，怎么演？',
    choices: [['请许先生先独奏，我以身段相和。', '让出光彩', 1, 2], ['照常演完，稳稳当当交出这一折。', '稳妥完成', 0, 0], ['把唱还给师姐，我来做身段。', '需要信任至少2', 3, 1]] },
];

export function ending(state) {
  return state.trust >= 4 && state.boss >= 2 ? 'full' : state.trust <= 0 ? 'side' : 'rush';
}
export const ENDINGS = {
  full: ['并肩谢幕', '大幕落下。师姐与你并肩，班主把下一场戏单交到你手里。掌声之外，你们重新建立了信任。'],
  rush: ['救场谢幕', '戏终于演完。侧幕的同伴向你点头，班主说，救下来了，往后的路还长。'],
  side: ['侧幕谢幕', '压轴由同伴接演，你在侧幕帮衬。今晚的选择，将留在下一场戏里。'],
};
