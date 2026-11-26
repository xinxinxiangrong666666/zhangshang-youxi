import { VERSION, RULE, DIFFICULTIES, RhythmEngine, makeChart, newStats, score, clamp, offers, CARDS, EVENTS, ENDINGS, ending } from './core.js';
import { AudioPlayer } from './audio.js';
import { TheatreRenderer } from './stage.js';

const DATA = window.GAME_DATA;
const ASSETS = DATA.assets;
const songs = DATA.songs;
const characters = DATA.characters;
const legacy = DATA.legacy.map((song, index) => ({ ...song, id: `legacy${String(index + 1).padStart(2, '0')}`, legacyIndex: index, audioKey: `music${index}a`, theme: 'moon', legacy: true }));
const allSongs = [...songs, ...legacy];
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
const pressed = [false, false, false, false];
const player = new AudioPlayer(ASSETS);

const findSong = id => allSongs.find(song => song.id === id);
const selectedSong = () => findSong(selectedId) || songs[0];
const activeSong = () => run ? findSong(run.playlist[run.position]) : selectedSong();
const activeCharacter = () => characters.find(item => item.id === (run?.character || cfg.character)) || characters[0];
const playTime = () => manualTime ?? player.time() - cfg.offset / 1000;

function toast(text) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = text;
  $('app').appendChild(node);
  setTimeout(() => node.remove(), 2800);
}

function screen(html, type = '') {
  $('overlay').innerHTML = `<div class="scrim ${type}"><div class="panel">${html}</div></div>`;
}
function click(selector, handler) { $('overlay').querySelector(selector)?.addEventListener('click', handler); }
function clearScreen() { $('overlay').innerHTML = ''; }
function saveConfig() { storage.write('settings', cfg); }
function stopPreview() { player.stop(); previewId = null; }
function leaveRun() {
  generation++;
  player.stop();
  engine = null;
  run = null;
  manualTime = null;
  pressed.fill(false);
  $('app').classList.remove('watch', 'fever', 'inplay');
  $('hud').hidden = true;
}

function home() {
  leaveRun();
  phase = 'home';
  $('app').classList.add('homeview');
  const song = selectedSong();
  $('overlay').innerHTML = `
    <section class="home">
      <header><h1>掌上有戏</h1><p>指尖踩点，台上成戏</p></header>
      <div class="home-bottom">
        <div class="home-track"><span>正在候场</span><strong>${escapeText(song.title)}</strong><small>${escapeText(activeCharacter().name)} / ${themeNames[song.theme] || '月下戏台'}</small></div>
        <button class="btn primary" data-a="library">选曲登台 <span>${songs.length}首戏单</span></button>
        <div class="row"><button class="btn" data-a="story">这一折，由你决定</button><button class="btn" data-a="cast">角色戏班</button></div>
        <div class="row"><button class="btn teal" data-a="daily">今日戏单</button><button class="btn" data-a="practice">学戏</button><button class="btn" data-a="book">戏本</button><button class="btn" data-a="settings">设置</button></div>
        ${ticket ? '<button class="btn teal" data-a="accept">接帖登台</button>' : ''}
        <p class="foot">D F J K 或四轨触控。到线点击，长条按住，带「收」的尾部到线松手。</p>
      </div>
    </section>`;
  click('[data-a="library"]', () => library('stage'));
  click('[data-a="story"]', () => begin('story'));
  click('[data-a="cast"]', castScreen);
  click('[data-a="daily"]', dailyScreen);
  click('[data-a="practice"]', () => library('practice'));
  click('[data-a="book"]', bookScreen);
  click('[data-a="settings"]', settingsScreen);
  click('[data-a="accept"]', acceptTicket);
}

function library(mode = 'stage') {
  stopPreview();
  phase = 'menu';
  $('app').classList.remove('homeview');
  $('hud').hidden = true;
  const song = selectedSong();
  const best = storage.read(`best.${RULE}.${song.id}.${cfg.diff}.${cfg.assist}`, null);
  screen(`
    <div class="panel-head"><button class="back" data-a="back" aria-label="返回首页">‹</button><h2>${mode === 'practice' ? '学戏 / 分段练习' : '选曲登台'}</h2><button class="text-button" data-a="cast">换角色</button></div>
    <div class="song-list" role="list" aria-label="歌曲列表">
      ${songs.map(item => `<button class="song-row ${item.id === song.id ? 'selected' : ''}" data-song="${item.id}" role="listitem"><span class="song-art theme-${item.theme}">${escapeText(item.title.slice(0, 1))}</span><span><b>${escapeText(item.title)}</b><small>${escapeText(item.subtitle || item.artist || themeNames[item.theme])}</small></span><span class="song-meta">${Math.round(item.length)}秒<small>${Math.round(item.bpm)} BPM</small></span></button>`).join('')}
    </div>
    <div class="track-details"><h3>${escapeText(song.title)} <span>${themeNames[song.theme]}</span></h3><p>${escapeText(song.description || '随音乐段落变换舞台，用完整乐句完成展袖与亮相。')}</p></div>
    <div class="difficulty" role="group" aria-label="谱面难度">${DIFFICULTIES.map(diff => `<button data-diff="${diff}" class="${cfg.diff === diff ? 'selected' : ''}">${names[diff]}</button>`).join('')}</div>
    <p class="track-info">${activeCharacter().name} / ${names[cfg.diff]} / ${makeChart(song, cfg.diff).nodes}个判定节点${best ? ` / 最佳${best.score}` : ''}</p>
    ${mode === 'practice' ? '<div class="row"><button class="btn" data-part="0">起势段</button><button class="btn" data-part="1">入戏段</button><button class="btn" data-part="2">高潮段</button><button class="btn" data-part="3">收势段</button></div>' : ''}
    <div class="row"><button class="btn" data-a="preview">试听12秒</button><button class="btn primary" data-a="play">${mode === 'practice' ? '完整练习' : '开始演出'}</button></div>
    <p class="muted">当前关卡为本地音乐片段。音乐名称沿用你提供的文件，文化动作采用游戏化编排。</p>
  `, 'library-screen');
  click('[data-a="back"]', home);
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
  click('[data-a="play"]', () => begin(mode, song.id));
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
    } catch (error) { toast(error.message); }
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

function dailyData() {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const seed = Number(date.replace(/\D/g, ''));
  return { date, seed, song: songs[seed % songs.length] };
}
function dailyScreen() {
  phase = 'menu';
  $('app').classList.remove('homeview');
  const daily = dailyData();
  screen(`<h2>今日戏单</h2><p class="center">${daily.date}</p><h3 class="center">${escapeText(daily.song.title)}</h3><p>普通谱面，标准判定。今日所有人使用相同音乐、谱面、卡牌候选与规则版本。</p><p class="muted">同一天以北京时间结算，成绩保存在本机。</p><button class="btn primary" data-a="go">接今日戏单</button><button class="btn" data-a="back">返回</button>`);
  click('[data-a="go"]', () => begin('daily', daily.song.id, { seed: daily.seed, diff: 'normal', assist: false }));
  click('[data-a="back"]', home);
}

async function begin(mode, id = null, options = {}) {
  const request = ++generation;
  player.stop();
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
    stats: newStats(), owned: [], state: { trust: 0, boss: 0, picks: [] }, records: [],
    watch: false, part: options.part ?? null, planned: 0,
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

async function launch(encore = false, replayRecord = null) {
  const request = generation;
  phase = 'loading';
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
  pressed.fill(false);
  $('app').classList.remove('homeview');
  $('app').classList.add('inplay');
  $('app').classList.toggle('watch', run.watch);
  $('hud').hidden = false;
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

function engineFeedback(event) {
  event.wall = performance.now() / 1000;
  renderer.emit(event);
  if (!run?.watch) player.effect(event.kind, event.grade, event.combo);
  if (event.kind !== 'phrase') {
    $('feedback-grade').textContent = { perfect: '精准', great: '漂亮', good: '接住', miss: '失手' }[event.grade];
    $('feedback-grade').className = event.grade;
    $('feedback-combo').textContent = event.combo > 1 ? String(event.combo) : '';
    $('feedback').classList.remove('show');
    // Restart via Web Animations without a synchronous layout measurement.
    $('feedback').animate([{ opacity: 1, transform: 'translateY(0) scale(1.1)' }, { opacity: 1, offset: 0.3, transform: 'translateY(-2px) scale(1)' }, { opacity: 0, transform: 'translateY(-10px) scale(1)' }], { duration: cfg.low ? 200 : 650, fill: 'forwards' });
  }
  if (event.kind === 'phrase') announce('成势，一句成戏');
  if (cfg.haptics && !cfg.low && navigator.vibrate && !run?.watch && event.grade !== 'miss' && ['heavy', 'phrase', 'release'].includes(event.kind)) {
    navigator.vibrate(event.kind === 'phrase' ? [9, 25, 12] : 6);
  }
}
function announce(text) {
  $('action').textContent = text;
  $('action').animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1300, fill: 'forwards' });
  $('live').textContent = text;
}
function updateHUD() {
  if (!run) return;
  const stats = run.stats;
  $('score').textContent = String(Math.min(1000000, Math.round(stats.sum / Math.max(1, run.planned) * 1000000))).padStart(7, '0');
  $('heat').style.transform = `scaleX(${stats.heat / 100})`;
  $('imprints').textContent = `印记 ${stats.marks}`;
  $('routebar').textContent = run.owned.map(id => CARDS.find(card => card.id === id)?.name).filter(Boolean).join(' / ');
  $('app').classList.toggle('fever', Boolean(engine?.fever));
  $('fever-label').textContent = engine?.fever ? '满堂彩' : '演出热度';
}

function eventScreen(index) {
  phase = 'event';
  const event = EVENTS[index];
  $('app').classList.remove('inplay');
  $('hud').hidden = true;
  screen(`<span class="chapter">${event.title}</span><img class="portrait" src="${ASSETS[event.who]}" alt="${event.who === 'sister' ? '师姐柳云笙' : '班主沈伯年'}"><div class="event-copy"><span class="speaker">${event.who === 'sister' ? '师姐 / 柳云笙' : '班主 / 沈伯年'}</span><p>${event.text}</p>${event.choices.map((choice, i) => `<button class="choice" data-choice="${i}" ${index === 2 && i === 2 && run.state.trust < 2 ? 'disabled' : ''}>${choice[0]}<small>${choice[1]}</small></button>`).join('')}</div>`, 'event-screen');
  $('overlay').querySelectorAll('[data-choice]').forEach(button => button.addEventListener('click', () => {
    const selected = Number(button.dataset.choice);
    const choice = event.choices[selected];
    run.state.trust += choice[2];
    run.state.boss += choice[3];
    run.state.picks.push(selected);
    phase = 'reply';
    const reply = index === 1 && selected === 0 ? '水袖袖口开了线，我怕你甩脱了。刚缝好，正要送去。' : index === 0 ? '记着，锣鼓还在，人就别慌。你上台，我在侧幕。' : '去吧。台上的功夫，和台下的心意，都有人看见。';
    screen(`<h2>${event.title}</h2><p>${reply}</p><button class="btn primary" data-a="next">幕间择艺</button>`);
    click('[data-a="next"]', () => tutorial(() => cardScreen(index)));
  }));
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

function finishSegment() {
  if (phase !== 'playing') return;
  phase = 'interlude';
  player.stop();
  pressed.fill(false);
  $('app').classList.remove('fever');
  if (!run.watch) run.records.push({ songId: activeSong().id, owned: [...run.owned], encore: run.encore, events: engine.events });
  if (run.watch) {
    run.position++;
    if (run.position < run.playlist.length) {
      const record = run.replay.records[run.position];
      run.owned = [...record.owned];
      launch(record.encore, record);
    } else results();
    return;
  }
  if (run.position === run.playlist.length - 1) { results(); return; }
  screen(`<h2>${escapeText(activeSong().title)} / 落幕</h2><p class="center">下一折，换一种身段与节奏。</p><button class="btn primary" data-a="next">回到后台</button>`);
  click('[data-a="next"]', () => { run.position++; eventScreen(run.position); });
}

function results() {
  phase = 'results';
  player.stop();
  pressed.fill(false);
  $('hud').hidden = true;
  $('app').classList.remove('inplay', 'fever');
  const stats = run.stats;
  const result = score(stats);
  const rank = result.accuracy >= 95 ? 'S' : result.accuracy >= 86 ? 'A' : result.accuracy >= 72 ? 'B' : 'C';
  const story = run.mode === 'story';
  const end = ENDINGS[ending(run.state)];
  const key = `best.${RULE}.${run.playlist.join('-')}.${run.diff}.${run.assist}`;
  const previous = storage.read(key, null);
  const newBest = !run.watch && run.mode !== 'practice' && (!previous || result.score > previous.score);
  if (newBest) storage.write(key, { ...result, build: stats.build });
  if (!run.watch && run.mode !== 'practice') {
    storage.write('replay', { v: RULE, mode: run.mode, character: run.character, diff: run.diff, assist: run.assist, music: run.music,
      seed: run.seed, playlist: run.playlist, state: run.state, records: run.records });
    if (story) {
      const stored = storage.read('endings', []);
      const unlocked = Array.isArray(stored) ? stored : [];
      if (!unlocked.includes(ending(run.state))) unlocked.push(ending(run.state));
      storage.write('endings', unlocked);
    }
  }
  const average = stats.offsets.length ? stats.offsets.reduce((a, b) => a + b, 0) / stats.offsets.length : 0;
  const sameTicket = ticket && ticket.songId === run.playlist[0] && ticket.diff === run.diff && ticket.assist === run.assist;
  const compare = sameTicket ? `<p class="comparison">好友 ${ticket.score} / 本场 ${result.score}</p>` : '';
  const character = activeCharacter();
  screen(`<div class="result-hero"><div class="result-portrait">${portrait(character)}</div><strong>${rank}</strong><span>${run.watch ? '演出回放' : story ? end[0] : run.mode === 'practice' ? '学戏小结' : '演出谢幕'}</span></div>
    <h3 class="result-title">${escapeText(story ? '月下折梅' : activeSong().title)}</h3>
    <p>${story ? end[1] : stats.miss === 0 ? '完整接住这一段。每一次收袖，每一句成势，都留在这场演出里。' : '这一折已经演完。再接一段，把展袖、收势和亮相连得更完整。'}</p>
    <div class="stats"><div>技术分<b>${result.score}</b></div><div>准确率${run.assist ? ' / 辅助' : ''}<b>${result.accuracy.toFixed(2)}%</b></div><div>最高连击<b>${stats.maxCombo}</b></div><div>完整乐句<b>${stats.phrases}</b></div><div>精准 / 漂亮<b>${stats.perfect} / ${stats.great}</b></div><div>接住 / 失手<b>${stats.good} / ${stats.miss}</b></div><div>构筑奖励<b>${stats.build}</b></div><div>满堂彩高光<b>${stats.feverCount}</b></div></div>
    <p class="muted">${run.watch ? '回放不刷新纪录' : run.mode === 'practice' ? '练习不计正式纪录' : newBest ? '个人新纪录' : `个人最佳 ${previous?.score || 0}`} / ${Math.abs(average) < 12 ? '输入很准' : average < 0 ? `偏早${Math.round(-average)}ms` : `偏晚${Math.round(average)}ms`}</p>${compare}
    <div class="row"><button class="btn primary" data-a="again">再演一次</button><button class="btn" data-a="home">回首页</button></div>
    <div class="row"><button class="btn teal" data-a="replay">只看演出回放</button><button class="btn" data-a="share">递一封戏帖</button></div><button class="btn" data-a="export">导出成绩卡</button>`, 'results-screen');
  click('[data-a="again"]', () => begin(run.mode, run.playlist[0], { seed: run.seed, part: run.part }));
  click('[data-a="home"]', home);
  click('[data-a="replay"]', replay);
  click('[data-a="share"]', share);
  click('[data-a="export"]', exportCard);
}

function validReplay(data) {
  return data && data.v === RULE && DIFFICULTIES.includes(data.diff) && ['a', 'r'].includes(data.music) &&
    typeof data.assist === 'boolean' && Array.isArray(data.playlist) && data.playlist.length > 0 && data.playlist.length <= 3 &&
    data.playlist.every(id => Boolean(findSong(id))) && Array.isArray(data.records) && data.records.length === data.playlist.length &&
    data.state && Array.isArray(data.state.picks) && data.records.every((record, index) => record.songId === data.playlist[index] &&
      Array.isArray(record.owned) && record.owned.every(id => CARDS.some(card => card.id === id)) &&
      Array.isArray(record.events) && record.events.length < 4000 && record.events.every(event =>
        Number.isInteger(event.id) && event.id >= 0 && event.id < 2000 && ['perfect', 'great', 'good', 'miss'].includes(event.j) &&
        typeof event.tail === 'boolean' && Number.isFinite(event.t) && event.t >= -1 && event.t <= findSong(record.songId).length + 2));
}

async function replay() {
  const data = storage.read('replay', null);
  if (!validReplay(data)) { toast('没有兼容的完整演出回放'); return; }
  generation++;
  player.stop();
  const song = findSong(data.playlist[0]);
  const prepared = player.prepare(song.legacy ? { ...song, audioKey: `music${song.legacyIndex}${data.music}` } : song);
  run = { ...data, position: 0, watch: true, stats: newStats(), owned: [...data.records[0].owned], replay: data, records: [], part: null };
  run.planned = data.records.reduce((total, record) => total + makeChart(findSong(record.songId), data.diff, record.encore).nodes, 0);
  phase = 'loading';
  screen('<h2>回放备场</h2><div class="loading-line"></div>');
  try { run.prepared = await prepared; } catch { run.prepared = null; }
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
  const object = { v: RULE, mode: run.mode, songId: run.playlist[0], diff: run.diff, assist: run.assist, seed: run.seed, score: score(run.stats).score };
  const code = encode(object);
  const link = location.protocol === 'file:' ? code : location.href.split('#')[0].split('?')[0] + '#tie=' + code;
  screen(`<h2>递一封戏帖</h2><p>${escapeText(activeSong().title)} / ${names[run.diff]}</p><label class="field-label" for="ticket">戏帖链接或离线码</label><textarea id="ticket" class="textbox" rows="4" readonly>${escapeText(link)}</textarea><p class="muted">好友使用相同关卡、难度、辅助和种子。本地成绩可修改。</p><button class="btn primary" data-a="copy">复制戏帖</button><button class="btn" data-a="back">返回结算</button>`);
  click('[data-a="copy"]', async () => {
    const box = $('ticket'); box.select();
    try { await navigator.clipboard.writeText(link); toast('已复制'); } catch { document.execCommand('copy'); toast('已选择，可长按复制'); }
  });
  click('[data-a="back"]', results);
}
function acceptTicket() {
  if (!ticket) return;
  selectedId = ticket.songId;
  begin(ticket.mode === 'daily' ? 'daily' : 'stage', ticket.songId, { seed: ticket.seed, diff: ticket.diff, assist: ticket.assist });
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
  context.drawImage($('stagecanvas'), 0, 0, 900, 600);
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
  screen(`<h2>戏本与收藏</h2><h3>月下折梅</h3><p>你扮演临时登台的票友，在演出与同伴关系之间做出选择。三次幕间抉择，通往不同的谢幕。</p>${Object.entries(ENDINGS).map(([id, value]) => `<p class="ending-entry">${unlocked.includes(id) ? '已解锁' : '未解锁'} / ${value[0]}</p>`).join('')}<h3>本地音乐戏单</h3><p class="muted">七首音乐取自你提供的本地文件。演出片段经过响度处理与拍点分析。谱面及动作是游戏化编排。</p><h3>角色与身段</h3><p class="muted">角色采用多幅身段关键图、动作过渡与水袖轨迹。角色和剧情均为虚构。</p><button class="btn teal" data-a="replay">观看上次完整演出</button><button class="btn" data-a="import">导入好友戏帖</button><button class="btn" data-a="back">回首页</button>`);
  click('[data-a="replay"]', replay);
  click('[data-a="import"]', importTicket);
  click('[data-a="back"]', home);
}

function settingsScreen() {
  stopPreview();
  phase = 'settings';
  $('app').classList.remove('homeview');
  screen(`<h2>演出设置</h2><label class="setting">辅助判定<input id="assist" type="checkbox"></label><label class="setting">减少光效<input id="low" type="checkbox"></label><label class="setting">触感反馈<input id="haptics" type="checkbox"></label><label class="setting">下落流速<input id="speed" type="range" min="0.7" max="1.6" step="0.05"></label><label class="setting">音画偏移 <output id="offlabel"></output><input id="offset" type="range" min="-300" max="300" step="5"></label><label class="setting">音乐音量<input id="volume" type="range" min="0" max="1" step="0.05"></label><label class="setting">击打音量<input id="sfx" type="range" min="0" max="1" step="0.05"></label><label class="setting">原创剧情配乐<select id="music"><option value="a">古韵器乐</option><option value="r">律动编曲</option></select></label><p class="muted">流速只调整视觉。偏移为正时，判定时间后移。辅助判定单独记录。减少光效会降低舞台、粒子和镜头运动。</p><button class="btn primary" data-a="save">保存并返回</button>`);
  for (const key of ['assist', 'low', 'haptics']) $(key).checked = cfg[key];
  for (const key of ['speed', 'offset', 'volume', 'sfx', 'music']) $(key).value = cfg[key];
  $('offlabel').textContent = cfg.offset + 'ms';
  $('offset').oninput = () => { $('offlabel').textContent = $('offset').value + 'ms'; };
  click('[data-a="save"]', () => {
    for (const key of ['assist', 'low', 'haptics']) cfg[key] = $(key).checked;
    for (const key of ['speed', 'offset', 'volume', 'sfx']) cfg[key] = Number($(key).value);
    cfg.music = $('music').value;
    saveConfig(); renderer.setMotion(cfg.low); player.setVolume(cfg.volume, cfg.sfx); home();
  });
}

function pause() {
  if (phase !== 'playing' || !engine) return;
  pausedAt = Math.max(0, playTime());
  engine.suspend();
  player.stop();
  pressed.fill(false);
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
  if (phase !== 'playing' || run.watch) return;
  pressed[lane] = true;
  engine.press(lane, pointer, playTime());
}
function handleUp(lane, pointer, cancel = false) {
  pressed[lane] = false;
  if (phase === 'playing' && !run.watch) engine.release(pointer, playTime(), cancel);
}
const keys = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
window.addEventListener('keydown', event => {
  if (event.code === 'Escape') { pause(); return; }
  if (event.repeat || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  if (keys[event.code] !== undefined) { event.preventDefault(); handleDown(keys[event.code], 100 + keys[event.code]); }
});
window.addEventListener('keyup', event => {
  if (keys[event.code] !== undefined) handleUp(keys[event.code], 100 + keys[event.code]);
});
$('field').addEventListener('pointerdown', event => {
  event.preventDefault();
  const rect = $('field').getBoundingClientRect();
  const lane = clamp(Math.floor((event.clientX - rect.left) / (rect.width / 4)), 0, 3);
  try { $('field').setPointerCapture(event.pointerId); } catch { /* Global release also handles lost capture. */ }
  handleDown(lane, event.pointerId);
});
function pointerRelease(event, cancelled = false) {
  if (!engine) return;
  const note = engine.pointers.get(event.pointerId);
  if (note) pressed[note.lane] = false;
  else if (event.target === $('field')) {
    const rect = $('field').getBoundingClientRect();
    const lane = clamp(Math.floor((event.clientX - rect.left) / (rect.width / 4)), 0, 3);
    pressed[lane] = false;
  }
  if (phase === 'playing' && !run?.watch) engine.release(event.pointerId, playTime(), cancelled);
}
window.addEventListener('pointerup', event => pointerRelease(event));
window.addEventListener('pointercancel', event => pointerRelease(event, true));
$('field').addEventListener('lostpointercapture', event => { if (engine?.pointers.has(event.pointerId)) pointerRelease(event, true); });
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
      const song = activeSong();
      $('progress').style.transform = `scaleX(${clamp(time / engine.length, 0, 1)})`;
      const section = song.sections?.find(item => time >= item.start && time < item.end);
      $('verse').textContent = section ? `${section.label} / ${themeNames[song.theme] || song.title}` : time < 1 ? '听拍，准备登台' : '';
      lastHUD = now;
    }
    if (engine.finished) finishSegment();
  }
  renderer.draw({ wall, time: phase === 'paused' ? pausedAt : engine && phase === 'playing' ? playTime() : 0,
    phase, song: activeSong(), character: activeCharacter(), notes: engine?.notes || [], stats: run?.stats || newStats(),
    pressed, watch: Boolean(run?.watch), speed: cfg.speed, fever: Boolean(engine?.fever) });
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
