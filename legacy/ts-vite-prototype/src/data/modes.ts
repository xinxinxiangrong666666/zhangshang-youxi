import { SECTIONS } from './charts/sanchakou';
import type { Section } from '../core/chart';
import type { RouteId } from '../core/performance';

/**
 * 模式层 —— 对应方案 §八「模式与排名：让每种玩法有清楚目的」。
 *
 * 四个模式的边界必须清楚，否则玩家不知道自己在为什么打：
 *   学戏  分句练习，有提前/延后反馈，失败可直接重练该句，不上榜
 *   登台  固定音乐固定谱面，无影响得分的随机能力，进技术榜
 *   赶场  三段演出 + 幕间三选一，形成路线，展示技术分与构筑奖励
 *   今日戏单  同一曲目/难度/卡牌候选/挑战短句/规则版本，适合比构筑成绩
 */

export type ModeId = 'learn' | 'stage' | 'rush' | 'daily';

export interface Mode {
  id: ModeId;
  name: string;
  subtitle: string;
  /** 这个模式的目的是什么 */
  purpose: string;
  /** 是否进技术榜 */
  ranked: boolean;
  /** 用哪些乐段 */
  sections: Section[];
  /** 是否有幕间选卡 */
  drafting: boolean;
  /** 详情展开 */
  details: string[];
}

export const MODES: Mode[] = [
  {
    id: 'learn',
    name: '学戏',
    subtitle: '分句练习',
    purpose: '先把一句打明白，再谈一整折',
    ranked: false,
    sections: [SECTIONS[0]],
    drafting: false,
    details: [
      '每次只练一个动作短句',
      '展示提前／准确／延后反馈',
      '打错可直接重练这一句',
      '不上正式榜',
    ],
  },
  {
    id: 'stage',
    name: '登台',
    subtitle: '标准演出',
    purpose: '固定音乐、固定谱面，只比准确率',
    ranked: true,
    sections: [SECTIONS[0], SECTIONS[1]],
    drafting: false,
    details: [
      '固定音乐、固定谱面',
      '不带影响得分的随机能力',
      '追求准确率与完整演出',
      '成绩进入技术榜',
    ],
  },
  {
    id: 'rush',
    name: '赶场',
    subtitle: '构筑演出',
    purpose: '三段连演，中途选路线，打自己的打法',
    ranked: false,
    sections: [SECTIONS[0], SECTIONS[1], SECTIONS[2]],
    drafting: true,
    details: [
      '三段演出',
      '幕间三选一',
      '不同路线带来不同挑战目标',
      '技术分与构筑奖励分开显示',
    ],
  },
  {
    id: 'daily',
    name: '今日戏单',
    subtitle: '固定规则挑战',
    purpose: '同曲同规则，比的是构筑成绩而不是运气',
    ranked: false,
    sections: [SECTIONS[1], SECTIONS[2]],
    drafting: true,
    details: [
      '相同曲目与版本',
      '相同难度',
      '相同卡牌候选与出现顺序',
      '相同挑战短句与规则版本',
    ],
  },
];

export function modeById(id: ModeId): Mode {
  return MODES.find((m) => m.id === id) ?? MODES[1];
}

/**
 * 今日戏单的固定种子。
 * 方案 §八 明确：需要「相同卡牌候选与出现顺序」。
 * 这里用日期字符串做确定性哈希，保证同一天所有人拿到同一套候选。
 */
export function dailySeed(dateStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateStr.length; i += 1) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 卡片候选（方案 §六「首批构筑采用三条路线」+ 印记组合） */
export interface Card {
  id: string;
  name: string;
  /** 属于哪条路线；generic 为通用辅助 */
  route: RouteId | 'generic';
  desc: string;
  /** 具体效果说明，给结算页展示 */
  effect: string;
}

export const CARDS: Card[] = [
  {
    id: 'chengju-yin',
    name: '一气呵成',
    route: 'chengju',
    desc: '完整完成一个乐句，获得一枚演出印记',
    effect: '每句完整 → +1 演出印记，段末可兑换额外收势挑战',
  },
  {
    id: 'chengju-shi',
    name: '段末收势',
    route: 'chengju',
    desc: '段末可消耗印记，参加额外收势挑战',
    effect: '段末消耗印记进入挑战句，成功额外加成',
  },
  {
    id: 'shuixiu-yin',
    name: '袖里乾坤',
    route: 'shuixiu',
    desc: '长按首尾均准确时，积累水袖印记',
    effect: '长按首尾都准 → +1 水袖印记',
  },
  {
    id: 'shuixiu-lan',
    name: '从容收袖',
    route: 'shuixiu',
    desc: '强化长按尾部提示，作为辅助能力',
    effect: '尾部提示更早出现；标注为辅助，不改写技术成绩',
  },
  {
    id: 'yazhou-jin',
    name: '再接一折',
    route: 'yazhou',
    desc: '选择预先制作的进阶短句，成功后获得额外奖励',
    effect: '段末插入预制进阶句，完成获得额外奖励',
  },
  {
    id: 'generic-jiu',
    name: '圆场有方',
    route: 'generic',
    desc: '首次失误后，下一完整乐句可恢复部分热度',
    effect: '首次失误后可救场恢复热度；救场不抹去失误，不改写技术成绩',
  },
];

/** 按路线取候选卡；今日戏单用种子保证所有人一致 */
export function draftCandidates(route: RouteId | null, seed = 0): Card[] {
  const byRoute: Record<string, Card[]> = {};
  for (const c of CARDS) {
    (byRoute[c.route] ??= []).push(c);
  }
  if (!route) {
    // 开场选卡：三条路线各给一张 + 通用辅助，让玩家定打法
    const open = [
      byRoute.chengju?.[0],
      byRoute.shuixiu?.[0],
      byRoute.yazhou?.[0],
      byRoute.generic?.[0],
    ].filter(Boolean) as Card[];
    return shuffle(open, seed);
  }
  const pool = [...(byRoute[route] ?? []), ...(byRoute.generic ?? [])];
  const extra = (byRoute[route] ?? []).length >= 2 ? pool : [...pool, ...(byRoute.generic ?? [])];
  return shuffle(extra.slice(0, 3), seed);
}

function shuffle<T>(arr: T[], seed: number): T[] {
  if (!seed) return arr;
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 方案 §六 的「关键限制」，渲染层要在选卡页明示 */
export const DRAFT_RULES = [
  '不随机改变正在播放的音乐',
  '不临时生成未经测试的高难谱',
  '不让辅助卡悄悄改写技术成绩',
  '不设计所有路线都必拿的无条件巨额加分卡',
  '候选卡与当前曲目和已选能力相关',
];
