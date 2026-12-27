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

    // リアル水槽の環境要素
    this.marineSnow = [];
    this.kelps = [];
    this.rocks = [];
    this.corals = [];
    this.pebbles = [];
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

    // 1. 水面の光のカーテン（ゴッドレイ）
    this.sunbeams = [
      { xRatio: 0.14, width: 100, angle: 0.2, phase: 0.1, alpha: 0.13 },
      { xRatio: 0.34, width: 145, angle: 0.16, phase: 1.4, alpha: 0.16 },
      { xRatio: 0.58, width: 130, angle: 0.18, phase: 2.8, alpha: 0.12 },
      { xRatio: 0.82, width: 110, angle: 0.22, phase: 4.1, alpha: 0.14 },
    ];

    // 2. 水中の浮遊微小粒子（マリンスノー）
    const snowCount = Math.min(48, Math.max(24, Math.floor((w * h) / 14000)));
    this.marineSnow = [];
    for (let i = 0; i < snowCount; i++) {
      this.marineSnow.push({
        x: Math.random() * w,
        y: Math.random() * (h - 70),
        r: 0.8 + Math.random() * 1.9,
        vx: (Math.random() - 0.5) * 6,
        vy: 2 + Math.random() * 6,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.32,
      });
    }

    // 3. 岩のクラスター（左右に奥行きを持たせて配置）
    this.rocks = [
      { x: w * 0.1, y: h - 38, rx: Math.max(44, w * 0.11), ry: 30, tone: 0 },
      { x: w * 0.21, y: h - 30, rx: Math.max(30, w * 0.075), ry: 22, tone: 1 },
      { x: w * 0.86, y: h - 42, rx: Math.max(50, w * 0.12), ry: 34, tone: 0 },
      { x: w * 0.75, y: h - 30, rx: Math.max(28, w * 0.07), ry: 20, tone: 1 },
    ];

    // 4. 枝サンゴ（岩の周辺に自然配置）
    this.corals = [
      { x: w * 0.13, y: h - 54, scale: 0.9, hue: 352, phase: 0.4, branches: 5 },
      { x: w * 0.83, y: h - 60, scale: 1.05, hue: 18, phase: 1.8, branches: 6 },
      { x: w * 0.77, y: h - 44, scale: 0.7, hue: 285, phase: 3.1, branches: 4 },
    ];

    // 5. しなやかに波打つリアルな水草（テープ状の葉＋葉脈）
    this.kelps = [];
    const clusters = [0.07, 0.17, 0.28, 0.68, 0.8, 0.93];
    for (const cx of clusters) {
      const blades = 2 + Math.floor(Math.random() * 2);
      for (let b = 0; b < blades; b++) {
        this.kelps.push({
          x: cx * w + (b - 1) * 14 + (Math.random() - 0.5) * 8,
          height: 70 + Math.random() * Math.min(125, h * 0.22),
          width: 7 + Math.random() * 7,
          phase: Math.random() * Math.PI * 2,
          speed: 1.0 + Math.random() * 0.65,
          hue: 145 + Math.random() * 25,
          lightness: 24 + Math.random() * 14,
          segments: 7,
        });
      }
    }

    // 6. 砂地の小石
    const pebbleCount = Math.max(16, Math.floor(w / 42));
    this.pebbles = [];
    for (let i = 0; i < pebbleCount; i++) {
      this.pebbles.push({
        x: Math.random() * w,
        yOffset: 6 + Math.random() * 34,
        rx: 3 + Math.random() * 8,
        ry: 1.8 + Math.random() * 4,
        shade: 0.78 + Math.random() * 0.3,
      });
    }

    // 7. 環境の泡
    if (this.bubbles.length === 0) {
      for (let i = 0; i < 16; i++) {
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

    // 1. 奥行きのあるリアルな深海グラデーション
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#44cff0');
    bgGrad.addColorStop(0.18, '#1da4da');
    bgGrad.addColorStop(0.54, '#0c6ca5');
    bgGrad.addColorStop(0.84, '#064170');
    bgGrad.addColorStop(1, '#042a4d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. 遠景の岩礁シルエット（水中遠近感）
    this.drawFarReef(ctx, w, h);

    // 3. 光のカーテン（ゴッドレイ）
    this.drawSunbeams(ctx, w, h);

    // 4. 水面のゆらめき
    this.drawWaterSurface(ctx, w);

    // 5. マリンスノー（水中浮遊粒子）
    this.drawMarineSnow(ctx);

    // 6. 中景のサンゴと揺れる水草（奥側）
    this.drawCorals(ctx);
    this.drawKelps(ctx, h);

    // 7. 砂地＋光の網目コースティクス＋岩
    this.drawSeabed(ctx, w, h);
    this.drawRocks(ctx);

    // 8. エサ
    this.drawFoods(ctx);

    // 9. 泳ぐ生き物たち
    this.drawCreatures(ctx);

    // 10. 長押しリング・波紋・キラキラ・泡・名前吹き出し
    this.drawLongPressRing(ctx, now);
    this.drawRipples(ctx);
    this.drawSparkles(ctx);
    this.drawBubbles(ctx);
    this.drawFloatingLabels(ctx);

    // 11. 水槽ガラスのうっすらビネット
    this.drawTankVignette(ctx, w, h);
  }

  drawFarReef(ctx, w, h) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h - 130);
    ctx.quadraticCurveTo(w * 0.18, h - 185, w * 0.36, h - 115);
    ctx.quadraticCurveTo(w * 0.56, h - 75, w * 0.74, h - 140);
    ctx.quadraticCurveTo(w * 0.9, h - 190, w, h - 125);
    ctx.lineTo(w, h);
    ctx.closePath();

    const farGrad = ctx.createLinearGradient(0, h - 190, 0, h);
    farGrad.addColorStop(0, 'rgba(6, 56, 98, 0.34)');
    farGrad.addColorStop(1, 'rgba(3, 32, 62, 0.62)');
    ctx.fillStyle = farGrad;
    ctx.fill();
    ctx.restore();
  }

  drawSunbeams(ctx, w, h) {
    ctx.save();
    for (const beam of this.sunbeams) {
      const sway = Math.sin(this.elapsed * 0.55 + beam.phase) * 26;
      const topX = beam.xRatio * w + sway;
      const beamH = h * 0.85;
      const spread = beamH * Math.tan(beam.angle);
      const pulse = 0.85 + 0.15 * Math.sin(this.elapsed * 1.1 + beam.phase);

      const grad = ctx.createLinearGradient(topX, 0, topX + spread * 0.45, beamH);
      grad.addColorStop(0, `rgba(235, 252, 255, ${beam.alpha * pulse})`);
      grad.addColorStop(0.45, `rgba(148, 232, 255, ${beam.alpha * 0.42 * pulse})`);
      grad.addColorStop(1, 'rgba(148, 232, 255, 0)');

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

  drawWaterSurface(ctx, w) {
    ctx.save();
    for (let layer = 0; layer < 2; layer++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const baseDepth = layer === 0 ? 18 : 11;
      const freq = layer === 0 ? 0.016 : 0.026;
      const spd = layer === 0 ? 1.6 : -2.1;
      for (let x = 0; x <= w + 24; x += 24) {
        const y = baseDepth + Math.sin(x * freq + this.elapsed * spd) * 4.5 + Math.cos(x * 0.008 - this.elapsed) * 2;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.fillStyle = layer === 0 ? 'rgba(205, 248, 255, 0.16)' : 'rgba(255, 255, 255, 0.24)';
      ctx.fill();
    }
    ctx.restore();
  }

  drawMarineSnow(ctx) {
    ctx.save();
    for (const m of this.marineSnow) {
      const shimmer = 0.65 + 0.35 * Math.sin(this.elapsed * 2 + m.phase);
      ctx.fillStyle = `rgba(220, 248, 255, ${m.alpha * shimmer})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCorals(ctx) {
    ctx.save();
    for (const c of this.corals) {
      const sway = Math.sin(this.elapsed * 0.8 + c.phase) * 3;
      ctx.strokeStyle = `hsla(${c.hue}, 64%, 56%, 0.78)`;
      ctx.lineCap = 'round';

      for (let i = 0; i < c.branches; i++) {
        const ratio = c.branches > 1 ? i / (c.branches - 1) - 0.5 : 0;
        const angle = -Math.PI / 2 + ratio * 1.15;
        const len = (36 + (i % 2) * 14) * c.scale;
        const mx = c.x + Math.cos(angle) * len * 0.55 + sway * 0.4;
        const my = c.y + Math.sin(angle) * len * 0.55;
        const ex = c.x + Math.cos(angle) * len + sway;
        const ey = c.y + Math.sin(angle) * len;

        ctx.lineWidth = 6 * c.scale;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        // 小枝
        const subAngle = angle + (i % 2 === 0 ? 0.42 : -0.42);
        const subLen = len * 0.42;
        ctx.lineWidth = 3.8 * c.scale;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(subAngle) * subLen + sway * 0.6, my + Math.sin(subAngle) * subLen);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawKelps(ctx, h) {
    const baseY = h - 32;
    ctx.save();
    for (const k of this.kelps) {
      const segs = k.segments;
      const ptsLeft = [];
      const ptsRight = [];

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const wave = Math.sin(this.elapsed * k.speed + k.phase - t * 2.6) * (16 * t * t);
        const cx = k.x + wave;
        const cy = baseY - k.height * t;
        const halfW = k.width * (1 - t * 0.78) * (0.75 + 0.25 * Math.sin(t * Math.PI * 2));
        ptsLeft.push([cx - halfW, cy]);
        ptsRight.push([cx + halfW, cy]);
      }

      const grad = ctx.createLinearGradient(k.x, baseY, k.x, baseY - k.height);
      grad.addColorStop(0, `hsla(${k.hue}, 54%, ${k.lightness - 6}%, 0.88)`);
      grad.addColorStop(0.6, `hsla(${k.hue + 6}, 62%, ${k.lightness + 8}%, 0.8)`);
      grad.addColorStop(1, `hsla(${k.hue + 12}, 68%, ${k.lightness + 18}%, 0.7)`);

      ctx.beginPath();
      ctx.moveTo(ptsLeft[0][0], ptsLeft[0][1]);
      for (let i = 1; i <= segs; i++) ctx.lineTo(ptsLeft[i][0], ptsLeft[i][1]);
      for (let i = segs; i >= 0; i--) ctx.lineTo(ptsRight[i][0], ptsRight[i][1]);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // 葉の中央ハイライト筋
      ctx.beginPath();
      ctx.moveTo(k.x, baseY);
      for (let i = 1; i <= segs; i++) {
        const mx = (ptsLeft[i][0] + ptsRight[i][0]) / 2;
        const my = (ptsLeft[i][1] + ptsRight[i][1]) / 2;
        ctx.lineTo(mx, my);
      }
      ctx.strokeStyle = 'rgba(180, 255, 210, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSeabed(ctx, w, h) {
    const sandTop = h - 58;
    ctx.save();

    // 奥の砂丘
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, sandTop + 8);
    ctx.quadraticCurveTo(w * 0.28, sandTop - 16, w * 0.54, sandTop + 2);
    ctx.quadraticCurveTo(w * 0.8, sandTop + 18, w, sandTop - 4);
    ctx.lineTo(w, h);
    ctx.closePath();

    const sandGrad = ctx.createLinearGradient(0, sandTop - 16, 0, h);
    sandGrad.addColorStop(0, '#c9bb95');
    sandGrad.addColorStop(0.45, '#a89b79');
    sandGrad.addColorStop(1, '#6f6c5a');
    ctx.fillStyle = sandGrad;
    ctx.fill();

    // 砂地に揺れる光の網目（コースティクス反射）
    ctx.save();
    ctx.clip();
    for (let i = 0; i < 6; i++) {
      const cx = ((i + 0.5) / 6) * w + Math.sin(this.elapsed * 0.9 + i * 1.3) * 28;
      const cy = sandTop + 16 + Math.cos(this.elapsed * 1.1 + i) * 6;
      const rx = 44 + Math.sin(this.elapsed * 1.4 + i) * 14;
      const ry = 8 + Math.cos(this.elapsed + i) * 3;
      ctx.fillStyle = 'rgba(215, 250, 255, 0.14)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 砂の小石
    for (const p of this.pebbles) {
      const v = Math.round(145 * p.shade);
      ctx.fillStyle = `rgba(${v + 12}, ${v + 4}, ${v - 18}, 0.72)`;
      ctx.beginPath();
      ctx.ellipse(p.x, h - p.yOffset, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawRocks(ctx) {
    ctx.save();
    for (const r of this.rocks) {
      const grad = ctx.createRadialGradient(
        r.x - r.rx * 0.25,
        r.y - r.ry * 0.55,
        r.ry * 0.1,
        r.x,
        r.y,
        Math.max(r.rx, r.ry) * 1.15
      );
      if (r.tone === 0) {
        grad.addColorStop(0, '#5a7f96');
        grad.addColorStop(0.55, '#305068');
        grad.addColorStop(1, '#193146');
      } else {
        grad.addColorStop(0, '#6a8e9c');
        grad.addColorStop(0.55, '#3b5d70');
        grad.addColorStop(1, '#1d384c');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(r.x - r.rx, r.y + r.ry * 0.45);
      ctx.quadraticCurveTo(r.x - r.rx * 0.85, r.y - r.ry * 0.85, r.x - r.rx * 0.1, r.y - r.ry);
      ctx.quadraticCurveTo(r.x + r.rx * 0.75, r.y - r.ry * 0.9, r.x + r.rx, r.y + r.ry * 0.45);
      ctx.closePath();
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

  drawCreatures(ctx) {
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

      ctx.shadowColor = 'rgba(3, 28, 54, 0.34)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 6;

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

  drawTankVignette(ctx, w, h) {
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
    grad.addColorStop(1, 'rgba(2, 20, 40, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
