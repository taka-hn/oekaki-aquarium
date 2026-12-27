import { autoDetectPaperCrop, CutoutSession, rotateCanvas90 } from './imageProcessor.js';

const HANDLE_HIT_RADIUS = 30;
const MIN_CROP_SIZE = 0.12;

/**
 * 1タップ即決定できる切り抜きプレビュー ＋ 必要なときだけ開く詳細補正UI
 */
export class CutoutEditor {
  constructor(dom, callbacks) {
    this.dom = dom;
    this.callbacks = callbacks;

    this.sourceCanvas = null;
    this.session = null;
    this.view = 'preview'; // 'preview' | 'crop'
    this.tweaksOpen = false;
    this.facing = 'right';
    this.brushMode = 'none'; // 'none' | 'erase' | 'restore' | 'lasso'

    this.crop = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
    this.cropLayout = { x: 0, y: 0, w: 1, h: 1 };
    this.activeDrag = null;

    this.refineLayout = { x: 0, y: 0, w: 1, h: 1 };
    this.isDrawingBrush = false;
    this.lastBrushPt = null;
    this.lassoPoints = [];

    this.bindEvents();
  }

  /**
   * 撮影・選択した画像を即座に自動切り抜きして1タップ確認画面を開く
   * @param {HTMLCanvasElement} sourceCanvas
   */
  open(sourceCanvas) {
    this.sourceCanvas = sourceCanvas;
    this.facing = 'right';
    this.brushMode = 'none';
    this.tweaksOpen = false;
    this.lassoPoints = [];

    // 1. 机などを自動除外した紙エリアを自動検出
    this.crop = autoDetectPaperCrop(sourceCanvas);

    // 2. 一発自動切り抜きを実行
    this.session = new CutoutSession(sourceCanvas, this.crop);

    // UI初期化
    this.dom.thresholdSlider.value = String(this.session.threshold);
    this.dom.innerWhiteToggle.checked = false;
    this.dom.enhanceToggle.checked = true;
    this.setActiveTintUI('none');
    this.dom.tweaksPanel.classList.add('hidden');
    this.dom.toggleTweaksBtn.textContent = 'うまくきれないとき（こまかく なおす）';

    this.dom.modal.classList.remove('hidden');
    this.setView('preview');
  }

  close() {
    this.dom.modal.classList.add('hidden');
    this.sourceCanvas = null;
    this.session = null;
    this.activeDrag = null;
    this.isDrawingBrush = false;
    this.lassoPoints = [];
  }

  setView(view) {
    this.view = view;
    const isCrop = view === 'crop';
    this.dom.stepCrop.classList.toggle('hidden', !isCrop);
    this.dom.stepRefine.classList.toggle('hidden', isCrop);

    if (isCrop) {
      this.dom.title.textContent = 'えの まわりを かこんでね';
      requestAnimationFrame(() => {
        this.renderCropCanvas();
        setTimeout(() => this.renderCropCanvas(), 60);
      });
    } else {
      this.dom.title.textContent = 'できたよ！';
      this.updateRefineControls();
      requestAnimationFrame(() => {
        this.renderRefineCanvas();
        setTimeout(() => this.renderRefineCanvas(), 60);
      });
    }
  }

  applyManualCrop() {
    if (!this.sourceCanvas) return;
    const prevTint = this.session ? this.session.tintKey : 'none';
    const prevEnhance = this.session ? this.session.enhanceClean : true;

    this.session = new CutoutSession(this.sourceCanvas, this.crop);
    this.session.setEnhanceClean(prevEnhance);
    this.session.setTint(prevTint);

    this.brushMode = 'none';
    this.lassoPoints = [];
    this.dom.thresholdSlider.value = String(this.session.threshold);
    this.dom.innerWhiteToggle.checked = false;
    this.setView('preview');
  }

  setActiveTintUI(tintKey) {
    for (const btn of this.dom.tintButtons) {
      btn.classList.toggle('tint-active', btn.dataset.tint === tintKey);
    }
  }

  updateRefineControls() {
    this.dom.facingText.textContent = this.facing === 'right' ? 'みぎむき →' : '← ひだりむき';
    this.dom.eraseToolBtn.classList.toggle('tool-active', this.brushMode === 'erase');
    this.dom.restoreToolBtn.classList.toggle('tool-active', this.brushMode === 'restore');
    this.dom.lassoToolBtn.classList.toggle('tool-active', this.brushMode === 'lasso');
    this.dom.undoBrushBtn.disabled = !this.session || !this.session.canUndo;

    if (this.brushMode === 'erase') {
      this.dom.brushHint.textContent = 'けしたい ばしょを ゆびで なぞってね';
      this.dom.brushHint.classList.remove('hidden');
    } else if (this.brushMode === 'restore') {
      this.dom.brushHint.textContent = 'もどしたい ばしょを ゆびで なぞってね';
      this.dom.brushHint.classList.remove('hidden');
    } else if (this.brushMode === 'lasso') {
      this.dom.brushHint.textContent = 'えの まわりを ゆびで ぐるっと 1しゅう かこんでね';
      this.dom.brushHint.classList.remove('hidden');
    } else {
      this.dom.brushHint.classList.add('hidden');
    }
  }

  // ===== Manual Crop View (optional) =====

  renderCropCanvas() {
    if (!this.sourceCanvas || this.view !== 'crop') return;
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

    const rx = drawX + this.crop.x * drawW;
    const ry = drawY + this.crop.y * drawH;
    const rw = this.crop.w * drawW;
    const rh = this.crop.h * drawH;

    ctx.fillStyle = 'rgba(8, 28, 48, 0.56)';
    ctx.fillRect(drawX, drawY, drawW, ry - drawY);
    ctx.fillRect(drawX, ry + rh, drawW, drawY + drawH - (ry + rh));
    ctx.fillRect(drawX, ry, rx - drawX, rh);
    ctx.fillRect(rx + rw, ry, drawX + drawW - (rx + rw), rh);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(rx, ry, rw, rh);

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
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  onCropPointerDown(event) {
    if (this.view !== 'crop') return;
    event.preventDefault();
    try {
      this.dom.cropCanvas.setPointerCapture(event.pointerId);
    } catch {
      // ignore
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
      this.activeDrag = { mode: best, startPt: pt, startCrop: { ...this.crop } };
    } else if (pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh) {
      this.activeDrag = { mode: 'move', startPt: pt, startCrop: { ...this.crop } };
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

      if (mode === 'tl' || mode === 'bl') left = Math.max(0, Math.min(right - MIN_CROP_SIZE, sc.x + dx));
      if (mode === 'tr' || mode === 'br') right = Math.min(1, Math.max(left + MIN_CROP_SIZE, sc.x + sc.w + dx));
      if (mode === 'tl' || mode === 'tr') top = Math.max(0, Math.min(bottom - MIN_CROP_SIZE, sc.y + dy));
      if (mode === 'bl' || mode === 'br') bottom = Math.min(1, Math.max(top + MIN_CROP_SIZE, sc.y + sc.h + dy));

      this.crop = { x: left, y: top, w: right - left, h: bottom - top };
    }
    this.renderCropCanvas();
  }

  onCropPointerUp() {
    this.activeDrag = null;
  }

  // ===== Preview & Refine View =====

  renderRefineCanvas() {
    if (!this.session || this.view !== 'preview') return;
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

    const pad = 12;
    const availW = cw - pad * 2;
    const availH = ch - pad * 2;

    if (this.brushMode === 'none') {
      // 通常プレビュー：切り抜いた絵に自動で寄せて見やすく大きく表示！
      const bounds = this.session.findTightBounds();
      if (bounds.maxX >= bounds.minX && bounds.opaqueCount >= 40) {
        const margin = 8;
        const sx = Math.max(0, bounds.minX - margin);
        const sy = Math.max(0, bounds.minY - margin);
        const sw = Math.min(this.session.width - sx, bounds.maxX - bounds.minX + 1 + margin * 2);
        const sh = Math.min(this.session.height - sy, bounds.maxY - bounds.minY + 1 + margin * 2);

        const ratio = sw / sh;
        let drawW = availW;
        let drawH = availW / ratio;
        if (drawH > availH) {
          drawH = availH;
          drawW = availH * ratio;
        }
        const drawX = (cw - drawW) / 2;
        const drawY = (ch - drawH) / 2;

        ctx.save();
        ctx.shadowColor = 'rgba(4, 34, 62, 0.28)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 5;
        ctx.drawImage(this.session.resultCanvas, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
        ctx.restore();
        return;
      }
    }

    // ブラシ・なぞり操作モード：セッション全体を表示してどこでも触れるようにする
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

    if (this.brushMode === 'lasso') {
      // なぞりモードでは明るい下絵を表示して絵の輪郭を見やすくする
      ctx.drawImage(this.session.guideCanvas, drawX, drawY, drawW, drawH);
      if (this.lassoPoints.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#ff6b2c';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        for (let i = 0; i < this.lassoPoints.length; i++) {
          const px = drawX + (this.lassoPoints[i].x / this.session.width) * drawW;
          const py = drawY + (this.lassoPoints[i].y / this.session.height) * drawH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.drawImage(this.session.resultCanvas, drawX, drawY, drawW, drawH);
    }
  }

  canvasToSessionCoords(event) {
    const rect = this.dom.refineCanvas.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const { x: lx, y: ly, w: lw, h: lh } = this.refineLayout;
    return {
      x: Math.max(0, Math.min(this.session.width, ((cx - lx) / lw) * this.session.width)),
      y: Math.max(0, Math.min(this.session.height, ((cy - ly) / lh) * this.session.height)),
    };
  }

  onRefinePointerDown(event) {
    if (this.view !== 'preview' || !this.session || this.brushMode === 'none') return;
    event.preventDefault();
    try {
      this.dom.refineCanvas.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }

    const pt = this.canvasToSessionCoords(event);
    this.isDrawingBrush = true;

    if (this.brushMode === 'lasso') {
      this.lassoPoints = [pt];
      this.renderRefineCanvas();
      return;
    }

    this.session.pushUndoSnapshot();
    this.lastBrushPt = pt;
    const radius = Math.max(10, Math.round(Math.max(this.session.width, this.session.height) * 0.04));
    this.session.applyBrushStroke(pt.x, pt.y, pt.x, pt.y, radius, this.brushMode);
    this.updateRefineControls();
    this.renderRefineCanvas();
  }

  onRefinePointerMove(event) {
    if (!this.isDrawingBrush || !this.session) return;
    event.preventDefault();
    const pt = this.canvasToSessionCoords(event);

    if (this.brushMode === 'lasso') {
      const last = this.lassoPoints[this.lassoPoints.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 4) {
        this.lassoPoints.push(pt);
        this.renderRefineCanvas();
      }
      return;
    }

    const radius = Math.max(10, Math.round(Math.max(this.session.width, this.session.height) * 0.04));
    this.session.applyBrushStroke(this.lastBrushPt.x, this.lastBrushPt.y, pt.x, pt.y, radius, this.brushMode);
    this.lastBrushPt = pt;
    this.renderRefineCanvas();
  }

  onRefinePointerUp() {
    if (!this.isDrawingBrush) return;
    this.isDrawingBrush = false;

    if (this.brushMode === 'lasso' && this.session) {
      const pts = this.lassoPoints;
      this.lassoPoints = [];
      if (this.session.applyLassoPolygon(pts)) {
        this.brushMode = 'none';
      }
      this.updateRefineControls();
      this.renderRefineCanvas();
    }

    this.lastBrushPt = null;
  }

  bindEvents() {
    // Crop events
    this.dom.cropCanvas.addEventListener('pointerdown', (e) => this.onCropPointerDown(e));
    this.dom.cropCanvas.addEventListener('pointermove', (e) => this.onCropPointerMove(e));
    this.dom.cropCanvas.addEventListener('pointerup', () => this.onCropPointerUp());
    this.dom.cropCanvas.addEventListener('pointercancel', () => this.onCropPointerUp());

    this.dom.rotateBtn.addEventListener('click', () => {
      if (!this.sourceCanvas) return;
      this.sourceCanvas = rotateCanvas90(this.sourceCanvas);
      this.crop = autoDetectPaperCrop(this.sourceCanvas);
      this.renderCropCanvas();
    });

    this.dom.cropCancelBtn.addEventListener('click', () => this.setView('preview'));
    this.dom.cropNextBtn.addEventListener('click', () => this.applyManualCrop());

    // Preview & Refine events
    this.dom.refineCanvas.addEventListener('pointerdown', (e) => this.onRefinePointerDown(e));
    this.dom.refineCanvas.addEventListener('pointermove', (e) => this.onRefinePointerMove(e));
    this.dom.refineCanvas.addEventListener('pointerup', () => this.onRefinePointerUp());
    this.dom.refineCanvas.addEventListener('pointercancel', () => this.onRefinePointerUp());

    this.dom.toggleTweaksBtn.addEventListener('click', () => {
      this.tweaksOpen = !this.tweaksOpen;
      this.dom.tweaksPanel.classList.toggle('hidden', !this.tweaksOpen);
      this.dom.toggleTweaksBtn.textContent = this.tweaksOpen
        ? '▲ こまかく なおす を とじる'
        : 'うまくきれないとき（こまかく なおす）';
      if (!this.tweaksOpen && this.brushMode !== 'none') {
        this.brushMode = 'none';
        this.updateRefineControls();
        this.renderRefineCanvas();
      }
    });

    for (const btn of this.dom.tintButtons) {
      btn.addEventListener('click', () => {
        if (!this.session) return;
        const key = btn.dataset.tint || 'none';
        this.session.setTint(key);
        this.setActiveTintUI(key);
        this.renderRefineCanvas();
      });
    }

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

    this.dom.enhanceToggle.addEventListener('change', (e) => {
      if (!this.session) return;
      this.session.setEnhanceClean(e.target.checked);
      this.renderRefineCanvas();
    });

    this.dom.eraseToolBtn.addEventListener('click', () => {
      this.brushMode = this.brushMode === 'erase' ? 'none' : 'erase';
      this.updateRefineControls();
      this.renderRefineCanvas();
    });

    this.dom.restoreToolBtn.addEventListener('click', () => {
      this.brushMode = this.brushMode === 'restore' ? 'none' : 'restore';
      this.updateRefineControls();
      this.renderRefineCanvas();
    });

    this.dom.lassoToolBtn.addEventListener('click', () => {
      this.brushMode = this.brushMode === 'lasso' ? 'none' : 'lasso';
      this.lassoPoints = [];
      this.updateRefineControls();
      this.renderRefineCanvas();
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

    this.dom.backToCropBtn.addEventListener('click', () => this.setView('crop'));

    this.dom.previewCancelBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onCancel();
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
          this.callbacks.onError('えが うまく みつからなかったよ。「こまかく なおす」で ぬきぐあいを ちょうせいしてみてね。');
        } else {
          console.error(err);
          this.callbacks.onError('きりぬきの ほぞんに しっぱいしたよ。もういちど ためしてね。');
        }
      }
    });

    window.addEventListener('resize', () => {
      if (this.dom.modal.classList.contains('hidden')) return;
      if (this.view === 'crop') this.renderCropCanvas();
      else this.renderRefineCanvas();
    });
  }
}
