/**
 * 「上にスワイプして水槽に放り込む」発射ステージ制御クラス
 */
export class LaunchStage {
  /**
   * @param {object} dom
   * @param {{ onLaunch: (payload: { creature: object, splashX: number, splashY: number, vx: number, vy: number }) => void, onCancel: () => void }} callbacks
   */
  constructor(dom, callbacks) {
    this.dom = dom;
    this.callbacks = callbacks;

    this.pending = null;
    this.previewUrl = null;
    this.dragging = false;
    this.launching = false;
    this.pointerId = null;

    this.startX = 0;
    this.startY = 0;
    this.currentDx = 0;
    this.currentDy = 0;
    this.samples = [];

    this.bindEvents();
  }

  /**
   * 発射ステージを開く
   * @param {{ blob: Blob, width: number, height: number, facing: 'right'|'left' }} creature
   */
  open(creature) {
    this.cleanupUrl();
    this.pending = creature;
    this.launching = false;
    this.dragging = false;
    this.currentDx = 0;
    this.currentDy = 0;

    this.previewUrl = URL.createObjectURL(creature.blob);
    this.dom.image.src = this.previewUrl;
    this.dom.card.classList.remove('is-dragging', 'is-springing', 'is-ready-to-launch');
    this.dom.card.style.transform = '';
    this.dom.card.style.opacity = '';
    this.dom.promptText.textContent = 'うえに シュッ！と スワイプしてね';
    this.dom.subHint.textContent = 'えを ゆびで うえへ はじくと すいそうに とびこむよ！';

    this.dom.stage.classList.remove('hidden');
  }

  close() {
    this.dom.stage.classList.add('hidden');
    this.dom.image.removeAttribute('src');
    this.dom.card.style.transform = '';
    this.dom.card.style.opacity = '';
    this.cleanupUrl();
    this.pending = null;
    this.launching = false;
    this.dragging = false;
  }

  cleanupUrl() {
    if (this.previewUrl) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
    }
  }

  onPointerDown(event) {
    if (!this.pending || this.launching) return;
    if (event.target.closest('button')) return;

    event.preventDefault();
    this.dragging = true;
    this.pointerId = event.pointerId;
    try {
      this.dom.stage.setPointerCapture(event.pointerId);
    } catch {
      // 一部モバイルブラウザでは無視
    }

    this.startX = event.clientX;
    this.startY = event.clientY;
    this.currentDx = 0;
    this.currentDy = 0;
    this.samples = [{ x: event.clientX, y: event.clientY, t: performance.now() }];

    this.dom.card.classList.remove('is-springing');
    this.dom.card.classList.add('is-dragging');
  }

  onPointerMove(event) {
    if (!this.dragging || event.pointerId !== this.pointerId) return;
    event.preventDefault();

    const now = performance.now();
    this.currentDx = event.clientX - this.startX;
    this.currentDy = event.clientY - this.startY;

    // 下方向へは少しだけしか引っ張れないように抵抗をつける（パチンコ的な手触り）
    const displayDy = this.currentDy > 0 ? this.currentDy * 0.25 : this.currentDy;
    const displayDx = this.currentDx * 0.72;
    const tilt = Math.max(-18, Math.min(18, displayDx * 0.08));
    const scale = 1 + Math.min(0.16, Math.max(0, -displayDy / 450));

    this.dom.card.style.transform = `translate3d(${displayDx}px, ${displayDy}px, 0) rotate(${tilt}deg) scale(${scale})`;

    const ready = this.currentDy < -90;
    this.dom.card.classList.toggle('is-ready-to-launch', ready);
    this.dom.promptText.textContent = ready
      ? 'そのまま はなして ジャンプ！！'
      : 'うえに シュッ！と スワイプしてね';

    this.samples.push({ x: event.clientX, y: event.clientY, t: now });
    // 直近100msのサンプルだけ残す
    while (this.samples.length > 2 && now - this.samples[0].t > 100) {
      this.samples.shift();
    }
  }

  onPointerUp(event) {
    if (!this.dragging || event.pointerId !== this.pointerId) return;
    this.dragging = false;
    this.dom.card.classList.remove('is-dragging', 'is-ready-to-launch');

    // フリック速度計算 (px/ms)
    const first = this.samples[0] || { x: this.startX, y: this.startY, t: performance.now() - 16 };
    const last = this.samples[this.samples.length - 1] || first;
    const dt = Math.max(16, last.t - first.t);
    const vx = (last.x - first.x) / dt;
    const vy = (last.y - first.y) / dt;

    const launched = this.currentDy < -85 || (this.currentDy < -35 && vy < -0.4);

    if (launched) {
      this.performLaunchAnimation(vx, vy);
    } else {
      // 勢いが足りなければぷよんっと元の待機位置に戻る
      this.dom.card.classList.add('is-springing');
      this.dom.card.style.transform = 'translate3d(0, 0, 0)';
      this.dom.promptText.textContent = 'もうすこし うえまで シュッ！としてね';
    }
  }

  performLaunchAnimation(flickVx, flickVy) {
    if (!this.pending || this.launching) return;
    this.launching = true;

    const creature = this.pending;
    const rect = this.dom.card.getBoundingClientRect();
    const startCenterX = rect.left + rect.width / 2;
    const startCenterY = rect.top + rect.height / 2;

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 飛び込む着水地点をスワイプの横方向に合わせて決定
    const splashX = Math.max(vw * 0.16, Math.min(vw * 0.84, startCenterX + flickVx * 180));
    const splashY = Math.max(100, Math.min(vh * 0.42, vh * 0.32 + Math.max(-0.9, flickVy) * 70));

    const deltaX = splashX - startCenterX;
    const deltaY = splashY - startCenterY;

    const duration = 420;
    const startTime = performance.now();
    const baseDx = this.currentDx * 0.72;
    const baseDy = this.currentDy > 0 ? this.currentDy * 0.25 : this.currentDy;

    const animate = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      // 放物線イージング（勢いよく飛び上がって着水）
      const easeOut = 1 - (1 - t) * (1 - t);
      const arcBoost = Math.sin(t * Math.PI) * -55;

      const tx = baseDx + deltaX * easeOut;
      const ty = baseDy + deltaY * easeOut + arcBoost;
      const scale = 1.08 - 0.42 * easeOut;
      const rot = Math.max(-28, Math.min(28, deltaX * 0.08 * (1 - t * 0.4)));
      const opacity = t > 0.82 ? Math.max(0, 1 - (t - 0.82) / 0.18) : 1;

      this.dom.card.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg) scale(${scale})`;
      this.dom.card.style.opacity = String(opacity);

      if (t < 1) {
        requestAnimationFrame(animate);
      } else {
        const launchVx = Math.max(-130, Math.min(130, flickVx * 140 || (Math.random() < 0.5 ? 60 : -60)));
        const launchVy = 45;
        this.close();
        this.callbacks.onLaunch({
          creature,
          splashX,
          splashY,
          vx: launchVx,
          vy: launchVy,
        });
      }
    };

    requestAnimationFrame(animate);
  }

  bindEvents() {
    this.dom.stage.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.dom.stage.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.dom.stage.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.dom.stage.addEventListener('pointercancel', (e) => this.onPointerUp(e));

    this.dom.cancelBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onCancel();
    });
  }
}
