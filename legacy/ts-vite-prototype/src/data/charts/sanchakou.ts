import { buildUnits, type Chart, type Note, type Section } from '../../core/chart';

/**
 * 谱面数据 —— 三岔口·夜行（传统选段）。
 *
 * 这里只有一首曲目，但按方案 §八 要支撑四种模式：
 *   学戏（分句练习） / 登台（固定谱面） / 赶场（三段构筑） / 今日戏单（固定规则）
 * 因此谱面按「乐段」切分，三段各自独立，由模式层决定取哪一段、串哪几段。
 *
 * 谱面设计原则（方案 §七）：难度靠点击组合、长按与点击交替、双手配合、
 * 节奏结构、乐句完成要求来加，不靠缩小判定窗口或加速音频。
 */

const BPM = 96;
const BEAT = 60000 / BPM; // ≈ 625ms

/** 把小节-拍位置换算成毫秒 */
const at = (bar: number, beat = 0, sub = 0): number =>
  Math.round((bar - 1) * 4 * BEAT + beat * BEAT + sub * (BEAT / 4));

interface Seed {
  bar: number;
  beat?: number;
  sub?: number;
  lane: number;
  kind?: 'dianpai' | 'zhanxiu';
  dur?: number;
}

/** 由节拍种子生成音符；unit 先占位，buildUnits 会回填 */
function seed(rows: Seed[]): Note[] {
  return rows
    .map((r) => ({
      t: at(r.bar, r.beat ?? 0, r.sub ?? 0),
      lane: r.lane,
      kind: r.kind ?? ('dianpai' as const),
      dur: r.dur ?? 0,
      unit: -1,
    }))
    .sort((a, b) => a.t - b.t);
}

/**
 * 第一折：夜行 —— 双轨入门段（教学用的就是这一段）
 * 结构：点拍起势 → 展袖 → 点拍 → 成势亮相
 */
const SEC1_ROWS: Seed[] = [
  // 起势：四拍稳定点拍，左右交替（双轨）
  { bar: 5, beat: 0, lane: 0 },
  { bar: 5, beat: 1, lane: 1 },
  { bar: 5, beat: 2, lane: 0 },
  { bar: 5, beat: 3, lane: 1 },

  // 展袖：长按一拍半，尾部必须准
  { bar: 6, beat: 0, lane: 0, kind: 'zhanxiu', dur: Math.round(BEAT * 1.5) },

  // 点拍：恢复手感
  { bar: 7, beat: 1, lane: 1 },
  { bar: 7, beat: 2, lane: 0 },
  { bar: 7, beat: 3, lane: 1 },

  // 收势：亮相落点
  { bar: 8, beat: 1, lane: 0 },
  { bar: 8, beat: 3, lane: 1 },
];

/**
 * 第二折：交手 —— 四轨正式段
 * 结构：交替点拍 → 双长按 → 密集点拍 → 成势
 */
const SEC2_ROWS: Seed[] = [
  { bar: 9, beat: 0, lane: 0 },
  { bar: 9, beat: 1, lane: 1 },
  { bar: 9, beat: 2, lane: 2 },
  { bar: 9, beat: 3, lane: 3 },

  { bar: 10, beat: 0, lane: 0 },
  { bar: 10, beat: 2, lane: 2 },
  { bar: 10, beat: 3, lane: 1 },

  // 双手长按（水袖流路线的核心）—— 两段错开，不重叠
  { bar: 11, beat: 0, lane: 1, kind: 'zhanxiu', dur: Math.round(BEAT * 1.25) },
  { bar: 11, beat: 2, lane: 2, kind: 'zhanxiu', dur: Math.round(BEAT * 1.25) },

  { bar: 12, beat: 0, lane: 3 },
  { bar: 12, beat: 1, lane: 0 },
  { bar: 12, beat: 2, lane: 3 },
  { bar: 12, beat: 3, lane: 2 },

  { bar: 13, beat: 1, lane: 1 },
  { bar: 13, beat: 2, lane: 3 },

  // 成势
  { bar: 14, beat: 0, lane: 0 },
  { bar: 14, beat: 2, lane: 2 },
];

/**
 * 第三折：急急风 —— 压轴段，节奏最密
 * 结构：八分音符连打 → 长按救场 → 密集收尾
 */
const SEC3_ROWS: Seed[] = [
  { bar: 15, beat: 0, lane: 0 },
  { bar: 15, beat: 1, lane: 1 },
  { bar: 15, beat: 2, lane: 2 },
  { bar: 15, beat: 3, lane: 3 },

  // 八分音符推动
  { bar: 16, beat: 0, sub: 0, lane: 0 },
  { bar: 16, beat: 0, sub: 2, lane: 2 },
  { bar: 16, beat: 1, sub: 0, lane: 1 },
  { bar: 16, beat: 1, sub: 2, lane: 3 },
  { bar: 16, beat: 2, sub: 0, lane: 0 },
  { bar: 16, beat: 2, sub: 2, lane: 1 },
  { bar: 16, beat: 3, sub: 0, lane: 2 },
  { bar: 16, beat: 3, sub: 2, lane: 3 },

  // 救场长按
  { bar: 17, beat: 0, lane: 0, kind: 'zhanxiu', dur: Math.round(BEAT * 1.25) },

  { bar: 18, beat: 0, sub: 0, lane: 1 },
  { bar: 18, beat: 0, sub: 2, lane: 3 },
  { bar: 18, beat: 1, sub: 0, lane: 0 },
  { bar: 18, beat: 1, sub: 2, lane: 2 },
  { bar: 18, beat: 2, sub: 0, lane: 1 },
  { bar: 18, beat: 2, sub: 2, lane: 3 },
  { bar: 18, beat: 3, sub: 0, lane: 0 },
  { bar: 18, beat: 3, sub: 2, lane: 2 },

  // 压轴亮相
  { bar: 19, beat: 1, lane: 1 },
  { bar: 19, beat: 3, lane: 2 },
];

function makeSection(
  id: string,
  title: string,
  subtitle: string,
  goal: string,
  rows: Seed[],
  tailBars: number,
  style: Section['style'] = 'standard',
): Section {
  const notes = seed(rows);
  const units = buildUnits(notes);
  const lastEnd = units.length ? units[units.length - 1].end : 0;
  return {
    id,
    title,
    subtitle,
    goal,
    bpm: BPM,
    notes,
    units,
    style,
    // 留出收尾余韵，避免最后一个判定刚过就切场
    duration: lastEnd + tailBars * 4 * BEAT,
  };
}

export const SEC_NIGHT = makeSection(
  'night',
  '夜行',
  '第一折 · 三岔口 · 双轨入门',
  '一整句动作，从起势走到亮相',
  SEC1_ROWS,
  1.2,
  'story',
);

export const SEC_CLASH = makeSection(
  'clash',
  '交手',
  '第二折 · 四轨正式',
  '双手配合，接住两段水袖',
  SEC2_ROWS,
  1.2,
);

export const SEC_RUSH = makeSection(
  'rush',
  '急急风',
  '压轴 · 节奏最密',
  '在最快的段落里，把戏收住',
  SEC3_ROWS,
  1.5,
  'burn',
);

export const SECTIONS: Section[] = [SEC_NIGHT, SEC_CLASH, SEC_RUSH];

/** 传统选段全本：用于「登台」模式的固定谱面 */
export function buildTraditionChart(): Chart {
  return {
    id: 'sanchakou-tradition',
    title: '三岔口',
    opera: '三岔口·夜行',
    version: 'tradition',
    difficulty: 'normal',
    sections: SECTIONS,
  };
}

/** 只取一段，供「学戏」分句练习 */
export function sectionById(id: string): Section {
  return SECTIONS.find((s) => s.id === id) ?? SEC_NIGHT;
}

export const TOTAL_NOTES = SECTIONS.reduce((n, s) => n + s.notes.length, 0);
export const TOTAL_UNITS = SECTIONS.reduce((n, s) => n + s.units.length, 0);
