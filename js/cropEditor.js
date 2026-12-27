import { CutoutSession, rotateCanvas90 } from './imageProcessor.js';

const HANDLE_HIT_RADIUS = 30;
const MIN_CROP_SIZE = 0.12;

/**
 * 2ステップ式の切り抜きスタジオ UI
 * Step 1: 指で四隅をドラッグして絵の範囲を囲む（机や不要な映り込みを除外）
 * Step 2: リアルタイムしきい値スライダー ＋ けしごむ／もどす指なぞり補正 ＋ むき切替
 */
export class CutoutEditor {
  constructor(dom, callbacks) {
    this.dom = dom;
    this.callbacks = callbacks; // { onComplete({ blob, width, height, facing }), onCancel(), onError(msg) }

    this.sourceCanvas = null;
    this.session = null;
    this.step = 'crop'; // 'crop' | 'refine'
    this.facing = 'right';
    this.brushMode = 'none'; // 'none' | 'erase' | 'restore'

    // 正規化クロップ矩形 (0..1)
    this.crop = { x: 0.12, y: 0.12, w: 0.76, h: 0.76 };
    this.cropLayout = { x: 0, y: 0, w: 1, h: 1 };
    this.activeDrag = null;

    // ブラシ用
    this.refineLayout = { x: 0, y: 0, w: 1, h: 1 };
    this.isDrawingBrush = false;
    this.lastBrushPt = null;

    this.bindEvents();
  }

  open(sourceCanvas) {
    this.sourceCanvas = sourceCanvas;
    this.session = null;
    this.facing = 'right';
    this.brushMode = 'none';
    this.crop = { x: 0.12, y: 0.12, w: 0.76, h: 0.76 };

    this.dom.modal.classList.remove('hidden');
    this.setStep('crop');
  }

  close() {
    this.dom.modal.classList.add('hidden');
    this.sourceCanvas = null;
    this.session = null;
    this.activeDrag = null;
    this.isDrawingBrush = false;
  }

  setStep(step) {
    this.step = step;
    const isCrop = step === 'crop';
    this.dom.stepCrop.classList.toggle('hidden', !isCrop);
    this.dom.stepRefine.classList.toggle('hidden', isCrop);

    if (isCrop) {
      this.dom.title.textContent = '① えの まわりを かこんでね';
      requestAnimationFrame(() => {
        this.renderCropCanvas();
        setTimeout(() => this.renderCropCanvas(), 60);
      });
    } else {
      this.dom.title.textContent = '② きりぬきを かくにん・ちょうせい';
      this.updateRefineControls();
      requestAnimationFrame(() => {
        this.renderRefineCanvas();
        setTimeout(() => this.renderRefineCanvas(), 60);
      });
    }
  }

  startRefineFromCrop() {
    if (!this.sourceCanvas) return;
    this.session = new CutoutSession(this.sourceCanvas, this.crop);
    this.brushMode = 'none';
    this.dom.thresholdSlider.value = String(this.session.threshold);
    this.dom.innerWhiteToggle.checked = false;
    this.setStep('refine');
  }

  updateRefineControls() {
    this.dom.facingText.textContent = this.facing === 'right' ? 'みぎむき →' : '← ひだりむき';
    this.dom.eraseToolBtn.classList.toggle('tool-active', this.brushMode === 'erase');
    this.dom.restoreToolBtn.classList.toggle('tool-active', this.brushMode === 'restore');
    this.dom.undoBrushBtn.disabled = !this.session || !this.session.canUndo;
    this.dom.brushHint.textContent =
      this.brushMode === 'erase'
        ? 'けしたい ばしょを ゆびで なぞってね'
        : this.brushMode === 'restore'
          ? 'もどしたい ばしょを ゆびで なぞってね'
          : 'スライダーで ぬきぐあいを ちょうせいできるよ';
  }

  // ===== Step 1: Crop Canvas =====

  renderCropCanvas() {
    if (!this.sourceCanvas || this.step !== 'crop') return;
    const canvas = this.dom.cropCanvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = rect.width;
    const ch = rect.height;
    ctx.clearRect(0, 0, cw, ch);

    // 画像をキャンバス内にフィットさせて描画
    const pad = 12;
    const availW = cw - pad * 2;
    const availH = ch - pad * 2;
    const imgRatio = this.sourceCanvas.width / this.sourceCanvas.height;
    let drawW = availW;
    let drawH = availW / imgRatio;
    if (drawH > availH) {
      drawH = availH;
      drawW = availH * imgRatio;
    }
    const drawX = (cw - drawW) / 2;
    const drawY = (ch - drawH) / 2;
    this.cropLayout = { x: drawX, y: drawY, w: drawW, h: drawH };

    ctx.drawImage(this.sourceCanvas, drawX, drawY, drawW, drawH);

    // クロップ枠座標
    const rx = drawX + this.crop.x * drawW;
    const ry = drawY + this.crop.y * drawH;
    const rw = this.crop.w * drawW;
    const rh = this.crop.h * drawH;

    // 枠外を半透明ダークマスク
    ctx.fillStyle = 'rgba(8, 28, 48, 0.56)';
    ctx.fillRect(drawX, drawY, drawW, ry - drawY);
    ctx.fillRect(drawX, ry + rh, drawW, drawY + drawH - (ry + rh));
    ctx.fillRect(drawX, ry, rx - drawX, rh);
    ctx.fillRect(rx + rw, ry, drawX + drawW - (rx + rw), rh);

    // クロップ枠ライン
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(rx, ry, rw, rh);

    // 三分割ガイド線（うっすら）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 3, ry);
    ctx.lineTo(rx + rw / 3, ry + rh);
    ctx.moveTo(rx + (rw * 2) / 3, ry);
    ctx.lineTo(rx + (rw * 2) / 3, ry + rh);
    ctx.moveTo(rx, ry + rh / 3);
    ctx.lineTo(rx + rw, ry + rh / 3);
    ctx.moveTo(rx, ry + (rh * 2) / 3);
    ctx.lineTo(rx + rw, ry + (rh * 2) / 3);
    ctx.stroke();

    // 四隅の大きな丸ハンドル（スマホの指でつかみやすいサイズ）
    const corners = [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ];
    for (const [hx, hy] of corners) {
      ctx.beginPath();
      ctx.arc(hx, hy, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#ff8c42';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  getCropPointerPos(event) {
    const rect = this.dom.cropCanvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  onCropPointerDown(event) {
    if (this.step !== 'crop') return;
    event.preventDefault();
    try {
      this.dom.cropCanvas.setPointerCapture(event.pointerId);
    } catch {
      // モバイル環境の一部イベントでは無視
    }

    const pt = this.getCropPointerPos(event);
    const { x: lx, y: ly, w: lw, h: lh } = this.cropLayout;
    const rx = lx + this.crop.x * lw;
    const ry = ly + this.crop.y * lh;
    const rw = this.crop.w * lw;
    const rh = this.crop.h * lh;

    const handles = [
      { id: 'tl', x: rx, y: ry },
      { id: 'tr', x: rx + rw, y: ry },
      { id: 'bl', x: rx, y: ry + rh },
      { id: 'br', x: rx + rw, y: ry + rh },
    ];

    let best = null;
    let bestDist = HANDLE_HIT_RADIUS;
    for (const h of handles) {
      const d = Math.hypot(pt.x - h.x, pt.y - h.y);
      if (d <= bestDist) {
        bestDist = d;
        best = h.id;
      }
    }

    if (best) {
      this.activeDrag = {
        mode: best,
        startPt: pt,
        startCrop: { ...this.crop },
      };
    } else if (pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh) {
      this.activeDrag = {
        mode: 'move',
        startPt: pt,
        startCrop: { ...this.crop },
      };
    }
  }

  onCropPointerMove(event) {
    if (!this.activeDrag) return;
    event.preventDefault();
    const pt = this.getCropPointerPos(event);
    const { w: lw, h: lh } = this.cropLayout;
    const dx = (pt.x - this.activeDrag.startPt.x) / lw;
    const dy = (pt.y - this.activeDrag.startPt.y) / lh;
    const sc = this.activeDrag.startCrop;
    const mode = this.activeDrag.mode;

    if (mode === 'move') {
      this.crop.x = Math.max(0, Math.min(1 - sc.w, sc.x + dx));
      this.crop.y = Math.max(0, Math.min(1 - sc.h, sc.y + dy));
    } else {
      let left = sc.x;
      let top = sc.y;
      let right = sc.x + sc.w;
      let bottom = sc.y + sc.h;

      if (mode === 'tl' || mode === 'bl') {
        left = Math.max(0, Math.min(right - MIN_CROP_SIZE, sc.x + dx));
      }
      if (mode === 'tr' || mode === 'br') {
        right = Math.min(1, Math.max(left + MIN_CROP_SIZE, sc.x + sc.w + dx));
      }
      if (mode === 'tl' || mode === 'tr') {
        top = Math.max(0, Math.min(bottom - MIN_CROP_SIZE, sc.y + dy));
      }
      if (mode === 'bl' || mode === 'br') {
        bottom = Math.min(1, Math.max(top + MIN_CROP_SIZE, sc.y + sc.h + dy));
      }

      this.crop = { x: left, y: top, w: right - left, h: bottom - top };
    }

    this.renderCropCanvas();
  }

  onCropPointerUp() {
    this.activeDrag = null;
  }

  // ===== Step 2: Refine Canvas =====

  renderRefineCanvas() {
    if (!this.session || this.step !== 'refine') return;
    const canvas = this.dom.refineCanvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = rect.width;
    const ch = rect.height;
    ctx.clearRect(0, 0, cw, ch);

    const pad = 10;
    const availW = cw - pad * 2;
    const availH = ch - pad * 2;
    const imgRatio = this.session.width / this.session.height;
    let drawW = availW;
    let drawH = availW / imgRatio;
    if (drawH > availH) {
      drawH = availH;
      drawW = availH * imgRatio;
    }
    const drawX = (cw - drawW) / 2;
    const drawY = (ch - drawH) / 2;
    this.refineLayout = { x: drawX, y: drawY, w: drawW, h: drawH };

    ctx.drawImage(this.session.resultCanvas, drawX, drawY, drawW, drawH);
  }

  canvasToSessionCoords(event) {
    const rect = this.dom.refineCanvas.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const { x: lx, y: ly, w: lw, h: lh } = this.refineLayout;
    return {
      x: ((cx - lx) / lw) * this.session.width,
      y: ((cy - ly) / lh) * this.session.height,
    };
  }

  onRefinePointerDown(event) {
    if (this.step !== 'refine' || !this.session || this.brushMode === 'none') return;
    event.preventDefault();
    try {
      this.dom.refineCanvas.setPointerCapture(event.pointerId);
    } catch {
      // モバイル環境の一部イベントでは無視
    }

    this.session.pushUndoSnapshot();
    this.isDrawingBrush = true;
    const pt = this.canvasToSessionCoords(event);
    this.lastBrushPt = pt;

    const radius = Math.max(10, Math.round(Math.max(this.session.width, this.session.height) * 0.038));
    this.session.applyBrushStroke(pt.x, pt.y, pt.x, pt.y, radius, this.brushMode);
    this.updateRefineControls();
    this.renderRefineCanvas();
  }

  onRefinePointerMove(event) {
    if (!this.isDrawingBrush || !this.session) return;
    event.preventDefault();
    const pt = this.canvasToSessionCoords(event);
    const radius = Math.max(10, Math.round(Math.max(this.session.width, this.session.height) * 0.038));
    this.session.applyBrushStroke(this.lastBrushPt.x, this.lastBrushPt.y, pt.x, pt.y, radius, this.brushMode);
    this.lastBrushPt = pt;
    this.renderRefineCanvas();
  }

  onRefinePointerUp() {
    this.isDrawingBrush = false;
    this.lastBrushPt = null;
  }

  bindEvents() {
    // Step 1 events
    this.dom.cropCanvas.addEventListener('pointerdown', (e) => this.onCropPointerDown(e));
    this.dom.cropCanvas.addEventListener('pointermove', (e) => this.onCropPointerMove(e));
    this.dom.cropCanvas.addEventListener('pointerup', () => this.onCropPointerUp());
    this.dom.cropCanvas.addEventListener('pointercancel', () => this.onCropPointerUp());

    this.dom.rotateBtn.addEventListener('click', () => {
      if (!this.sourceCanvas) return;
      this.sourceCanvas = rotateCanvas90(this.sourceCanvas);
      this.crop = { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
      this.renderCropCanvas();
    });

    this.dom.cropCancelBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onCancel();
    });

    this.dom.cropNextBtn.addEventListener('click', () => {
      this.startRefineFromCrop();
    });

    // Step 2 events
    this.dom.refineCanvas.addEventListener('pointerdown', (e) => this.onRefinePointerDown(e));
    this.dom.refineCanvas.addEventListener('pointermove', (e) => this.onRefinePointerMove(e));
    this.dom.refineCanvas.addEventListener('pointerup', () => this.onRefinePointerUp());
    this.dom.refineCanvas.addEventListener('pointercancel', () => this.onRefinePointerUp());

    this.dom.thresholdSlider.addEventListener('input', (e) => {
      if (!this.session) return;
      this.session.setThreshold(e.target.value);
      this.renderRefineCanvas();
    });

    this.dom.innerWhiteToggle.addEventListener('change', (e) => {
      if (!this.session) return;
      this.session.setRemoveInnerWhite(e.target.checked);
      this.renderRefineCanvas();
    });

    this.dom.eraseToolBtn.addEventListener('click', () => {
      this.brushMode = this.brushMode === 'erase' ? 'none' : 'erase';
      this.updateRefineControls();
    });

    this.dom.restoreToolBtn.addEventListener('click', () => {
      this.brushMode = this.brushMode === 'restore' ? 'none' : 'restore';
      this.updateRefineControls();
    });

    this.dom.undoBrushBtn.addEventListener('click', () => {
      if (!this.session) return;
      if (this.session.undo()) {
        this.updateRefineControls();
        this.renderRefineCanvas();
      }
    });

    this.dom.flipFacingBtn.addEventListener('click', () => {
      this.facing = this.facing === 'right' ? 'left' : 'right';
      this.updateRefineControls();
    });

    this.dom.backToCropBtn.addEventListener('click', () => {
      this.setStep('crop');
    });

    this.dom.confirmBtn.addEventListener('click', async () => {
      if (!this.session) return;
      try {
        const result = await this.session.exportCutout();
        const facing = this.facing;
        this.close();
        this.callbacks.onComplete({
          blob: result.blob,
          width: result.width,
          height: result.height,
          facing,
        });
      } catch (err) {
        if (err && err.message === 'NO_DRAWING_FOUND') {
          this.callbacks.onError('えが きえすぎちゃったみたい！「ぬきぐあい」を よわく してみてね。');
        } else {
          console.error(err);
          this.callbacks.onError('きりぬきの ほぞんに しっぱいしたよ。もういちど ためしてね。');
        }
      }
    });

    window.addEventListener('resize', () => {
      if (this.dom.modal.classList.contains('hidden')) return;
      if (this.step === 'crop') this.renderCropCanvas();
      else this.renderRefineCanvas();
    });
  }
}
