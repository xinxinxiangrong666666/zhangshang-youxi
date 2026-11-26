const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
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
    return Number.isFinite(value) ? clamp(value, 0, 1) : null;
  }
  const interval = Number(series.interval) || Number(series.duration) / values.length;
  if (!(interval > 0)) return null;
  const index = Math.floor(time / interval);
  if (index < 0 || index >= values.length) return null;
  return Number.isFinite(values[index]) ? clamp(values[index], 0, 1) : null;
}

export class TheatreRenderer {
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
    const ratio = clamp(Number(globalThis.devicePixelRatio) || 1, 1, 2);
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
    const lane = clamp(Math.floor(Number(event.lane) || 0), 0, 3);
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
      const progress = clamp((state.time - held.t) / Math.max(0.01, held.end - held.t), 0, 1);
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
    index = clamp(index, 0, count - 1);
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
    x = Math.floor(clamp(x, 0, image.width - 1));
    y = Math.floor(clamp(y, 0, image.height - 1));
    width = Math.floor(clamp(width, 1, image.width - x));
    height = Math.floor(clamp(height, 1, image.height - y));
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
    const ratio = clamp(Number(globalThis.devicePixelRatio) || 1, 1, 2);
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
    const heat = clamp(Number(state.stats?.heat) || 0, 0, 100) / 100;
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
    const sectionEnergy = clamp(Number(section?.energy) || 0, 0, 1);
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
    const transition = this.lowMotion || !previous ? 1 : clamp((wall - this.poseAt) / 0.12, 0, 1);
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
      ctx.globalAlpha = clamp(alpha, 0, 1) * 0.30;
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
      const alpha = clamp(1 - age / 0.8, 0, 1);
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
      const alpha = clamp(1 - Math.max(0, age - 1) / 0.7, 0, 1);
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
    const approach = 1.55 / clamp(Number(state.speed) || 1, 0.4, 2.5);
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
      const strength = active ? (1 - clamp((wall - active.wall) / 0.32, 0, 1)) * (active.grade === 'miss' ? 0.06 : 0.28) : 0;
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
