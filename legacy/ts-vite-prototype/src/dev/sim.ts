import { SECTIONS, TOTAL_NOTES, TOTAL_UNITS, sectionById } from '../data/charts/sanchakou';
import { MODES, modeById, dailySeed, CARDS, draftCandidates, DRAFT_RULES } from '../data/modes';
import type { Section } from '../core/chart';
import { PerformanceEngine, ROUTES, HEAT } from '../core/performance';

/**
 * 离线回归 —— 无 DOM 直接跑引擎，验证「乐句成戏 / 演出热度 / 构筑路线」的规则。
 *
 * 这些断言必须能真正失败：每条都对着一个具体的规则，
 * 而不是"跑起来不报错"。
 */

let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    pass += 1;
  } else {
    fail += 1;
    console.log(`FAIL  ${name}  ${detail}`);
  }
}

/* ---------------- 1. 谱面结构 ---------------- */

check('三折齐备', SECTIONS.length === 3, `实际 ${SECTIONS.length}`);
check('总音符数 > 40', TOTAL_NOTES > 40, `实际 ${TOTAL_NOTES}`);
check('总乐句数 > 10', TOTAL_UNITS > 10, `实际 ${TOTAL_UNITS}`);

for (const s of SECTIONS) {
  check(`${s.id} 音符有序`, s.notes.every((n, i) => i === 0 || n.t >= s.notes[i - 1].t));
  check(`${s.id} 每音符都有单元`, s.notes.every((n) => n.unit >= 0));
  check(`${s.id} 单元不重叠`, s.units.every((u, i) => i === 0 || u.start >= s.units[i - 1].end));
  check(`${s.id} 有时长`, s.duration > 0);
  check(`${s.id} 至少一句成势`, s.units.some((u) => u.phrase === 'chengshi'));
}

/* ---------------- 2. 乐句成戏：全完美必须全整句 ---------------- */

function playPerfect(section: Section): PerformanceEngine {
  const e = new PerformanceEngine(section, 'chengju');
  for (const n of section.notes) {
    e.press(n.lane, n.t + 2);
    if (n.kind === 'zhanxiu') e.release(n.lane, n.t + n.dur);
  }
  e.update(section.duration);
  return e;
}

for (const s of SECTIONS) {
  const e = playPerfect(s);
  const st = e.state;
  check(`${s.id} 全完美无 miss`, st.counts.miss === 0, `miss=${st.counts.miss}`);
  check(
    `${s.id} 全完美 → 全整句`,
    st.units.length === s.units.length && st.units.every((u) => u.result === 'whole'),
    `${st.units.filter((u) => u.result === 'whole').length}/${s.units.length}`,
  );
  check(`${s.id} 乐句完成率 100%`, Math.abs(e.phraseRate - 1) < 1e-9, `${e.phraseRate}`);
}

/* ---------------- 3. 演出热度：可跌可恢复，但不改写技术分 ---------------- */

{
  const s = SECTIONS[0];
  const e = new PerformanceEngine(s, 'chengju');
  const initial = e.state.heat;
  check('初始热度为 50', initial === 50, `heat=${initial}`);

  // 前三句故意不打，让 update 判 miss
  const firstThree = s.units.slice(0, 3);
  e.update(firstThree[firstThree.length - 1].end + 400);
  const afterTaps = e.state.heat;
  check('连续塌句后热度下降', afterTaps < initial, `heat ${initial} → ${afterTaps}`);

  // 其余句全完美 → 触发救场回升
  for (const n of s.notes.filter((x) => !firstThree.some((u) => u.id === x.unit))) {
    e.press(n.lane, n.t + 2);
    if (n.kind === 'zhanxiu') e.release(n.lane, n.t + n.dur);
  }
  e.update(s.duration);
  const st = e.state;
  check('后续完美热度回升', st.heat > afterTaps, `heat ${afterTaps} → ${st.heat}`);
  check('塌句已计入真实 miss', st.counts.miss > 0, `miss=${st.counts.miss}`);
  check('救场计数已记录', st.rescues >= 1, `rescues=${st.rescues}`);
  // 技术分不被热度污染：准确率必须只由实际判定算出
  const acc = (st.counts.perfect + st.counts.good * 0.7) / st.counts.total;
  check('技术准确率与热度无关', Math.abs(e.technical.acc - acc) < 1e-9, `${e.technical.acc} vs ${acc}`);
}

/* ---------------- 4. 长按：尾判必须独立结算 ---------------- */

{
  const s = SECTIONS[0];
  const hold = s.notes.find((n) => n.kind === 'zhanxiu');
  check('存在长按音符', !!hold);
  if (hold) {
    const e = new PerformanceEngine(s, 'chengju');
    e.press(hold.lane, hold.t);
    // 尾部晚 300ms 才松 → 尾判必须为 miss
    e.release(hold.lane, hold.t + hold.dur + 300);
    check('尾部超窗判失', e.judge.counts.miss >= 1, `miss=${e.judge.counts.miss}`);
    // 引擎用的是深拷贝音符，不能用原对象做身份比较 —— 按时间+轨道匹配
    const j2 = e.judge.allJudgements.find((x) => x.note.t === hold.t && x.note.lane === hold.lane);
    check('长按尾判独立记录', !!j2 && j2.tail === 'miss', `tail=${j2?.tail}`);
  }
}

/* ---------------- 5. 三档判定窗口 ---------------- */

{
  const s = SECTIONS[0];
  const n0 = s.notes[0];
  const mk = (off: number) => {
    const e = new PerformanceEngine(s, 'chengju');
    e.press(n0.lane, n0.t + off);
    return e.judge.allJudgements[0]?.head ?? 'none';
  };
  check('±50ms → 准', mk(50) === 'perfect', mk(50));
  check('±100ms → 偏', mk(100) === 'good', mk(100));
  check('±200ms → 不命中', mk(200) === 'none', mk(200));
}

/* ---------------- 6. 构筑路线差异 ---------------- */

{
  const s = SECTIONS[1];
  const chengju = playPerfect(s);
  const shuixiu = new PerformanceEngine(s, 'shuixiu');
  for (const n of s.notes) {
    shuixiu.press(n.lane, n.t + 2);
    if (n.kind === 'zhanxiu') shuixiu.release(n.lane, n.t + n.dur);
  }
  shuixiu.update(s.duration);

  check('成句流全完美有印记', chengju.state.marks.chengju > 0, `${chengju.state.marks.chengju}`);
  check('水袖流全完美有水袖印记', shuixiu.state.marks.shuixiu > 0, `${shuixiu.state.marks.shuixiu}`);
  check(
    '两条路线印记不同源',
    chengju.state.marks.shuixiu === 0 || shuixiu.state.marks.chengju === 0,
  );
  check('三条路线齐备', ROUTES.length === 3, `${ROUTES.length}`);
}

/* ---------------- 7. 模式边界 ---------------- */

{
  check('四个模式齐备', MODES.length === 4, `${MODES.length}`);
  const stage = modeById('stage');
  check('登台进技术榜', stage.ranked === true);
  const learn = modeById('learn');
  check('学戏不排名', learn.ranked === false);
  check('学戏不选卡', learn.drafting === false);
  const rush = modeById('rush');
  check('赶场三段', rush.sections.length === 3);
  check('赶场有选卡', rush.drafting === true);
  const daily = modeById('daily');
  check('今日戏单有选卡', daily.drafting === true);
  check('今日戏单固定种子同日期一致', dailySeed('2026-11-21') === dailySeed('2026-11-21'));
  check('今日戏单不同日期不同种子', dailySeed('2026-11-21') !== dailySeed('2026-11-22'));
}

/* ---------------- 8. 选卡 ---------------- */

{
  check('卡池非空', CARDS.length >= 6, `${CARDS.length}`);
  const open = draftCandidates(null, 0);
  check('开场候选含三条路线', open.some((c) => c.route === 'chengju') && open.some((c) => c.route === 'shuixiu') && open.some((c) => c.route === 'yazhou'), `${open.length}`);
  const seeded = draftCandidates(null, dailySeed('2026-11-21'));
  const seeded2 = draftCandidates(null, dailySeed('2026-11-21'));
  check('同种子候选顺序一致', JSON.stringify(seeded.map((c) => c.id)) === JSON.stringify(seeded2.map((c) => c.id)));
  check('构筑限制有五条', DRAFT_RULES.length === 5, `${DRAFT_RULES.length}`);
}

/* ---------------- 9. 热度常量自洽 ---------------- */

{
  check('塌句降温', HEAT.broken < 0);
  check('整句升温', HEAT.whole > 0);
  check('救场大于塌句惩罚', HEAT.rescue > -HEAT.broken);
}

/* ---------------- 10. 分句练习只取一折 ---------------- */

{
  const learn = modeById('learn');
  check('学戏只用一折', learn.sections.length === 1);
  check('sectionById 可定位', sectionById('clash').id === 'clash');
}

/* ---------------- 11. 全漏打：乐句必须被结算，不能停在 0/0 ---------------- */

{
  const s = SECTIONS[0];
  const e = new PerformanceEngine(s, 'chengju');
  e.update(s.duration);
  const st = e.state;
  check('全漏打也有乐句结算', st.units.length === s.units.length, `${st.units.length}/${s.units.length}`);
  check('全漏打乐句全塌', st.units.every((u) => u.result === 'broken'), st.units.map((u) => u.result).join(','));
  check('全漏打准确率为 0', e.technical.acc === 0, `${e.technical.acc}`);
  check('全漏打热度降到最低', st.heat === 0, `${st.heat}`);
}

/* ---------------- 12. 重复构造不串状态（第二局必须还能打） ---------------- */

{
  const s = SECTIONS[0];
  const first = playPerfect(s);
  check('第一局全完美', first.state.counts.miss === 0);
  const second = new PerformanceEngine(s, 'chengju');
  second.press(s.notes[0].lane, s.notes[0].t);
  const j = second.judge.allJudgements;
  check('第二局音符未被上次污染', j.length >= 1, `judgements=${j.length}`);
  check('第二局仍可命中', j[0]?.head === 'perfect', `${j[0]?.head}`);
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
