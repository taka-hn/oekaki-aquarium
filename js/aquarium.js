/**
 * 生き物ごとの泳ぎパラメータ（個性）を生成する
 */
export function createSwimProfile() {
  const depthMin = 0.14 + Math.random() * 0.18;
  const depthMax = Math.min(0.82, depthMin + 0.35 + Math.random() * 0.25);
  return {
    speed: 42 + Math.random() * 48, // px/sec
    scale: 0.85 + Math.random() * 0.38,
    wobbleAmp: 4 + Math.random() * 8,
    wobbleFreq: 1.4 + Math.random() * 1.4,
    depthMin,
    depthMax,
  };
}

/**
 * 水槽キャンバス描画・アニメーション管理クラス
 */
export class AquariumEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.creatures = [];
    this.bubbles = [];
    this.ripples = [];
    this.seaweeds = [];
    this.pebbles = [];
    this.sunbeams = [];

    this.running = false;
    this.lastTime = 0;
    this.elapsed = 0;
    this.rafId = null;

    this._handleResize = this.resize.bind(this);
    this._loop = this.loop.bind(this);
    this._handlePointerDown = this.handlePointerDown.bind(this);

    this.resize();
    this.initScenery();
    window.addEventListener('resize', this._handleResize);
    this.canvas.addEventListener('pointerdown', this._handlePointerDown);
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
    // 海藻を海底に配置
    const count = Math.max(6, Math.floor(this.width / 110));
    this.seaweeds = [];
    for (let i = 0; i < count; i++) {
      const ratio = (i + 0.3 + Math.random() * 0.4) / count;
      this.seaweeds.push({
        x: ratio * this.width,
        height: 55 + Math.random() * 80,
        width: 10 + Math.random() * 8,
        phase: Math.random() * Math.PI * 2,
        speed: 0.9 + Math.random() * 0.7,
        hue: 140 + Math.random() * 28,
      });
    }

    // 砂地の小石
    const pebbleCount = Math.max(10, Math.floor(this.width / 70));
    this.pebbles = [];
    for (let i = 0; i < pebbleCount; i++) {
      this.pebbles.push({
        x: Math.random() * this.width,
        yOffset: 8 + Math.random() * 24,
        rx: 5 + Math.random() * 10,
        ry: 3 + Math.random() * 5,
        color: i % 3 === 0 ? '#d8b482' : i % 3 === 1 ? '#c9a06b' : '#e6caa0',
      });
    }

    // 水面からの光の筋
    this.sunbeams = [
      { xRatio: 0.18, width: 110, angle: 0.18, phase: 0.2 },
      { xRatio: 0.46, width: 150, angle: 0.14, phase: 1.7 },
      { xRatio: 0.76, width: 120, angle: 0.2, phase: 3.1 },
    ];

    // 環境の泡
    if (this.bubbles.length === 0) {
      for (let i = 0; i < 18; i++) {
        this.bubbles.push(this.createBubble(Math.random() * this.width, Math.random() * this.height, false));
      }
    }
  }

  createBubble(x, y, transient = true) {
    return {
      x,
      y,
      r: transient ? 3 + Math.random() * 6 : 2 + Math.random() * 5,
      vy: 26 + Math.random() * 44,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleAmp: 0.4 + Math.random() * 0.8,
      alpha: 0.25 + Math.random() * 0.4,
      transient,
    };
  }

  spawnBubbleBurst(x, y, count = 7) {
    for (let i = 0; i < count; i++) {
      const bx = x + (Math.random() - 0.5) * 34;
      const by = y + (Math.random() - 0.5) * 20;
      this.bubbles.push(this.createBubble(bx, by, true));
    }
    // 泡が増えすぎないよう上限管理
    if (this.bubbles.length > 110) {
      this.bubbles.splice(18, this.bubbles.length - 110);
    }
  }

  /**
   * 生き物が飛び込んだときの「ザブーン！」波紋＆泡しぶき演出
   */
  spawnSplash(x, y) {
    this.ripples.push(
      { x, y, r: 12, maxR: 110, alpha: 0.9, lineWidth: 4.5 },
      { x, y, r: 4, maxR: 74, alpha: 0.75, lineWidth: 3 }
    );
    for (let i = 0; i < 24; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 48;
      const b = this.createBubble(x + Math.cos(angle) * dist, y + Math.sin(angle) * dist * 0.65, true);
      b.r = 3 + Math.random() * 8;
      b.vy = 34 + Math.random() * 68;
      this.bubbles.push(b);
    }
    if (this.bubbles.length > 120) {
      this.bubbles.splice(18, this.bubbles.length - 120);
    }
  }

  handlePointerDown(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    this.spawnBubbleBurst(x, y, 5);
  }

  /**
   * 生き物を水槽に追加する
   * @param {object} record IndexedDB の生き物レコード
   * @param {HTMLImageElement} imageElement 描画用画像
   * @param {{ animateEntry?: boolean, startX?: number, startY?: number, vx?: number, vy?: number }} [options]
   */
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
      profile,
      x: startX,
      y: startY,
      vx: initialVx,
      vy: initialVy,
      targetX: this.pickTargetX(),
      targetY: this.pickTargetY(profile),
      retargetTimer: 2 + Math.random() * 4,
      phase: Math.random() * Math.PI * 2,
      flipScale: initialDir, // 進行方向（1: 右向き移動, -1: 左向き移動）
      entryScale: animateEntry ? (hasCustomStart ? 0.82 : 0.15) : 1,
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

  clearCreatures() {
    this.creatures = [];
  }

  pickTargetX() {
    const margin = Math.min(110, this.width * 0.14);
    return margin + Math.random() * Math.max(40, this.width - margin * 2);
  }

  pickTargetY(profile) {
    const minY = Math.max(72, this.height * profile.depthMin);
    const maxY = Math.min(this.height - 100, this.height * profile.depthMax);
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

    this.update(dt);
    this.render();

    this.rafId = requestAnimationFrame(this._loop);
  }

  update(dt) {
    // 泡の更新
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.elapsed * 2.4 + b.wobblePhase) * b.wobbleAmp;
      if (b.y < -15) {
        if (b.transient) {
          this.bubbles.splice(i, 1);
        } else {
          b.y = this.height - 30 + Math.random() * 20;
          b.x = Math.random() * this.width;
        }
      }
    }

    // 着水波紋の更新
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += 160 * dt;
      rp.alpha -= 1.45 * dt;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) {
        this.ripples.splice(i, 1);
      }
    }

    // 生き物の遊泳更新
    for (const c of this.creatures) {
      // 登場アニメーションのスケール補間
      if (c.entryScale < 1) {
        c.entryScale = Math.min(1, c.entryScale + dt * 2.4);
      }

      c.retargetTimer -= dt;
      const dx = c.targetX - c.x;
      const dy = c.targetY - c.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 42 || c.retargetTimer <= 0) {
        c.targetX = this.pickTargetX();
        c.targetY = this.pickTargetY(c.profile);
        c.retargetTimer = 3 + Math.random() * 4.5;
      }

      // 目的地方向へ滑らかに操舵
      const desiredSpeed = c.profile.speed;
      if (dist > 1) {
        const desiredVx = (dx / dist) * desiredSpeed;
        const desiredVy = (dy / dist) * desiredSpeed * 0.55;
        const steer = Math.min(1, dt * 1.45);
        c.vx += (desiredVx - c.vx) * steer;
        c.vy += (desiredVy - c.vy) * steer;
      }

      // 位置更新 ＋ ゆらゆら上下動
      const bobVy = Math.cos(this.elapsed * c.profile.wobbleFreq + c.phase) * c.profile.wobbleAmp;
      c.x += c.vx * dt;
      c.y += (c.vy + bobVy) * dt;

      // 画面端でのソフトバウンス
      const padX = Math.min(70, this.width * 0.1);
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

      // 進行方向に応じた滑らかな反転補間
      if (Math.abs(c.vx) > 6) {
        const targetFlip = c.vx >= 0 ? 1 : -1;
        c.flipScale += (targetFlip - c.flipScale) * Math.min(1, dt * 7);
      }
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    // 1. 海のグラデーション背景
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#36c2ef');
    bgGrad.addColorStop(0.28, '#1692cf');
    bgGrad.addColorStop(0.75, '#0b5f96');
    bgGrad.addColorStop(1, '#063d68');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. 水面の光の筋（サンビーム）
    this.drawSunbeams(ctx, w, h);

    // 3. 水面のさざ波ハイライト
    this.drawWaterSurface(ctx, w);

    // 4. 海底の海藻（奥側）
    this.drawSeaweeds(ctx, h);

    // 5. 海底の砂地と小石
    this.drawSeabed(ctx, w, h);

    // 6. 泳ぐ生き物たち
    this.drawCreatures(ctx);

    // 7. 着水波紋リング
    this.drawRipples(ctx);

    // 8. 泡（手前）
    this.drawBubbles(ctx);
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

  drawSunbeams(ctx, w, h) {
    ctx.save();
    for (const beam of this.sunbeams) {
      const sway = Math.sin(this.elapsed * 0.6 + beam.phase) * 24;
      const topX = beam.xRatio * w + sway;
      const beamH = h * 0.78;
      const spread = beamH * Math.tan(beam.angle);

      const grad = ctx.createLinearGradient(topX, 0, topX + spread * 0.5, beamH);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
      grad.addColorStop(0.55, 'rgba(180, 240, 255, 0.06)');
      grad.addColorStop(1, 'rgba(180, 240, 255, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(topX - beam.width * 0.35, 0);
      ctx.lineTo(topX + beam.width * 0.35, 0);
      ctx.lineTo(topX + beam.width * 0.9 + spread, beamH);
      ctx.lineTo(topX - beam.width * 0.4 + spread * 0.6, beamH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawWaterSurface(ctx, w) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= w; x += 28) {
      const y = 14 + Math.sin(x * 0.02 + this.elapsed * 1.8) * 4;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();
    ctx.restore();
  }

  drawSeaweeds(ctx, h) {
    const baseY = h - 34;
    ctx.save();
    for (const sw of this.seaweeds) {
      const sway = Math.sin(this.elapsed * sw.speed + sw.phase) * 18;
      ctx.strokeStyle = `hsla(${sw.hue}, 58%, 38%, 0.75)`;
      ctx.lineWidth = sw.width;
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(sw.x, baseY);
      ctx.quadraticCurveTo(
        sw.x + sway * 0.55,
        baseY - sw.height * 0.55,
        sw.x + sway,
        baseY - sw.height
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSeabed(ctx, w, h) {
    const sandTop = h - 54;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, sandTop + 10);
    ctx.quadraticCurveTo(w * 0.25, sandTop - 12, w * 0.5, sandTop + 4);
    ctx.quadraticCurveTo(w * 0.78, sandTop + 20, w, sandTop);
    ctx.lineTo(w, h);
    ctx.closePath();

    const sandGrad = ctx.createLinearGradient(0, sandTop - 10, 0, h);
    sandGrad.addColorStop(0, '#f2d9a0');
    sandGrad.addColorStop(0.55, '#e2be7d');
    sandGrad.addColorStop(1, '#c89e5a');
    ctx.fillStyle = sandGrad;
    ctx.fill();

    // 小石
    for (const p of this.pebbles) {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, h - p.yOffset, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCreatures(ctx) {
    // 画面サイズに応じた基準表示サイズ（スマホ〜タブレットで見やすい大きさ）
    const baseSize = Math.max(96, Math.min(168, Math.min(this.width, this.height) * 0.24));

    for (const c of this.creatures) {
      const maxDim = Math.max(c.imgWidth, c.imgHeight) || 1;
      const drawScale = (baseSize / maxDim) * c.profile.scale * c.entryScale;
      const drawW = c.imgWidth * drawScale;
      const drawH = c.imgHeight * drawScale;

      // 絵の本来の向き(facing)と進行方向(flipScale)を合わせる
      const facingSign = c.facing === 'left' ? -1 : 1;
      const scaleX = c.flipScale * facingSign;

      // 体のゆらぎ（しっぽを振るような微回転＋上下の傾き）
      const speedNorm = Math.min(1.5, Math.hypot(c.vx, c.vy) / 55);
      const wiggle = Math.sin(this.elapsed * (4.2 + c.profile.wobbleFreq) + c.phase) * 0.055 * speedNorm;
      const pitch = Math.max(-0.22, Math.min(0.22, c.vy / 220)) * (c.flipScale >= 0 ? 1 : -1);

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(pitch + wiggle);
      ctx.scale(scaleX, 1);

      // ほんのり水中ドロップシャドウで視認性アップ
      ctx.shadowColor = 'rgba(4, 34, 62, 0.28)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 5;

      ctx.drawImage(c.image, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }
  }

  drawBubbles(ctx) {
    ctx.save();
    for (const b of this.bubbles) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(220, 248, 255, ${b.alpha * 0.45})`;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(255, 255, 255, ${b.alpha})`;
      ctx.stroke();

      // 泡のハイライト点
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(0.8, b.r * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, b.alpha + 0.3)})`;
      ctx.fill();
    }
    ctx.restore();
  }
}
