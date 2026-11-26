/**
 * 谱面模型 —— 按方案 §四「乐句成戏」重构。
 *
 * 与旧版的根本差别：
 *   旧版 = 一个个孤立音符，判定完即结束；
 *   新版 = 音符组成「动作短句」，一整个乐句完成一个身段。
 *
 * 三个基础动作单元（方案表格）：
 *   点拍  一个或几个点击 → 完成手势、踏步或动作节点
 *   展袖  长按 + 明确尾部 → 展开、运行、收袖
 *   成势  一组短句的结尾节点 → 完成转身、收势或亮相
 *
 * 关键约束：成势不增加新按键，只是把已有输入组织成有意义的结尾。
 */

export type NoteKind = 'dianpai' | 'zhanxiu';
export type PhraseKind = 'dianpai' | 'zhanxiu' | 'chengshi';

export interface Note {
  /** 相对曲目起点的绝对毫秒 */
  t: number;
  /** 轨道 0-3；双轨教学只用 0/1 */
  lane: number;
  kind: NoteKind;
  /** zhanxiu 的持续时长；dianpai 为 0 */
  dur: number;
  /** 所属动作单元 id（buildUnits 回填） */
  unit: number;
  judged?: boolean;
  hitAt?: number;
}

/** 一个动作单元 = 一次「身段」的最小单位 */
export interface ActionUnit {
  id: number;
  phrase: PhraseKind;
  start: number;
  end: number;
  /** 屏幕上显示的戏曲词：起势 / 展袖 / 收袖 / 亮相 */
  label: string;
  /** 完成后角色做的动作，供渲染层使用 */
  beat: string;
}

/** 一个乐段 = 一折戏的演奏单元 */
export interface Section {
  id: string;
  title: string;
  /** 舞台提示，演出时显示 */
  subtitle: string;
  /** 本节目标，结算时展示 */
  goal: string;
  bpm: number;
  notes: Note[];
  units: ActionUnit[];
  /** 乐段总时长 */
  duration: number;
  /**
   * 配乐气质。不填走 standard。
   * 这里用字面量而不是从 audio 层导入，避免 core 反向依赖表现层。
   */
  style?: 'story' | 'standard' | 'burn';
}

export interface Chart {
  id: string;
  title: string;
  /** 剧目名，如「三岔口·夜行」 */
  opera: string;
  /** 音乐版本：传统选段 / 律动改编（方案 §七 三个独立维度之一） */
  version: 'tradition' | 'groove';
  difficulty: 'intro' | 'normal' | 'hard' | 'challenge';
  sections: Section[];
}

const LABELS: Record<PhraseKind, string[]> = {
  dianpai: ['起势', '踏步', '抬袖', '转身'],
  zhanxiu: ['展袖', '运袖', '收袖', '回袖'],
  chengshi: ['亮相', '收势', '定格', '谢幕'],
};

const BEATS: Record<PhraseKind, string[]> = {
  dianpai: ['taps', 'step', 'raise', 'turn'],
  zhanxiu: ['open', 'flow', 'fold', 'back'],
  chengshi: ['pose', 'settle', 'freeze', 'bow'],
};

/**
 * 由音符序列自动生成动作单元。
 *
 * 规则（对应方案 §四「一个完整示例」）：
 *   - 连续点拍（间隔 < gapMs）合并成一个点拍单元
 *   - zhanxiu 独占一个单元（展袖 → 收袖）
 *   - 乐句最后一个单元升格为「成势」（收势/亮相）
 *
 * 谱面作者只写音符，动作单元自动成型。
 */
export function buildUnits(notes: Note[], gapMs = 400): ActionUnit[] {
  const units: ActionUnit[] = [];
  let cur: Note[] = [];
  let uid = 0;
  let dian = 0;
  let zhan = 0;

  const flush = (phrase: PhraseKind): void => {
    if (!cur.length) return;
    const first = cur[0];
    const last = cur[cur.length - 1];
    const end = last.kind === 'zhanxiu' ? last.t + last.dur : last.t;
    const idx = phrase === 'dianpai' ? dian++ : phrase === 'zhanxiu' ? zhan++ : uid;
    units.push({
      id: uid,
      phrase,
      start: first.t,
      end,
      label: LABELS[phrase][idx % LABELS[phrase].length],
      beat: BEATS[phrase][idx % BEATS[phrase].length],
    });
    for (const n of cur) n.unit = uid;
    uid += 1;
    cur = [];
  };

  for (let i = 0; i < notes.length; i += 1) {
    const n = notes[i];
    const next = notes[i + 1];
    cur.push(n);
    if (n.kind === 'zhanxiu') {
      flush('zhanxiu');
      continue;
    }
    if (!next || next.t - n.t > gapMs) flush('dianpai');
  }

  // 乐句收尾必须有落点：最后一个单元升格
  if (units.length) {
    const last = units[units.length - 1];
    last.phrase = 'chengshi';
    last.label = LABELS.chengshi[0];
    last.beat = BEATS.chengshi[0];
  }

  return units;
}
