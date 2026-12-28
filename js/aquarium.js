const LONG_PRESS_MS = 520;
const LONG_PRESS_MOVE_LIMIT = 22;

/**
 * 生き物ごとの泳ぎパラメータ（個性）を生成する
 */
export function createSwimProfile() {
  const depthMin = 0.14 + Math.random() * 0.16;
  const depthMax = Math.min(0.8, depthMin + 0.34 + Math.random() * 0.24);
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
 * リアルな水中表現・エサやり・タップ反応・長押しメニュー対応の水槽エンジン
 */
export class AquariumEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ onFoodDrop?: () => void, onEat?: () => void, onCreatureTap?: (id: string) => void, onCreatureLongPress?: (id: string) => void }} [callbacks]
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

  /**
   * 海のテーマ（kanagawa / okinawa / australia）と時間帯（day / night）を滑らかに切り替える
   * @param {'kanagawa'|'okinawa'|'australia'} ocean
   * @param {'day'|'night'} timeOfDay
   */
  setTheme(ocean, timeOfDay) {
    const validOcean = ['kanagawa', 'okinawa', 'australia'].includes(ocean) ? ocean : 'okinawa';
    const validTime = timeOfDay === 'night' ? 'night' : 'day';
    this.ocean = validOcean;
    this.timeOfDay = validTime;

    const key = `${validOcean}-${validTime}`;
    const url = `./assets/bg/${key}.jpg`;

    const applyImage = (img) => {
      // 読み込み完了時点でも同じテーマが選択されていればクロスフェード適用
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

    // 1. 水面の光のカーテン（写真の上に重なるゆらめく光）
    this.sunbeams = [
      { xRatio: 0.16, width: 95, angle: 0.19, phase: 0.1, alpha: 0.09 },
      { xRatio: 0.42, width: 135, angle: 0.15, phase: 1.6, alpha: 0.11 },
      { xRatio: 0.74, width: 115, angle: 0.2, phase: 3.1, alpha: 0.085 },
    ];

    // 2. 水中の浮遊微小粒子（マリンスノー）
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

    // 3. 環境の泡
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
    if (this.bubbles.length > 120) {
      this.bubbles.splice(16, this.bubbles.length - 120);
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
    if (this.bubbles.length > 130) {
      this.bubbles.splice(16, this.bubbles.length - 130);
    }
  }

  spawnFood(x, y) {
    const pelletCount = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pelletCount; i++) {
      this.foods.push({
        x: x + (Math.random() - 0.5) * 26,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 14,
        vy: 18 + Math.random() * 14,
        r: 4 + Math.random() * 2.2,
        phase: Math.random() * Math.PI * 2,
        life: 14,
      });
    }
    if (this.foods.length > 24) {
      this.foods.splice(0, this.foods.length - 24);
    }
    this.ripples.push({ x, y, r: 4, maxR: 40, alpha: 0.55, lineWidth: 2 });
    this.spawnBubbleBurst(x, y, 3);
    if (this.callbacks.onFoodDrop) this.callbacks.onFoodDrop();
  }

  spawnSparkles(x, y, color = '#ffe082') {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
      const spd = 28 + Math.random() * 42;
      this.sparkles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2.5 + Math.random() * 2.5,
        alpha: 1,
        color,
      });
    }
  }

  showFloatingLabel(x, y, text) {
    this.floatingLabels.push({ x, y, text, alpha: 1, life: 2.2 });
  }

  /**
   * 座標 (x, y) にある生き物を前面優先でヒット判定する
   */
  hitTestCreature(x, y) {
    const baseSize = this.getBaseCreatureSize();
    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      const maxDim = Math.max(c.imgWidth, c.imgHeight) || 1;
      const drawScale = (baseSize / maxDim) * c.profile.scale * c.entryScale;
      const hw = Math.max(32, (c.imgWidth * drawScale) * 0.55);
      const hh = Math.max(32, (c.imgHeight * drawScale) * 0.55);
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
      // 何もない水中をタップ → エサやり！
      this.spawnFood(x, y);
    }
  }

  handlePointerMove(event) {
    if (!this.pressState || event.pointerId !== this.pressState.pointerId) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const dist = Math.hypot(x - this.pressState.startX, y - this.pressState.startY);
    if (dist > LONG_PRESS_MOVE_LIMIT) {
      this.pressState = null;
    }
  }

  handlePointerUp(event) {
    if (!this.pressState || event.pointerId !== this.pressState.pointerId) return;
    const st = this.pressState;
    this.pressState = null;

    if (!st.triggeredLongPress && st.creature) {
      // 短いタップ：生き物が喜ぶ＆なまえ吹き出し！
      const c = st.creature;
      c.happyTimer = 0.7;
      c.vx = (c.vx >= 0 ? 1 : -1) * Math.max(115, c.profile.speed * 1.9);
      c.vy = -48;
      this.spawnBubbleBurst(c.x, c.y, 9);
      this.spawnSparkles(c.x, c.y, '#bff4ff');
      if (c.name) {
        this.showFloatingLabel(c.x, c.y - 42, c.name);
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

    const swimmer = {
      id: record.id,
      name: record.name || '',
      facing: record.facing || 'right',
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
      flipScale: initialDir,
      entryScale: animateEntry ? (hasCustomStart ? 0.82 : 0.15) : 1,
      happyTimer: 0,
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
  }

  pickTargetX() {
    const margin = Math.min(110, this.width * 0.14);
    return margin + Math.random() * Math.max(40, this.width - margin * 2);
  }

  pickTargetY(profile) {
    const minY = Math.max(76, this.height * profile.depthMin);
    const maxY = Math.min(this.height - 108, this.height * profile.depthMax);
    if (maxY <= minY) return this.height * 0.45;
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

  update(dt) {
    // 背景クロスフェード補間
    if (this.bgFadeProgress < 1) {
      this.bgFadeProgress = Math.min(1, this.bgFadeProgress + dt * 1.6);
      if (this.bgFadeProgress >= 1) {
        this.prevBgImage = null;
      }
    }

    // エアレーション泡（左右の岩陰から自然に上昇）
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
      if (this.bubbles.length > 130) this.bubbles.splice(16, 1);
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
      if (rp.alpha <= 0 || rp.r >= rp.maxR) {
        this.ripples.splice(i, 1);
      }
    }

    // エサの更新
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      f.life -= dt;
      f.vx *= Math.max(0, 1 - dt * 1.8);
      f.x += (f.vx + Math.sin(this.elapsed * 3.2 + f.phase) * 8) * dt;
      f.y += f.vy * dt;
      if (f.y > this.height - 44) {
        f.y = this.height - 44;
        f.vy = 0;
      }
      if (f.life <= 0) {
        this.foods.splice(i, 1);
      }
    }

    // キラキラ粒の更新
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const sp = this.sparkles[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.94;
      sp.vy *= 0.94;
      sp.alpha -= dt * 1.8;
      if (sp.alpha <= 0) this.sparkles.splice(i, 1);
    }

    // 名前吹き出しの更新
    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const lb = this.floatingLabels[i];
      lb.y -= 18 * dt;
      lb.life -= dt;
      lb.alpha = Math.min(1, lb.life * 1.2);
      if (lb.life <= 0) this.floatingLabels.splice(i, 1);
    }

    // 生き物の遊泳更新
    const heldCreature = this.pressState ? this.pressState.creature : null;

    for (const c of this.creatures) {
      if (c.entryScale < 1) {
        c.entryScale = Math.min(1, c.entryScale + dt * 2.4);
      }
      if (c.happyTimer > 0) {
        c.happyTimer = Math.max(0, c.happyTimer - dt);
      }

      // 長押し中の生き物はその場でピタッと止まってメニュー起動を待つ
      if (c === heldCreature) {
        continue;
      }

      // 近くにエサがあれば最優先で泳ぎ寄る！
      let targetFoodIndex = -1;
      let bestFoodDist = 320;
      for (let fi = 0; fi < this.foods.length; fi++) {
        const f = this.foods[fi];
        const fd = Math.hypot(f.x - c.x, f.y - c.y);
        if (fd < bestFoodDist) {
          bestFoodDist = fd;
          targetFoodIndex = fi;
        }
      }

      let destX = c.targetX;
      let destY = c.targetY;
      let desiredSpeed = c.profile.speed;

      if (targetFoodIndex >= 0) {
        const food = this.foods[targetFoodIndex];
        destX = food.x;
        destY = food.y;
        desiredSpeed = c.profile.speed * 1.85;

        if (bestFoodDist < 34) {
          // エサをパクッと食べた！
          this.foods.splice(targetFoodIndex, 1);
          c.happyTimer = 0.55;
          this.spawnBubbleBurst(food.x, food.y, 6);
          this.spawnSparkles(food.x, food.y, '#ffe082');
          this.showFloatingLabel(c.x, c.y - 36, 'パクッ！');
          if (this.callbacks.onEat) this.callbacks.onEat();
        }
      } else {
        c.retargetTimer -= dt;
        const dist = Math.hypot(destX - c.x, destY - c.y);
        if (dist < 44 || c.retargetTimer <= 0) {
          c.targetX = this.pickTargetX();
          c.targetY = this.pickTargetY(c.profile);
          c.retargetTimer = 3 + Math.random() * 4.5;
          destX = c.targetX;
          destY = c.targetY;
        }
      }

      const dx = destX - c.x;
      const dy = destY - c.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 1) {
        const desiredVx = (dx / dist) * desiredSpeed;
        const desiredVy = (dy / dist) * desiredSpeed * (targetFoodIndex >= 0 ? 0.95 : 0.55);
        const steer = Math.min(1, dt * (targetFoodIndex >= 0 ? 3.2 : 1.5));
        c.vx += (desiredVx - c.vx) * steer;
        c.vy += (desiredVy - c.vy) * steer;
      }

      const bobVy = Math.cos(this.elapsed * c.profile.wobbleFreq + c.phase) * c.profile.wobbleAmp;
      c.x += c.vx * dt;
      c.y += (c.vy + bobVy) * dt;

      const padX = Math.min(68, this.width * 0.1);
      const minY = 66;
      const maxY = Math.max(120, this.height - 96);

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
        c.flipScale += (targetFlip - c.flipScale) * Math.min(1, dt * 7.5);
      }
    }
  }

  render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isNight = this.timeOfDay === 'night';

    // 1. リアルな水中背景写真（クロスフェード対応・読込前は海のグラデーション）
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

    // 2. ゆらめく光のカーテン（昼は太陽光、夜は月光）
    this.drawSunbeams(ctx, w, h, isNight);

    // 3. マリンスノー（夜はほんのり青白く光る夜光虫風）
    this.drawMarineSnow(ctx, isNight);

    // 4. エサ
    this.drawFoods(ctx);

    // 5. 泳ぐ生き物たち
    this.drawCreatures(ctx, isNight);

    // 6. 長押しリング・波紋・キラキラ・泡・名前吹き出し
    this.drawLongPressRing(ctx, now);
    this.drawRipples(ctx);
    this.drawSparkles(ctx);
    this.drawBubbles(ctx);
    this.drawFloatingLabels(ctx);

    // 7. 水槽ガラスのうっすらビネット
    this.drawTankVignette(ctx, w, h, isNight);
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

  /**
   * リアルな水中写真をスマホ縦・タブレット横のどちらにも美しくカバー描画し、
   * テーマ切替時のクロスフェードと水中の微細なゆらぎを加える
   */
  drawPhotoBackground(ctx, w, h, isNight) {
    if (this.prevBgImage && this.bgFadeProgress < 1) {
      this.drawSingleBgCover(ctx, this.prevBgImage, w, h, 1);
      if (this.bgImage) {
        this.drawSingleBgCover(ctx, this.bgImage, w, h, this.bgFadeProgress);
      }
    } else if (this.bgImage) {
      this.drawSingleBgCover(ctx, this.bgImage, w, h, 1);
    }

    // 絵が水中でより見やすく映えるように、時間帯に合わせた透明ベールを重ねる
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
        // 夜は夜光虫（バイオルミネッセンス）のように青白くきらめく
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

  drawFoods(ctx) {
    if (this.foods.length === 0) return;
    ctx.save();
    for (const f of this.foods) {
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
    ctx.restore();
  }

  drawCreatures(ctx, isNight) {
    const baseSize = this.getBaseCreatureSize();

    for (const c of this.creatures) {
      const maxDim = Math.max(c.imgWidth, c.imgHeight) || 1;
      const happyPop = c.happyTimer > 0 ? 1 + Math.sin((c.happyTimer / 0.7) * Math.PI) * 0.16 : 1;
      const drawScale = (baseSize / maxDim) * c.profile.scale * c.entryScale * happyPop;
      const drawW = c.imgWidth * drawScale;
      const drawH = c.imgHeight * drawScale;

      const facingSign = c.facing === 'left' ? -1 : 1;
      const scaleX = c.flipScale * facingSign;

      const speedNorm = Math.min(1.6, Math.hypot(c.vx, c.vy) / 55);
      const wiggle = Math.sin(this.elapsed * (4.4 + c.profile.wobbleFreq) + c.phase) * 0.055 * speedNorm;
      const pitch = Math.max(-0.26, Math.min(0.26, c.vy / 210)) * (c.flipScale >= 0 ? 1 : -1);

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(pitch + wiggle);
      ctx.scale(scaleX, 1);

      if (isNight) {
        // 夜の海ではほのかな蒼白い輪郭光で手書きの生き物が幻想的に浮かび上がる
        ctx.shadowColor = 'rgba(130, 225, 255, 0.42)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 0;
      } else {
        ctx.shadowColor = 'rgba(3, 28, 54, 0.34)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 6;
      }

      ctx.drawImage(c.image, -drawW / 2, -drawH / 2, drawW, drawH);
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
