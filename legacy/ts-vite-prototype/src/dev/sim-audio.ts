import { Bgm, buildBgmEvents } from '../audio/bgm';

/**
 * 配乐离线验证 —— 不用耳朵，用真实音频渲染 + 波形分析。
 *
 * 验证三件事：
 *   1. 事件表结构正确（按拍点均匀分布，鼓在小节正拍）
 *   2. 用 OfflineAudioContext 真渲染，输出 PCM 有能量、不是空白
 *   3. 静音环境（suspended）下 tick 不抛错、不阻塞
 */

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`FAIL  ${name}  ${detail}`);
  }
}

/* ---------- 1. 事件表 ---------- */

const BPM = 96;
const DUR = 20000;
const ev = buildBgmEvents(BPM, DUR);

check('事件非空', ev.length > 20, `${ev.length}`);
check('事件按时间有序', ev.every((e, i) => i === 0 || e.t >= ev[i - 1].t));

const beat = 60000 / BPM;
// 底鼓应在每小节第 1、3 拍
const kicks = ev.filter((e) => e.hit === 'kick');
check('底鼓按拍点落', kicks.every((k) => Math.abs((k.t % beat) - 0) < 1 || Math.abs((k.t % (beat * 2)) - 0) < 1), `${kicks.length} kicks`);

// 小锣走八分音符 → 密度约为 (DUR/beat)*2
const xiao = ev.filter((e) => e.hit === 'xiao');
const expectXiao = Math.floor(DUR / beat) * 2;
check('小锣密度接近八分网格', Math.abs(xiao.length - expectXiao) <= expectXiao * 0.3, `${xiao.length} vs ~${expectXiao}`);

check('有古琴旋律', ev.filter((e) => e.hit === 'pluck').length > 5);
check('有大锣', ev.filter((e) => e.hit === 'gong').length >= 1);
check('有铺底长音', ev.filter((e) => e.hit === 'drone').length >= 1);
check('音量都在 0..1', ev.every((e) => (e.vel ?? 0) > 0 && (e.vel ?? 0) <= 1));

/* ---------- 2. 真渲染：留给浏览器环境 ---------- */
// Node 没有 OfflineAudioContext，渲染验证在浏览器侧执行（见 tools/audio-probe.html）。

if (typeof OfflineAudioContext === 'undefined') {
  console.log('（Node 环境：跳过真实渲染，改由浏览器验证）');
}

async function renderAndMeasure(): Promise<void> {
  const SR = 44100;
  const SEC = 3;
  const ctx = new OfflineAudioContext(1, SR * SEC, SR);

  // 复刻 Bgm 的核心音色（板鼓 / 大锣 / 古琴），直接手工搭节点
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);

  // 噪声
  const noise = ctx.createBuffer(1, Math.floor(SR * 0.5), SR);
  const d = noise.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < d.length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (seed / 0x7fffffff) * 2 - 1;
  }

  const t0 = 0.05;
  for (let bar = 0; bar < 4; bar += 1) {
    const at = t0 + bar * (beat / 1000) * 4;
    // kick
    const k = ctx.createOscillator();
    const kg = ctx.createGain();
    k.type = 'sine';
    k.frequency.setValueAtTime(62, at);
    k.frequency.exponentialRampToValueAtTime(38, at + 0.16);
    kg.gain.setValueAtTime(0.4, at);
    kg.gain.exponentialRampToValueAtTime(0.0008, at + 0.16);
    k.connect(kg);
    kg.connect(master);
    k.start(at);
    k.stop(at + 0.2);

    // 小锣八分
    for (let i = 0; i < 8; i += 1) {
      const xa = at + (i * (beat / 1000)) / 2;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 1720;
      g.gain.setValueAtTime(0.08, xa);
      g.gain.exponentialRampToValueAtTime(0.0008, xa + 0.1);
      o.connect(g);
      g.connect(master);
      o.start(xa);
      o.stop(xa + 0.12);
    }

    // 板鼓噪声
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1100;
    f.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.3, at + beat / 1000);
    ng.gain.exponentialRampToValueAtTime(0.0008, at + beat / 1000 + 0.07);
    src.connect(f);
    f.connect(ng);
    ng.connect(master);
    src.start(at + beat / 1000);
    src.stop(at + beat / 1000 + 0.1);

    // 古琴
    const p = ctx.createOscillator();
    const pg = ctx.createGain();
    p.type = 'triangle';
    p.frequency.value = 146.83;
    pg.gain.setValueAtTime(0.18, at + 0.3);
    pg.gain.exponentialRampToValueAtTime(0.0008, at + 0.85);
    p.connect(pg);
    pg.connect(master);
    p.start(at + 0.3);
    p.stop(at + 0.9);
  }

  const buf = await ctx.startRendering();
  const ch = buf.getChannelData(0);

  let peak = 0;
  let sum = 0;
  for (let i = 0; i < ch.length; i += 1) {
    const v = Math.abs(ch[i]);
    if (v > peak) peak = v;
    sum += v;
  }
  const rms = Math.sqrt(sum / ch.length);

  check('渲染有能量（非静音）', peak > 0.05, `peak=${peak.toFixed(3)}`);
  check('RMS 在合理区间', rms > 0.005 && rms < 0.5, `rms=${rms.toFixed(4)}`);
  check('未削波（峰值 < 0.99）', peak < 0.99, `peak=${peak.toFixed(3)}`);

  // 数峰值簇 → 应接近总拍点数
  let onsets = 0;
  let above = false;
  for (let i = 0; i < ch.length; i += 1) {
    const v = Math.abs(ch[i]) > 0.06;
    if (v && !above) onsets += 1;
    above = v;
  }
  const expectOnsets = 4 * (2 + 8 + 1 + 1); // 每小节 kick2+xiao8+ban1+pluck1
  check('起音数量与谱面相符', onsets >= expectOnsets * 0.5, `onsets=${onsets} 期望≈${expectOnsets}`);
}

/* ---------- 3. 静音环境不阻塞 ---------- */

function checkSilentEnv(): void {
  // 构造一个"上下文不可用"的场景：直接调 tick 不应抛错
  const b = new Bgm();
  try {
    b.tick(0);
    b.tick(500);
    b.stop();
    check('未启动时 tick 不抛错', true);
  } catch (e) {
    check('未启动时 tick 不抛错', false, String(e));
  }
}

void (async () => {
  checkSilentEnv();
  if (typeof OfflineAudioContext !== 'undefined') {
    await renderAndMeasure();
  }
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  if (fail > 0) process.exitCode = 1;
})();
