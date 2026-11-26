import { VERSION, RULE, DIFFICULTIES, RhythmEngine, makeChart, newStats, score, clamp, offers, CARDS } from './core.js';
import { DECISIONS, ENDINGS, CLUES, applyChoice, addClue, newStory, resolveEnding, decisionsFor, routeOf, ROUTE_META, GONG_SEQUENCE, GONG_REWARD, CHARACTERS } from './story.js';
import { AudioPlayer } from './audio.js';
import { TheatreRenderer } from './stage.js';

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
