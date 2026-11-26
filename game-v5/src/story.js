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

export const STORY = {
  title: '月下折梅',
  intro: '梅园戏台今夜演原创小戏《月下折梅》。师姐嗓音沙哑，班主把戏单递给你。你是替补阿棠，今夜第一次有机会站到台前。',
};

export const CHARACTERS = {
  atang: { id: 'atang', name: '阿棠', role: '替补 / 票友出身', portrait: 'face1' },
  yunsheng: { id: 'yunsheng', name: '柳云笙', role: '师姐 / 青衣', portrait: 'npc0' },
  shenbo: { id: 'shenbo', name: '沈伯年', role: '班主', portrait: 'npc1' },
  xu: { id: 'xu', name: '许先生', role: '操琴前辈', portrait: 'npc1' },
};

/** Four clue cards. Each one changes what the third decision can even offer. */
export const CLUES = [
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
export const DECISIONS = [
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

export function newStory() {
  return { trust: 0, boss: 0, courage: 0, clues: [], choices: [], route: null, repaired: false };
}

export function choiceById(decisionId, choiceId) {
  const decision = DECISIONS.find(item => item.id === decisionId);
  return decision?.choices.find(item => item.id === choiceId) || null;
}

/** Returns the applied choice, or null when the choice is locked/unavailable. */
export function applyChoice(state, decisionId, choiceId) {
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

export function addClue(state, clueId) {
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
export const ENDINGS = {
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

export function resolveEnding(state) {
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
export const ROUTE_META = {
  truth: { label: '公开戏单', tone: 'ensemble' },
  partner: { label: '并肩接锣', tone: 'duet' },
  solo: { label: '独挑压轴', tone: 'solo' },
  yield: { label: '侧幕帮衬', tone: 'side' },
};

/* --------------------------------------------------------- gong warm-up ---- */

export const GONG_SEQUENCE = [0, 2, 1];

/** Award for clearing the optional 接锣 warm-up; build score only. */
export const GONG_REWARD = 150;

/* ------------------------------------------------------------- decisions --- */

export function routeOf(state) {
  return state?.route ? ROUTE_META[state.route] || null : null;
}

export function decisionsFor(state) {
  return DECISIONS.map(decision => ({
    ...decision,
    choices: decision.choices.map(choice => ({
      ...choice,
      locked: Boolean(choice.requires && !choice.requires(state)),
    })),
  }));
}
