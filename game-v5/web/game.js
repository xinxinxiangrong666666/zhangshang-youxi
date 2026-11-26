/**
 * Story layer — ported from the 4.0 "最后一张戏单" build and re-wired onto
 * the 5.0 engine. Kept in its own module so the rhythm engine stays untouched
 * and every story rule is unit-testable without a browser.
 *
 * Differences from 4.0:
 *  - endings are reached by both the player's final choice AND the state path,
 *    so a route is never decided by a single button;
 *  - clues gate the "把秘密说开" route instead of merely decorating it;
 *  - the audience/clue survey is optional and never blocks the performance;
 *  - the gong-lore (接锣) warm-up grants build score only, never accuracy.
 */

const STORY = {
  title: '月下折梅',
  intro: '梅园戏台今夜演原创小戏《月下折梅》。师姐嗓音沙哑，班主把戏单递给你。你是替补阿棠，今夜第一次有机会站到台前。',
};

const CHARACTERS = {
  atang: { id: 'atang', name: '阿棠', role: '替补 / 票友出身', portrait: 'face1' },
  yunsheng: { id: 'yunsheng', name: '柳云笙', role: '师姐 / 青衣', portrait: 'npc0' },
  shenbo: { id: 'shenbo', name: '沈伯年', role: '班主', portrait: 'npc1' },
  xu: { id: 'xu', name: '许先生', role: '操琴前辈', portrait: 'npc1' },
};

/** Four clue cards. Each one changes what the third decision can even offer. */
const CLUES = [
  {
    id: 'sleeve', name: '补过的水袖', art: 'clue-cuff', face: 'face1',
    text: '袖口藏着一截新线。师姐拿走水袖，是为了补好脱线的袖口，不是阻止你登台。',
    short: '水袖被拿走，是为了修补。', trust: 1,
  },
  {
    id: 'bill', name: '戏单背面', art: 'clue-playbill-back', face: 'face2',
    text: '班主写着：许先生今晚最后一次操琴。压轴之后，旧戏班将暂停演出。你第一次知道，今晚不只是一次替演。',
    short: '今晚是许先生最后一次操琴。', courage: 1,
  },
  {
    id: 'gong', name: '侧幕的锣签', art: 'clue-cue-tag', face: 'face3',
    text: '锣签旁夹着师姐的字条：若我接不上，请让阿棠做身段，我在侧幕接锣。她早已给你留了位置。',
    short: '师姐希望与你共同完成压轴。', trust: 1,
  },
];

/**
 * Three story decisions. `choices` carry their own relation deltas so the
 * engine and the UI read the same numbers, and `requires` is evaluated
 * against the collected clues rather than a hardcoded index.
 */
const DECISIONS = [
  {
    id: 'open', title: '开锣前 · 谁来接这一折', speaker: 'yunsheng', portrait: 'npc0', face: 'face1',
    text: '梅园戏台开演在即。师姐柳云笙嗓音沙哑，班主把戏单递给你。',
    choices: [
      { id: 'take', text: '我来接。师姐，请在侧幕看着我。', hint: '主动登台 · 信任 +2 / 班主 +1', trust: 2, boss: 1, courage: 1, face: 'face3',
        reply: '你接过戏单。师姐替你理好袖口：“锣鼓还在，人就别慌。我在侧幕。”' },
      { id: 'together', text: '先陪师姐走一遍，再一起想办法。', hint: '共同准备 · 信任 +1', trust: 1, boss: 0, courage: 0, face: 'face1',
        reply: '你没有急着抢过戏单。师姐轻声说：“那先从收袖走起，咱们一起。”' },
      { id: 'obey', text: '我听班主安排，先把自己的事做好。', hint: '听从安排 · 信任 -1 / 班主 +1', trust: -1, boss: 1, courage: 0, face: 'face0',
        reply: '班主点头，师姐把话咽了回去。第一折仍由你顶上，你们之间却多了一点距离。' },
    ],
  },
  {
    id: 'sleeve', title: '幕间 · 水袖不见了', speaker: 'yunsheng', portrait: 'npc0', face: 'face2',
    text: '第一折落幕，备用水袖不见了。有人说看见师姐拿着它去了后院。你要怎样回应？',
    choices: [
      { id: 'ask', text: '当面问师姐，先听她解释。', hint: '坦诚对话 · 信任 +2 / 勇气 +1', trust: 2, boss: 0, courage: 1, face: 'face1',
        reply: '师姐摊开补好的袖口：“我怕你台上甩脱了，刚缝好。”你们终于把没说出口的话说开。' },
      { id: 'report', text: '先告诉班主，让班主来处理。', hint: '交给班主 · 信任 -2 / 班主 +1', trust: -2, boss: 1, courage: 0, face: 'face2',
        reply: '班主把师姐叫到一旁。事情没有耽误演出，但师姐没有再看你。' },
      { id: 'hide', text: '不追问，用旧水袖继续演。', hint: '维持演出 · 关系不变', trust: 0, boss: 0, courage: 0, face: 'face0',
        reply: '你把疑问压在心里。旧水袖还可以用，只是下一次抬手时，你仍会想起这件事。' },
    ],
  },
  {
    id: 'finale', title: '压轴之前 · 这次不按旧戏单走', speaker: 'shenbo', portrait: 'npc1', face: 'face2',
    text: '班主终于承认：许先生演完今晚就封琴，戏班也将暂歇。压轴是最后一次机会。',
    choices: [
      { id: 'truth', text: '把戏单背面的事说开，请大家共同谢幕。', hint: '需要「戏单背面」与另一条线索', trust: 1, boss: 0, courage: 2, face: 'face1',
        requires: state => state.clues.includes('bill') && state.clues.length >= 2,
        locked: '还需调查后台：至少两条线索，其中包含「戏单背面」',
        reply: '你没有替所有人作决定，而是把秘密交还给所有人。班主沉默片刻，亲手拉开了侧幕。' },
      { id: 'partner', text: '请师姐在侧幕接锣，我来完成身段。', hint: '需要信任 ≥ 2 · 共同完成', trust: 2, boss: 1, courage: 1, face: 'face1',
        requires: state => state.trust >= 2,
        locked: '师姐的信任还不够（需要 ≥ 2）',
        reply: '师姐握住锣签：“你起势，我接锣。最后这一折，我们一起。”' },
      { id: 'solo', text: '按原计划，由我独自挑起压轴。', hint: '独立承担 · 勇气 +2 · 压轴双指挑战', trust: 0, boss: 1, courage: 2, face: 'face3',
        reply: '你把戏单折好，走向上场门。班主没有再叮嘱，舞台上的每一个落点，都要由你自己接住。' },
      { id: 'yield', text: '把压轴让给前辈，我去侧幕帮衬。', hint: '选择退后 · 不等于失败', trust: 1, boss: 1, courage: 0, face: 'face0',
        reply: '你退到侧幕，接过道具和锣签。没有站在最亮的地方，也可以把一场戏托住。' },
    ],
  },
];

function newStory() {
  return { trust: 0, boss: 0, courage: 0, clues: [], choices: [], route: null, repaired: false };
}

function choiceById(decisionId, choiceId) {
  const decision = DECISIONS.find(item => item.id === decisionId);
  return decision?.choices.find(item => item.id === choiceId) || null;
}

/** Returns the applied choice, or null when the choice is locked/unavailable. */
function applyChoice(state, decisionId, choiceId) {
  const decision = DECISIONS.find(item => item.id === decisionId);
  if (!decision) return null;
  const choice = decision.choices.find(item => item.id === choiceId);
  if (!choice) return null;
  if (choice.requires && !choice.requires(state)) return null;
  state.trust += choice.trust;
  state.boss += choice.boss;
  state.courage += choice.courage;
  state.choices.push({ decision: decisionId, id: choice.id, text: choice.text, face: choice.face });
  if (decisionId === 'finale') state.route = choice.id;
  return choice;
}

function addClue(state, clueId) {
  const clue = CLUES.find(item => item.id === clueId);
  if (!clue || state.clues.includes(clueId)) return null;
  state.clues.push(clueId);
  state.trust += clue.trust || 0;
  state.courage += clue.courage || 0;
  return clue;
}

/**
 * Endings combine the final route with the accumulated relationship values.
 * The route is the player's explicit intent; the numbers decide whether the
 * stage can actually carry that intent, so a "cooperate" pick with no trust
 * left still lands on the solo/muted end rather than the warm one.
 */
const ENDINGS = {
  truth: {
    id: 'truth', name: '把秘密说开', subtitle: '你改变了整张戏单', face: 'face1', cast: 'ensemble',
    text: '你把最后一场演出的消息告诉了所有人。许先生没有独自收琴，班主、师姐与你共同走到幕前。暂停演出的决定没有被魔法取消，但下一次相聚，终于成了大家共同的约定。',
  },
  partner: {
    id: 'partner', name: '并肩谢幕', subtitle: '你改变了彼此的位置', face: 'face1', cast: 'duet',
    text: '你起势，师姐在侧幕接锣。最后一次收袖落定，师姐走到你身旁。你们没有争谁站在正中，而是把这一折完整地交给了台下。',
  },
  solo: {
    id: 'solo', name: '独挑一折', subtitle: '你选择了自己的登台', face: 'face3', cast: 'solo',
    text: '压轴由你独自完成。班主把写着你名字的新戏单交给你。掌声属于今晚，也提醒你：下一次登台，仍要自己承担每一个选择。',
  },
  side: {
    id: 'side', name: '侧幕余光', subtitle: '你选择托住别人的光', face: 'face0', cast: 'side',
    text: '你把压轴留给前辈，自己守在侧幕。谢幕时，你没有站在正中，但台上的每一次顺利转身，都有你在幕后接住。你选择的不是输赢，而是另一种参与。',
  },
};

function resolveEnding(state) {
  const route = state.route;
  if (route === 'truth') return state.clues.includes('bill') ? 'truth' : 'partner';
  if (route === 'partner') return state.trust >= 2 ? 'partner' : 'side';
  if (route === 'solo') return 'solo';
  if (route === 'yield') return state.boss >= 1 ? 'side' : 'side';
  // No finale choice recorded (e.g. an imported legacy replay): fall back to a
  // relationship-only judgement so old replays still resolve to an ending.
  if (state.trust >= 4 && state.boss >= 2) return 'partner';
  return state.trust <= 0 ? 'side' : 'solo';
}

/** Route → which build-archetype the stage leans on, used by the HUD. */
const ROUTE_META = {
  truth: { label: '公开戏单', tone: 'ensemble' },
  partner: { label: '并肩接锣', tone: 'duet' },
  solo: { label: '独挑压轴', tone: 'solo' },
  yield: { label: '侧幕帮衬', tone: 'side' },
};

/* --------------------------------------------------------- gong warm-up ---- */

const GONG_SEQUENCE = [0, 2, 1];

/** Award for clearing the optional 接锣 warm-up; build score only. */
const GONG_REWARD = 150;

/* ------------------------------------------------------------- decisions --- */

function routeOf(state) {
  return state?.route ? ROUTE_META[state.route] || null : null;
}

function decisionsFor(state) {
  return DECISIONS.map(decision => ({
    ...decision,
    choices: decision.choices.map(choice => ({
      ...choice,
      locked: Boolean(choice.requires && !choice.requires(state)),
    })),
  }));
}


const VERSION = '5.1.0';
const RULE = 'zsyx4-bgm1';
const DIFFICULTIES = ['easy', 'normal', 'hard', 'challenge'];
const GRADES = { perfect: 1, great: 0.78, good: 0.48, miss: 0 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function judge(offset, assist = false) {
  const error = Math.abs(offset);
  if (error <= 0.06) return 'perfect';
  if (error <= 0.105) return 'great';
  return error <= (assist ? 0.21 : 0.155) ? 'good' : 'miss';
}

function score(stats) {
  const accuracy = stats.count ? stats.sum / stats.count : 0;
  return { accuracy: accuracy * 100, score: Math.round(accuracy * 1000000) };
}

function newStats() {
  return {
    sum: 0, count: 0, perfect: 0, great: 0, good: 0, miss: 0,
    combo: 0, maxCombo: 0, heat: 45, marks: 0, build: 0, phrases: 0,
    phraseStreak: 0, maxPhraseStreak: 0, offsets: [], completed: 0, feverCount: 0,
  };
}

function random(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6d2b79f5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

const CARDS = [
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
function offers(seed, round, owned) {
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

function makeChart(song, difficulty = 'normal', encore = false) {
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

class RhythmEngine {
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

const EVENTS = DECISIONS;
function ending(state) {
  return resolveEnding(state);
}


const clamp01 = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const wallSeconds = () => {
  const clock = globalThis.performance;
  return typeof clock?.now === 'function' ? clock.now() / 1000 : Date.now() / 1000;
};

class AudioPlayer {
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



const stageClamp = (value, min, max) => Math.max(min, Math.min(max, value));
const TAU = Math.PI * 2;
const THEMES = {
  moon: { shade: '#172a31', glow: '#b6d9d2', accent: '#d4ba7b', curtain: '#812f2c' },
  neon: { shade: '#281f3d', glow: '#f29cbd', accent: '#71d2cd', curtain: '#723045' },
  garden: { shade: '#203b32', glow: '#c4e0a5', accent: '#e7bd94', curtain: '#833c35' },
  city: { shade: '#2a2931', glow: '#e7b76f', accent: '#87bbb5', curtain: '#703137' },
  hero: { shade: '#312428', glow: '#f0b76c', accent: '#efcf8b', curtain: '#873027' },
  festival: { shade: '#42211d', glow: '#f4b968', accent: '#e8cf89', curtain: '#a22f28' },
  journey: { shade: '#233739', glow: '#c0d6bd', accent: '#e7ba80', curtain: '#763b30' },
};
const GRADE_COLOR = { perfect: '#ffe3a0', great: '#a9e9d5', good: '#e4ca99', miss: '#ba7770' };
const GRADE_TEXT = { perfect: '精准', great: '漂亮', good: '接住', miss: '失手' };
const EVENT_TEXT = { 'phrase-break': '断句', recovery: '回稳', 'hold-regrab': '接回', 'hold-recovery': '续按' };
const STAGE_KEYS = ['D', 'F', 'J', 'K'];
const POSE_STEPS = { blade: [0, 1, 2, 4], fan: [0, 2, 1, 4], sleeve: [0, 9, 8, 10] };
const LEGACY_POSES = Array.from({ length: 8 }, (_, i) => ({ asset: `pose${i}` }));

// 提亮改走 'screen' + 暖灰：暗部抬升、高光不触顶。旧的 'lighter' + '#fff2d8' 是纯加法，
// 1.4 档实测把演员区 51% 的像素糊成纯白（中位亮度 250.7），帷幕与剪影全被洗掉。
// 'screen' 是 canvas2d 的标准合成模式，但实现不支持时会静默退化成 source-over
// （把舞台糊成一块实心色），所以必须探测一次并回落到旧算法。
const SCREEN_OK = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas').getContext('2d');
    probe.globalCompositeOperation = 'screen';
    return probe.globalCompositeOperation === 'screen';
  } catch { return false; }
})();

// Keep live feedback in the same arrays so ordinary frames do not allocate copies.
function retainLive(items, wall, lifetime) {
  let write = 0;
  for (let read = 0; read < items.length; read++) {
    const item = items[read];
    if (wall - item.wall < (lifetime || item.life)) items[write++] = item;
  }
  items.length = write;
}

function rounded(ctx, x, y, width, height, radius) {
  if (width <= 0 || height <= 0) return false;
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  return true;
}

function itemTime(item) {
  if (typeof item === 'number') return item;
  return Number(item?.t ?? item?.time ?? item?.start ?? item?.seconds);
}

// Return the last item at or before time, including exact beat boundaries.
function previousIndex(items, time) {
  let left = 0;
  let right = items.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (itemTime(items[mid]) <= time) left = mid + 1;
    else right = mid;
  }
  return left - 1;
}

function cover(ctx, image, width, height) {
  if (!image) return;
  const scale = Math.max(width / image.width, height / image.height);
  ctx.drawImage(image, (width - image.width * scale) / 2,
    (height - image.height * scale) / 2, image.width * scale, image.height * scale);
}

function energySeries(song) {
  const source = song?.energy ?? song?.envelope ?? song?.waveform ?? song?.peaks;
  if (Array.isArray(source)) return { values: source, duration: song.length || song.duration };
  if (source && Array.isArray(source.values ?? source.samples)) {
    return {
      values: source.values ?? source.samples,
      interval: source.interval ?? source.step ?? source.hopSeconds,
      duration: source.duration ?? song.length ?? song.duration,
    };
  }
  if (Array.isArray(song?.beats) && song.beats.some(beat => Number.isFinite(beat?.energy))) {
    return { values: song.beats };
  }
  return null;
}

function energyAt(series, time) {
  const values = series?.values;
  if (!values?.length || time < 0) return null;
  if (typeof values[0] === 'object') {
    const index = previousIndex(values, time);
    const item = values[index];
    const value = item?.energy ?? item?.value ?? item?.v ?? item?.rms ?? item?.amplitude;
    return Number.isFinite(value) ? stageClamp(value, 0, 1) : null;
  }
  const interval = Number(series.interval) || Number(series.duration) / values.length;
  if (!(interval > 0)) return null;
  const index = Math.floor(time / interval);
  if (index < 0 || index >= values.length) return null;
  return Number.isFinite(values[index]) ? stageClamp(values[index], 0, 1) : null;
}

class TheatreRenderer {
  constructor({ stageCanvas, fieldCanvas, assets = {}, characters = [], lowMotion = false }) {
    this.stageCanvas = stageCanvas;
    this.fieldCanvas = fieldCanvas;
    this.stage = stageCanvas.getContext('2d');
    this.field = fieldCanvas.getContext('2d');
    this.assets = assets;
    this.characters = characters;
    this.lowMotion = Boolean(lowMotion);
    this.images = new Map();
    this.spriteCache = new WeakMap();
    this.background = null;
    this.energySong = null;
    this.energyData = null;
    this.missing = new Set();
    this.effects = [];
    this.particles = [];
    this.ribbons = [];
    this.gesture = null;
    this.pendingGesture = null;
    this.celebration = null;
    this.focusFx = null;
    this.currentPose = null;
    this.previousPose = null;
    this.poseAt = 0;
    this.characterId = null;
    this.lastWall = 0;
    this.wasFever = false;
    this.drawCount = 0;
    this.theme = 'moon';
    this.sizes = { stage: { width: 0, height: 0 }, field: { width: 0, height: 0 } };
    this.loading = null;
  }

  ready() {
    if (this.loading) return this.loading;
    const keys = new Set(['stage', ...Array.from({ length: 8 }, (_, i) => `pose${i}`)]);
    for (const key of Object.keys(this.assets)) {
      if (key.startsWith('actor-') || key.startsWith('fx-')) keys.add(key);
    }
    for (const character of this.characters) {
      for (const pose of character.poses || []) keys.add(pose.asset);
    }
    this.loading = Promise.all([...keys].filter(key => this.assets[key]).map(key => new Promise(resolve => {
      const image = new Image();
      image.onload = () => {
        this.images.set(key, image);
        if (key === 'stage') this.background = null;
        resolve();
      };
      image.onerror = () => {
        console.warn(`TheatreRenderer: failed to load image ${key}`, this.assets[key]);
        this.missing.add(key);
        resolve();
      };
      image.src = this.assets[key];
    }))).then(() => {
      // Crop transparent sheet margins once, preserving a common bottom-centre anchor.
      for (const character of this.characters) {
        for (const pose of character.poses || []) this.sprite(pose);
      }
      return this;
    });
    return this.loading;
  }

  resize() {
    const ratio = stageClamp(Number(globalThis.devicePixelRatio) || 1, 1, 2);
    for (const [name, canvas, ctx] of [
      ['stage', this.stageCanvas, this.stage], ['field', this.fieldCanvas, this.field],
    ]) {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(0, rect.width);
      const height = Math.max(0, rect.height);
      this.sizes[name] = { width, height };
      if (!width || !height) continue;
      const pixelWidth = Math.max(1, Math.round(width * ratio));
      const pixelHeight = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }

  setMotion(low) {
    this.lowMotion = Boolean(low);
    if (this.lowMotion) {
      this.particles.length = 0;
      this.ribbons.length = 0;
    }
  }

  emit(event) {
    const wall = Number.isFinite(event.wall) ? event.wall : this.lastWall;
    const lane = stageClamp(Math.floor(Number(event.lane) || 0), 0, 3);
    const grade = GRADE_COLOR[event.grade] ? event.grade : 'good';
    const kind = event.kind || 'tap';
    // 定场 is a HUD state, not a note judgement: it must not flash a lane,
    // restart the pose or spawn hit particles.
    if (kind === 'focus') this.focusFx = { wall };
    if (kind === 'focus' || kind === 'focus-cashed') return;
    const effect = { lane, grade, kind, wall, combo: Number(event.combo) || 0 };
    this.effects.push(effect);
    if (this.effects.length > 32) this.effects.splice(0, this.effects.length - 32);
    // Phrase and recovery notifications are not additional note judgements.
    if (EVENT_TEXT[kind]) return;
    if (kind === 'phrase' && this.gesture?.kind === 'release' && wall - this.gesture.wall < 0.2) {
      this.pendingGesture = { ...effect, wall: this.gesture.wall + 0.32 };
    } else {
      this.gesture = effect;
      this.pendingGesture = null;
    }
    if (grade !== 'miss' && [10, 25, 50, 100].includes(effect.combo)) {
      this.celebration = { text: `${effect.combo} 连击`, wall, kind: 'combo' };
    }
    if (grade !== 'miss' && (kind === 'phrase' || kind === 'cheng')) {
      const secondary = this.celebration?.kind === 'combo' && wall - this.celebration.wall < 0.2
        ? this.celebration.text : '';
      this.celebration = { text: this.theme === 'hero' ? '英姿' : '成势', secondary, wall, kind: 'phrase' };
    }
    if (this.lowMotion || grade === 'miss') return;
    const count = kind === 'phrase' || kind === 'cheng' ? 16 : kind === 'heavy' ? 11 : grade === 'good' ? 3 : 7;
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * (1.1 + Math.random() * 0.8);
      const speed = 0.10 + Math.random() * 0.22;
      this.particles.push({
        wall, lane, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.55, size: 1 + Math.random() * 2.2,
        color: i % 4 === 0 ? '#d98877' : GRADE_COLOR[grade], petal: i % 4 === 0,
      });
    }
    if (this.particles.length > 80) this.particles.splice(0, this.particles.length - 80);
    if (['hold', 'release', 'phrase', 'cheng'].includes(kind)) {
      this.ribbons.push({ wall, kind, lane });
      if (this.ribbons.length > 16) this.ribbons.shift();
    }
  }

  draw(state) {
    if (!state) return;
    const wall = Number.isFinite(state.wall) ? state.wall : this.lastWall;
    this.lastWall = wall;
    const time = Number.isFinite(state.time) ? state.time : 0;
    if (this.pendingGesture && wall >= this.pendingGesture.wall) {
      this.gesture = this.pendingGesture;
      this.pendingGesture = null;
    }
    const beats = state.song?.beats || [];
    const beatIndex = previousIndex(beats, time);
    const elapsed = beatIndex >= 0 ? time - itemTime(beats[beatIndex]) : Infinity;
    const beat = !this.lowMotion && elapsed >= 0 ? Math.exp(-elapsed * 6) : 0;
    const sections = state.song?.sections || [];
    const sectionIndex = previousIndex(sections, time);
    const section = sectionIndex >= 0 ? sections[sectionIndex] : null;
    const theme = section?.theme || state.song?.theme || 'moon';
    this.theme = THEMES[theme] ? theme : 'moon';
    if (state.fever && !this.wasFever) {
      const recent = this.celebration && wall - this.celebration.wall < 0.3 ? this.celebration : null;
      this.celebration = { text: '满堂喝彩', secondary: recent?.secondary || (recent?.kind === 'combo' ? recent.text : ''), wall, kind: 'fever' };
    }
    this.wasFever = Boolean(state.fever);
    // A frame timestamp may precede an event emitted during that same frame.
    retainLive(this.effects, wall, 1.2);
    retainLive(this.particles, wall, 0);
    retainLive(this.ribbons, wall, 1.1);
    if (this.celebration && wall - this.celebration.wall > 1.7) this.celebration = null;
    this.drawCount++;
    this.drawStage(state, wall, time, beat, section);
    this.drawField(state, wall, time);
  }

  poseFor(state, wall, beat) {
    const character = state.character || this.characters[0];
    const poses = character?.poses?.length ? character.poses : LEGACY_POSES;
    const style = character?.style || 'sleeve';
    const count = poses.length;
    const gesture = this.gesture;
    const age = gesture ? wall - gesture.wall : Infinity;
    const held = (state.notes || []).find(note => note.holding);
    let index = 0;
    if (gesture && age >= 0 && age < (gesture.kind === 'phrase' || gesture.kind === 'cheng' ? 1.05 : 0.62)) {
      if (gesture.grade === 'miss') index = count - 1;
      else if (gesture.kind === 'release') index = age < 0.24 ? count - 2 : count - 1;
      else if (gesture.kind === 'phrase' || gesture.kind === 'cheng') index = age < 0.26 ? 2 : 3;
      else if (gesture.kind === 'hold') index = age < 0.22 ? (style === 'sleeve' && count >= 8 ? 5 : 1) : 2;
      else if (gesture.kind === 'heavy') index = style === 'blade' ? 3 : style === 'sleeve' ? 11 : 4;
      else index = style === 'fan' ? 2 : style === 'blade' ? 1 + gesture.lane % 3 : 1 + gesture.lane % 2;
    } else if (held) {
      const progress = stageClamp((state.time - held.t) / Math.max(0.01, held.end - held.t), 0, 1);
      index = progress < 0.2 ? 1 : progress < 0.75 ? 2 : count - 2;
    } else if (!this.lowMotion && state.phase === 'playing') {
      const beats = state.song?.beats || [];
      const beatIndex = previousIndex(beats, state.time);
      const notes = state.notes || [];
      const noteIndex = previousIndex(notes, state.time);
      const phrase = noteIndex >= 0 ? Number(notes[noteIndex].p) || 0 : 0;
      const step = Math.max(0, Math.floor(beatIndex / 2)) + phrase;
      index = (POSE_STEPS[style] || POSE_STEPS.sleeve)[step % 4];
    }
    index = stageClamp(index, 0, count - 1);
    const id = character?.id || 'legacy-dan';
    if (id !== this.characterId) {
      this.characterId = id;
      this.currentPose = index;
      this.previousPose = null;
      this.poseAt = wall;
    } else if (index !== this.currentPose) {
      this.previousPose = this.currentPose;
      this.currentPose = index;
      this.poseAt = wall;
    }
    return { poses, index, character, held };
  }

  sprite(pose) {
    if (pose && this.spriteCache.has(pose)) return this.spriteCache.get(pose);
    const key = pose?.asset;
    let image = this.images.get(key);
    let crop = pose?.crop;
    if (!image) {
      if (key && !this.missing.has(key)) {
        console.warn(`TheatreRenderer: missing sprite ${key}, using legacy pose`);
        this.missing.add(key);
      }
      image = this.images.get(`pose${(this.currentPose || 0) % 8}`) || this.images.get('pose0');
      crop = null;
    }
    if (!image) return null;
    let [x, y, width, height] = crop || [0, 0, image.width, image.height];
    if (crop && width <= 1 && height <= 1) {
      x *= image.width; width *= image.width; y *= image.height; height *= image.height;
    }
    x = Math.floor(stageClamp(x, 0, image.width - 1));
    y = Math.floor(stageClamp(y, 0, image.height - 1));
    width = Math.floor(stageClamp(width, 1, image.width - x));
    height = Math.floor(stageClamp(height, 1, image.height - y));
    if (crop && typeof document !== 'undefined') {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, x, y, width, height, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height).data;
        let left = width, top = height, right = -1, bottom = -1;
        for (let py = 0; py < height; py++) {
          for (let px = 0; px < width; px++) {
            if (pixels[(py * width + px) * 4 + 3] <= 16) continue;
            left = Math.min(left, px); right = Math.max(right, px);
            top = Math.min(top, py); bottom = Math.max(bottom, py);
          }
        }
        if (right >= left && bottom >= top) {
          x += left; y += top;
          width = right - left + 1; height = bottom - top + 1;
        }
      } catch {
        // An unavailable or cross-origin canvas can still draw the original cell.
      }
    }
    const result = { image, x, y, width, height, normalized: Boolean(crop) };
    if (pose && this.images.has(key)) this.spriteCache.set(pose, result);
    return result;
  }

  drawSprite(ctx, sprite, width, height, opacity = 1, hero = false) {
    if (!sprite || opacity <= 0) return;
    const heroHeight = Math.max(0.35, Math.min(1, (height * 0.58 - 96) / 560));
    const maxHeight = hero ? heroHeight : sprite.normalized ? 0.78 : 0.88;
    const maxWidth = hero ? 1.15 : sprite.normalized ? 0.72 : 0.98;
    const scale = Math.min(width * maxWidth / sprite.width, height * maxHeight / sprite.height);
    const drawWidth = sprite.width * scale;
    const drawHeight = sprite.height * scale;
    const x = (width - drawWidth) / 2;
    const y = height * (hero ? 0.58 : 0.90) - drawHeight;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.drawImage(sprite.image, sprite.x, sprite.y, sprite.width, sprite.height, x, y, drawWidth, drawHeight);
    ctx.restore();
  }

  stageBackdrop(w, h) {
    const ratio = stageClamp(Number(globalThis.devicePixelRatio) || 1, 1, 2);
    const cached = this.background;
    if (cached && cached.width === w && cached.height === h && cached.theme === this.theme && cached.ratio === ratio) return cached.canvas;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(w * ratio));
    canvas.height = Math.max(1, Math.ceil(h * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const palette = THEMES[this.theme];
    ctx.fillStyle = palette.shade;
    ctx.fillRect(0, 0, w, h);
    cover(ctx, this.images.get('stage'), w, h);
    ctx.globalAlpha = 0.52;
    ctx.fillStyle = palette.shade;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    const light = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.max(w, h) * 0.62);
    light.addColorStop(0, palette.glow);
    light.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.23;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;

    // Each song owns a recognizable silhouette, all in the same paper-cut palette.
    ctx.save();
    ctx.strokeStyle = palette.glow;
    ctx.fillStyle = palette.accent;
    ctx.lineWidth = Math.max(1, w * 0.004);
    ctx.globalAlpha = 0.48;
    if (this.theme === 'moon' || this.theme === 'journey') {
      ctx.beginPath(); ctx.arc(w * 0.23, h * 0.32, Math.min(w, h) * 0.14, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = palette.glow;
      ctx.beginPath(); ctx.arc(w * 0.23, h * 0.32, Math.min(w, h) * 0.17, 0.3, 5.8); ctx.stroke();
    }
    if (this.theme === 'journey' || this.theme === 'garden') {
      ctx.fillStyle = palette.shade;
      ctx.globalAlpha = 0.72;
      ctx.beginPath(); ctx.moveTo(0, h * 0.78);
      ctx.lineTo(w * 0.15, h * 0.49); ctx.lineTo(w * 0.29, h * 0.72);
      ctx.lineTo(w * 0.42, h * 0.53); ctx.lineTo(w * 0.57, h * 0.76);
      ctx.lineTo(w * 0.72, h * 0.48); ctx.lineTo(w * 0.88, h * 0.72);
      ctx.lineTo(w, h * 0.57); ctx.lineTo(w, h * 0.89); ctx.lineTo(0, h * 0.89);
      ctx.closePath(); ctx.fill();
    }
    if (this.theme === 'neon') {
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = palette.accent;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.ellipse(w * 0.78, h * 0.37, w * (0.07 + i * 0.025), h * (0.19 + i * 0.055), 0, 0, TAU); ctx.stroke();
      }
      ctx.fillStyle = palette.glow;
      for (let i = 0; i < 5; i++) ctx.fillRect(w * (0.1 + i * 0.025), h * 0.23, Math.max(2, w * 0.006), h * (0.28 + i * 0.035));
    }
    if (this.theme === 'city') {
      ctx.fillStyle = '#171820'; ctx.globalAlpha = 0.74;
      for (let i = 0; i < 6; i++) {
        const x = i * w / 6;
        const roof = h * (0.52 + (i % 3) * 0.045);
        ctx.beginPath(); ctx.moveTo(x - w * 0.02, roof);
        ctx.lineTo(x + w * 0.08, roof - h * 0.08); ctx.lineTo(x + w * 0.17, roof);
        ctx.lineTo(x + w * 0.17, h * 0.9); ctx.lineTo(x, h * 0.9); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = palette.glow; ctx.globalAlpha = 0.65;
      for (let i = 0; i < 6; i++) ctx.fillRect(w * (0.055 + i / 6), h * 0.68, w * 0.018, h * 0.06);
    }
    if (this.theme === 'hero') {
      ctx.fillStyle = palette.accent; ctx.globalAlpha = 0.43;
      for (let side = -1; side <= 1; side += 2) {
        const x = w * (0.5 + side * 0.29);
        ctx.beginPath(); ctx.moveTo(x, h * 0.16); ctx.lineTo(x - side * w * 0.08, h * 0.44);
        ctx.lineTo(x, h * 0.39); ctx.lineTo(x - side * w * 0.1, h * 0.74);
        ctx.lineTo(x + side * w * 0.1, h * 0.4); ctx.lineTo(x + side * w * 0.03, h * 0.44);
        ctx.closePath(); ctx.fill();
      }
    }
    if (this.theme === 'festival' || this.theme === 'garden') {
      ctx.globalAlpha = 0.74;
      for (let i = 0; i < 5; i++) {
        const x = w * (0.1 + i * 0.2), y = h * (0.34 + (i % 2) * 0.12);
        if (this.theme === 'festival') {
          ctx.fillStyle = '#bf4932';
          ctx.beginPath(); ctx.ellipse(x, y, w * 0.035, h * 0.12, 0, 0, TAU); ctx.fill();
          ctx.strokeStyle = palette.accent; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x, y - h * 0.12); ctx.lineTo(x, 0); ctx.stroke();
        } else {
          ctx.fillStyle = palette.accent;
          for (let petal = 0; petal < 5; petal++) {
            const angle = petal * TAU / 5;
            ctx.beginPath(); ctx.ellipse(x + Math.cos(angle) * 5, y + Math.sin(angle) * 5, 4, 3, angle, 0, TAU); ctx.fill();
          }
        }
      }
    }
    ctx.restore();
    this.background = { canvas, width: w, height: h, theme: this.theme, ratio };
    return canvas;
  }

  drawStage(state, wall, time, beat, section) {
    const { width: w, height: h } = this.sizes.stage;
    if (!w || !h) return;
    const ctx = this.stage;
    const palette = THEMES[this.theme];
    const heat = stageClamp(Number(state.stats?.heat) || 0, 0, 100) / 100;
    const pose = this.poseFor(state, wall, beat);
    const latest = this.gesture;
    const age = latest ? wall - latest.wall : Infinity;
    const impact = latest && ['heavy', 'phrase', 'cheng'].includes(latest.kind) && latest.grade !== 'miss' && age >= 0 && age < 0.25;
    const shake = impact && !this.lowMotion ? Math.sin(age * 42) * (1 - age / 0.25) : 0;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(shake * Math.min(2, w * 0.015), shake * Math.min(1, h * 0.015));
    const backdrop = this.stageBackdrop(w, h);
    if (backdrop) ctx.drawImage(backdrop, 0, 0, w, h);
    else {
      ctx.fillStyle = palette.shade;
      ctx.fillRect(0, 0, w, h);
      cover(ctx, this.images.get('stage'), w, h);
    }
    const light = ctx.createRadialGradient(w * 0.5, h * 0.43, 0, w * 0.5, h * 0.43, h * 0.75);
    light.addColorStop(0, palette.glow);
    light.addColorStop(1, 'transparent');
    const sectionEnergy = stageClamp(Number(section?.energy) || 0, 0, 1);
    ctx.globalAlpha = 0.10 + heat * 0.06 + sectionEnergy * 0.06 + beat * 0.035;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    if (!this.lowMotion) {
      ctx.save();
      ctx.globalAlpha = 0.025 + sectionEnergy * 0.025 + (state.fever ? 0.035 : 0);
      ctx.fillStyle = palette.glow;
      for (const side of [-1, 1]) {
        const offset = Math.sin(wall * 0.4 + side) * w * 0.02;
        ctx.beginPath();
        ctx.moveTo(w * (0.5 + side * 0.28), 0);
        ctx.lineTo(w * (0.5 + side * 0.06) + offset, h * 0.88);
        ctx.lineTo(w * (0.5 + side * 0.3) + offset, h * 0.88);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    this.drawScenery(ctx, w, h, wall, heat, beat, palette);
    // 舞台层大特效：成势花框、收势水袖弧、定场聚光，均画在角色之后面。
    if (!this.lowMotion) {
      const drawBig = (key, age, life, widthFactor, alpha) => {
        const tex = this.images.get(key);
        if (!tex || age < 0 || age > life) return;
        const rw = w * widthFactor;
        const rh = rw * (tex.height / tex.width);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - age / life) * alpha;
        ctx.drawImage(tex, w / 2 - rw / 2, h * 0.56 - rh * 0.5, rw, rh);
        ctx.restore();
      };
      if (this.celebration?.kind === 'phrase') drawBig('fx-phrase-bloom', wall - this.celebration.wall, 0.9, 0.92, 0.38);
      if (this.gesture?.kind === 'release') drawBig('fx-sleeve-arc', wall - this.gesture.wall, 0.5, 0.78, 0.32);
      if (this.focusFx) drawBig('fx-spotlight', wall - this.focusFx.wall, 0.7, 0.7, 0.32);
      if (this.focusFx && wall - this.focusFx.wall > 0.7) this.focusFx = null;
    }
    this.drawRibbons(ctx, w, h, wall, pose.held, palette);
    const sprite = this.sprite(pose.poses[pose.index]);
    const previous = this.previousPose === null ? null : this.sprite(pose.poses[this.previousPose]);
    const transition = this.lowMotion || !previous ? 1 : stageClamp((wall - this.poseAt) / 0.12, 0, 1);
    const gait = this.lowMotion ? 0 : Math.sin(wall * 2.2) * Math.min(w * 0.012, 5);
    const lean = this.lowMotion ? 0 : Math.sin(wall * 1.55) * 0.012 + (impact ? shake * 0.01 : 0);
    ctx.save();
    // Route-driven staging: 侧幕帮衬 keeps the performer off centre and dimmed,
    // 并肩接锣 shares the frame, 公开戏单 lights the whole ensemble, 独挑压轴
    // stays dead centre with a tighter key light. Without this the story could
    // claim "you stepped to the wings" while the sprite never moved.
    const home = Boolean(state.home);
    const feet = home ? h * 0.58 : h * 0.90;
    const route = state.route || null;
    const offsetX = route === 'yield' || route === 'side' ? -w * 0.19 : route === 'partner' ? -w * 0.06 : 0;
    const scaleSprite = route === 'side' ? 0.82 : route === 'truth' ? 0.94 : 1;
    const dimSprite = route === 'side';
    ctx.translate(w / 2 + gait + offsetX, feet);
    ctx.rotate(lean);
    ctx.translate(-w / 2, -feet);
    if (scaleSprite !== 1) {
      ctx.translate(w / 2, feet);
      ctx.scale(scaleSprite, scaleSprite);
      ctx.translate(-w / 2, -feet);
    }
    if (dimSprite) ctx.globalAlpha = 0.82;
    if (previous && transition < 1) this.drawSprite(ctx, previous, w, h, 1 - transition, home);
    this.drawSprite(ctx, sprite, w, h, transition, home);
    ctx.restore();
    // The floor reflection uses only the existing sprite and is clipped to a shallow strip.
    if (sprite && !home) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, h * 0.90, w, h * 0.08);
      ctx.clip();
      ctx.translate(gait, h * 1.80);
      ctx.scale(1, -1);
      ctx.globalAlpha = 0.09;
      this.drawSprite(ctx, sprite, w, h);
      ctx.restore();
    }
    this.drawStageEffects(ctx, w, h, wall, palette);
    this.drawAudience(ctx, w, h, wall, heat);
    this.drawMusic(ctx, w, h, state.song, time, section, palette);
    ctx.restore();
    // Independent stage brightness, separate from "reduce effects": a player
    // may want a darker stage while keeping the hit feedback intact. Applied
    // after every layer (and outside the shake transform) so the performer,
    // effects and audience dim together instead of only the backdrop.
    if (Number.isFinite(state.bright) && Math.abs(state.bright - 1) > 0.02) {
      const dim = state.bright < 1;
      ctx.save();
      // 压暗：black multiply（线性缩放，暗部不被截断到 0）；
      // 提亮：screen + 暖灰 —— 暗部整体抬起（户外可读），高光保留余量。
      ctx.globalCompositeOperation = dim ? 'multiply' : SCREEN_OK ? 'screen' : 'lighter';
      ctx.fillStyle = dim ? '#000' : SCREEN_OK ? '#4a3f36' : '#fff2d8';
      ctx.globalAlpha = dim
        ? Math.min(1, 1 - state.bright)
        : Math.min(1, SCREEN_OK ? (state.bright - 1) / 0.4 : state.bright - 1);
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  drawScenery(ctx, w, h, wall, heat, beat, palette) {
    const sway = this.lowMotion ? 0 : Math.sin(wall * 0.85) * w * 0.009;
    ctx.fillStyle = palette.curtain;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side < 0 ? 0 : w, 0);
      ctx.scale(side < 0 ? 1 : -1, 1);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.14, 0);
      ctx.bezierCurveTo(w * 0.1 + sway, h * 0.16, w * 0.12, h * 0.29, 0, h * 0.39);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#deb96b88';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    for (let i = 0; i < 4; i++) {
      const x = w * (0.16 + i * 0.225) + sway * (i % 2 ? 1 : -1);
      const y = h * (0.052 + (i % 2) * 0.015);
      ctx.strokeStyle = '#d3b37d99';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = '#be5940';
      ctx.beginPath(); ctx.ellipse(x, y + 5, 5, 7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f1c878';
      ctx.globalAlpha = 0.42 + heat * 0.22 + beat * 0.1;
      ctx.beginPath(); ctx.ellipse(x, y + 5, 2, 5, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#140e0b';
    ctx.globalAlpha = 0.76;
    ctx.beginPath(); ctx.moveTo(w * 0.12, h * 0.78); ctx.lineTo(w * 0.88, h * 0.78);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = `${palette.accent}66`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.12, h * 0.78); ctx.lineTo(w * 0.88, h * 0.78);
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(w * (0.5 + i * 0.11), h * 0.78);
      ctx.lineTo(w * (0.5 + i * 0.22), h);
    }
    ctx.moveTo(0, h * 0.90); ctx.lineTo(w, h * 0.90);
    ctx.stroke();
    ctx.fillStyle = '#09070788';
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.895, w * 0.18, Math.max(3, h * 0.035), 0, 0, TAU); ctx.fill();
  }

  drawRibbons(ctx, w, h, wall, held, palette) {
    if (this.lowMotion) return;
    for (let i = 0; i < this.ribbons.length + (held ? 1 : 0); i++) {
      const ribbon = i < this.ribbons.length ? this.ribbons[i] : held;
      const alpha = ribbon === held ? 0.6 : 1 - Math.max(0, wall - ribbon.wall) / 1.1;
      const t = wall * 2.2 + ribbon.lane;
      ctx.save();
      ctx.globalAlpha = stageClamp(alpha, 0, 1) * 0.30;
      ctx.strokeStyle = palette.glow;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.13, h * (0.57 + 0.06 * Math.sin(t)));
      ctx.bezierCurveTo(w * 0.33, h * (0.28 + 0.06 * Math.cos(t)), w * 0.62, h * 0.78, w * 0.87, h * (0.42 + 0.05 * Math.sin(t)));
      ctx.bezierCurveTo(w * 0.68, h * 0.19, w * 0.38, h * 0.74, w * 0.18, h * 0.58);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawStageEffects(ctx, w, h, wall, palette) {
    for (const particle of this.particles) {
      const age = Math.max(0, wall - particle.wall);
      const alpha = 1 - age / particle.life;
      const x = w * (0.3 + particle.lane * 0.13 + particle.vx * age);
      const y = h * (0.72 + particle.vy * age - age * 0.035);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.translate(x, y);
      ctx.rotate(age * 3 + particle.lane);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, particle.size * (particle.petal ? 1.8 : 1), particle.size, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    const effect = this.effects.at(-1);
    if (effect) {
      const age = Math.max(0, wall - effect.wall);
      const alpha = stageClamp(1 - age / 0.8, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = GRADE_COLOR[effect.grade];
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px serif';
      ctx.fillText(EVENT_TEXT[effect.kind] || GRADE_TEXT[effect.grade], w * 0.16, h * 0.58);
      if (effect.grade !== 'miss' && ['heavy', 'phrase', 'cheng'].includes(effect.kind)) {
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        const arcAge = this.lowMotion ? 0 : Math.min(age, 0.4);
        ctx.arc(w * 0.5, h * 0.68, Math.min(w, h) * (0.18 + arcAge * 0.2), Math.PI * 1.04, Math.PI * 1.94);
        ctx.stroke();
      } else if (effect.grade === 'miss') {
        ctx.fillStyle = '#392025';
        ctx.globalAlpha = alpha * 0.32;
        ctx.beginPath(); ctx.ellipse(w * 0.15, h * 0.57, w * 0.1, h * 0.045, -0.12, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    if (this.celebration) {
      const age = wall - this.celebration.wall;
      const alpha = stageClamp(1 - Math.max(0, age - 1) / 0.7, 0, 1);
      ctx.save();
      ctx.translate(w * 0.84, h * 0.32);
      ctx.rotate(-0.1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#9e3027';
      ctx.strokeStyle = '#f4d38e';
      ctx.lineWidth = 2;
      if (rounded(ctx, -26, -24, 52, 48, 5)) { ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#ffe9b3';
      ctx.font = 'bold 14px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.celebration.text, 0, this.celebration.secondary ? -7 : 0, 46);
      if (this.celebration.secondary) {
        ctx.font = 'bold 10px serif';
        ctx.fillText(this.celebration.secondary, 0, 10, 46);
      }
      ctx.restore();
    }
  }

  drawAudience(ctx, w, h, wall, heat) {
    ctx.fillStyle = '#171010';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < 13; i++) {
      const x = w * (i + 0.5) / 13;
      const bob = this.lowMotion ? 0 : Math.sin(wall * (1.6 + heat) + i * 1.7) * heat * 2;
      const y = h * (0.972 - (i % 3) * 0.006) + bob;
      ctx.lineTo(x - w * 0.044, h);
      ctx.quadraticCurveTo(x - w * 0.04, y, x, y);
      ctx.quadraticCurveTo(x + w * 0.04, y, x + w * 0.044, h);
    }
    ctx.closePath();
    ctx.fill();
  }

  drawMusic(ctx, w, h, song, time, section, palette) {
    const title = section?.title ?? section?.name ?? section?.label;
    if (title) {
      ctx.fillStyle = '#f2dfb8';
      ctx.globalAlpha = 0.82;
      ctx.textAlign = 'left';
      ctx.font = '11px serif';
      ctx.fillText(String(title), w * 0.05, h * 0.14, w * 0.42);
      ctx.globalAlpha = 1;
    }
    if (song !== this.energySong) {
      this.energySong = song;
      this.energyData = energySeries(song);
    }
    const series = this.energyData;
    if (!series) return;
    ctx.save();
    ctx.fillStyle = palette.glow;
    ctx.globalAlpha = 0.65;
    const x = w * 0.06, y = h * 0.21, gap = Math.min(4, w * 0.012);
    for (let i = 0; i < 16; i++) {
      const level = energyAt(series, time - (15 - i) * 0.12);
      if (level === null) continue;
      const bar = 2 + level * Math.min(18, h * 0.07);
      ctx.fillRect(x + i * gap, y - bar, Math.max(1, gap - 1), bar);
    }
    ctx.restore();
  }

  drawField(state, wall, time) {
    const { width: w, height: h } = this.sizes.field;
    if (!w || !h) return;
    const ctx = this.field;
    const laneWidth = w / 4;
    const noteWidth = laneWidth * 0.78;
    const line = h * 0.80;
    const approach = 1.55 / stageClamp(Number(state.speed) || 1, 0.4, 2.5);
    const pixelsPerSecond = (line + 15) / approach;
    const yAt = value => line - (value - time) * pixelsPerSecond;
    ctx.clearRect(0, 0, w, h);
    const background = ctx.createLinearGradient(0, 0, 0, h);
    background.addColorStop(0, '#17100d');
    background.addColorStop(1, '#2a1b15');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    for (let lane = 0; lane < 4; lane++) {
      const x = lane * laneWidth;
      const pressed = Boolean(state.pressed?.[lane]);
      ctx.fillStyle = lane % 2 ? '#f3c98808' : '#f3c98812';
      ctx.fillRect(x + 1, 0, laneWidth - 2, line);
      let active = null;
      for (let i = this.effects.length - 1; i >= 0; i--) {
        const candidate = this.effects[i];
        if (candidate.lane === lane && wall - candidate.wall < 0.32) { active = candidate; break; }
      }
      const strength = active ? (1 - stageClamp((wall - active.wall) / 0.32, 0, 1)) * (active.grade === 'miss' ? 0.06 : 0.28) : 0;
      if (pressed || strength) {
        const glow = ctx.createLinearGradient(0, line, 0, line - Math.min(100, h * 0.3));
        glow.addColorStop(0, active?.grade === 'miss' ? '#ae6861' : '#e6c57d');
        glow.addColorStop(1, 'transparent');
        ctx.globalAlpha = (pressed ? 0.18 : 0) + strength;
        ctx.fillStyle = glow;
        ctx.fillRect(x + 2, line - Math.min(100, h * 0.3), laneWidth - 4, Math.min(100, h * 0.3));
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = '#b3915a35';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      const buttonY = line + Math.max(7, h * 0.025);
      const buttonHeight = Math.max(4, h - buttonY - 7);
      if (rounded(ctx, x + 5, buttonY + (pressed ? 2 : 0), laneWidth - 10, buttonHeight - (pressed ? 2 : 0), 8)) {
        ctx.fillStyle = pressed ? '#8b6940' : '#493226';
        ctx.fill();
        ctx.strokeStyle = pressed ? '#f1d390' : '#b18e5955';
        ctx.stroke();
      }
      ctx.fillStyle = pressed ? '#ffeac1' : '#d2b78d99';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(STAGE_KEYS[lane], x + laneWidth / 2, buttonY + buttonHeight / 2);
    }
    // 判定线随节拍呼吸：给玩家一个可预期的视觉拍点，不改变判定。
    if (!this.lowMotion) {
      const beats = state.song?.beats || [];
      const beatIndex = previousIndex(beats, time);
      const pulse = beatIndex >= 0 ? Math.max(0, 1 - (time - beats[beatIndex]) / 0.16) : 0;
      if (pulse > 0) {
        ctx.save();
        ctx.globalAlpha = 0.08 + pulse * 0.20;
        ctx.fillStyle = THEMES[this.theme]?.accent || '#e8c67d';
        ctx.fillRect(0, line - 1, w, 2);
        ctx.restore();
      }
    }
    // Keep hit light beneath notes and the highway fixed even while the stage moves.
    for (const effect of this.effects) {
      const age = Math.max(0, wall - effect.wall);
      if (age > 0.5) continue;
      const x = (effect.lane + 0.5) * laneWidth;
      const large = effect.kind === 'heavy' || effect.kind === 'phrase' || effect.kind === 'cheng';
      const radius = this.lowMotion ? 14 : 10 + age * (large ? 52 : 32);
      ctx.save();
      ctx.globalAlpha = (1 - age / 0.5) * (effect.grade === 'miss' ? 0.45 : 0.85);
      ctx.strokeStyle = GRADE_COLOR[effect.grade];
      ctx.lineWidth = large ? 3 : effect.grade === 'perfect' ? 2.6 : 1.5;
      ctx.beginPath(); ctx.ellipse(x, line, radius, Math.max(3, radius * 0.25), 0, 0, TAU); ctx.stroke();
      if (large && !this.lowMotion) {
        ctx.beginPath(); ctx.ellipse(x, line, radius * 0.68, Math.max(2, radius * 0.16), 0, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
    // 演出包命中贴图：短击用星芒、重拍用横斩，压在音符层下方；成势/收势/定场留在舞台层。
    if (!this.lowMotion) {
      for (const effect of this.effects) {
        if (effect.grade === 'miss') continue;
        const key = effect.kind === 'heavy' ? 'fx-heavy-slash'
          : effect.kind === 'cheng' ? 'fx-chord-ring'
          : effect.kind === 'tap' && effect.grade === 'perfect' ? 'fx-tap-star' : '';
        const tex = key ? this.images.get(key) : null;
        if (!tex) continue;
        const age = Math.max(0, wall - effect.wall);
        if (age > 0.38) continue;
        const x = (effect.lane + 0.5) * laneWidth;
        const rw = laneWidth * (effect.kind === 'heavy' ? 1.95 : effect.kind === 'cheng' ? 1.8 : 1.45);
        const rh = rw * (tex.height / tex.width);
        ctx.save();
        ctx.globalAlpha = (1 - age / 0.38) * 0.62;
        const top = effect.kind === 'heavy' ? line - rh * 0.72 : line - rh * 0.92;
        ctx.drawImage(tex, x - rw / 2, top, rw, rh);
        ctx.restore();
      }
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, line + 20); ctx.clip();
    const notes = state.notes || [];
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i];
      if ((note.done && !note.holding) || !Number.isFinite(note.t) || note.lane < 0 || note.lane > 3) continue;
      if (note.t - time > approach + 0.25) continue;
      const x = note.lane * laneWidth + (laneWidth - noteWidth) / 2;
      const y = note.holding ? line : yAt(note.t);
      if (note.kind === 'hold') {
        if (!Number.isFinite(note.end)) continue;
        const endY = yAt(note.end);
        if (endY > line + 30 || y < -30) continue;
        const top = Math.max(-20, endY);
        const bottom = Math.min(line + 20, y);
        if (bottom > top) {
          const body = ctx.createLinearGradient(0, top, 0, bottom);
          body.addColorStop(0, '#287d70bb');
          body.addColorStop(1, note.holding ? '#9aeacfdd' : '#57bba3dd');
          ctx.fillStyle = body;
          ctx.strokeStyle = '#b5f5dd';
          ctx.lineWidth = 1.5;
          if (rounded(ctx, x + noteWidth * 0.15, top, noteWidth * 0.7, bottom - top, 6)) { ctx.fill(); ctx.stroke(); }
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = '#d9fff0';
          ctx.fillRect(x + noteWidth * 0.47, top + 3, Math.max(2, noteWidth * 0.06), Math.max(0, bottom - top - 6));
          ctx.globalAlpha = 1;
        }
        if (endY >= -20 && endY <= line + 20) {
          if (note.release) {
            ctx.save(); ctx.translate(x + noteWidth / 2, endY); ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#327e6d'; ctx.strokeStyle = '#d0f6dc'; ctx.lineWidth = 1.5;
            if (rounded(ctx, -10, -10, 20, 20, 3)) { ctx.fill(); ctx.stroke(); }
            ctx.rotate(-Math.PI / 4);
            ctx.fillStyle = '#edfff2'; ctx.font = 'bold 12px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('收', 0, 1); ctx.restore();
          } else {
            ctx.fillStyle = '#a1e6ce';
            if (rounded(ctx, x + noteWidth * 0.2, endY - 3, noteWidth * 0.6, 6, 3)) ctx.fill();
          }
        }
        if (y >= -20 && y <= line + 20) {
          ctx.fillStyle = '#123d35';
          if (rounded(ctx, x - 2, y - 10, noteWidth + 4, 20, 9)) ctx.fill();
          ctx.fillStyle = note.holding ? '#b9f6dd' : '#61cbb0';
          ctx.strokeStyle = '#e2ffeb';
          ctx.lineWidth = 1.5;
          if (rounded(ctx, x, y - 8, noteWidth, 16, 7)) { ctx.fill(); ctx.stroke(); }
        }
      } else if (y > -25 && y < line + 25) {
        const cheng = note.kind === 'cheng';
        const heavy = note.kind === 'heavy';
        const height = cheng ? 24 : heavy ? 21 : 17;
        ctx.fillStyle = '#24120a';
        if (rounded(ctx, x - 2, y - height / 2 - 2, noteWidth + 4, height + 4, cheng ? 6 : 9)) ctx.fill();
        const fill = ctx.createLinearGradient(0, y - height / 2, 0, y + height / 2);
        fill.addColorStop(0, cheng ? '#f2b069' : '#fff1c4');
        fill.addColorStop(1, cheng ? '#a43227' : '#b6823d');
        ctx.fillStyle = fill;
        ctx.strokeStyle = cheng ? '#ffe6a5' : '#f8df9c99';
        if (rounded(ctx, x, y - height / 2, noteWidth, height, cheng ? 4 : 7)) { ctx.fill(); ctx.stroke(); }
        if (cheng) {
          ctx.fillStyle = '#fff1d5'; ctx.font = 'bold 12px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('成 势', x + noteWidth / 2, y, noteWidth - 4);
        } else if (heavy) {
          ctx.fillStyle = '#865c2e'; ctx.beginPath();
          ctx.moveTo(x + noteWidth / 2, y - 4); ctx.lineTo(x + noteWidth / 2 + 4, y);
          ctx.lineTo(x + noteWidth / 2, y + 4); ctx.lineTo(x + noteWidth / 2 - 4, y); ctx.fill();
        }
      }
    }
    ctx.restore();
    const lineGradient = ctx.createLinearGradient(0, 0, w, 0);
    lineGradient.addColorStop(0, '#9d773f88'); lineGradient.addColorStop(0.5, '#ffe8ad'); lineGradient.addColorStop(1, '#9d773f88');
    ctx.fillStyle = lineGradient;
    ctx.fillRect(0, line - 1, w, 2);
  }

  get metrics() {
    return { particles: this.particles.length, ribbons: this.ribbons.length, pose: this.currentPose, draws: this.drawCount, theme: this.theme };
  }

  destroy() {
    this.effects.length = 0;
    this.particles.length = 0;
    this.ribbons.length = 0;
    this.gesture = null;
    this.pendingGesture = null;
  }
}



const DATA = window.GAME_DATA;
const ASSETS = DATA.assets;
const songs = DATA.songs;
const characters = DATA.characters;
const legacy = DATA.legacy.map((song, index) => ({ ...song, id: `legacy${String(index + 1).padStart(2, '0')}`, legacyIndex: index, audioKey: `music${index}a`, theme: 'moon', legacy: true }));
const allSongs = [...songs, ...legacy];
// 本地模拟的同台/榜单角色：没有账号、没有服务器，所有分数由本机生成。
const SOCIAL_RIVALS = [
  { id: 'xiaoman', name: '小满', troupe: '同福班', style: '稳', skill: 0.925, face: 'face0' },
  { id: 'aling', name: '阿绫', troupe: '春和班', style: '快', skill: 0.955, face: 'face1' },
  { id: 'laozhou', name: '老周', troupe: '老票友', style: '准', skill: 0.975, face: 'face2' },
];
const SOCIAL_PARTNERS = [
  { id: 'yunsheng', name: '柳云笙', troupe: '师姐', style: '接句稳', skill: 0.96, face: 'face1' },
  { id: 'xiaoman', name: '小满', troupe: '同福班', style: '节奏活', skill: 0.90, face: 'face0' },
  { id: 'xu', name: '许先生', troupe: '操琴', style: '收势准', skill: 0.98, face: 'face3' },
];
let socialRival = 0;
let socialPartner = 0;
let boardScope = 'local';

const $ = id => document.getElementById(id);
const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const storage = {
  read(key, fallback) { try { return JSON.parse(localStorage.getItem('zsyx4.' + key)) ?? fallback; } catch { return fallback; } },
  write(key, value) { try { localStorage.setItem('zsyx4.' + key, JSON.stringify(value)); } catch { /* Session remains playable without storage. */ } },
};
const saved = storage.read('settings', {});
const cfg = {
  diff: DIFFICULTIES.includes(saved.diff) ? saved.diff : 'normal',
  character: characters.some(item => item.id === saved.character) ? saved.character : characters[0].id,
  music: saved.music === 'r' ? 'r' : 'a',
  assist: Boolean(saved.assist), low: saved.low ?? matchMedia('(prefers-reduced-motion: reduce)').matches,
  speed: clamp(Number(saved.speed) || 1, 0.7, 1.6), offset: clamp(Number(saved.offset) || 0, -300, 300),
  volume: clamp(Number.isFinite(saved.volume) ? saved.volume : 0.8, 0, 1),
  stageBright: clamp(Number.isFinite(saved.stageBright) ? saved.stageBright : 1, 0.4, 1.4),
  focusAuto: saved.focusAuto !== false,
  sfx: clamp(Number.isFinite(saved.sfx) ? saved.sfx : 0.55, 0, 1), haptics: saved.haptics !== false,
};
const names = { easy: '入门', normal: '普通', hard: '困难', challenge: '挑战' };
const themeNames = { moon: '月下水袖', neon: '灯影律动', garden: '花间入戏', city: '京城夜行', hero: '风雷亮相', festival: '锦绣欢歌', journey: '长路明月' };
let selectedId = songs[0].id;
let phase = 'loading';
let run = null;
let engine = null;
let generation = 0;
let manualTime = null;
let pausedAt = 0;
let renderer;
let ticker = 0;
let countdownFrame = -1;
let lastHUD = 0;
let replayIndex = 0;
let lastNotice = 0;
let previewId = null;
let ticket = null;
let calibrationTimer = null;
function clearCalibration() {
  if (calibrationTimer) { clearTimeout(calibrationTimer); calibrationTimer = null; }
}
// 演出最后一帧的缩略快照。结算页读 stagecanvas 是不可靠的：那时主循环已按 time=0
// 重绘（phase 不再是 playing），身段落回初始帧，成绩卡永远是"开场第一张"。
let stageFrame = null;
const pressed = [false, false, false, false];
// Keep the lane where an input started. Pointerup may arrive outside the field
// or after a finger has crossed lanes, so release must never infer its lane again.
const inputLanes = new Map();
const player = new AudioPlayer(ASSETS);

// Unlock WebAudio on the first gesture so menu/UI one-shots are available
// before the first song starts (prepare() otherwise opens the context late).
function armUiAudio() {
  window.removeEventListener('pointerdown', armUiAudio, true);
  window.removeEventListener('keydown', armUiAudio, true);
  player.unlock().then(running => { if (running) { player.loadUi(); player.loadSfx(); } }).catch(() => {});
}
window.addEventListener('pointerdown', armUiAudio, true);
window.addEventListener('keydown', armUiAudio, true);

// Menu clicks are part of the performance too: back / confirm / card picks get
// a short sample, while judgement sounds stay in AudioPlayer.effect().
$('overlay').addEventListener('click', event => {
  if (run?.watch) return;
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const action = button.dataset.a || '';
  if (action === 'back') { player.ui('menu-back'); return; }
  if (button.classList.contains('primary') || ['done', 'play', 'go', 'confirm', 'next', 'again', 'retry', 'save', 'export', 'share'].includes(action)) {
    player.ui('menu-confirm');
    return;
  }
  if (button.dataset.character || button.dataset.song || button.dataset.diff || button.dataset.part || button.dataset.card || button.dataset.choice) {
    player.ui('card-select');
  }
});

const findSong = id => allSongs.find(song => song.id === id);
const selectedSong = () => findSong(selectedId) || songs[0];
const activeSong = () => run ? findSong(run.playlist[run.position]) : selectedSong();
const activeCharacter = () => characters.find(item => item.id === (run?.character || cfg.character)) || characters[0];
const playTime = () => manualTime ?? player.time() - cfg.offset / 1000 - player.latency();

function toast(text) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = text;
  $('app').appendChild(node);
  setTimeout(() => node.remove(), 2800);
}

function markReady() { $('app')?.classList.remove('boot'); }
function screen(html, type = '') {
  markReady();
  $('overlay').innerHTML = `<div class="scrim ${type}"><div class="panel">${html}</div></div>`;
  // Overlay screens are never the performance surface, so the 定场 button must
  // not sit on top of them; updateHUD re-shows it while a run is playing.
  const focusButton = $('focus');
  if (focusButton) focusButton.hidden = true;
}
function click(selector, handler) { $('overlay').querySelector(selector)?.addEventListener('click', handler); }
function clearScreen() { $('overlay').innerHTML = ''; }
function saveConfig() { storage.write('settings', cfg); }
function stopPreview() {
  // Invalidate a pending prepare as well as stopping the current source. AudioPlayer
  // can finish decoding later, so the UI token is the actual cancellation boundary.
  generation++;
  player.stop();
  previewId = null;
}
function clearInputs() {
  inputLanes.clear();
  pressed.fill(false);
}
function refreshPressed(lane) {
  pressed[lane] = [...inputLanes.values()].includes(lane);
}
function leaveRun() {
  generation++;
  player.stop();
  previewId = null;
  engine = null;
  run = null;
  manualTime = null;
  stageFrame = null;
  clearInputs();
  $('app').classList.remove('watch', 'fever', 'inplay');
  $('hud').hidden = true;
  const rivalbar = $('rivalbar'); if (rivalbar) rivalbar.hidden = true;
}

function home() {
  clearCalibration();
  markReady();
  leaveRun();
  phase = 'home';
  $('app').classList.add('homeview');
  const song = selectedSong();
  $('overlay').innerHTML = `
    <section class="home">
      <header><h1>掌上有戏</h1><p>指尖踩点，台上成戏</p></header>
      <div class="home-bottom">
        <div class="home-track"><span>正在候场</span><strong>${escapeText(song.title)}</strong><small>${escapeText(activeCharacter().name)} / ${themeNames[song.theme] || '月下戏台'}</small></div>
        <button class="btn primary" data-a="library">选曲登台<span>${songs.length}首本地戏单 · 四档难度</span></button>
        <div class="row"><button class="btn" data-a="story">这一折，由你决定<span>三次抉择 / 四种谢幕</span></button><button class="btn" data-a="cast">角色戏班<span>三名演员 / 身段</span></button></div>
        <div class="row"><button class="btn teal" data-a="daily">今日挑战<span>锁谱面 / 锁候选</span></button><button class="btn" data-a="practice">学戏<span>分段 / 逐句</span></button><button class="btn" data-a="book">戏本<span>回放 / 图鉴 / 接帖</span></button><button class="btn" data-a="settings">设置<span>音画 / 动效</span></button></div>
        <button class="btn social-entry" data-a="social">同台与榜单<span>排行榜 / 对擂 / 搭戏 / 接帖 · 本地模拟</span></button>
        ${ticket ? '<button class="btn teal" data-a="accept">接帖登台<span>导入离线戏帖</span></button>' : ''}
        <p class="foot">D F J K 或四轨触控。到线点击，长条按住，带「收」的尾部到线松手。</p>
      </div>
    </section>`;
  click('[data-a="library"]', () => library('stage'));
  click('[data-a="story"]', () => begin('story'));
  click('[data-a="cast"]', () => castScreen());
  click('[data-a="daily"]', dailyScreen);
  click('[data-a="practice"]', () => library('practice'));
  click('[data-a="book"]', bookScreen);
  click('[data-a="settings"]', settingsScreen);
  click('[data-a="social"]', socialHub);
  click('[data-a="accept"]', acceptTicket);
}

/** 本地模拟的同台入口：没有联网，只展示界面与规则。 */
function socialHub() {
  phase = 'social';
  $('app').classList.remove('homeview');
  $('hud').hidden = true;
  screen(`<h2>同台与榜单</h2><p class="center muted">本地模拟演示 · 不联网 · 没有账号或服务器</p>
    <div class="social-grid">
      <button class="social-card" data-a="board"><b>排行榜</b><small>本机最佳 / 好友榜 / 全服榜（后两者为模拟）</small></button>
      <button class="social-card" data-a="versus"><b>同台对擂</b><small>同一首、同一谱，本地模拟一位对手</small></button>
      <button class="social-card" data-a="coop"><b>双人搭戏</b><small>本地模拟搭档接句，共享一段演出</small></button>
      <button class="social-card" data-a="ticket"><b>接戏帖</b><small>导入好友的离线戏帖，逐项对比</small></button>
    </div>
    <p class="muted center">对擂与搭戏只模拟对手/搭档的分数与接句，不会上传成绩，也不代表真实在线排名。</p>
    <button class="btn" data-a="back">返回首页</button>`, 'social-screen');
  click('[data-a="back"]', home);
  click('[data-a="board"]', () => boardScreen());
  click('[data-a="versus"]', () => library('versus'));
  click('[data-a="coop"]', () => library('coop'));
  click('[data-a="ticket"]', acceptTicket);
}

function hashText(text) {
  let hash = 2166136261;
  for (const char of String(text)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}
function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boardRows(song, diff, scope) {
  const best = storage.read(`best.${RULE}.${song.id}.${diff}.${cfg.assist}`, null);
  const daily = storage.read(`daily.${RULE}.${dailyData().date}.${diff}`, null);
  const base = Math.max(180000, best?.score || 680000);
  const player = best ? { name: '你（本机）', score: best.score, accuracy: best.accuracy, combo: best.maxCombo || 0, route: '本机最佳', me: true } : null;
  if (scope === 'local') {
    const recent = storage.read(`recent.${RULE}.${song.id}.${diff}.${cfg.assist}`, []);
    const rows = recent.slice(-5).map(entry => ({
      name: `本机记录 ${new Date(entry.ts).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}`,
      score: entry.score, accuracy: entry.accuracy, combo: entry.maxCombo || 0,
      route: entry.score === daily?.score ? '今日戏单' : '近期演出', me: true,
    }));
    if (player && !rows.some(row => row.score === player.score)) rows.push(player);
    if (daily && !rows.some(row => row.score === daily.score)) rows.push({ name: '你（今日）', score: daily.score, accuracy: daily.accuracy, combo: daily.maxCombo || 0, route: '今日戏单', me: true });
    const sorted = rows.sort((a, b) => b.score - a.score).slice(0, 5);
    if (sorted[0]) { sorted[0].name = '你（本机最佳）'; sorted[0].route = '本机最佳'; }
    return sorted;
  }
  const names = ['同福班·小满', '春和班·阿绫', '票友·老周', '戏迷·三弦', '后台·阿巧', '茶楼·六姨', '武场·大锣', '琴房·小许', '下场门·阿福'];
  const routes = ['成句流', '水袖流', '压轴流', '救场辅助', '定场流'];
  const random = seededRandom(hashText(`${song.id}|${diff}|${scope}`));
  const rows = [];
  const count = scope === 'friends' ? 7 : 9;
  const lift = scope === 'friends' ? 1 : 1.06;
  for (let i = 0; i < count; i++) {
    const factor = lift * (0.90 + random() * 0.19);
    const score = Math.max(1, Math.min(999999, Math.round(base * factor)));
    rows.push({ name: names[i % names.length], score, accuracy: 92 + random() * 7.8, combo: 60 + Math.round(random() * 240), route: routes[i % routes.length] });
  }
  if (scope === 'friends' && ticket && ticket.songId === song.id && ticket.diff === diff) {
    rows.push({ name: '好友戏帖', score: ticket.score, accuracy: ticket.accuracy || 0, combo: ticket.maxCombo || 0, route: '离线戏帖' });
  }
  if (player) rows.push(player);
  return rows.sort((a, b) => b.score - a.score);
}

function boardScreen(scope = boardScope) {
  boardScope = scope;
  phase = 'board';
  $('app').classList.remove('homeview');
  $('hud').hidden = true;
  const song = selectedSong();
  const rows = boardRows(song, cfg.diff, scope);
  const tabs = [['local', '本机'], ['friends', '好友'], ['global', '全服']];
  screen(`<h2>排行榜</h2><p class="center muted">本机真实最佳 · 好友/全服为本地模拟数据，不联网</p>
    <div class="board-toolbar"><label class="field-label" for="board-song">曲目</label><select id="board-song">${songs.map(item => `<option value="${item.id}" ${item.id === song.id ? 'selected' : ''}>${escapeText(item.title)}</option>`).join('')}</select></div>
    <div class="board-tabs">${tabs.map(([id, label]) => `<button data-board-scope="${id}" class="${scope === id ? 'selected' : ''}">${label}</button>`).join('')}</div>
    <div class="difficulty" role="group" aria-label="榜单难度">${DIFFICULTIES.map(diff => `<button data-board-diff="${diff}" class="${cfg.diff === diff ? 'selected' : ''}">${names[diff]}</button>`).join('')}</div>
    <div class="board-list">${rows.length ? rows.map((row, index) => `<div class="board-row ${row.me ? 'me' : ''}"><b class="board-rank">${index + 1}</b><span class="board-avatar">${escapeText(row.name.slice(0, 1))}</span><span class="board-who"><strong>${escapeText(row.name)}</strong><small>${escapeText(row.route || '演出')} · ${row.accuracy ? row.accuracy.toFixed(1) : '—'}%</small></span><span class="board-score">${row.score}<small>最高连击 ${row.combo || 0}</small></span></div>`).join('') : '<p class="center muted">本机还没有正式演出记录。先去登台，再来看看。</p>'}</div>
    <p class="muted center">${scope === 'local' ? '本机榜只保存个人最佳；不会上传。' : '好友/全服为演示数据，用于验证榜单界面；真实排名需要后端。'}</p>
    <div class="row"><button class="btn teal" data-a="versus">去同台对擂</button><button class="btn" data-a="back">返回同台</button></div>`, 'board-screen');
  $('board-song').addEventListener('change', event => { selectedId = event.target.value; boardScreen(scope); });
  $('overlay').querySelectorAll('[data-board-scope]').forEach(button => button.addEventListener('click', () => boardScreen(button.dataset.boardScope)));
  $('overlay').querySelectorAll('[data-board-diff]').forEach(button => button.addEventListener('click', () => { cfg.diff = button.dataset.boardDiff; saveConfig(); boardScreen(scope); }));
  click('[data-a="versus"]', () => library('versus'));
  click('[data-a="back"]', socialHub);
}

function library(mode = 'stage') {
  stopPreview();
  phase = 'menu';
  $('app').classList.remove('homeview');
  $('hud').hidden = true;
  const song = selectedSong();
  const socialMode = mode === 'versus' || mode === 'coop';
  const pageTitle = mode === 'practice' ? '学戏 / 分段练习' : mode === 'versus' ? '同台对擂 / 选曲与对手' : mode === 'coop' ? '双人搭戏 / 选曲与搭档' : '选曲登台';
  const rival = SOCIAL_RIVALS[socialRival];
  const partner = SOCIAL_PARTNERS[socialPartner];
  const best = storage.read(`best.${RULE}.${song.id}.${cfg.diff}.${cfg.assist}`, null);
  const lastRun = storage.read('replay', null);
  const weakList = mode === 'practice' && lastRun?.records
    ? weakPhrases(lastRun.records.filter(record => record.songId === song.id))
    : [];
  const rivalPicker = mode === 'versus' ? `<h3>选择对手 <span class="muted">本地模拟</span></h3><div class="rival-picker">${SOCIAL_RIVALS.map((item, index) => `<button class="rival-card ${index === socialRival ? 'selected' : ''}" data-rival="${index}"><img src="${ASSETS[item.face]}" alt=""><b>${escapeText(item.name)}</b><small>${escapeText(item.troupe)} · ${escapeText(item.style)}</small><em>模拟强度 ${Math.round(item.skill * 100)}%</em></button>`).join('')}</div>` : '';
  const partnerPicker = mode === 'coop' ? `<h3>选择搭档 <span class="muted">本地模拟</span></h3><div class="rival-picker">${SOCIAL_PARTNERS.map((item, index) => `<button class="rival-card ${index === socialPartner ? 'selected' : ''}" data-partner="${index}"><img src="${ASSETS[item.face]}" alt=""><b>${escapeText(item.name)}</b><small>${escapeText(item.troupe)} · ${escapeText(item.style)}</small><em>自动接句 ${Math.round(item.skill * 100)}%</em></button>`).join('')}</div>` : '';
  screen(`
    <div class="panel-head"><button class="back" data-a="back" aria-label="返回">‹</button><h2>${pageTitle}</h2><button class="text-button" data-a="cast">换角色</button></div>
    <div class="song-list" role="list" aria-label="歌曲列表">
      ${songs.map(item => `<button class="song-row ${item.id === song.id ? 'selected' : ''}" data-song="${item.id}" role="listitem"><span class="song-art theme-${item.theme}">${escapeText(item.title.slice(0, 1))}</span><span><b>${escapeText(item.title)}</b><small>${escapeText(item.subtitle || item.artist || themeNames[item.theme])}</small></span><span class="song-meta">${Math.round(item.length)}秒<small>${Math.round(item.bpm)} BPM</small></span></button>`).join('')}
    </div>
    <div class="track-details"><h3>${escapeText(song.title)} <span>${themeNames[song.theme]}</span></h3><p>${escapeText(song.description || '随音乐段落变换舞台，用完整乐句完成展袖与亮相。')}</p></div>
    <div class="difficulty" role="group" aria-label="谱面难度">${DIFFICULTIES.map(diff => `<button data-diff="${diff}" class="${cfg.diff === diff ? 'selected' : ''}">${names[diff]}</button>`).join('')}</div>
    <p class="track-info">${activeCharacter().name} / ${names[cfg.diff]} / ${makeChart(song, cfg.diff).nodes}个判定节点${best ? ` / 最佳${best.score}` : ''}</p>
    ${rivalPicker}${partnerPicker}
    ${mode === 'practice' ? '<div class="row"><button class="btn" data-part="0">起势段</button><button class="btn" data-part="1">入戏段</button><button class="btn" data-part="2">高潮段</button><button class="btn" data-part="3">收势段</button></div>' : ''}
    ${mode === 'practice' && weakList.length ? `<h3>本机上一场的薄弱乐句</h3><div class="row">${weakList.slice(0, 3).map(entry => `<button class="btn teal" data-part="${100 + entry.id}">第 ${entry.id + 1} 句 · 失手 ${entry.misses}</button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn" data-a="preview">试听12秒</button><button class="btn primary" data-a="play">${mode === 'practice' ? '完整练习' : mode === 'versus' ? `与${escapeText(rival.name)}对擂` : mode === 'coop' ? `与${escapeText(partner.name)}搭戏` : '开始演出'}</button></div>
    <p class="muted">${socialMode ? '本地模拟对手/搭档，不会联网，也不会上传成绩。' : '当前关卡为本地音乐片段。音乐名称沿用你提供的文件，文化动作采用游戏化编排。'}</p>
  `, 'library-screen');
  click('[data-a="back"]', socialMode ? socialHub : home);
  click('[data-a="cast"]', () => castScreen(() => library(mode)));
  $('overlay').querySelectorAll('[data-song]').forEach(button => button.addEventListener('click', () => {
    selectedId = button.dataset.song;
    library(mode);
  }));
  $('overlay').querySelectorAll('[data-diff]').forEach(button => button.addEventListener('click', () => {
    cfg.diff = button.dataset.diff;
    saveConfig();
    library(mode);
  }));
  click('[data-a="play"]', () => begin(mode, song.id, mode === 'versus' ? { rival: socialRival } : mode === 'coop' ? { partner: socialPartner } : {}));
  $('overlay').querySelectorAll('[data-rival]').forEach(button => button.addEventListener('click', () => { socialRival = Number(button.dataset.rival); library(mode); }));
  $('overlay').querySelectorAll('[data-partner]').forEach(button => button.addEventListener('click', () => { socialPartner = Number(button.dataset.partner); library(mode); }));
  $('overlay').querySelectorAll('[data-part]').forEach(button => button.addEventListener('click', () => begin('practice', song.id, { part: Number(button.dataset.part) })));
  click('[data-a="preview"]', async () => {
    if (previewId === song.id) { stopPreview(); toast('试听已停止'); return; }
    const request = ++generation;
    const unlock = player.prepare(song);
    toast('准备试听');
    try {
      const buffer = await unlock;
      if (request !== generation || phase !== 'menu') return;
      if (buffer?.error) throw buffer.error;
      player.setVolume(cfg.volume, cfg.sfx);
      const audio = audioSong(song);
      player.play(buffer, Math.min(15, song.length / 4), 0.05, audio.audioKey || audio.id);
      previewId = song.id;
      player.previewTimer = setTimeout(stopPreview, 12000);
    } catch (error) {
      if (request === generation && phase === 'menu') toast(error.message);
    }
  });
}

function portrait(character) {
  const pose = character.poses[0];
  if (!pose.crop) return `<img src="${ASSETS[pose.asset]}" alt="${escapeText(character.name)}">`;
  const [x, y, w, h] = pose.crop;
  const totalW = Math.max(...character.poses.map(item => (item.crop?.[0] || 0) + (item.crop?.[2] || w)));
  const totalH = Math.max(...character.poses.map(item => (item.crop?.[1] || 0) + (item.crop?.[3] || h)));
  return `<span class="sheet-portrait" style="background-image:url('${ASSETS[pose.asset]}');background-size:${totalW / w * 100}% ${totalH / h * 100}%;background-position:${totalW === w ? 0 : x / (totalW - w) * 100}% ${totalH === h ? 0 : y / (totalH - h) * 100}%" role="img" aria-label="${escapeText(character.name)}"></span>`;
}

function castScreen(back = home) {
  // A DOM listener passes the MouseEvent as the first argument; without this
  // guard the back/confirm handlers would receive a non-function and go dead.
  if (typeof back !== 'function') back = home;
  stopPreview();
  phase = 'menu';
  $('app').classList.remove('homeview');
  screen(`<div class="panel-head"><button class="back" data-a="back" aria-label="返回">‹</button><h2>角色戏班</h2></div><p class="muted">选择本场的舞台演员。动作、道具与舞台色彩随角色变化。</p><div class="cast-list">${characters.map(character => `<button class="cast-card ${cfg.character === character.id ? 'selected' : ''}" data-character="${character.id}"><span class="cast-portrait">${portrait(character)}</span><strong>${character.name}</strong><small>${escapeText(character.subtitle)}</small><span class="cast-select">${cfg.character === character.id ? '正在登台' : '选择演员'}</span></button>`).join('')}</div><button class="btn primary" data-a="done">选定演员</button>`, 'cast-screen');
  click('[data-a="back"]', back);
  click('[data-a="done"]', back);
  $('overlay').querySelectorAll('[data-character]').forEach(button => button.addEventListener('click', () => {
    cfg.character = button.dataset.character;
    saveConfig();
    castScreen(back);
  }));
}

function dailyData(now = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const seed = Number(date.replace(/\D/g, ''));
  // 今日挑战 locks every variable the player could otherwise tune, so two
  // players on the same date face the same performance. 今日演出 stays free.
  // 难度取普通/困难/挑战三档轮换：旧的 seed % 2 只会出普通与困难，挑战档永远排不到。
  return { date, seed, song: songs[seed % songs.length], diff: DIFFICULTIES[1 + seed % 3], assist: false };
}
function dailyScreen() {
  phase = 'menu';
  $('app').classList.remove('homeview');
  const daily = dailyData();
  // 榜单键带上难度：难度公式改过之后，同一天的不同难度不会互相覆盖。
  const best = storage.read(`daily.${RULE}.${daily.date}.${daily.diff}`, null)
    || storage.read(`daily.${RULE}.${daily.date}`, null);
  const cards = offers(daily.seed, 0, []).map(card => card.name).join(' / ');
  screen(`<h2>今日挑战</h2><p class="center">${daily.date}</p><h3 class="center">${escapeText(daily.song.title)}</h3><div class="stats"><div>锁定曲目<b>${escapeText(daily.song.title)}</b></div><div>锁定难度<b>${names[daily.diff]}</b></div><div>判定辅助<b>关闭</b></div><div>候选卡<b>${escapeText(cards)}</b></div></div><p>同一天、同一首、同一难度、同一候选卡序与规则版本。没有剧情分支，只有台上的这一段。</p><p class="muted">按北京时间结算，成绩保存在本机。${best ? `本机今日最佳 ${best.score}（准确率 ${best.accuracy.toFixed(2)}%）` : '今天还没有记录。'}</p><button class="btn primary" data-a="go">接今日挑战</button><button class="btn" data-a="free">今日演出 · 自选路线</button><button class="btn" data-a="back">返回</button>`);
  click('[data-a="go"]', () => begin('daily', daily.song.id, { seed: daily.seed, diff: daily.diff, assist: false, locked: true, dailyDate: daily.date }));
  click('[data-a="free"]', () => library('stage'));
  click('[data-a="back"]', home);
}

async function begin(mode, id = null, options = {}) {
  const request = ++generation;
  player.stop();
  clearInputs();
  previewId = null;
  const firstSong = mode === 'story' ? legacy[0] : findSong(id) || selectedSong();
  const prepared = player.prepare(audioSong(firstSong)).catch(error => ({ error }));
  phase = 'loading';
  manualTime = null;
  $('app').classList.remove('homeview', 'watch', 'fever');
  $('hud').hidden = true;
  run = {
    mode, character: cfg.character, diff: options.diff || cfg.diff, assist: options.assist ?? cfg.assist,
    music: cfg.music, seed: options.seed ?? Math.floor(Math.random() * 1000000000), position: 0,
    playlist: mode === 'story' ? legacy.map((song, index) => `legacy${String(index + 1).padStart(2, '0')}`) : [firstSong.id],
    stats: newStats(), owned: [], state: newStory(), records: [],
    watch: false, part: options.part ?? null, planned: 0, clueSummary: '', gongDone: false,
    locked: Boolean(options.locked),
    // 每日挑战的"日子"在开局时钉死：结算按它写榜，跨零点也不会串到次日。
    dailyDate: options.dailyDate ?? (mode === 'daily' ? dailyData().date : null),
    social: mode === 'versus' || mode === 'coop' ? {
      type: mode,
      rivalIndex: mode === 'versus' ? Number(options.rival) || 0 : null,
      partnerIndex: mode === 'coop' ? Number(options.partner) || 0 : null,
      rival: mode === 'versus' ? { ...SOCIAL_RIVALS[Number(options.rival) || 0], score: 0 } : null,
      partner: mode === 'coop' ? { ...SOCIAL_PARTNERS[Number(options.partner) || 0], phrases: 0, bonus: 0 } : null,
    } : null,
  };
  run.planned = run.playlist.reduce((total, songId) => total + makeChart(findSong(songId), run.diff).nodes, 0);
  screen('<h2>备场中</h2><p class="center">正在准备音乐与戏台</p><div class="loading-line"></div>');
  try {
    const preparedResult = await prepared;
    if (request !== generation) return;
    if (preparedResult?.error) throw preparedResult.error;
    const buffer = preparedResult;
    player.setVolume(cfg.volume, cfg.sfx);
    run.prepared = buffer;
    if (!buffer && player.silent) toast('当前声音未启用，已进入静音可玩模式');
    if (mode === 'story') eventScreen(0);
    else if (mode === 'daily') cardScreen(0);
    else if (run.social) socialIntro(() => tutorial(() => launch()));
    else tutorial(() => launch());
  } catch (error) {
    if (request !== generation) return;
    screen(`<h2>音乐未能准备</h2><p>${escapeText(error.message)}</p><button class="btn primary" data-a="retry">重新准备</button><button class="btn" data-a="silent">静音继续</button><button class="btn" data-a="back">返回</button>`);
    click('[data-a="retry"]', () => begin(mode, id, options));
    click('[data-a="silent"]', () => { run.prepared = null; tutorial(() => launch()); });
    click('[data-a="back"]', home);
  }
}

function audioSong(song) {
  return song.legacy ? { ...song, audioKey: `music${song.legacyIndex}${run?.music || cfg.music}` } : song;
}
function tutorial(next) {
  if (storage.read('help', false)) { next(); return; }
  phase = 'tutorial';
  screen('<h2>指尖接住这一折</h2><div class="guide-notes"><i></i><span>金色音符到线点击</span></div><div class="guide-notes"><i class="hold-guide"></i><span>青绿色长条按住，尾部「收」到线松手</span></div><p>整句无失手会点亮成势。连续稳定演奏，进入满堂彩高光。</p><p class="muted">四轨用D F J K或双拇指操作。空拍不扣分，失手后可继续接戏。</p><button class="btn primary" data-a="go">明白了，登台</button>');
  click('[data-a="go"]', () => { storage.write('help', true); next(); });
}

function cutPractice(chart, song) {
  if (run.part === null) return chart;
  // A phrase-level drill loops three bars around one phrase instead of cutting
  // a quarter of the song, so a player can actually fix one bad sentence.
  if (run.part >= 100) {
    const phraseId = run.part - 100;
    const inPhrase = chart.notes.filter(note => note.p === phraseId);
    if (!inPhrase.length) return chart;
    const start = Math.max(0, inPhrase[0].t - 0.6);
    const end = Math.min(song.length, inPhrase.at(-1).end + 1.2);
    chart.notes = chart.notes.filter(note => note.t >= start && note.end <= end);
    chart.nodes = chart.notes.reduce((total, note) => total + (note.kind === 'hold' ? 2 : 1), 0);
    chart.phraseIds = [...new Set(chart.notes.map(note => note.p))];
    chart.length = end;
    return Math.max(0, start - 1.5);
  }
  const section = song.sections?.[run.part];
  const start = section?.start ?? song.length * run.part / 4;
  const end = section?.end ?? song.length * (run.part + 1) / 4;
  const keep = chart.notes.filter(note => note.t >= start && note.end <= end - 0.1);
  chart.notes = keep;
  chart.nodes = keep.reduce((total, note) => total + (note.kind === 'hold' ? 2 : 1), 0);
  chart.phraseIds = [...new Set(keep.map(note => note.p))];
  chart.length = end;
  return Math.max(0, start - 1.5);
}

/** Lists the drifting phrases of the last run so practice can target them. */
function weakPhrases(records) {
  const perPhrase = new Map();
  for (const record of records || []) {
    for (const event of record.events || []) {
      const id = event.phraseId ?? event.p;
      if (id === undefined || id === null) continue;
      const entry = perPhrase.get(id) || { id, misses: 0, count: 0 };
      if (event.j === 'miss') entry.misses++;
      entry.count++;
      perPhrase.set(id, entry);
    }
  }
  return [...perPhrase.values()].filter(entry => entry.misses > 0).sort((a, b) => b.misses - a.misses);
}

async function launch(encore = false, replayRecord = null) {
  const request = generation;
  phase = 'loading';
  if (!replayRecord) player.ui('curtain-open');
  const song = activeSong();
  let buffer = run.prepared;
  run.prepared = undefined;
  if (buffer === undefined) {
    screen('<h2>换场中</h2><p class="center">正在准备下一折</p><div class="loading-line"></div>');
    try { buffer = await player.prepare(audioSong(song)); } catch { buffer = null; }
  }
  if (request !== generation || !run) return;
  engine = new RhythmEngine(song, run.diff, {
    assist: run.assist, owned: [...run.owned], encore, stats: run.stats, onEvent: engineFeedback,
  });
  let startAt = 0;
  if (run.mode === 'practice' && run.part !== null) {
    startAt = cutPractice(engine, song);
    run.planned = engine.nodes;
  } else if (encore && !run.watch) run.planned += engine.nodes - makeChart(song, run.diff).nodes;
  if (replayRecord) {
    engine.replayEvents = replayRecord.events;
    engine.replayCursor = 0;
  }
  run.encore = encore;
  run.segmentStart = startAt;
  manualTime = null;
  clearInputs();
  $('app').classList.remove('homeview');
  $('app').classList.add('inplay');
  $('app').classList.toggle('watch', run.watch);
  $('hud').hidden = false;
  $('rivalbar').hidden = !run.social;
  if (run.social) {
    $('rivalrole').textContent = run.social.type === 'versus' ? '模拟对手' : '模拟搭档';
    $('rivalname').textContent = run.social.type === 'versus' ? run.social.rival.name : run.social.partner.name;
    $('rivalscore').textContent = run.social.type === 'versus' ? '0000000' : '接句 0';
    $('rivalnote').textContent = run.social.type === 'versus' ? '本地模拟' : '合势 +0';
  }
  $('songtitle').textContent = song.title;
  $('subtitle').textContent = `${names[run.diff]} / ${activeCharacter().name}`;
  $('scorelabel').textContent = run.watch ? '演出回放' : '技术分';
  clearScreen();
  renderer.resize();
  player.setVolume(cfg.volume, cfg.sfx);
  player.play(buffer, startAt, 1.8, audioSong(song).audioKey || audioSong(song).id);
  phase = 'playing';
  countdownFrame = -1;
  lastHUD = 0;
  updateHUD();
}

/** 对擂/搭戏开场：先把“谁和你同台”说清楚，再进入真正的谱面。 */
function socialIntro(next) {
  phase = 'social-intro';
  const versus = run.social.type === 'versus';
  const rival = versus ? run.social.rival : run.social.partner;
  const song = activeSong();
  screen(`<h2>${versus ? '同台对擂' : '双人搭戏'}</h2><p class="center muted">${versus ? '同一首、同一谱 · 本地模拟对手' : '同一段谱 · 本地模拟搭档'}</p>
    <div class="vs-intro">
      <div class="vs-side"><div class="vs-portrait">${portrait(activeCharacter())}</div><b>你</b><small>${escapeText(activeCharacter().name)}</small></div>
      <div class="vs-mark">${versus ? 'VS' : '合'}</div>
      <div class="vs-side"><div class="vs-portrait"><img src="${ASSETS[rival.face]}" alt=""></div><b>${escapeText(rival.name)}</b><small>${escapeText(rival.troupe)} · ${escapeText(rival.style)}</small></div>
    </div>
    <p class="center">${escapeText(song.title)} / ${names[run.diff]} · ${versus ? '比分只用于本地演示' : '搭档会自动接句，不计入你的技术准确率'}</p>
    <button class="btn primary" data-a="go">开锣</button><button class="btn" data-a="back">返回选曲</button>`, 'vs-screen');
  click('[data-a="back"]', () => { player.stop(); run = null; phase = 'home'; home(); });
  click('[data-a="go"]', () => next());
}

function engineFeedback(event) {
  event.wall = performance.now() / 1000;
  renderer.emit(event);
  if (!run?.watch) player.effect(event.kind, event.grade, event.combo);
  // 定场 是状态提示，不是打击判定：不闪评级文字，也不触发连击播报。
  if (event.kind === 'focus' || event.kind === 'focus-cashed') return;
  if (event.kind !== 'phrase') {
    const gradeText = { perfect: '精准', great: '漂亮', good: '接住', miss: '失手' };
    $('feedback-grade').textContent = event.kind === 'cheng' ? '亮相' : (gradeText[event.grade] || '接住');
    $('feedback-grade').className = event.grade || 'good';
    $('feedback-combo').textContent = event.combo > 1 ? String(event.combo) : '';
    $('feedback').classList.remove('show');
    // Restart via Web Animations without a synchronous layout measurement.
    $('feedback').animate([{ opacity: 1, transform: 'translateY(0) scale(1.1)' }, { opacity: 1, offset: 0.3, transform: 'translateY(-2px) scale(1)' }, { opacity: 0, transform: 'translateY(-10px) scale(1)' }], { duration: cfg.low ? 200 : 650, fill: 'forwards' });
  }
  if (event.kind === 'phrase') {
    announce('成势，一句成戏');
    if (run?.social?.type === 'coop') {
      run.social.partner.phrases += 1;
      run.social.partner.bonus += 300 + run.social.partner.phrases * 50;
      updateSocial(engine ? playTime() : 0);
    }
  }
  else if (event.kind === 'cheng') announce('重拍亮相');
  else if (event.combo >= 10 && event.combo % 10 === 0) announce(`${event.combo} 连击，稳住节拍`);
  if (cfg.haptics && !cfg.low && navigator.vibrate && !run?.watch && event.grade !== 'miss' && ['heavy', 'phrase', 'release', 'cheng'].includes(event.kind)) {
    navigator.vibrate(event.kind === 'phrase' ? [9, 25, 12] : 6);
  }
}
function announce(text) {
  $('action').textContent = text;
  $('action').animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1300, fill: 'forwards' });
  $('live').textContent = text;
}
/** 把每句戏文对齐到真实的乐句起点，避免文字在一个空拍上跳出来。 */
function verseAt(song, time, chartEngine) {
  const verses = song.verses || [];
  if (!verses.length) return null;
  if (!chartEngine?.notes?.length) {
    let fallback = null;
    for (const item of verses) { if (item.t <= time) fallback = item; else break; }
    return fallback;
  }
  const starts = [...new Map(chartEngine.notes.map(note => [note.p, note.t])).values()].sort((a, b) => a - b);
  if (!starts.length) return null;
  let cursor = 0;
  let selected = null;
  for (const item of verses) {
    let index = starts.findIndex(t => t >= Math.max(item.t - 0.08, cursor));
    if (index < 0) index = starts.length - 1;
    const at = Math.max(starts[index] ?? item.t, cursor);
    cursor = at + 0.05;
    if (time >= at - 0.02) selected = item;
  }
  return selected;
}

function techScore() {
  if (!run) return 0;
  return Math.min(1000000, Math.round(run.stats.sum / Math.max(1, run.planned) * 1000000));
}

function rivalTarget() {
  if (!run?.social) return 0;
  const song = activeSong();
  const best = storage.read(`best.${RULE}.${song.id}.${run.diff}.${run.assist}`, null);
  return Math.max(180000, Math.round((best?.score || 720000) * run.social.rival.skill));
}

/** 只模拟对手/搭档的进度条，不参与判定，也不改写玩家成绩。 */
function updateSocial(time = 0) {
  const social = run?.social;
  if (!social) return;
  if (social.type === 'versus') {
    const target = rivalTarget();
    const progress = clamp(time / Math.max(1, engine?.length || activeSong().length), 0, 1);
    const simulated = Math.round(target * (0.06 + 0.94 * progress) * (1 + Math.sin(time * 1.7 + social.rival.skill * 9) * 0.006));
    social.rival.score = Math.max(social.rival.score, Math.min(target, simulated));
    const player = techScore();
    if ($('rivalscore')) $('rivalscore').textContent = String(social.rival.score).padStart(7, '0');
    if ($('rivalnote')) $('rivalnote').textContent = player >= social.rival.score ? '你领先' : '对手领先';
  } else if (social.type === 'coop') {
    const partner = social.partner;
    if ($('rivalscore')) $('rivalscore').textContent = `接句 ${partner.phrases}`;
    if ($('rivalnote')) $('rivalnote').textContent = `合势 +${partner.bonus}`;
  }
}

function updateHUD() {
  if (!run) return;
  const stats = run.stats;
  $('score').textContent = String(Math.min(1000000, Math.round(stats.sum / Math.max(1, run.planned) * 1000000))).padStart(7, '0');
  $('heat').style.transform = `scaleX(${stats.heat / 100})`;
  $('imprints').textContent = `印记 ${stats.marks}`;
  const route = routeOf(run.state);
  $('routebar').textContent = [run.owned.map(id => CARDS.find(card => card.id === id)?.name).filter(Boolean).join(' / '), route?.label].filter(Boolean).join(' · ');
  $('app').classList.toggle('fever', Boolean(engine?.fever));
  $('fever-label').textContent = engine?.fever ? '满堂彩' : '演出热度';
  const focusButton = $('focus');
  const hasFocus = run.owned.includes('stage');
  focusButton.hidden = !hasFocus || Boolean(run.watch);
  if (hasFocus && engine) {
    focusButton.classList.toggle('ready', engine.charge >= 100 && !engine.focusActive);
    focusButton.classList.toggle('active', engine.focusActive);
    focusButton.textContent = engine.focusActive ? '定场中' : engine.charge >= 100 ? '定场 · 可观' : `${Math.round(engine.charge)}%`;
  }
}

function eventScreen(index) {
  phase = 'event';
  const decision = DECISIONS[index];
  const view = decisionsFor(run.state)[index];
  const speaker = CHARACTERS[decision.speaker] || { name: '说戏人', role: '', portrait: 'npc0' };
  $('app').classList.remove('inplay');
  $('hud').hidden = true;
  screen(`<span class="chapter">${decision.title}</span><img class="portrait" src="${ASSETS[decision.face] || ASSETS[speaker.portrait]}" alt="${escapeText(speaker.name)}"><div class="event-copy"><span class="speaker">${escapeText(speaker.name)} / ${escapeText(speaker.role)}</span><p>${decision.text}</p>${run.clueSummary ? `<p class="clue-note">戏本：${run.clueSummary}</p>` : ''}${view.choices.map((choice, i) => `<button class="choice" data-choice="${i}" ${choice.locked ? 'disabled' : ''}>${escapeText(choice.text)}<small>${escapeText(choice.locked ? choice.locked : choice.hint)}</small></button>`).join('')}</div>`, 'event-screen');
  $('overlay').querySelectorAll('[data-choice]').forEach(button => button.addEventListener('click', () => {
    const selected = Number(button.dataset.choice);
    const applied = applyChoice(run.state, decision.id, decision.choices[selected]?.id);
    if (!applied) { toast('这一条还走不通'); return; }
    phase = 'reply';
    run.clueSummary = run.state.clues.length ? run.state.clues.map(id => CLUES.find(clue => clue.id === id)?.short).filter(Boolean).join('；') : '';
    screen(`<div class="reply-face"><img src="${ASSETS[applied.face] || ASSETS[decision.face]}" alt=""></div><h2>${escapeText(decision.title)}</h2><p>${escapeText(applied.reply)}</p><p class="relation">信任 ${run.state.trust > 0 ? '+' : ''}${run.state.trust} / 班主 ${run.state.boss > 0 ? '+' : ''}${run.state.boss} / 勇气 ${run.state.courage > 0 ? '+' : ''}${run.state.courage}</p><button class="btn primary" data-a="next">${index === 2 ? '走向压轴' : '幕间择艺'}</button>`, 'reply-screen');
    click('[data-a="next"]', () => {
      if (index === 2) { tutorial(() => cardScreen(2)); return; }
      if (index === 0) { gongScreen(() => tutorial(() => investigateScreen(0))); return; }
      tutorial(() => cardScreen(index));
    });
  }));
}

/**
 * Optional backstage survey between act one and act two. Every card can be
 * opened; the player may leave at any time. Clues feed the trust/courage
 * values and unlock the third decision's "公开戏单" route.
 */
function investigateScreen(nextIndex) {
  phase = 'investigate';
  $('app').classList.remove('inplay');
  $('hud').hidden = true;
  const render = () => {
    screen(`<h2>后台寻物 · 戏单之外</h2><p class="muted">演出间隙，你可以看看这三件东西。找到的线索会改变后续对话，并打开新的压轴选择。</p><div class="cluegrid">${CLUES.map(clue => `<button class="clue ${run.state.clues.includes(clue.id) ? 'found' : ''}" data-clue="${clue.id}"><img src="${ASSETS[clue.art]}" alt="${escapeText(clue.name)}"><strong>${escapeText(clue.name)}</strong><small>${run.state.clues.includes(clue.id) ? '已记录' : '点击查看'}</small></button>`).join('')}</div><p class="muted">已找到 ${run.state.clues.length}/${CLUES.length}。可以全部查看，也可以直接继续。</p><button class="btn primary" data-a="next">带着线索去对话</button>`, 'investigate-screen');
    $('overlay').querySelectorAll('[data-clue]').forEach(button => button.addEventListener('click', () => {
      if (!run.state.clues.includes(button.dataset.clue)) player.ui('clue-found');
      const clue = addClue(run.state, button.dataset.clue);
      run.clueSummary = run.state.clues.map(id => CLUES.find(item => item.id === id)?.short).filter(Boolean).join('；');
      phase = 'clue';
      screen(`<h2>${escapeText(CLUES.find(item => item.id === button.dataset.clue).name)}</h2><div class="clue-art"><img src="${ASSETS[CLUES.find(item => item.id === button.dataset.clue).art]}" alt=""></div><p>${escapeText(CLUES.find(item => item.id === button.dataset.clue).text)}</p><p class="relation">信任 ${run.state.trust > 0 ? '+' : ''}${run.state.trust} / 勇气 ${run.state.courage > 0 ? '+' : ''}${run.state.courage}</p><p class="muted">线索已放入戏本，压轴前可回顾。</p><button class="btn primary" data-a="back">继续查看后台</button>`, 'clue-screen');
      click('[data-a="back"]', () => { phase = 'investigate'; render(); });
    }));
    click('[data-a="next"]', () => tutorial(() => cardScreen(nextIndex)));
  };
  render();
}

function chapterScreen(index) {
  phase = 'chapter';
  const decision = DECISIONS[index];
  const speaker = CHARACTERS[decision.speaker] || { name: '说戏人', role: '', portrait: 'npc0' };
  const route = routeOf(run.state);
  screen(`<h2>${escapeText(decision.title)}</h2><div class="chapter-card"><img class="portrait" src="${ASSETS[decision.face] || ASSETS[speaker.portrait]}" alt="${escapeText(speaker.name)}"><span class="speaker">${escapeText(speaker.name)} / ${escapeText(speaker.role)}</span><p>${escapeText(decision.text)}</p></div><p class="relation">信任 ${run.state.trust} · 班主 ${run.state.boss} · 勇气 ${run.state.courage} · 线索 ${run.state.clues.length}${route ? ` · ${route.label}` : ''}</p><button class="btn primary" data-a="next">继续</button>`, 'chapter-screen');
  click('[data-a="next"]', () => eventScreen(index));
}

/**
 * "接锣" warm-up: three pads light up in a fixed order, the player repeats it.
 * Optional — skipping never blocks the story — and it only pays build score,
 * so it can't inflate the technical score.
 */
function gongScreen(next) {
  phase = 'gong';
  let ready = false;
  let position = 0;
  const sequence = GONG_SEQUENCE;
  $('app').classList.remove('inplay');
  $('hud').hidden = true;
  const render = () => {
    screen(`<h2>接锣准备 · 听一遍，接一遍</h2><p class="center">看亮起的三个位置，再按同样顺序点回去。</p><div class="gong-pads"><button data-pad="0">左锣</button><button data-pad="1">中锣</button><button data-pad="2">右锣</button></div><p id="gong-text" class="muted center">点击示范开始，不计技术分。</p><button class="btn teal" data-a="demo">播放示范</button><button class="btn" data-a="skip">先上台，稍后再练</button>`, 'gong-screen');
    const pads = [...$('overlay').querySelectorAll('[data-pad]')];
    const demo = async () => {
      if (ready) return;
      ready = 'demo';
      position = 0;
      for (const pad of sequence) {
        if (phase !== 'gong') return;
        pads[pad].classList.add('lit');
        player.effect('tap', 'perfect', 1);
        await new Promise(resolve => setTimeout(resolve, 330));
        pads[pad].classList.remove('lit');
        await new Promise(resolve => setTimeout(resolve, 160));
      }
      if (phase !== 'gong') return;
      ready = true;
      $('gong-text').textContent = '轮到你了：接住这三个位置。';
    };
    click('[data-a="demo"]', demo);
    click('[data-a="skip"]', next);
    pads.forEach((pad, lane) => pad.addEventListener('click', () => {
      if (ready !== true) return;
      player.effect('tap', 'perfect', 1);
      pad.classList.add('lit');
      setTimeout(() => pad.classList.remove('lit'), 120);
      if (lane !== sequence[position]) {
        position = 0;
        ready = false;
        $('gong-text').textContent = '没关系，再看一次，或直接上台。';
        return;
      }
      position++;
      $('gong-text').textContent = `已接住 ${position}/3`;
      if (position === sequence.length) {
        ready = false;
        run.state.repaired = true;
        run.gongDone = true;
        run.stats.build += GONG_REWARD;
        phase = 'gongdone';
        screen(`<h2>接住了 · 心里有底</h2><div class="reply-face"><img src="${ASSETS.face1}" alt="阿棠"></div><p>师姐点了点头：“对，就是这个落点。”你把刚才的节奏记在手里。</p><p class="muted">准备奖励 +${GONG_REWARD} 构筑分，不改变技术分。</p><button class="btn primary" data-a="next">登台准备</button>`, 'gong-done');
        click('[data-a="next"]', next);
      }
    }));
  };
  render();
}

function cardScreen(index) {
  phase = 'cards';
  let selected = null;
  const options = offers(run.seed, index, run.owned);
  screen(`<h2>${index ? '幕间择艺' : '开场择艺'}</h2><p class="center muted">选择本折的演出路线</p>${options.map(card => `<button class="choice card" data-card="${card.id}"><img src="${ASSETS[card.id]}" alt=""><span><b>${card.name}</b><small>${card.route}</small><small>${card.desc}</small></span></button>`).join('')}<button class="btn primary" data-a="confirm" disabled>选定，继续登台</button>`);
  $('overlay').querySelectorAll('[data-card]').forEach(button => button.addEventListener('click', () => {
    selected = button.dataset.card;
    $('overlay').querySelectorAll('[data-card]').forEach(item => item.classList.toggle('selected', item === button));
    $('overlay').querySelector('[data-a="confirm"]').disabled = false;
  }));
  click('[data-a="confirm"]', () => {
    if (!selected) return;
    if (selected !== 'encore') run.owned.push(selected);
    launch(selected === 'encore');
  });
}

/** Auto-release 定场 when the run carries the card but the player never taps it. */
function autoFocus() {
  if (!run || !engine || run.watch || phase !== 'playing') return;
  if (!run.owned.includes('stage') || cfg.focusAuto === false) return;
  if (engine.charge < 100 || engine.focusActive) return;
  const now = playTime();
  // The reward only pays when a full phrase settles inside the 5 s window, so
  // the look-ahead checks the phrase end rather than just the next note. The
  // old 1.2 s check could open windows that never had a chance to pay out.
  const pending = engine.notes.filter(note => note.head === null);
  if (!pending.length || pending[0].t - now < 0.8) return;
  const phrase = pending[0].p;
  const ends = pending.filter(note => note.p === phrase).map(note => note.end);
  const phraseEnd = ends.length ? Math.max(...ends) : pending[0].end;
  if (phraseEnd - now <= 4.5) engine.focus(now, 'auto');
}

/** 把当前舞台画面缩存一份（一次 drawImage，不做 PNG 编码），供成绩卡使用。 */
function captureStageFrame() {
  const source = $('stagecanvas');
  if (!source || !source.width || !source.height) return;
  const width = Math.min(900, source.width);
  const height = Math.max(1, Math.round(width * source.height / source.width));
  const shot = document.createElement('canvas');
  shot.width = width;
  shot.height = height;
  const context = shot.getContext('2d');
  if (!context) return;
  context.drawImage(source, 0, 0, width, height);
  stageFrame = shot;
}

function finishSegment() {
  if (phase !== 'playing') return;
  // 此刻画布上还是上一帧 rAF 画出来的 playing 末帧，先留住再改相位。
  captureStageFrame();
  phase = 'interlude';
  player.stop();
  clearInputs();
  $('app').classList.remove('fever');
  if (!run.watch) run.records.push({ songId: activeSong().id, owned: [...run.owned], encore: run.encore, events: engine.events,
    cardPath: [...run.owned], score: score(run.stats).score, phrases: run.stats.phrases, build: run.stats.build });
  if (run.watch) {
    const nextPosition = run.position + 1;
    if (nextPosition < run.playlist.length) {
      run.position = nextPosition;
      const record = run.replay.records[run.position];
      run.owned = [...record.owned];
      launch(record.encore, record);
    } else {
      // Keep position on the last replayed song so results can still read its
      // title and character context. A past-the-end position makes activeSong()
      // undefined and used to leave the replay with a blank screen.
      results();
    }
    return;
  }
  if (run.position === run.playlist.length - 1) { results(); return; }
  screen(`<h2>${escapeText(activeSong().title)} / 落幕</h2><p class="center">下一折，换一种身段与节奏。</p><button class="btn primary" data-a="next">回到后台</button>`);
  click('[data-a="next"]', () => { run.position++; eventScreen(run.position); });
}

function results() {
  phase = 'results';
  player.stop();
  clearInputs();
  $('hud').hidden = true;
  $('app').classList.remove('inplay', 'fever');
  const stats = run.stats;
  const result = score(stats);
  const rank = result.accuracy >= 95 ? 'S' : result.accuracy >= 86 ? 'A' : result.accuracy >= 72 ? 'B' : 'C';
  const story = run.mode === 'story';
  const social = run.social || null;
  const versus = social?.type === 'versus';
  const coop = social?.type === 'coop';
  const rivalScore = versus ? Math.max(social.rival.score, rivalTarget()) : 0;
  if (versus) social.rival.score = rivalScore;
  const socialOutcome = versus ? (result.score > rivalScore ? '胜' : result.score < rivalScore ? '负' : '平') : '';
  const endingId = story ? resolveEnding(run.state) : null;
  const end = endingId ? ENDINGS[endingId] : null;
  const key = `best.${RULE}.${run.playlist.join('-')}.${run.diff}.${run.assist}`;
  const previous = storage.read(key, null);
  const newBest = !run.watch && run.mode !== 'practice' && (!previous || result.score > previous.score);
  if (newBest) storage.write(key, { ...result, build: stats.build, maxCombo: stats.maxCombo });
  if (!run.watch && run.mode !== 'practice') {
    // Local board keeps the latest five real performances for this song/difficulty.
    const recentKey = `recent.${RULE}.${run.playlist[0]}.${run.diff}.${run.assist}`;
    const recent = storage.read(recentKey, []);
    recent.push({ score: result.score, accuracy: result.accuracy, maxCombo: stats.maxCombo, ts: Date.now() });
    storage.write(recentKey, recent.slice(-5));
  }
  if (!run.watch && run.mode !== 'practice') {
    storage.write('replay', { v: RULE, mode: run.mode, character: run.character, diff: run.diff, assist: run.assist, music: run.music,
      seed: run.seed, playlist: run.playlist, state: run.state, records: run.records, routes: run.records.map(record => record.cardPath || null) });
    if (run.locked) {
      // 每天一榜、每天一难度：键里带日期与难度，写入用开局钉死的 run.dailyDate。
      const day = run.dailyDate || dailyData().date;
      storage.write(`daily.${RULE}.${day}.${run.diff}`, { score: result.score, accuracy: result.accuracy, perfect: stats.perfect, miss: stats.miss, phrases: stats.phrases, build: stats.build, maxCombo: stats.maxCombo });
    }
    if (story) {
      const stored = storage.read('endings', []);
      const unlocked = Array.isArray(stored) ? stored : [];
      if (!unlocked.includes(endingId)) unlocked.push(endingId);
      storage.write('endings', unlocked);
    }
  }
  const average = stats.offsets.length ? stats.offsets.reduce((a, b) => a + b, 0) / stats.offsets.length : 0;
  // 同一条演出才算"同一场挑战"：曲目 + 难度 + 辅助 + 种子缺一不可，
  // 否则换一条候选卡序（种子不同）也会被当成逐项对比。
  const sameTicket = ticket && ticket.songId === run.playlist[0] && ticket.diff === run.diff
    && ticket.assist === run.assist && ticket.seed === run.seed;
  const compare = sameTicket ? `
    <div class="comparison"><h3>与好友逐项对比</h3>
      <p>技术分 ${ticket.score} / 本场 ${result.score} ${result.score > ticket.score ? '↑' : result.score < ticket.score ? '↓' : '='}</p>
      <p>准确率 ${(ticket.accuracy ?? 0).toFixed(2)}% / ${result.accuracy.toFixed(2)}%</p>
      <p>完整乐句 ${ticket.phrases ?? 0} / ${stats.phrases}</p>
      <p>最高连击 ${ticket.maxCombo ?? 0} / ${stats.maxCombo}</p>
      <p>构筑收益 ${ticket.build ?? 0} / ${stats.build}</p>
      <p class="muted">好友路线 ${(ticket.cards || []).map(id => CARDS.find(card => card.id === id)?.name || id).join(' / ') || '无'} / 本场 ${run.owned.map(id => CARDS.find(card => card.id === id)?.name || id).join(' / ') || '无'}</p>
    </div>` : '';
  const character = activeCharacter();
  // The four endings must differ visually, not only in copy: the ending decides
  // where the performer stands, who shares the frame and how bright the light is.
  const castPose = story ? { truth: 'ensemble', partner: 'duet', solo: 'solo', side: 'wings' }[endingId] : 'solo';
  const castClass = `ending-${endingId || 'solo'}`;
  // 结局插画来自素材总包：四种谢幕各有 1024×1536 原画，作为结算页的横向场景带。
  const endingArt = story ? { truth: 'truth', partner: 'duet', solo: 'solo', side: 'side' }[endingId] : null;
  const heroStyle = endingArt
    ? ` style="background-image:linear-gradient(90deg,#140d08e6,#140d0870 55%,#140d08b8),url(${ASSETS['ending-' + endingArt]})"`
    : '';
  screen(`<div class="result-hero ${story ? castClass : ''} ${endingArt ? 'has-art' : ''}"${heroStyle}><div class="result-portrait ${castPose}">${portrait(character)}</div><strong>${rank}</strong><span>${run.watch ? '演出回放' : story ? end.name : run.mode === 'practice' ? '学戏小结' : versus ? '同台对擂' : coop ? '双人搭戏' : '演出谢幕'}</span>${story ? `<em class="cast-tag">${castPose === 'ensemble' ? '同台谢幕' : castPose === 'duet' ? '并肩谢幕' : castPose === 'wings' ? '侧幕帮衬' : '独挑压轴'}</em>` : ''}</div>
    <h3 class="result-title">${escapeText(story ? '月下折梅' : activeSong().title)}</h3>
    <p>${story ? end.text : versus ? `同一段谱，和${escapeText(social.rival.name)}的本地模拟比分对照；胜负只用于演示同台界面。` : coop ? `和${escapeText(social.partner.name)}的本地模拟搭档共享这段演出；搭档接句不计入你的技术判定。` : stats.miss === 0 ? '完整接住这一段。每一次收袖，每一句成势，都留在这场演出里。' : '这一折已经演完。再接一段，把展袖、收势和亮相连得更完整。'}</p>
    ${story ? `<p class="relation">决定：${end.subtitle} / 信任 ${run.state.trust} · 班主 ${run.state.boss} · 勇气 ${run.state.courage} · 线索 ${run.state.clues.length}</p>` : ''}
    <div class="stats"><div>技术分<b>${result.score}</b></div><div>准确率${run.assist ? ' / 辅助' : ''}<b>${result.accuracy.toFixed(2)}%</b></div><div>最高连击<b>${stats.maxCombo}</b></div><div>完整乐句<b>${stats.phrases}</b></div><div>精准 / 漂亮<b>${stats.perfect} / ${stats.great}</b></div><div>接住 / 失手<b>${stats.good} / ${stats.miss}</b></div><div>构筑奖励<b>${run.watch ? '—' : stats.build}</b></div><div>满堂彩高光<b>${stats.feverCount}</b></div></div>
    ${versus ? `<div class="comparison social-compare"><h3>同台对擂 · 本地模拟</h3><p>你 ${result.score} / ${escapeText(social.rival.name)} ${rivalScore} <b class="social-outcome">${socialOutcome}</b></p><p>对手强度 ${Math.round(social.rival.skill * 100)}% · ${escapeText(social.rival.troupe)} · 准确率只作演示</p><p class="muted">没有联网、没有匹配、没有上传；这是同台界面的本地模拟。</p></div>` : ''}
    ${coop ? `<div class="comparison social-compare"><h3>双人搭戏 · 本地模拟</h3><p>${escapeText(social.partner.name)} 接句 ${social.partner.phrases} 次 · 合势 +${social.partner.bonus}</p><p>你的技术分 ${result.score} · 合作展示分 ${result.score + social.partner.bonus}</p><p class="muted">搭档为本地自动接句，不是实时联机；不改变你的实际准确率。</p></div>` : ''}
    <p class="muted">${run.watch ? '回放不刷新纪录 / 定场构筑奖励不重放' : run.mode === 'practice' ? '练习不计正式纪录' : newBest ? '个人新纪录' : `个人最佳 ${previous?.score || 0}`} / ${Math.abs(average) < 12 ? '输入很准' : average < 0 ? `偏早${Math.round(-average)}ms` : `偏晚${Math.round(average)}ms`}</p>${compare}
    <div class="row"><button class="btn primary" data-a="again">再演一次</button><button class="btn" data-a="home">回首页</button></div>
    <div class="row"><button class="btn teal" data-a="replay">只看演出回放</button><button class="btn" data-a="share">递一封戏帖</button></div>
    ${story ? '<button class="btn" data-a="path">这一晚，由你改写 · 选择回顾</button>' : ''}<button class="btn" data-a="export">导出成绩卡</button>`, 'results-screen');
  // 再演一次必须带着这一场的锁：不传 diff/assist 会回落到用户自选（每日锁被绕过），
  // 不传 locked 则第二场不写榜。
  click('[data-a="again"]', () => begin(run.mode, run.playlist[0], {
    seed: run.seed, part: run.part, diff: run.diff, assist: run.assist,
    locked: run.locked, dailyDate: run.dailyDate,
    rival: run.social?.rivalIndex, partner: run.social?.partnerIndex,
  }));
  click('[data-a="home"]', home);
  click('[data-a="replay"]', replay);
  click('[data-a="share"]', share);
  click('[data-a="export"]', exportCard);
  click('[data-a="path"]', () => pathScreen(results));
}

/** Choice-by-choice review of the story run, including the clues found. */
function pathScreen(back) {
  const route = routeOf(run.state);
  const end = ENDINGS[resolveEnding(run.state)];
  screen(`<h2>这一晚，由你改写</h2><p class="relation">谢幕：${end.name} — ${end.subtitle}</p>${run.state.choices.map((choice, index) => `<div class="log"><strong>${index + 1}. ${escapeText(DECISIONS.find(item => item.id === choice.decision)?.title || '')}</strong><br>${escapeText(choice.text)}</div>`).join('')}<h3>找到的线索</h3>${run.state.clues.map(id => { const clue = CLUES.find(item => item.id === id); return clue ? `<p class="muted">${escapeText(clue.name)}：${escapeText(clue.short)}</p>` : ''; }).join('') || '<p class="muted">你没有调查后台。</p>'}<h3>台上的关系</h3><p class="relation">信任 ${run.state.trust} · 班主 ${run.state.boss} · 勇气 ${run.state.courage}${route ? ` · ${route.label}` : ''}</p><button class="btn primary" data-a="back">返回</button>`, 'path-screen');
  click('[data-a="back"]', back);
}

function validReplay(data) {
  return data && data.v === RULE && DIFFICULTIES.includes(data.diff) && ['a', 'r'].includes(data.music) &&
    typeof data.assist === 'boolean' && Array.isArray(data.playlist) && data.playlist.length > 0 && data.playlist.length <= 3 &&
    data.playlist.every(id => Boolean(findSong(id))) && Array.isArray(data.records) && data.records.length === data.playlist.length &&
    data.state && (Array.isArray(data.state.picks) || Array.isArray(data.state.choices)) && data.records.every((record, index) => record.songId === data.playlist[index] &&
      Array.isArray(record.owned) && record.owned.every(id => CARDS.some(card => card.id === id)) &&
      Array.isArray(record.events) && record.events.length < 4000 && record.events.every(event =>
        Number.isInteger(event.id) && event.id >= 0 && event.id < 2000 && ['perfect', 'great', 'good', 'miss'].includes(event.j) &&
        typeof event.tail === 'boolean' && Number.isFinite(event.t) && event.t >= -1 && event.t <= findSong(record.songId).length + 2));
}

async function replay() {
  const data = storage.read('replay', null);
  if (!validReplay(data)) { toast('没有兼容的完整演出回放'); return; }
  const request = ++generation;
  player.stop();
  const song = findSong(data.playlist[0]);
  const prepared = player.prepare(audioSong(song)).catch(error => ({ error }));
  // Replays recorded before 5.1 carry the old {trust, boss, picks} shape; restore
  // them through newStory() so resolveEnding always sees the full state.
  const restored = { ...newStory(), ...(data.state || {}) };
  if (!Array.isArray(restored.choices)) restored.choices = [];
  if (!Array.isArray(restored.clues)) restored.clues = [];
  run = { ...data, position: 0, watch: true, stats: newStats(), owned: [...data.records[0].owned], replay: data, records: [], part: null, state: restored };
  run.planned = data.records.reduce((total, record) => total + makeChart(findSong(record.songId), data.diff, record.encore).nodes, 0);
  phase = 'loading';
  screen('<h2>回放备场</h2><div class="loading-line"></div>');
  const preparedResult = await prepared;
  // Returning home while audio is decoding invalidates this replay. Do not let
  // the late promise touch the cleared run or launch a new segment.
  if (request !== generation || !run || phase !== 'loading') return;
  run.prepared = preparedResult?.error ? null : preparedResult;
  replayIndex = 0;
  launch(data.records[0].encore, data.records[0]);
}

function encode(data) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(code) {
  try {
    if (code.length > 3000) return null;
    const object = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))));
    return object.v === RULE && DIFFICULTIES.includes(object.diff) && typeof object.assist === 'boolean' &&
      songs.some(song => song.id === object.songId) && Number.isInteger(object.seed) && object.seed >= 0 && object.seed < 2 ** 32 &&
      Number.isInteger(object.score) && object.score >= 0 && object.score <= 1000000 ? object : null;
  } catch { return null; }
}
function share() {
  if (run.mode === 'practice' || run.watch || run.mode === 'story') { toast('完成一首选曲关卡后即可递帖'); return; }
  const result = score(run.stats);
  // A ticket carries the full comparison surface, not one number: accuracy,
  // phrases, combo, build and the card path the challenger took.
  // 戏帖带日期：跨天接帖不会污染当日榜；只有"今天的每日挑战"才恢复锁。
  const object = {
    v: RULE, mode: run.mode, songId: run.playlist[0], diff: run.diff, assist: run.assist, seed: run.seed,
    score: result.score, accuracy: Math.round(result.accuracy * 100) / 100,
    phrases: run.stats.phrases, maxCombo: run.stats.maxCombo, build: run.stats.build,
    route: run.state.route || null, cards: [...run.owned],
    ...(run.mode === 'daily' ? { date: run.dailyDate || dailyData().date } : {}),
  };
  const code = encode(object);
  const link = location.protocol === 'file:' ? code : location.href.split('#')[0].split('?')[0] + '#tie=' + code;
  screen(`<h2>递一封戏帖</h2><p>${escapeText(activeSong().title)} / ${names[run.diff]}</p><div class="stats"><div>技术分<b>${result.score}</b></div><div>准确率<b>${result.accuracy.toFixed(2)}%</b></div><div>完整乐句<b>${run.stats.phrases}</b></div><div>最高连击<b>${run.stats.maxCombo}</b></div><div>构筑奖励<b>${run.stats.build}</b></div><div>演出路线<b>${run.owned.map(id => CARDS.find(card => card.id === id)?.name || id).join(' / ') || '无'}</b></div></div><label class="field-label" for="ticket">戏帖链接或离线码</label><textarea id="ticket" class="textbox" rows="4" readonly>${escapeText(link)}</textarea><p class="muted">好友使用相同关卡、难度、辅助和种子，结算会逐项对比准确率、乐句、连击与构筑收益。本地成绩可修改。</p><button class="btn primary" data-a="copy">复制戏帖</button><button class="btn" data-a="back">返回结算</button>`);
  click('[data-a="copy"]', async () => {
    const box = $('ticket'); box.select();
    try { await navigator.clipboard.writeText(link); toast('已复制'); } catch { document.execCommand('copy'); toast('已选择，可长按复制'); }
  });
  click('[data-a="back"]', results);
}
function acceptTicket() {
  if (!ticket) return;
  selectedId = ticket.songId;
  // 接每日戏帖必须把 locked 还回去，否则结算不写当日榜（好友的成绩静默丢失）；
  // 日期对不上（隔天帖子）只用它自己的难度/种子，不占今天的位置。
  const dailyToday = ticket.mode === 'daily' ? dailyData().date : null;
  const sameDay = Boolean(dailyToday) && (!ticket.date || ticket.date === dailyToday);
  begin(ticket.mode === 'daily' ? 'daily' : 'stage', ticket.songId, {
    seed: ticket.seed, diff: ticket.diff, assist: ticket.assist,
    locked: sameDay, dailyDate: sameDay ? dailyToday : null,
  });
}
function importTicket() {
  phase = 'menu';
  screen('<h2>接一封戏帖</h2><label class="field-label" for="ticket-input">粘贴好友的戏帖链接或离线码</label><textarea id="ticket-input" class="textbox" rows="4"></textarea><button class="btn primary" data-a="accept">接帖登台</button><button class="btn" data-a="back">返回</button>');
  click('[data-a="back"]', bookScreen);
  click('[data-a="accept"]', () => {
    const value = $('ticket-input').value.trim().split('#tie=').at(-1);
    ticket = decode(value);
    if (!ticket) { toast('戏帖无效或规则版本不同'); return; }
    acceptTicket();
  });
}
function exportCard() {
  const canvas = document.createElement('canvas');
  canvas.width = 900; canvas.height = 1200;
  const context = canvas.getContext('2d');
  context.fillStyle = '#1b100b'; context.fillRect(0, 0, 900, 1200);
  // 上部 900×600 是 3:2，演出画面随视口约 1:1~1.3:1：用 cover 裁剪而不是硬拉伸，
  // 否则演员会被横向压扁约 1.5 倍。优先用收势时缓存的末帧。
  const shot = stageFrame || $('stagecanvas');
  const scale = Math.max(900 / shot.width, 600 / shot.height);
  const drawWidth = shot.width * scale;
  const drawHeight = shot.height * scale;
  context.drawImage(shot, (900 - drawWidth) / 2, (600 - drawHeight) / 2, drawWidth, drawHeight);
  const gradient = context.createLinearGradient(0, 470, 0, 650);
  gradient.addColorStop(0, '#1b100b00'); gradient.addColorStop(1, '#1b100b');
  context.fillStyle = gradient; context.fillRect(0, 470, 900, 200);
  const result = score(run.stats);
  context.textAlign = 'center'; context.fillStyle = '#e8c67d'; context.font = '52px SimSun, serif';
  context.fillText('掌上有戏', 450, 700);
  context.font = '30px SimSun, serif'; context.fillText(activeSong().title, 450, 760);
  context.font = '68px Georgia, serif'; context.fillText(String(result.score), 450, 875);
  context.fillStyle = '#f8ecd5'; context.font = '28px SimSun, serif';
  context.fillText(`准确率 ${result.accuracy.toFixed(2)}%  最高连击 ${run.stats.maxCombo}`, 450, 950);
  context.fillText(`${activeCharacter().name}  ${names[run.diff]}`, 450, 1010);
  context.font = '20px SimSun, serif'; context.fillText('本地演出记录', 450, 1110);
  canvas.toBlob(blob => {
    if (!blob) { toast('当前浏览器无法导出'); return; }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = '掌上有戏-成绩卡.png'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  });
}

function bookScreen() {
  stopPreview();
  phase = 'menu';
  $('app').classList.remove('homeview');
  const stored = storage.read('endings', []);
  const unlocked = Array.isArray(stored) ? stored : [];
  screen(`<h2>戏本与收藏</h2><h3>月下折梅</h3><p>你扮演临时登台的替补阿棠，在开演前夜替师姐顶上压轴。三次关键抉择、一次后台调查，通往四种不同的谢幕。</p>${Object.entries(ENDINGS).map(([id, value]) => `<p class="ending-entry">${unlocked.includes(id) ? '已解锁' : '未解锁'} / ${value.name} — ${value.subtitle}</p>`).join('')}<h3>本地音乐戏单</h3><p class="muted">六首音乐取自你提供的本地文件。演出片段经过响度处理与拍点分析。谱面及动作是游戏化编排。</p><h3>角色与身段</h3><p class="muted">角色采用多幅身段关键图、动作过渡与水袖轨迹。角色和剧情均为虚构。</p><button class="btn teal" data-a="replay">观看上次完整演出</button><button class="btn" data-a="import">导入好友戏帖</button><button class="btn" data-a="back">回首页</button>`);
  click('[data-a="replay"]', replay);
  click('[data-a="import"]', importTicket);
  click('[data-a="back"]', home);
}

function settingsScreen() {
  stopPreview();
  phase = 'settings';
  $('app').classList.remove('homeview');
  screen(`<h2>演出设置</h2><label class="setting">辅助判定<input id="assist" type="checkbox"></label><label class="setting">减少光效<input id="low" type="checkbox"></label><label class="setting">触感反馈<input id="haptics" type="checkbox"></label><label class="setting">下落流速<input id="speed" type="range" min="0.7" max="1.6" step="0.05"></label><label class="setting">音画偏移 <output id="offlabel"></output><input id="offset" type="range" min="-300" max="300" step="5"><small class="muted" id="latency-hint"></small></label><label class="setting">音乐音量<input id="volume" type="range" min="0" max="1" step="0.05"></label><label class="setting">击打音量<input id="sfx" type="range" min="0" max="1" step="0.05"></label><label class="setting">舞台亮度 <output id="brightlabel"></output><input id="stageBright" type="range" min="0.4" max="1.4" step="0.05"></label><label class="setting">定场自动释放<input id="focusAuto" type="checkbox"></label><label class="setting">原创剧情配乐<select id="music"><option value="a">古韵器乐</option><option value="r">律动编曲</option></select></label><p class="muted">流速只调整视觉。偏移为正时，判定时间后移。辅助判定单独记录。减少光效会降低舞台、粒子和镜头运动。</p><button class="btn teal" data-a="calibrate">点拍校准 · 8 次 + 判定音试听</button><button class="btn primary" data-a="save">保存并返回</button>`);
  for (const key of ['assist', 'low', 'haptics', 'focusAuto']) $(key).checked = cfg[key];
  for (const key of ['speed', 'offset', 'volume', 'sfx', 'music', 'stageBright']) $(key).value = cfg[key];
  $('brightlabel').textContent = `${Math.round(cfg.stageBright * 100)}%`;
  $('stageBright').oninput = () => { $('brightlabel').textContent = `${Math.round(Number($('stageBright').value) * 100)}%`; };
  $('offlabel').textContent = cfg.offset + 'ms';
  const latencyHint = $('latency-hint');
  if (latencyHint) latencyHint.textContent = `设备自动补偿约 ${(player.latency() * 1000).toFixed(0)}ms；可用点拍校准写入实测偏移`;
  $('offset').oninput = () => { $('offlabel').textContent = $('offset').value + 'ms'; };
  click('[data-a="save"]', () => {
    for (const key of ['assist', 'low', 'haptics', 'focusAuto']) cfg[key] = $(key).checked;
    for (const key of ['speed', 'offset', 'volume', 'sfx', 'stageBright']) cfg[key] = Number($(key).value);
    cfg.music = $('music').value;
    saveConfig(); renderer.setMotion(cfg.low); player.setVolume(cfg.volume, cfg.sfx); home();
  });
  click('[data-a="calibrate"]', calibrateScreen);
}

/** Eight-tap calibration: hears clicks, estimates device offset after a fixed reaction baseline. */
function calibrateScreen() {
  clearCalibration();
  phase = 'calibrate';
  stopPreview();
  $('app').classList.remove('homeview');
  $('hud').hidden = true;
  const beats = [];
  const taps = [];
  let running = false;
  let suggested = null;
  let status = '准备开始';
  const setStatus = text => { status = text; const el = $('cal-status'); if (el) el.textContent = text; };
  const pulse = () => {
    const el = $('cal-pulse');
    if (el?.animate) el.animate([{ transform: 'scale(1)', opacity: 0.95 }, { transform: 'scale(1.12)', opacity: 0.55 }, { transform: 'scale(1)', opacity: 0.95 }], { duration: 180 });
  };
  const render = () => {
    screen(`<h2>点拍校准</h2><p class="center">听到“叮”时点击大按钮，连续 8 次。建议用演出时的设备与音量。</p>
      <div id="cal-pulse" class="${running ? 'active' : ''}"><b>${running ? '叮' : '准备'}</b></div>
      <button id="cal-tap" class="btn primary ${running ? '' : 'mutedbtn'}" ${running ? '' : 'disabled'}>${running ? '跟着声音点' : '点“开始”进入校准'}</button>
      <p class="center"><output id="cal-status">${status}</output></p>
      ${suggested !== null ? `<div class="comparison"><h3>建议偏移 ${suggested >= 0 ? '+' : ''}${suggested} ms</h3><p>已扣除约 80ms 人类反应基线；手机上可再用判定音试听微调。</p></div><div class="row"><button class="btn primary" data-a="adopt">采用并保存</button><button class="btn" data-a="retry">重测</button></div>` : ''}
      <h3>判定音试听</h3><div class="row">${[['tap', '点击'], ['heavy', '重拍'], ['release', '收袖'], ['phrase', '亮相']].map(([kind, label]) => `<button class="btn" data-sfx="${kind}">${label}</button>`).join('')}</div>
      <p class="muted center">试听使用当前音乐/击打音量。外放与耳机各听一次，重点听重拍与尾端是否清楚。</p>
      ${running ? '' : '<button class="btn" data-a="start">开始 8 次点拍</button>'}<button class="btn" data-a="back">返回设置</button>`, 'calibrate-screen');
    const tap = $('cal-tap');
    tap.onclick = () => {
      if (!running || !beats.length) return;
      const now = performance.now();
      const nearest = beats.reduce((best, time) => Math.abs(time - now) < Math.abs(best - now) ? time : best, beats[0]);
      if (Math.abs(nearest - now) <= 450) taps.push(now - nearest);
      setStatus(`已记录 ${taps.length} / 8 次`);
    };
    $('overlay').querySelectorAll('[data-sfx]').forEach(button => button.addEventListener('click', () => player.effect(button.dataset.sfx, 'perfect', 0)));
    click('[data-a="start"]', () => {
      beats.length = 0; taps.length = 0; suggested = null; running = true;
      setStatus('听“叮”并点击，1 / 8');
      render();
      let count = 0;
      const beat = () => {
        const at = performance.now();
        beats.push(at);
        player.ui('card-select');
        count++;
        pulse();
        setStatus(`已记录 ${taps.length} / 8 次 · 第 ${count} 拍`);
        if (count < 8) { calibrationTimer = setTimeout(beat, 600); return; }
        calibrationTimer = setTimeout(() => {
          running = false; calibrationTimer = null;
          const samples = taps.slice(-8).sort((a, b) => a - b);
          if (samples.length < 4) { setStatus('有效点击不足 4 次，请重测'); render(); return; }
          const take = Math.min(4, samples.length);
          const middle = samples.slice(Math.floor((samples.length - take) / 2), Math.floor((samples.length - take) / 2) + take);
          const median = middle.reduce((sum, value) => sum + value, 0) / middle.length;
          suggested = clamp(Math.round(median - 80), -300, 300);
          setStatus(`8 次完成 · 建议 ${suggested >= 0 ? '+' : ''}${suggested} ms`);
          render();
        }, 700);
      };
      calibrationTimer = setTimeout(beat, 700);
    });
    click('[data-a="retry"]', calibrateScreen);
    click('[data-a="adopt"]', () => { cfg.offset = suggested; saveConfig(); toast(`音画偏移已设为 ${suggested}ms`); settingsScreen(); });
    click('[data-a="back"]', settingsScreen);
  };
  render();
}

function pause() {
  if (phase !== 'playing' || !engine) return;
  pausedAt = Math.max(0, playTime());
  engine.suspend();
  player.stop();
  clearInputs();
  phase = 'paused';
  screen('<h2>稍歇一拍</h2><p class="center">恢复前有三拍准备，长按可以重新接回。</p><button class="btn primary" data-a="resume">继续演出</button><button class="btn" data-a="quit">回首页</button>');
  click('[data-a="resume"]', resume);
  click('[data-a="quit"]', home);
}
async function resume() {
  if (!engine || !run) return;
  const request = generation;
  const song = activeSong();
  const prepared = player.prepare(audioSong(song));
  phase = 'countdown';
  for (let count = 3; count > 0; count--) {
    screen(`<h2 class="resume-number">${count}</h2><p class="center">准备接戏</p>`);
    await new Promise(resolve => setTimeout(resolve, 650));
    if (request !== generation) return;
  }
  let buffer;
  try { buffer = await prepared; } catch { buffer = null; }
  if (request !== generation) return;
  clearScreen();
  manualTime = null;
  player.play(buffer, pausedAt + cfg.offset / 1000, 0.08, audioSong(song).audioKey || audioSong(song).id);
  engine.resume(pausedAt);
  phase = 'playing';
}

function handleDown(lane, pointer) {
  if (phase !== 'playing' || run?.watch || inputLanes.has(pointer)) return;
  inputLanes.set(pointer, lane);
  refreshPressed(lane);
  engine.press(lane, pointer, playTime());
}
function handleUp(pointer, cancel = false) {
  const lane = inputLanes.get(pointer);
  if (lane === undefined) return;
  inputLanes.delete(pointer);
  refreshPressed(lane);
  if (phase === 'playing' && !run?.watch) engine.release(pointer, playTime(), cancel);
}
const keys = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
window.addEventListener('keydown', event => {
  if (event.code === 'Escape') { pause(); return; }
  if (event.repeat || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  if (keys[event.code] !== undefined) { event.preventDefault(); handleDown(keys[event.code], 100 + keys[event.code]); }
});
window.addEventListener('keyup', event => {
  if (keys[event.code] !== undefined) handleUp(100 + keys[event.code]);
});
$('focus').addEventListener('click', () => focusNow());
function focusNow() {
  if (phase !== 'playing' || run?.watch || !engine) return;
  if (!engine.focus(playTime())) return;
  announce('定场 · 五秒从容');
  if (!player.ui('focus-ready')) player.effect('tap', 'perfect', 1);
  updateHUD();
}
$('field').addEventListener('pointerdown', event => {
  event.preventDefault();
  const rect = $('field').getBoundingClientRect();
  const lane = clamp(Math.floor((event.clientX - rect.left) / (rect.width / 4)), 0, 3);
  try { $('field').setPointerCapture(event.pointerId); } catch { /* Global release also handles lost capture. */ }
  handleDown(lane, event.pointerId);
});
function pointerRelease(event, cancelled = false) {
  handleUp(event.pointerId, cancelled);
}
window.addEventListener('pointerup', event => pointerRelease(event));
window.addEventListener('pointercancel', event => pointerRelease(event, true));
$('field').addEventListener('lostpointercapture', event => { if (inputLanes.has(event.pointerId)) pointerRelease(event, true); });
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
$('pause').addEventListener('click', pause);

function loop(now) {
  const wall = now / 1000;
  if (phase === 'playing' && engine) {
    const time = playTime();
    if (run.watch) {
      const events = engine.replayEvents;
      while (engine.replayCursor < events.length && events[engine.replayCursor].t <= time) engine.replay(events[engine.replayCursor++]);
    }
    engine.update(time);
    const remaining = Math.ceil(run.segmentStart - time);
    if (remaining > 0 && remaining !== countdownFrame) {
      countdownFrame = remaining;
      announce(remaining <= 2 ? `${remaining} / 准备起势` : '准备起势');
    }
    if (now - lastHUD > 70) {
      updateHUD();
      updateSocial(time);
      autoFocus();
      const song = activeSong();
      $('progress').style.transform = `scaleX(${clamp(time / engine.length, 0, 1)})`;
      const section = song.sections?.find(item => time >= item.start && time < item.end);
      // 戏文对齐到真实乐句起点：文字跳出的同一刻，第一枚方块也到线。
      const verse = verseAt(song, time, engine);
      const line = verse ? `戏文 · ${verse.text}` : section ? `${section.label} / ${themeNames[song.theme] || song.title}` : time < 1 ? '听拍，准备登台' : '';
      if ($('verse').textContent !== line) $('verse').textContent = line;
      lastHUD = now;
    }
    if (engine.finished) finishSegment();
  }
  renderer.draw({ wall, time: phase === 'paused' ? pausedAt : engine && phase === 'playing' ? playTime() : 0,
    phase, home: phase === 'home', song: activeSong(), character: activeCharacter(), notes: engine?.notes || [], stats: run?.stats || newStats(),
    pressed, watch: Boolean(run?.watch), speed: cfg.speed, fever: Boolean(engine?.fever),
    route: run?.state?.route || null, bright: cfg.stageBright });
  ticker = requestAnimationFrame(loop);
}

async function init() {
  renderer = new TheatreRenderer({ stageCanvas: $('stagecanvas'), fieldCanvas: $('field'), assets: ASSETS, characters, lowMotion: cfg.low });
  await renderer.ready();
  const observer = new ResizeObserver(() => renderer.resize());
  for (const id of ['app', 'stage', 'fieldwrap']) observer.observe($(id));
  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('hashchange', () => { ticket = decode(location.hash.split('tie=')[1] || ''); if (phase !== 'playing') home(); });
  ticket = decode(location.hash.split('tie=')[1] || '');
  home();
  ticker = requestAnimationFrame(loop);
}

if (new URLSearchParams(location.search).get('qa') === '1') {
  window.__qa = {
    get phase() { return phase; }, get run() { return run; }, get engine() { return engine; },
    get cfg() { return cfg; }, get song() { return activeSong(); }, get songs() { return songs; },
    get characters() { return characters; }, get metrics() { return renderer?.metrics; },

    get inputState() { return { lanes: [...inputLanes.entries()], pressed: [...pressed] }; },
    get audioState() {
      return {
      state: player.context?.state,
      silent: player.silent,
      time: player.time(),
      cacheKeys: [...player.cache.keys()],
      decodingKeys: [...player.decoding.keys()],
      sourceActive: Boolean(player.source),
      sourceKey: player.sourceKey,
      sourceDuration: player.source?.buffer?.duration ?? 0,
      contextTime: player.context?.currentTime ?? 0,
      uiSamples: player.uiCache.size,
      uiPlays: player.uiPlays,
      sfxSamples: player.sfxCache.size,
      sfxPlays: player.sfxPlays,
    };
  },
    home, begin, launch, library, castScreen, results, pause, resume, replay, handleDown, handleUp, settingsScreen,
    config(value) { Object.assign(cfg, value); renderer?.setMotion(cfg.low); },
    manual(value) { manualTime = value; },
    snapshot() { return { phase, stats: run?.stats, expected: run?.planned, notes: engine?.nodes, song: activeSong()?.id, ending: run ? ending(run.state) : null }; },
    async start(songId, diff = 'normal', options = {}) {
      cfg.diff = diff;
      await begin('stage', songId, options);
      if (phase === 'tutorial') { storage.write('help', true); await launch(); }
      manualTime = 0;
    },
    perfect() {
      const events = engine.notes.flatMap(note => [{ t: note.t, note, tail: false }, ...(note.kind === 'hold' ? [{ t: note.end, note, tail: true }] : [])]);
      events.sort((a, b) => a.t - b.t || Number(b.tail) - Number(a.tail));
      for (const event of events) {
        manualTime = event.t;
        if (event.tail) engine.release(10000 + event.note.id, event.t);
        else engine.press(event.note.lane, 10000 + event.note.id, event.t);
        engine.update(event.t);
      }
      manualTime = engine.length + 0.4;
      engine.update(manualTime);
      finishSegment();
    },
    missAll() { manualTime = engine.length + 0.4; engine.update(manualTime); finishSegment(); },
    step(value) { manualTime = value; engine.update(value); },
  };
}
init().catch(error => {
  console.error(error);
  $('overlay').innerHTML = `<div class="scrim"><div class="panel"><h2>戏台未能准备</h2><p>${escapeText(error.message)}</p><button class="btn primary" id="reload">重新打开</button></div></div>`;
  $('reload').onclick = () => location.reload();
});
