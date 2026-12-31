const LONG_PRESS_MS = 520;
const LONG_PRESS_MOVE_LIMIT = 22;
export const MAX_FULLNESS = 3;
export const FULL_REST_SEC = 60;

export const FAVORITE_FOOD_TYPES = ['normal', 'dash', 'float'];

export const FOOD_INFO = {
  normal: {
    key: 'normal',
    icon: '🟡',
    short: 'ふつう',
    label: 'きいろ（ふつう）',
    hint: 'ゆっくり しずむ エサが すきかも？',
  },
  dash: {
    key: 'dash',
    icon: '🔴',
    short: 'ダッシュ',
    label: 'あか（ダッシュ）',
    hint: 'はやくなる あかいエサが すきかも？',
  },
  float: {
    key: 'float',
    icon: '🩷',
    short: 'ぷかぷか',
    label: 'ピンク（ぷかぷか）',
    hint: 'うえに ぷかぷか うく エサが すきかも？',
  },
  rainbow: {
    key: 'rainbow',
    icon: '🌈',
    short: 'にじいろ',
    label: 'にじいろ',
    hint: 'みんな だいすきな とくべつエサ！',
  },
};

/**
 * 既存データも含め、ID から安定して好きなエサ (normal / dash / float) を決定する
 */
export function pickFavoriteFoodById(id) {
  const s = String(id || '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return FAVORITE_FOOD_TYPES[hash % FAVORITE_FOOD_TYPES.length];
}

export function pickRandomFavoriteFood() {
  return FAVORITE_FOOD_TYPES[Math.floor(Math.random() * FAVORITE_FOOD_TYPES.length)];
}

/**
 * 食べた回数から成長ランク (0..3) を返す
 */
export function getGrowthRank(eatCount) {
  const n = Number(eatCount) || 0;
  if (n >= 30) return 3; // きんのおうかん
  if (n >= 15) return 2; // ぎんのおうかん
  if (n >= 5) return 1;  // きらきら星
  return 0;
}

/**
 * 生き物ごとの泳ぎパラメータ（個性）を生成する
 */
export function createSwimProfile() {
  const depthMin = 0.14 + Math.random() * 0.16;
  const depthMax = Math.min(0.76, depthMin + 0.32 + Math.random() * 0.22);
  return {
    speed: 44 + Math.random() * 44,
    scale: 0.9 + Math.random() * 0.3,
    wobbleAmp: 4 + Math.random() * 7,
    wobbleFreq: 1.4 + Math.random() * 1.3,
    depthMin,
    depthMax,
  };
}

/**
 * リアルな水中表現・4種のエサ・エサシャワー・成長王冠・真珠貝・30秒チャレンジ対応の水槽エンジン
 */
export class AquariumEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [callbacks]
   */
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.creatures = [];
    this.bubbles = [];
    this.ripples = [];
    this.foods = [];
    this.sparkles = [];
    this.floatingLabels = [];

    // 選択中のエサ種類 ('normal' | 'dash' | 'float' | 'rainbow')
    this.selectedFoodType = 'normal';

    // エサやり待ち時間（連打防止クールダウン）
    this.foodCooldownSec = 4;
    this.foodCooldownLeft = 0;
    this.foodCooldownMax = 4;
    this.lastReportedCooldownTenths = -1;

    // 🌊 なみ＆ダンスイベント
    this.waveEvent = null;
    this.musicNotes = [];

    // 海底のきらきら貝がら（たからさがし）
    this.clam = null;
    this.eatsSinceClam = 0;
    this.clamSpawnTimer = 18;

    // 🎯 おせわチャレンジ（好みあて＆かず）連携ステート
    this.challengeMode = false;
    this.challengeHighlightId = null;

    // リアル水槽の背景写真（3つの海 × 昼・夜、ローカルアセット・外部通信なし）
    this.ocean = 'okinawa';
    this.timeOfDay = 'day';
    this.bgCache = new Map();
    this.bgImage = null;
    this.prevBgImage = null;
    this.bgFadeProgress = 1;
    this.setTheme('okinawa', 'day');

    // リアル水槽の環境要素
    this.marineSnow = [];
    this.sunbeams = [];
    this.airStoneTimer = 0;

    // タップ・長押し判定ステート
    this.pressState = null;

    this.running = false;
    this.lastTime = 0;
    this.elapsed = 0;
    this.rafId = null;

    this._handleResize = this.resize.bind(this);
    this._loop = this.loop.bind(this);
    this._onPointerDown = this.handlePointerDown.bind(this);
    this._onPointerMove = this.handlePointerMove.bind(this);
    this._onPointerUp = this.handlePointerUp.bind(this);

    this.resize();
    this.initScenery();

    window.addEventListener('resize', this._handleResize);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setFoodType(type) {
    if (['normal', 'dash', 'float', 'rainbow'].includes(type)) {
      this.selectedFoodType = type;
    }
  }

  setFoodCooldown(sec) {
    const num = Number(sec);
    if (Number.isFinite(num) && num >= 1 && num <= 30) {
      this.foodCooldownSec = num;
    }
  }

  clearFoods() {
    this.foods = [];
  }

  /**
   * おせわチャレンジモードの切替（開始時は満腹をリセットし、終了時は任意でみんな満腹休憩にする）
   */
  setChallengeMode(active, options = {}) {
    this.challengeMode = Boolean(active);
    this.challengeHighlightId = options.highlightCreatureId || null;
    this.foods = [];
    this.foodCooldownLeft = 0;
    this.lastReportedCooldownTenths = -1;
    if (this.callbacks.onFoodCooldownUpdate) {
      this.callbacks.onFoodCooldownUpdate({ left: 0, max: this.foodCooldownMax });
    }

    if (this.challengeMode) {
      if (this.selectedFoodType === 'rainbow') {
        this.selectedFoodType = 'normal';
      }
      for (const c of this.creatures) {
        c.fullness = 0;
        c.fullTimer = 0;
        c.rejectTimer = 0;
        c.rejectCooldown = 0;
      }
    } else if (options.restAllAfter) {
      for (const c of this.creatures) {
        c.fullness = MAX_FULLNESS;
        c.fullTimer = FULL_REST_SEC;
      }
    }
  }

  setChallengeHighlight(creatureId) {
    this.challengeHighlightId = creatureId || null;
  }

  setTheme(ocean, timeOfDay) {
    const validOcean = ['kanagawa', 'okinawa', 'australia'].includes(ocean) ? ocean : 'okinawa';
    const validTime = timeOfDay === 'night' ? 'night' : 'day';
    this.ocean = validOcean;
    this.timeOfDay = validTime;

    const key = `${validOcean}-${validTime}`;
    const url = `./assets/bg/${key}.jpg`;

    const applyImage = (img) => {
      if (`${this.ocean}-${this.timeOfDay}` !== key) return;
      if (this.bgImage === img) return;
      this.prevBgImage = this.bgImage;
      this.bgImage = img;
      this.bgFadeProgress = this.prevBgImage ? 0 : 1;
    };

    const cached = this.bgCache.get(key);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      applyImage(cached);
      return;
    }

    const img = new Image();
    img.onload = () => {
      this.bgCache.set(key, img);
      applyImage(img);
    };
    img.src = url;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = this.canvas.clientWidth || window.innerWidth;
    this.height = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.initScenery();
  }

  initScenery() {
    const w = this.width;
    const h = this.height;

    this.sunbeams = [
      { xRatio: 0.16, width: 95, angle: 0.19, phase: 0.1, alpha: 0.09 },
      { xRatio: 0.42, width: 135, angle: 0.15, phase: 1.6, alpha: 0.11 },
      { xRatio: 0.74, width: 115, angle: 0.2, phase: 3.1, alpha: 0.085 },
    ];

    const snowCount = Math.min(44, Math.max(22, Math.floor((w * h) / 15000)));
    this.marineSnow = [];
    for (let i = 0; i < snowCount; i++) {
      this.marineSnow.push({
        x: Math.random() * w,
        y: Math.random() * (h - 60),
        r: 0.8 + Math.random() * 1.8,
        vx: (Math.random() - 0.5) * 6,
        vy: 2 + Math.random() * 5.5,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.3,
      });
    }

    if (this.bubbles.length === 0) {
      for (let i = 0; i < 14; i++) {
        this.bubbles.push(this.createBubble(Math.random() * w, Math.random() * h, false));
      }
    }
  }

  createBubble(x, y, transient = true) {
    return {
      x,
      y,
      r: transient ? 2.5 + Math.random() * 5.5 : 1.8 + Math.random() * 4.5,
      vy: 30 + Math.random() * 46,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleAmp: 0.35 + Math.random() * 0.8,
      alpha: 0.22 + Math.random() * 0.42,
      transient,
    };
  }

  spawnBubbleBurst(x, y, count = 7) {
    for (let i = 0; i < count; i++) {
      const bx = x + (Math.random() - 0.5) * 34;
      const by = y + (Math.random() - 0.5) * 20;
      this.bubbles.push(this.createBubble(bx, by, true));
    }
    if (this.bubbles.length > 130) {
      this.bubbles.splice(14, this.bubbles.length - 130);
    }
  }

  spawnSplash(x, y) {
    this.ripples.push(
      { x, y, r: 12, maxR: 120, alpha: 0.92, lineWidth: 4.5 },
      { x, y, r: 4, maxR: 78, alpha: 0.78, lineWidth: 3 }
    );
    for (let i = 0; i < 24; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 46;
      const b = this.createBubble(x + Math.cos(angle) * dist, y + Math.sin(angle) * dist * 0.65, true);
      b.r = 2.8 + Math.random() * 7.5;
      b.vy = 36 + Math.random() * 68;
      this.bubbles.push(b);
    }
    if (this.bubbles.length > 140) {
      this.bubbles.splice(14, this.bubbles.length - 140);
    }
  }

  /**
   * 指定タイプのエサを1粒生成する
   */
  createFoodPellet(x, y, type) {
    if (type === 'float') {
      return {
        type: 'float',
        x,
        y,
        vx: (Math.random() - 0.5) * 14,
        vy: -(24 + Math.random() * 14), // 上へフワフワ浮き上がる！
        r: 5.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        life: 16,
        rejectedBy: new Set(),
      };
    }
    if (type === 'dash') {
      return {
        type: 'dash',
        x,
        y,
        vx: (Math.random() - 0.5) * 16,
        vy: 28 + Math.random() * 12,
        r: 5.2 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        life: 15,
        rejectedBy: new Set(),
      };
    }
    if (type === 'rainbow') {
      return {
        type: 'rainbow',
        x,
        y,
        vx: (Math.random() - 0.5) * 14,
        vy: 14 + Math.random() * 10,
        r: 6.4 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        life: 18,
        rejectedBy: new Set(),
      };
    }
    return {
      type: 'normal',
      x,
      y,
      vx: (Math.random() - 0.5) * 12,
      vy: 18 + Math.random() * 12,
      r: 4.8 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      life: 14,
      rejectedBy: new Set(),
    };
  }

  spawnFood(x, y, forcedType = null) {
    if (this.creatures.length === 0) return false;

    if (this.foodCooldownLeft > 0) {
      this.ripples.push({ x, y, r: 3, maxR: 22, alpha: 0.3, lineWidth: 1.5 });
      if (this.callbacks.onFoodCooldownBlocked) {
        this.callbacks.onFoodCooldownBlocked(Math.ceil(this.foodCooldownLeft));
      }
      return false;
    }

    let type = forcedType || this.selectedFoodType;
    if (this.challengeMode && type === 'rainbow') {
      type = 'normal';
    }

    // チャレンジ中などの事前チェック（誤選択・あげすぎ防止）
    if (this.callbacks.onBeforeFoodDrop) {
      const allowed = this.callbacks.onBeforeFoodDrop({ type, x, y });
      if (allowed === false) {
        this.ripples.push({ x, y, r: 4, maxR: 26, alpha: 0.38, lineWidth: 1.8 });
        return false;
      }
    }

    // 1タップで1粒ずつ、たいせつにあげる
    this.foods.push(this.createFoodPellet(x, y, type));
    if (this.foods.length > 18) {
      this.foods.splice(0, this.foods.length - 18);
    }

    // 連打防止クールダウンを開始
    const cd = this.challengeMode
      ? Math.min(this.foodCooldownSec, 1.4)
      : type === 'rainbow'
        ? this.foodCooldownSec * 3
        : this.foodCooldownSec;
    this.foodCooldownMax = cd;
    this.foodCooldownLeft = cd;
    this.lastReportedCooldownTenths = Math.ceil(cd * 10);
    if (this.callbacks.onFoodCooldownUpdate) {
      this.callbacks.onFoodCooldownUpdate({ left: cd, max: cd });
    }

    this.ripples.push({ x, y, r: 4, maxR: 42, alpha: 0.55, lineWidth: 2 });
    this.spawnBubbleBurst(x, y, 3);
    if (this.callbacks.onFoodDrop) this.callbacks.onFoodDrop(type);
    return true;
  }

  /**
   * 🌊 波を起こして水槽の生き物たちが飛び跳ねて踊り出すパーティー演出！
   */
  triggerWaveDance() {
    this.waveEvent = {
      progress: 0,
      duration: 2.8,
      triggeredIds: new Set(),
      bubbleTimer: 0,
    };
    this.showFloatingLabel(this.width * 0.5, 112, '🌊 ざぶーん！ なみダンス♪');
  }

  spawnMusicNote(x, y) {
    const symbols = ['♪', '♫', '★'];
    const colors = ['#ffe082', '#9bf6ff', '#ff99cc', '#caffbf'];
    this.musicNotes.push({
      x: x + (Math.random() - 0.5) * 32,
      y: y - 16,
      vx: (Math.random() - 0.5) * 28,
      vy: -(36 + Math.random() * 28),
      symbol: symbols[Math.floor(Math.random() * symbols.length)],
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
      size: 16 + Math.random() * 7,
      phase: Math.random() * Math.PI * 2,
    });
    if (this.musicNotes.length > 36) {
      this.musicNotes.shift();
    }
  }

  /**
   * 海底のきらきら貝がらを出現させる（下部ボタンとかぶらない安全高さに配置）
   */
  spawnPearlClam() {
    if (this.clam || this.creatures.length === 0) return;
    const safeBottomY = Math.max(this.height * 0.58, this.height - 175);
    const x = this.width * (0.2 + Math.random() * 0.6);
    this.clam = {
      x,
      y: safeBottomY,
      scale: 0.1,
      phase: Math.random() * Math.PI * 2,
      life: 24,
    };
    this.spawnBubbleBurst(x, safeBottomY, 8);
  }

  openPearlClam() {
    if (!this.clam) return;
    const { x, y } = this.clam;
    this.clam = null;
    this.eatsSinceClam = 0;
    this.clamSpawnTimer = 36;

    // チャレンジ中は邪魔にならないよう演出のみ、通常時は控えめにごほうび2粒
    if (!this.challengeMode) {
      const rewards = ['rainbow', FAVORITE_FOOD_TYPES[Math.floor(Math.random() * FAVORITE_FOOD_TYPES.length)]];
      for (let i = 0; i < rewards.length; i++) {
        const p = this.createFoodPellet(x + (Math.random() - 0.5) * 20, y - 10, rewards[i]);
        p.vx = (Math.random() - 0.5) * 80;
        p.vy = -(75 + Math.random() * 45);
        p.launchGravity = 120;
        this.foods.push(p);
      }
    }

    this.spawnBubbleBurst(x, y, 16);
    this.spawnSparkles(x, y, '#fff3a1', 14);
    this.spawnSparkles(x, y, '#ff9be2', 10);
    this.ripples.push({ x, y, r: 10, maxR: 95, alpha: 0.85, lineWidth: 3.5 });
    this.showFloatingLabel(x, y - 34, '真珠みつけた！✨');

    if (this.callbacks.onShellOpen) {
      this.callbacks.onShellOpen();
    }
  }

  spawnSparkles(x, y, color = '#ffe082', count = 8) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 30 + Math.random() * 54;
      this.sparkles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2.4 + Math.random() * 2.8,
        alpha: 1,
        color,
      });
    }
    if (this.sparkles.length > 140) {
      this.sparkles.splice(0, this.sparkles.length - 140);
    }
  }

  showFloatingLabel(x, y, text) {
    const clampedX = Math.max(76, Math.min(this.width - 76, x));
    const clampedY = Math.max(78, Math.min(this.height - 150, y));
    this.floatingLabels.push({ x: clampedX, y: clampedY, text, alpha: 1, life: 2.0 });
    if (this.floatingLabels.length > 8) {
      this.floatingLabels.shift();
    }
  }

  hitTestCreature(x, y) {
    const baseSize = this.getBaseCreatureSize();
    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      const maxDim = Math.max(c.imgWidth, c.imgHeight) || 1;
      const drawScale = (baseSize / maxDim) * c.profile.scale * c.entryScale;
      const hw = Math.max(32, c.imgWidth * drawScale * 0.55);
      const hh = Math.max(32, c.imgHeight * drawScale * 0.55);
      if (Math.abs(x - c.x) <= hw && Math.abs(y - c.y) <= hh) {
        return c;
      }
    }
    return null;
  }

  handlePointerDown(event) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // 1. 海底のきらきら貝がらタップを最優先判定
    if (this.clam && Math.hypot(x - this.clam.x, y - this.clam.y) <= 44) {
      this.openPearlClam();
      return;
    }

    // 2. 生き物へのタップ／長押し判定
    const hit = this.hitTestCreature(x, y);
    if (hit) {
      this.pressState = {
        pointerId: event.pointerId,
        creature: hit,
        startX: x,
        startY: y,
        startTime: performance.now(),
        triggeredLongPress: false,
      };
    } else {
      // 3. 何もない水中をタップ → 選択中のエサやり！
      this.spawnFood(x, y);
    }
  }

  handlePointerMove(event) {
    if (!this.pressState || event.pointerId !== this.pressState.pointerId) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (Math.hypot(x - this.pressState.startX, y - this.pressState.startY) > LONG_PRESS_MOVE_LIMIT) {
      this.pressState = null;
    }
  }

  handlePointerUp(event) {
    if (!this.pressState || event.pointerId !== this.pressState.pointerId) return;
    const st = this.pressState;
    this.pressState = null;

    if (!st.triggeredLongPress && st.creature) {
      const c = st.creature;
      const favMeta = FOOD_INFO[c.favoriteFood] || FOOD_INFO.normal;

      if (c.fullTimer > 0 && !this.challengeMode) {
        c.happyTimer = 0.55;
        this.spawnBubbleBurst(c.x, c.y, 5);
        const namePart = c.name ? `${c.name}：` : '';
        this.showFloatingLabel(c.x, c.y - 42, `${namePart}おなかいっぱい♪`);
      } else {
        c.happyTimer = 0.7;
        c.vx = (c.vx >= 0 ? 1 : -1) * Math.max(105, c.profile.speed * 1.75);
        c.vy = -42;
        this.spawnBubbleBurst(c.x, c.y, 8);
        this.spawnSparkles(c.x, c.y, '#bff4ff');

        if (c.favoriteDiscovered) {
          const title = c.name ? `${c.name}（${favMeta.icon}${favMeta.short}すき）` : `${favMeta.icon}${favMeta.short}が すき！`;
          this.showFloatingLabel(c.x, c.y - 42, title);
        } else {
          // 未発見の魚は特徴ヒントを出して観察・読書をうながす
          const prefix = c.name ? `${c.name}：` : '💭 ';
          this.showFloatingLabel(c.x, c.y - 42, `${prefix}${favMeta.hint}`);
        }
      }

      if (this.callbacks.onCreatureTap) {
        this.callbacks.onCreatureTap(c.id);
      }
    }
  }

  getBaseCreatureSize() {
    return Math.max(96, Math.min(168, Math.min(this.width, this.height) * 0.24));
  }

  addCreature(record, imageElement, options = {}) {
    const profile = record.swimProfile || createSwimProfile();
    const animateEntry = Boolean(options.animateEntry);

    const minY = this.height * profile.depthMin;
    const maxY = this.height * profile.depthMax;
    const hasCustomStart = typeof options.startX === 'number' && typeof options.startY === 'number';
    const startX = hasCustomStart
      ? options.startX
      : animateEntry
        ? this.width * (0.28 + Math.random() * 0.44)
        : this.width * (0.12 + Math.random() * 0.76);
    const startY = hasCustomStart
      ? options.startY
      : animateEntry
        ? Math.max(70, this.height * 0.18)
        : minY + Math.random() * Math.max(40, maxY - minY);

    const initialVx = typeof options.vx === 'number'
      ? options.vx
      : (Math.random() < 0.5 ? 1 : -1) * profile.speed * 0.7;
    const initialVy = typeof options.vy === 'number'
      ? options.vy
      : animateEntry ? 55 : (Math.random() - 0.5) * 14;
    const initialDir = initialVx >= 0 ? 1 : -1;

    const favoriteFood = FAVORITE_FOOD_TYPES.includes(record.favoriteFood)
      ? record.favoriteFood
      : pickFavoriteFoodById(record.id);

    const swimmer = {
      id: record.id,
      name: record.name || '',
      facing: record.facing || 'right',
      eatCount: Number(record.eatCount) || 0,
      favoriteFood,
      favoriteDiscovered: Boolean(record.favoriteDiscovered),
      fullness: 0,
      fullTimer: 0,
      digestionTimer: 40,
      rejectTimer: 0,
      rejectCooldown: 0,
      image: imageElement,
      imgWidth: record.width || imageElement.naturalWidth || 200,
      imgHeight: record.height || imageElement.naturalHeight || 150,
      profile: { ...profile },
      x: startX,
      y: startY,
      vx: initialVx,
      vy: initialVy,
      targetX: this.pickTargetX(),
      targetY: this.pickTargetY(profile),
      retargetTimer: 2 + Math.random() * 4,
      phase: Math.random() * Math.PI * 2,
      swimCycle: Math.random() * Math.PI * 2,
      flipScale: initialDir,
      entryScale: animateEntry ? (hasCustomStart ? 0.82 : 0.15) : 1,
      happyTimer: 0,
      dashTimer: 0,
      spinTimer: 0,
      rainbowTimer: 0,
      danceTimer: 0,
      danceStyle: 0,
      danceNoteTimer: 0,
      trailTimer: 0,
    };

    this.creatures.push(swimmer);

    if (animateEntry) {
      if (hasCustomStart) {
        this.spawnSplash(startX, startY);
      } else {
        this.spawnBubbleBurst(startX, startY, 12);
      }
    }
  }

  updateCreatureData(record) {
    const c = this.creatures.find((item) => item.id === record.id);
    if (!c) return;
    c.name = record.name || '';
    c.facing = record.facing || 'right';
    if (typeof record.eatCount === 'number') {
      c.eatCount = record.eatCount;
    }
    if (FAVORITE_FOOD_TYPES.includes(record.favoriteFood)) {
      c.favoriteFood = record.favoriteFood;
    }
    if (typeof record.favoriteDiscovered === 'boolean') {
      c.favoriteDiscovered = record.favoriteDiscovered;
    }
    if (record.swimProfile) {
      c.profile = { ...c.profile, ...record.swimProfile };
    }
  }

  removeCreature(id) {
    const idx = this.creatures.findIndex((item) => item.id === id);
    if (idx >= 0) {
      const c = this.creatures[idx];
      this.spawnBubbleBurst(c.x, c.y, 10);
      this.creatures.splice(idx, 1);
    }
    if (this.pressState && this.pressState.creature && this.pressState.creature.id === id) {
      this.pressState = null;
    }
  }

  clearCreatures() {
    this.creatures = [];
    this.pressState = null;
    this.clam = null;
  }

  pickTargetX() {
    const margin = Math.min(110, this.width * 0.14);
    return margin + Math.random() * Math.max(40, this.width - margin * 2);
  }

  pickTargetY(profile) {
    const minY = Math.max(76, this.height * profile.depthMin);
    const maxY = Math.min(this.height - 145, this.height * profile.depthMax);
    if (maxY <= minY) return this.height * 0.42;
    return minY + Math.random() * (maxY - minY);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    this.checkLongPress(now);
    this.update(dt);
    this.render(now);

    this.rafId = requestAnimationFrame(this._loop);
  }

  checkLongPress(now) {
    if (!this.pressState || this.pressState.triggeredLongPress) return;
    if (now - this.pressState.startTime >= LONG_PRESS_MS) {
      this.pressState.triggeredLongPress = true;
      const targetId = this.pressState.creature.id;
      this.pressState = null;
      if (navigator.vibrate) {
        try { navigator.vibrate(35); } catch { /* ignore */ }
      }
      if (this.callbacks.onCreatureLongPress) {
        this.callbacks.onCreatureLongPress(targetId);
      }
    }
  }

  handleCreatureAteFood(c, food) {
    const prevRank = getGrowthRank(c.eatCount);
    c.eatCount += 1;
    const newRank = getGrowthRank(c.eatCount);
    const leveledUp = newRank > prevRank;

    // 初めて「すきなエサ」を食べたときだけ発見フラグをON（にじいろエサでは発見できない）
    let discoveredFavorite = false;
    if (food.type === c.favoriteFood && !c.favoriteDiscovered) {
      c.favoriteDiscovered = true;
      discoveredFavorite = true;
    }

    // 通常モードでは3回食べると「まんぷく（おなかいっぱい）」になり、約1分間お休み
    let becameFull = false;
    if (!this.challengeMode) {
      c.fullness = Math.min(MAX_FULLNESS, (c.fullness || 0) + 1);
      c.digestionTimer = 40;
      if (c.fullness >= MAX_FULLNESS) {
        c.fullTimer = FULL_REST_SEC;
        becameFull = true;
      }
    }

    // エサの種類ごとの特別な動きと演出！
    let label = 'だいすき！♥';
    if (food.type === 'dash') {
      c.dashTimer = 4.2;
      c.happyTimer = 0.55;
      label = 'だいすき！ビュン💨';
      this.spawnSparkles(food.x, food.y, '#ff7b7b', 10);
      this.spawnBubbleBurst(food.x, food.y, 8);
    } else if (food.type === 'float') {
      c.spinTimer = 0.72;
      c.happyTimer = 0.65;
      label = 'だいすき！くるりん✨';
      this.spawnSparkles(food.x, food.y, '#ffa8e2', 10);
      this.spawnBubbleBurst(food.x, food.y, 7);
    } else if (food.type === 'rainbow') {
      c.rainbowTimer = 5.5;
      c.happyTimer = 0.8;
      label = 'キラキラ〜！🌈';
      this.spawnSparkles(food.x, food.y, '#ffe082', 10);
      this.spawnSparkles(food.x, food.y, '#9bf6ff', 8);
      this.spawnBubbleBurst(food.x, food.y, 12);
    } else {
      c.happyTimer = 0.55;
      this.spawnSparkles(food.x, food.y, '#ffe082', 7);
      this.spawnBubbleBurst(food.x, food.y, 5);
    }

    // 優先順位をつけてリアクションラベルを表示
    if (discoveredFavorite) {
      const favMeta = FOOD_INFO[c.favoriteFood] || FOOD_INFO.normal;
      this.showFloatingLabel(c.x, c.y - 44, `⭐ ${favMeta.icon}${favMeta.short}すき はっけん！`);
      this.spawnSparkles(c.x, c.y, '#ffd700', 16);
      this.spawnBubbleBurst(c.x, c.y, 12);
    } else if (leveledUp) {
      const rankLabel =
        newRank === 3 ? '👑 きんのおうかん！' : newRank === 2 ? '👑 ぎんのおうかん！' : '⭐ レベルアップ！';
      this.showFloatingLabel(c.x, c.y - 44, rankLabel);
      this.spawnSparkles(c.x, c.y, '#ffd700', 16);
      this.spawnBubbleBurst(c.x, c.y, 12);
    } else if (becameFull) {
      this.showFloatingLabel(c.x, c.y - 42, 'おなかいっぱい♪');
    } else {
      this.showFloatingLabel(c.x, c.y - 36, label);
    }

    // 海底のきらきら貝がら出現カウント（通常時のみ）
    if (!this.challengeMode) {
      this.eatsSinceClam += 1;
      if (this.eatsSinceClam >= 7 && !this.clam) {
        this.eatsSinceClam = 0;
        this.spawnPearlClam();
      }
    }

    if (this.callbacks.onCreatureEat) {
      this.callbacks.onCreatureEat({
        id: c.id,
        eatCount: c.eatCount,
        foodType: food.type,
        favoriteFood: c.favoriteFood,
        discoveredFavorite,
        becameFull,
        leveledUp,
        newRank,
      });
    }
  }

  update(dt) {
    // 背景クロスフェード補間
    if (this.bgFadeProgress < 1) {
      this.bgFadeProgress = Math.min(1, this.bgFadeProgress + dt * 1.6);
      if (this.bgFadeProgress >= 1) this.prevBgImage = null;
    }

    // 🌊 なみ＆ダンスの進行更新
    if (this.waveEvent) {
      const ev = this.waveEvent;
      ev.progress += dt / ev.duration;
      const waveX = -110 + ev.progress * (this.width + 240);

      ev.bubbleTimer -= dt;
      if (ev.bubbleTimer <= 0 && waveX > 0 && waveX < this.width) {
        ev.bubbleTimer = 0.06;
        const by = this.height * (0.24 + Math.random() * 0.52);
        this.spawnBubbleBurst(waveX, by, 3);
      }

      for (const c of this.creatures) {
        if (!ev.triggeredIds.has(c.id) && waveX >= c.x - 36) {
          ev.triggeredIds.add(c.id);
          c.danceTimer = 3.0;
          c.danceStyle = Math.floor(Math.random() * 3);
          c.danceNoteTimer = 0.1;
          c.vy = -(165 + Math.random() * 65);
          c.vx = (c.vx >= 0 ? 1 : -1) * Math.max(85, c.profile.speed * 1.5);
          this.ripples.push({ x: c.x, y: c.y, r: 8, maxR: 64, alpha: 0.72, lineWidth: 3 });
          this.spawnSparkles(c.x, c.y, '#9bf6ff', 8);
          this.spawnMusicNote(c.x, c.y);
        }
      }

      if (ev.progress >= 1) {
        this.waveEvent = null;
      }
    }

    for (let i = this.musicNotes.length - 1; i >= 0; i--) {
      const mn = this.musicNotes[i];
      mn.x += (mn.vx + Math.sin(this.elapsed * 5 + mn.phase) * 14) * dt;
      mn.y += mn.vy * dt;
      mn.alpha -= dt * 0.72;
      if (mn.alpha <= 0) this.musicNotes.splice(i, 1);
    }

    // エサやり待ち時間（クールダウン）更新
    if (this.foodCooldownLeft > 0) {
      this.foodCooldownLeft = Math.max(0, this.foodCooldownLeft - dt);
      const tenths = Math.ceil(this.foodCooldownLeft * 10);
      if (tenths !== this.lastReportedCooldownTenths) {
        this.lastReportedCooldownTenths = tenths;
        if (this.callbacks.onFoodCooldownUpdate) {
          this.callbacks.onFoodCooldownUpdate({
            left: this.foodCooldownLeft,
            max: this.foodCooldownMax,
          });
        }
      }
    }

    // 海底のきらきら貝がら更新（チャレンジ中は出さない）
    if (this.clam) {
      this.clam.scale = Math.min(1, this.clam.scale + dt * 3.5);
      this.clam.life -= dt;
      if (Math.random() < dt * 2.2) {
        this.bubbles.push(this.createBubble(this.clam.x + (Math.random() - 0.5) * 20, this.clam.y - 10, true));
      }
      if (this.clam.life <= 0) {
        this.clam = null;
        this.clamSpawnTimer = 28;
      }
    } else if (this.creatures.length > 0 && !this.challengeMode) {
      this.clamSpawnTimer -= dt;
      if (this.clamSpawnTimer <= 0) {
        this.spawnPearlClam();
        this.clamSpawnTimer = 34;
      }
    }

    // エアレーション泡
    this.airStoneTimer -= dt;
    if (this.airStoneTimer <= 0) {
      this.airStoneTimer = 0.28 + Math.random() * 0.35;
      const fromLeft = Math.random() < 0.55;
      const ax = fromLeft ? this.width * 0.12 : this.width * 0.87;
      const ay = this.height - 52;
      const b = this.createBubble(ax + (Math.random() - 0.5) * 14, ay, true);
      b.r = 2 + Math.random() * 3.8;
      b.vy = 45 + Math.random() * 35;
      b.alpha = 0.26 + Math.random() * 0.32;
      this.bubbles.push(b);
      if (this.bubbles.length > 135) this.bubbles.splice(14, 1);
    }

    // マリンスノー更新
    for (const m of this.marineSnow) {
      m.x += (m.vx + Math.sin(this.elapsed * 0.7 + m.phase) * 4) * dt;
      m.y += m.vy * dt;
      if (m.y > this.height - 50) {
        m.y = 12;
        m.x = Math.random() * this.width;
      }
      if (m.x < 0) m.x = this.width;
      if (m.x > this.width) m.x = 0;
    }

    // 泡の更新
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.elapsed * 2.5 + b.wobblePhase) * b.wobbleAmp;
      if (b.y < -15) {
        if (b.transient) {
          this.bubbles.splice(i, 1);
        } else {
          b.y = this.height - 34 + Math.random() * 18;
          b.x = Math.random() * this.width;
        }
      }
    }

    // 波紋の更新
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += 155 * dt;
      rp.alpha -= 1.45 * dt;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) this.ripples.splice(i, 1);
    }

    // 4種類のエサの物理更新
    const floorY = Math.max(150, this.height - 140);
    const surfaceY = 82;
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      f.life -= dt;

      if (f.launchGravity) {
        f.vy += f.launchGravity * dt;
        if (f.vy > 10) f.launchGravity = 0;
      }

      f.vx *= Math.max(0, 1 - dt * 1.9);
      const swayAmp = f.type === 'dash' ? 14 : f.type === 'float' ? 12 : 8;
      f.x += (f.vx + Math.sin(this.elapsed * 3.4 + f.phase) * swayAmp) * dt;
      f.x = Math.max(24, Math.min(this.width - 24, f.x));
      f.y += f.vy * dt;

      if (f.type === 'float' && !f.launchGravity) {
        // 水面付近でプカプカ浮き続ける
        if (f.y < surfaceY + 18) {
          f.y = surfaceY + 18 + Math.sin(this.elapsed * 3 + f.phase) * 3;
          f.vy = 0;
        }
      } else if (f.y > floorY) {
        f.y = floorY;
        f.vy = 0;
      }

      if (f.type === 'rainbow' && Math.random() < dt * 4) {
        this.sparkles.push({
          x: f.x + (Math.random() - 0.5) * 10,
          y: f.y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 14,
          vy: -12,
          r: 2.2,
          alpha: 0.9,
          color: `hsl(${Math.floor((this.elapsed * 220 + i * 60) % 360)}, 95%, 72%)`,
        });
      }

      if (f.life <= 0) this.foods.splice(i, 1);
    }

    // キラキラ粒の更新
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const sp = this.sparkles[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.94;
      sp.vy *= 0.94;
      sp.alpha -= dt * 1.7;
      if (sp.alpha <= 0) this.sparkles.splice(i, 1);
    }

    // 名前・リアクション吹き出しの更新
    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const lb = this.floatingLabels[i];
      lb.y -= 18 * dt;
      lb.life -= dt;
      lb.alpha = Math.min(1, lb.life * 1.25);
      if (lb.life <= 0) this.floatingLabels.splice(i, 1);
    }

    // 生き物の遊泳・エサ反応・バフ更新
    const heldCreature = this.pressState ? this.pressState.creature : null;

    for (const c of this.creatures) {
      if (c.entryScale < 1) c.entryScale = Math.min(1, c.entryScale + dt * 2.4);
      if (c.happyTimer > 0) c.happyTimer = Math.max(0, c.happyTimer - dt);
      if (c.dashTimer > 0) c.dashTimer = Math.max(0, c.dashTimer - dt);
      if (c.spinTimer > 0) c.spinTimer = Math.max(0, c.spinTimer - dt);
      if (c.rainbowTimer > 0) c.rainbowTimer = Math.max(0, c.rainbowTimer - dt);
      if (c.rejectTimer > 0) c.rejectTimer = Math.max(0, c.rejectTimer - dt);
      if (c.rejectCooldown > 0) c.rejectCooldown = Math.max(0, c.rejectCooldown - dt);

      // 満腹・消化タイマーの更新
      if (c.fullTimer > 0) {
        c.fullTimer = Math.max(0, c.fullTimer - dt);
        if (c.fullTimer === 0) {
          c.fullness = 0;
          c.digestionTimer = 40;
          this.showFloatingLabel(c.x, c.y - 38, '💭 おなかすいたな〜');
        }
      } else if (c.fullness > 0) {
        c.digestionTimer -= dt;
        if (c.digestionTimer <= 0) {
          c.fullness = Math.max(0, c.fullness - 1);
          c.digestionTimer = 40;
        }
      }

      // 泳ぐ速さ・ダッシュ・ダンスに応じて体のクネクネ波位相を滑らかに進める
      const curSpeedNorm = Math.min(2.4, Math.hypot(c.vx, c.vy) / 55);
      const cycleFreq =
        4.2 +
        curSpeedNorm * 4.4 +
        (c.dashTimer > 0 ? 7.5 : 0) +
        (c.danceTimer > 0 ? 6.5 : 0);
      c.swimCycle = (c.swimCycle || 0) + dt * cycleFreq;
      if (c.danceTimer > 0) {
        c.danceTimer = Math.max(0, c.danceTimer - dt);
        c.danceNoteTimer -= dt;
        if (c.danceNoteTimer <= 0) {
          c.danceNoteTimer = 0.42 + Math.random() * 0.35;
          this.spawnMusicNote(c.x, c.y);
          if (c.danceStyle === 2 && c.y > this.height * 0.28) {
            c.vy = -(135 + Math.random() * 55);
            this.spawnBubbleBurst(c.x, c.y + 16, 4);
          }
        }
      }

      // ダッシュ中・にじいろ中・成長ランク★1以上は軌跡エフェクトを出す
      c.trailTimer -= dt;
      if (c.trailTimer <= 0) {
        if (c.dashTimer > 0) {
          c.trailTimer = 0.09;
          const b = this.createBubble(c.x - Math.sign(c.vx || 1) * 28, c.y, true);
          b.r = 2 + Math.random() * 3;
          this.bubbles.push(b);
        } else if (c.rainbowTimer > 0) {
          c.trailTimer = 0.1;
          this.sparkles.push({
            x: c.x + (Math.random() - 0.5) * 38,
            y: c.y + (Math.random() - 0.5) * 26,
            vx: (Math.random() - 0.5) * 18,
            vy: -14,
            r: 2.8,
            alpha: 0.95,
            color: `hsl(${Math.floor((this.elapsed * 260 + c.phase * 90) % 360)}, 95%, 72%)`,
          });
        } else if (getGrowthRank(c.eatCount) >= 1) {
          c.trailTimer = 0.95 + Math.random() * 0.8;
          this.sparkles.push({
            x: c.x + (Math.random() - 0.5) * 32,
            y: c.y + (Math.random() - 0.5) * 20,
            vx: 0,
            vy: -12,
            r: 2.2,
            alpha: 0.85,
            color: getGrowthRank(c.eatCount) === 3 ? '#ffd700' : '#d8f3ff',
          });
        } else {
          c.trailTimer = 0.5;
        }
      }

      if (c === heldCreature) continue;

      // エサ探索（満腹時は食べず、好きなエサだけを食べて、好みじゃないエサは「ぷいっ」と避ける）
      let targetFoodIndex = -1;
      let bestScore = Infinity;
      const isFull = c.fullTimer > 0 && !this.challengeMode;
      const isOtherDuringHighlight =
        Boolean(this.challengeHighlightId) && c.id !== this.challengeHighlightId;

      if (!isFull && !isOtherDuringHighlight) {
        for (let fi = 0; fi < this.foods.length; fi++) {
          const f = this.foods[fi];
          const fd = Math.hypot(f.x - c.x, f.y - c.y);
          const likesFood = f.type === c.favoriteFood || f.type === 'rainbow';

          if (likesFood) {
            const range = f.type === 'rainbow' ? 9999 : this.challengeMode ? 9999 : 460;
            const priorityWeight = f.type === 'rainbow' ? 0.55 : 0.85;
            if (fd < range) {
              const weighted = fd * priorityWeight;
              if (weighted < bestScore) {
                bestScore = weighted;
                targetFoodIndex = fi;
              }
            }
          } else if (
            c.rejectCooldown <= 0 &&
            (!f.rejectedBy || !f.rejectedBy.has(c.id))
          ) {
            // 好みじゃないエサ：第3問のターゲット魚は少し遠くても近づいてクンクン確認してから「ぷいっ！」する
            const isHighlightedTarget = Boolean(this.challengeHighlightId) && c.id === this.challengeHighlightId;
            if (fd < 165) {
              if (!f.rejectedBy) f.rejectedBy = new Set();
              f.rejectedBy.add(c.id);
              c.rejectTimer = 0.72;
              c.rejectCooldown = 1.6;
              const awayDir = c.x >= f.x ? 1 : -1;
              c.vx = awayDir * Math.max(70, c.profile.speed * 1.25);
              c.vy = -24;
              this.showFloatingLabel(c.x, c.y - 38, 'ぷいっ！ ちがうよ〜');
              if (this.callbacks.onCreatureReject) {
                this.callbacks.onCreatureReject({
                  id: c.id,
                  foodType: f.type,
                  favoriteFood: c.favoriteFood,
                });
              }
            } else if (isHighlightedTarget && targetFoodIndex === -1) {
              // ターゲット魚が遠い場合はエサの近くまで泳ぎ寄って確かめる
              c.targetX = f.x;
              c.targetY = f.y;
              c.retargetTimer = 1.2;
            }
          }
        }
      }

      let destX = c.targetX;
      let destY = c.targetY;
      let speedMult = 1.0;
      if (c.dashTimer > 0) speedMult = 2.45;
      else if (c.rainbowTimer > 0) speedMult = 1.45;

      let desiredSpeed = c.profile.speed * speedMult;

      if (targetFoodIndex >= 0) {
        const food = this.foods[targetFoodIndex];
        const actualDist = Math.hypot(food.x - c.x, food.y - c.y);
        destX = food.x;
        destY = food.y;

        const chaseBoost = food.type === 'rainbow' ? 2.4 : food.type === 'dash' ? 2.2 : 1.85;
        desiredSpeed = Math.max(desiredSpeed, c.profile.speed * chaseBoost);

        const eatRadius = c.rainbowTimer > 0 ? 48 : 36;
        if (actualDist < eatRadius) {
          this.foods.splice(targetFoodIndex, 1);
          this.handleCreatureAteFood(c, food);
        }
      } else {
        c.retargetTimer -= dt;
        const dist = Math.hypot(destX - c.x, destY - c.y);
        if (dist < 44 || c.retargetTimer <= 0) {
          c.targetX = this.pickTargetX();
          c.targetY = this.pickTargetY(c.profile);
          c.retargetTimer = c.dashTimer > 0 ? 1.1 : 3 + Math.random() * 4.5;
          destX = c.targetX;
          destY = c.targetY;
        }
      }

      const dx = destX - c.x;
      const dy = destY - c.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 1) {
        const desiredVx = (dx / dist) * desiredSpeed;
        const desiredVy = (dy / dist) * desiredSpeed * (targetFoodIndex >= 0 ? 0.98 : 0.58);
        const steer = Math.min(1, dt * (targetFoodIndex >= 0 ? 3.8 : c.dashTimer > 0 ? 3.2 : 1.55));
        c.vx += (desiredVx - c.vx) * steer;
        c.vy += (desiredVy - c.vy) * steer;
      }

      if (c.danceTimer > 0) {
        c.vy += 260 * dt;
        if (c.y > this.height * 0.68 && c.vy > 0) {
          c.vy = -(120 + Math.random() * 65);
          this.spawnBubbleBurst(c.x, c.y + 12, 4);
        }
        if (c.y < 52 && c.vy < 0) {
          c.vy = Math.abs(c.vy) * 0.45;
          this.ripples.push({ x: c.x, y: 54, r: 8, maxR: 58, alpha: 0.78, lineWidth: 3 });
          this.spawnBubbleBurst(c.x, 56, 7);
        }
      }

      const bobVy = Math.cos(this.elapsed * c.profile.wobbleFreq + c.phase) * c.profile.wobbleAmp;
      c.x += c.vx * dt;
      c.y += (c.vy + bobVy) * dt;

      const padX = Math.min(68, this.width * 0.1);
      const minY = 66;
      const maxY = Math.max(140, this.height - 135);

      if (c.x < padX) {
        c.x = padX;
        c.vx = Math.abs(c.vx);
        c.targetX = this.pickTargetX();
      } else if (c.x > this.width - padX) {
        c.x = this.width - padX;
        c.vx = -Math.abs(c.vx);
        c.targetX = this.pickTargetX();
      }

      if (c.y < minY) {
        c.y = minY;
        c.vy = Math.abs(c.vy) * 0.6;
      } else if (c.y > maxY) {
        c.y = maxY;
        c.vy = -Math.abs(c.vy) * 0.6;
      }

      if (Math.abs(c.vx) > 6) {
        const targetFlip = c.vx >= 0 ? 1 : -1;
        c.flipScale += (targetFlip - c.flipScale) * Math.min(1, dt * 8);
      }
    }
  }

  render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isNight = this.timeOfDay === 'night';

    if (this.bgImage || this.prevBgImage) {
      this.drawPhotoBackground(ctx, w, h, isNight);
    } else {
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      if (isNight) {
        bgGrad.addColorStop(0, '#0c355e');
        bgGrad.addColorStop(0.5, '#072242');
        bgGrad.addColorStop(1, '#031124');
      } else {
        bgGrad.addColorStop(0, '#44cff0');
        bgGrad.addColorStop(0.2, '#1da4da');
        bgGrad.addColorStop(0.6, '#0c6ca5');
        bgGrad.addColorStop(1, '#042a4d');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);
    }

    this.drawSunbeams(ctx, w, h, isNight);
    this.drawMarineSnow(ctx, isNight);
    this.drawWaveRibbon(ctx, w, h);
    this.drawPearlClam(ctx);
    this.drawFoods(ctx);
    this.drawCreatures(ctx, isNight);
    this.drawLongPressRing(ctx, now);
    this.drawRipples(ctx);
    this.drawSparkles(ctx);
    this.drawMusicNotes(ctx);
    this.drawBubbles(ctx);
    this.drawFloatingLabels(ctx);
    this.drawTankVignette(ctx, w, h, isNight);
  }

  drawWaveRibbon(ctx, w, h) {
    if (!this.waveEvent) return;
    const p = this.waveEvent.progress;
    const waveX = -110 + p * (w + 240);
    const fade = Math.sin(Math.min(1, p) * Math.PI);
    if (fade <= 0.01) return;

    ctx.save();
    for (let layer = 0; layer < 2; layer++) {
      const offsetX = layer === 0 ? 0 : -46;
      const bandW = layer === 0 ? 110 : 75;
      const alpha = (layer === 0 ? 0.34 : 0.2) * fade;

      const grad = ctx.createLinearGradient(waveX + offsetX - bandW, 0, waveX + offsetX + bandW * 0.5, 0);
      grad.addColorStop(0, 'rgba(180, 245, 255, 0)');
      grad.addColorStop(0.55, `rgba(185, 246, 255, ${alpha})`);
      grad.addColorStop(0.85, `rgba(255, 255, 255, ${alpha * 1.35})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(waveX + offsetX - bandW, 0);
      for (let y = 0; y <= h + 30; y += 30) {
        const curve = Math.sin(y * 0.018 - this.elapsed * 9 + layer * 1.4) * 26;
        ctx.lineTo(waveX + offsetX + bandW * 0.45 + curve, y);
      }
      ctx.lineTo(waveX + offsetX - bandW, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawMusicNotes(ctx) {
    if (this.musicNotes.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const mn of this.musicNotes) {
      ctx.globalAlpha = Math.max(0, mn.alpha);
      ctx.font = `900 ${Math.round(mn.size)}px "Hiragino Maru Gothic ProN", sans-serif`;
      ctx.fillStyle = mn.color;
      ctx.shadowColor = 'rgba(4, 28, 52, 0.45)';
      ctx.shadowBlur = 6;
      ctx.fillText(mn.symbol, mn.x, mn.y);
    }
    ctx.restore();
  }

  drawSingleBgCover(ctx, img, w, h, alpha) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;

    const baseScale = Math.max(w / iw, h / ih) * 1.03;
    const dw = iw * baseScale;
    const dh = ih * baseScale;

    const driftX = Math.sin(this.elapsed * 0.22) * 5;
    const driftY = Math.cos(this.elapsed * 0.18) * 3;
    const dx = (w - dw) * 0.5 + driftX;
    const dy = (h - dh) * 0.52 + driftY;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  drawPhotoBackground(ctx, w, h, isNight) {
    if (this.prevBgImage && this.bgFadeProgress < 1) {
      this.drawSingleBgCover(ctx, this.prevBgImage, w, h, 1);
      if (this.bgImage) {
        this.drawSingleBgCover(ctx, this.bgImage, w, h, this.bgFadeProgress);
      }
    } else if (this.bgImage) {
      this.drawSingleBgCover(ctx, this.bgImage, w, h, 1);
    }

    const tint = ctx.createLinearGradient(0, 0, 0, h);
    if (isNight) {
      tint.addColorStop(0, 'rgba(5, 22, 48, 0.16)');
      tint.addColorStop(0.55, 'rgba(4, 18, 42, 0.12)');
      tint.addColorStop(1, 'rgba(2, 10, 26, 0.24)');
    } else {
      tint.addColorStop(0, 'rgba(6, 56, 94, 0.12)');
      tint.addColorStop(0.5, 'rgba(6, 62, 104, 0.06)');
      tint.addColorStop(1, 'rgba(3, 30, 56, 0.16)');
    }
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, w, h);
  }

  drawSunbeams(ctx, w, h, isNight) {
    ctx.save();
    for (const beam of this.sunbeams) {
      const sway = Math.sin(this.elapsed * 0.55 + beam.phase) * 26;
      const topX = beam.xRatio * w + sway;
      const beamH = h * 0.85;
      const spread = beamH * Math.tan(beam.angle);
      const pulse = 0.85 + 0.15 * Math.sin(this.elapsed * 1.1 + beam.phase);

      const grad = ctx.createLinearGradient(topX, 0, topX + spread * 0.45, beamH);
      if (isNight) {
        grad.addColorStop(0, `rgba(170, 218, 255, ${beam.alpha * 0.85 * pulse})`);
        grad.addColorStop(0.45, `rgba(110, 185, 255, ${beam.alpha * 0.35 * pulse})`);
        grad.addColorStop(1, 'rgba(90, 160, 255, 0)');
      } else {
        grad.addColorStop(0, `rgba(235, 252, 255, ${beam.alpha * pulse})`);
        grad.addColorStop(0.45, `rgba(148, 232, 255, ${beam.alpha * 0.42 * pulse})`);
        grad.addColorStop(1, 'rgba(148, 232, 255, 0)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(topX - beam.width * 0.35, 0);
      ctx.lineTo(topX + beam.width * 0.35, 0);
      ctx.lineTo(topX + beam.width * 0.95 + spread, beamH);
      ctx.lineTo(topX - beam.width * 0.42 + spread * 0.58, beamH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawMarineSnow(ctx, isNight) {
    ctx.save();
    for (const m of this.marineSnow) {
      const shimmer = 0.55 + 0.45 * Math.sin(this.elapsed * (isNight ? 2.8 : 2.0) + m.phase);
      if (isNight) {
        ctx.fillStyle = `rgba(140, 240, 255, ${Math.min(0.85, m.alpha * 1.75 * shimmer)})`;
        ctx.shadowColor = 'rgba(100, 230, 255, 0.75)';
        ctx.shadowBlur = 7;
      } else {
        ctx.fillStyle = `rgba(220, 248, 255, ${m.alpha * shimmer})`;
      }
      ctx.beginPath();
      ctx.arc(m.x, m.y, isNight ? m.r * 1.15 : m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 海底に現れる「きらきら貝がら（真珠）」を描画
   */
  drawPearlClam(ctx) {
    if (!this.clam) return;
    const { x, y, scale, phase } = this.clam;
    const pulse = 1 + Math.sin(this.elapsed * 4 + phase) * 0.06;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale * pulse, scale * pulse);

    // やわらかな光のオーラ
    const glow = ctx.createRadialGradient(0, -4, 4, 0, -4, 42);
    glow.addColorStop(0, 'rgba(255, 245, 190, 0.72)');
    glow.addColorStop(0.55, 'rgba(255, 190, 230, 0.28)');
    glow.addColorStop(1, 'rgba(255, 220, 240, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -4, 42, 0, Math.PI * 2);
    ctx.fill();

    // 下側の貝殻
    ctx.fillStyle = '#f48fb1';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 6, 22, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 輝く真珠
    const pearlGrad = ctx.createRadialGradient(-3, -4, 1, 0, -1, 10);
    pearlGrad.addColorStop(0, '#ffffff');
    pearlGrad.addColorStop(0.6, '#fff8e1');
    pearlGrad.addColorStop(1, '#f8bbd0');
    ctx.fillStyle = pearlGrad;
    ctx.beginPath();
    ctx.arc(0, -1, 9, 0, Math.PI * 2);
    ctx.fill();

    // 上側の貝殻（少し開いて真珠がのぞく）
    ctx.fillStyle = '#f06292';
    ctx.beginPath();
    ctx.moveTo(-21, 3);
    ctx.quadraticCurveTo(0, -24, 21, 3);
    ctx.quadraticCurveTo(0, -8, -21, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawFoods(ctx) {
    if (this.foods.length === 0) return;
    ctx.save();
    for (const f of this.foods) {
      if (f.type === 'dash') {
        // 赤いエビ風ダッシュエサ
        ctx.fillStyle = '#ff5a5f';
        ctx.shadowColor = 'rgba(255, 90, 95, 0.75)';
        ctx.shadowBlur = 9;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y, f.r * 1.25, f.r * 0.85, Math.sin(this.elapsed * 6 + f.phase) * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd6d8';
        ctx.beginPath();
        ctx.arc(f.x - f.r * 0.3, f.y - f.r * 0.2, f.r * 0.32, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.type === 'float') {
        // ピンクのふわふわ浮くエサ
        ctx.fillStyle = '#ff99cc';
        ctx.shadowColor = 'rgba(255, 165, 215, 0.8)';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (f.type === 'rainbow') {
        // 七色に輝くミラクルエサ
        const hue = (this.elapsed * 220 + f.phase * 60) % 360;
        ctx.fillStyle = `hsl(${hue}, 95%, 66%)`;
        ctx.shadowColor = `hsl(${(hue + 50) % 360}, 100%, 72%)`;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(f.x - f.r * 0.25, f.y - f.r * 0.25, f.r * 0.38, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // いつもの黄色エサ
        ctx.fillStyle = '#ffcf56';
        ctx.shadowColor = 'rgba(255, 224, 110, 0.7)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff6d6';
        ctx.beginPath();
        ctx.arc(f.x - f.r * 0.3, f.y - f.r * 0.3, f.r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * 成長ランク2（銀）・3（金）の王冠を生き物の頭上に描画する
   */
  drawCrown(ctx, drawH, rank) {
    const crownY = -drawH * 0.5 - 6;
    const isGold = rank >= 3;
    ctx.save();
    ctx.translate(0, crownY);
    ctx.fillStyle = isGold ? '#ffd54f' : '#e2ecf5';
    ctx.strokeStyle = isGold ? '#b26a00' : '#587187';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(-12, 6);
    ctx.lineTo(-14, -7);
    ctx.lineTo(-5, 0);
    ctx.lineTo(0, -10);
    ctx.lineTo(5, 0);
    ctx.lineTo(14, -7);
    ctx.lineTo(12, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 宝石ドット
    ctx.fillStyle = isGold ? '#ff5252' : '#40c4ff';
    ctx.beginPath();
    ctx.arc(0, 1.5, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 描いた生き物を14分割の進行波スライスで描画し、頭は安定させながら体としっぽをクネクネしならせて泳がせる
   */
  drawUndulatingBody(ctx, c, drawW, drawH, speedNorm) {
    const slices = 14;
    const srcW = c.image.naturalWidth || c.imgWidth;
    const srcH = c.image.naturalHeight || c.imgHeight;
    if (!srcW || !srcH) return;

    const srcSliceW = srcW / slices;
    const dstSliceW = drawW / slices;
    const isLeftFacing = c.facing === 'left';

    // 速度・ダッシュ・ダンスに応じたしなり振幅
    const ampRatio =
      c.danceTimer > 0
        ? 0.145
        : c.dashTimer > 0
          ? 0.125
          : 0.068 + Math.min(0.045, speedNorm * 0.025);
    const maxAmp = drawH * ampRatio;
    const cycle = c.swimCycle || 0;

    for (let i = 0; i < slices; i++) {
      const u = (i + 0.5) / slices;
      // 頭側 (0) は落ち着かせ、胴体からしっぽ側 (1) に向かってしなりを大きくする
      const tailDist = isLeftFacing ? u : 1 - u;
      const envelope = Math.pow(tailDist, 1.48);
      const wave = Math.sin(cycle - tailDist * 3.8);
      const offsetY = wave * maxAmp * envelope;
      const breathH = drawH * (1 + Math.cos(cycle - tailDist * 3.8) * 0.028 * envelope);

      const sx = i * srcSliceW;
      const dx = -drawW / 2 + i * dstSliceW;
      const dy = -breathH / 2 + offsetY;

      // 0.8px の極小オーバーラップで Retina 端末の継ぎ目（1px隙間）を完全に防止
      ctx.drawImage(
        c.image,
        sx,
        0,
        srcSliceW,
        srcH,
        dx,
        dy,
        dstSliceW + 0.85,
        breathH
      );
    }
  }

  drawCreatures(ctx, isNight) {
    const baseSize = this.getBaseCreatureSize();

    for (const c of this.creatures) {
      const maxDim = Math.max(c.imgWidth, c.imgHeight) || 1;
      const happyPop = c.happyTimer > 0 ? 1 + Math.sin((c.happyTimer / 0.7) * Math.PI) * 0.16 : 1;
      const rainbowGrow = c.rainbowTimer > 0 ? 1.32 : 1.0;
      const drawScale = (baseSize / maxDim) * c.profile.scale * c.entryScale * happyPop * rainbowGrow;
      const drawW = c.imgWidth * drawScale;
      const drawH = c.imgHeight * drawScale;

      const facingSign = c.facing === 'left' ? -1 : 1;
      const scaleX = c.flipScale * facingSign;

      const speedNorm = Math.min(2.2, Math.hypot(c.vx, c.vy) / 55);
      const wiggleRate = c.danceTimer > 0 ? 14 : 4.2 + c.profile.wobbleFreq;
      const wiggleAmp = c.danceTimer > 0 && c.danceStyle === 1 ? 0.2 : 0.025 * speedNorm;
      const wiggle = Math.sin(this.elapsed * wiggleRate + c.phase) * wiggleAmp;
      const pitch = Math.max(-0.34, Math.min(0.34, c.vy / 210)) * (c.flipScale >= 0 ? 1 : -1);
      const spinAngle = c.spinTimer > 0 ? (1 - c.spinTimer / 0.72) * Math.PI * 2 * (c.flipScale >= 0 ? 1 : -1) : 0;
      const danceSpin =
        c.danceTimer > 0 && c.danceStyle === 0
          ? Math.sin(c.danceTimer * 4.2) * Math.PI * 2
          : 0;
      const danceStretch =
        c.danceTimer > 0 ? 1 + Math.sin(this.elapsed * 16 + c.phase) * 0.09 : 1;
      const rejectShake =
        c.rejectTimer > 0 ? Math.sin(c.rejectTimer * 28) * 0.24 : 0;

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(pitch + wiggle + spinAngle + danceSpin + rejectShake);

      // チャレンジの対象魚ハイライトリング（「このこ！」）
      if (this.challengeHighlightId && this.challengeHighlightId === c.id) {
        const ringR = Math.max(drawW, drawH) * 0.58 + Math.sin(this.elapsed * 6) * 4;
        ctx.save();
        ctx.rotate(-(pitch + wiggle + spinAngle + danceSpin + rejectShake));
        ctx.strokeStyle = '#ffe082';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 13px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(19, 60, 85, 0.85)';
        ctx.beginPath();
        ctx.roundRect(-36, -ringR - 24, 72, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#ffe082';
        ctx.fillText('❓ このこ！', 0, -ringR - 13);
        ctx.restore();
      }

      // 軽量で美しい水中オーラ・影（14スライス描画の高速化＆継ぎ目影防止）
      const auraR = Math.max(drawW, drawH) * 0.62;
      if (c.rainbowTimer > 0) {
        const hue = (this.elapsed * 260 + c.phase * 80) % 360;
        const g = ctx.createRadialGradient(0, 0, auraR * 0.15, 0, 0, auraR);
        g.addColorStop(0, `hsla(${hue}, 100%, 72%, 0.45)`);
        g.addColorStop(1, `hsla(${hue}, 100%, 72%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.danceTimer > 0 || c.dashTimer > 0 || isNight) {
        const col =
          c.dashTimer > 0
            ? 'rgba(255, 115, 95, 0.34)'
            : c.danceTimer > 0
              ? 'rgba(155, 246, 255, 0.34)'
              : 'rgba(130, 225, 255, 0.22)';
        const g = ctx.createRadialGradient(0, 0, auraR * 0.12, 0, 0, auraR);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(130, 225, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 昼モード：水中の柔らかな落ち影
        ctx.fillStyle = 'rgba(3, 28, 54, 0.16)';
        ctx.beginPath();
        ctx.ellipse(0, drawH * 0.36, drawW * 0.38, drawH * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.scale(scaleX * danceStretch, 2 - danceStretch);
      this.drawUndulatingBody(ctx, c, drawW, drawH, speedNorm);
      ctx.restore();

      const rank = getGrowthRank(c.eatCount);
      if (rank >= 2) {
        ctx.shadowBlur = 4;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
        this.drawCrown(ctx, drawH, rank);
      }

      // 満腹（おなかいっぱい♪）のときは頭上にやわらかな満腹マークを表示
      if (c.fullTimer > 0 && !this.challengeMode) {
        ctx.save();
        ctx.rotate(-(pitch + wiggle + spinAngle + danceSpin + rejectShake));
        const badgeY = -drawH * 0.5 - (rank >= 2 ? 24 : 10) + Math.sin(this.elapsed * 2.5 + c.phase) * 2.5;
        ctx.font = '800 11px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255, 250, 220, 0.9)';
        ctx.beginPath();
        ctx.roundRect(-30, badgeY - 10, 60, 19, 10);
        ctx.fill();
        ctx.fillStyle = '#133c55';
        ctx.fillText('まんぷく♪', 0, badgeY);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  drawLongPressRing(ctx, now) {
    if (!this.pressState || this.pressState.triggeredLongPress) return;
    const elapsed = now - this.pressState.startTime;
    if (elapsed < 100) return;

    const progress = Math.min(1, (elapsed - 100) / (LONG_PRESS_MS - 100));
    const c = this.pressState.creature;
    const r = 46;

    ctx.save();
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  drawRipples(ctx) {
    if (this.ripples.length === 0) return;
    ctx.save();
    for (const rp of this.ripples) {
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.55, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.max(0, rp.alpha)})`;
      ctx.lineWidth = rp.lineWidth;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSparkles(ctx) {
    if (this.sparkles.length === 0) return;
    ctx.save();
    for (const sp of this.sparkles) {
      ctx.globalAlpha = Math.max(0, sp.alpha);
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawBubbles(ctx) {
    ctx.save();
    for (const b of this.bubbles) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(215, 246, 255, ${b.alpha * 0.38})`;
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = `rgba(255, 255, 255, ${b.alpha})`;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(0.7, b.r * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, b.alpha + 0.32)})`;
      ctx.fill();
    }
    ctx.restore();
  }

  drawFloatingLabels(ctx) {
    if (this.floatingLabels.length === 0) return;
    ctx.save();
    ctx.font = '800 15px "Hiragino Maru Gothic ProN", "Yu Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const lb of this.floatingLabels) {
      ctx.globalAlpha = Math.max(0, Math.min(1, lb.alpha));
      const padX = 12;
      const tw = ctx.measureText(lb.text).width;
      const bw = tw + padX * 2;
      const bh = 28;
      const bx = lb.x - bw / 2;
      const by = lb.y - bh / 2;

      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, bw, bh, 14);
      } else {
        ctx.rect(bx, by, bw, bh);
      }
      ctx.fill();

      ctx.fillStyle = '#133c55';
      ctx.fillText(lb.text, lb.x, lb.y + 1);
    }
    ctx.restore();
  }

  drawTankVignette(ctx, w, h, isNight) {
    ctx.save();
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.42,
      Math.min(w, h) * 0.36,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.78
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, isNight ? 'rgba(1, 10, 24, 0.44)' : 'rgba(2, 20, 40, 0.26)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
