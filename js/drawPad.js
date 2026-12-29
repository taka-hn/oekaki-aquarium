const PAD_WIDTH = 640;
const PAD_HEIGHT = 480;
const EXPORT_MAX_DIM = 512;
const CROP_PADDING = 8;

const BRUSH_SIZES = {
  thin: 6,
  medium: 14,
  thick: 26,
};

const PALETTE_COLORS = [
  { id: 'black', hex: '#262b38', label: 'くろ' },
  { id: 'red', hex: '#ef476f', label: 'あか' },
  { id: 'orange', hex: '#ff8c42', label: 'オレンジ' },
  { id: 'yellow', hex: '#ffd166', label: 'きいろ' },
  { id: 'green', hex: '#06d6a0', label: 'みどり' },
  { id: 'cyan', hex: '#32c5ff', label: 'みずいろ' },
  { id: 'blue', hex: '#118ab2', label: 'あお' },
  { id: 'purple', hex: '#9b5de5', label: 'むらさき' },
  { id: 'pink', hex: '#ff85c0', label: 'ピンク' },
  { id: 'white', hex: '#ffffff', label: 'しろ' },
];

/**
 * HEX カラー文字列を [r, g, b, 255] に変換する
 */
function hexToRgba(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

/**
 * 子どもがなぞって描きやすい「うっすらガイド（下絵）」を描画する（保存画像には写らない）
 */
function drawGuideSilhouette(ctx, guideId, w, h, facing) {
  ctx.clearRect(0, 0, w, h);
  if (!guideId || guideId === 'none') return;

  ctx.save();
  if (facing === 'left') {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }

  ctx.strokeStyle = 'rgba(20, 118, 178, 0.34)';
  ctx.fillStyle = 'rgba(50, 181, 229, 0.06)';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([10, 10]);

  const cx = w * 0.5;
  const cy = h * 0.5;

  if (guideId === 'fish') {
    // さかな（まるい熱帯魚）
    ctx.beginPath();
    ctx.ellipse(cx + 35, cy, 170, 102, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // しっぽ
    ctx.beginPath();
    ctx.moveTo(cx - 130, cy);
    ctx.lineTo(cx - 225, cy - 86);
    ctx.quadraticCurveTo(cx - 195, cy, cx - 225, cy + 86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // せびれ・はらびれ
    ctx.beginPath();
    ctx.moveTo(cx - 20, cy - 98);
    ctx.quadraticCurveTo(cx + 45, cy - 165, cx + 100, cy - 92);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + 10, cy + 98);
    ctx.quadraticCurveTo(cx + 40, cy + 146, cx + 80, cy + 96);
    ctx.stroke();

    // め・くち・よこびれ
    ctx.beginPath();
    ctx.arc(cx + 135, cy - 26, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 150, cy + 18, 28, 0.25, 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 28, cy + 8);
    ctx.quadraticCurveTo(cx + 68, cy - 12, cx + 76, cy + 28);
    ctx.quadraticCurveTo(cx + 48, cy + 44, cx + 28, cy + 8);
    ctx.stroke();
  } else if (guideId === 'shark') {
    // サメ（かっこいい背びれとギザギザくち）
    ctx.beginPath();
    ctx.moveTo(cx + 220, cy + 4);
    ctx.quadraticCurveTo(cx + 150, cy - 82, cx - 10, cy - 72);
    ctx.lineTo(cx - 160, cy - 16);
    ctx.lineTo(cx - 235, cy - 104);
    ctx.quadraticCurveTo(cx - 200, cy - 8, cx - 222, cy + 86);
    ctx.lineTo(cx - 155, cy + 22);
    ctx.quadraticCurveTo(cx - 20, cy + 84, cx + 145, cy + 68);
    ctx.quadraticCurveTo(cx + 205, cy + 52, cx + 220, cy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 大きな背びれ
    ctx.beginPath();
    ctx.moveTo(cx - 15, cy - 72);
    ctx.quadraticCurveTo(cx + 15, cy - 172, cx + 75, cy - 146);
    ctx.quadraticCurveTo(cx + 55, cy - 102, cx + 68, cy - 68);
    ctx.stroke();

    // 胸びれ
    ctx.beginPath();
    ctx.moveTo(cx + 25, cy + 62);
    ctx.quadraticCurveTo(cx + 10, cy + 148, cx - 40, cy + 132);
    ctx.quadraticCurveTo(cx - 20, cy + 92, cx - 10, cy + 62);
    ctx.stroke();

    // め・ギザギザくち・えら
    ctx.beginPath();
    ctx.arc(cx + 142, cy - 18, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 125, cy + 36);
    ctx.lineTo(cx + 142, cy + 22);
    ctx.lineTo(cx + 158, cy + 38);
    ctx.lineTo(cx + 174, cy + 24);
    ctx.lineTo(cx + 190, cy + 38);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + 76 - i * 16, cy - 14);
      ctx.lineTo(cx + 72 - i * 16, cy + 24);
      ctx.stroke();
    }
  } else if (guideId === 'whale') {
    // クジラ（おおきな体としおふき）
    ctx.beginPath();
    ctx.moveTo(cx + 215, cy + 48);
    ctx.quadraticCurveTo(cx + 230, cy - 115, cx + 55, cy - 118);
    ctx.quadraticCurveTo(cx - 95, cy - 118, cx - 150, cy + 12);
    ctx.lineTo(cx - 228, cy - 55);
    ctx.quadraticCurveTo(cx - 200, cy + 18, cx - 225, cy + 78);
    ctx.lineTo(cx - 142, cy + 48);
    ctx.quadraticCurveTo(cx - 35, cy + 115, cx + 115, cy + 104);
    ctx.quadraticCurveTo(cx + 195, cy + 96, cx + 215, cy + 48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // おなかのライン・め・しおふき
    ctx.beginPath();
    ctx.moveTo(cx + 206, cy + 50);
    ctx.quadraticCurveTo(cx + 110, cy + 48, cx + 20, cy + 96);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 142, cy + 8, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 90, cy - 122);
    ctx.quadraticCurveTo(cx + 85, cy - 178, cx + 48, cy - 168);
    ctx.moveTo(cx + 90, cy - 122);
    ctx.quadraticCurveTo(cx + 98, cy - 178, cx + 138, cy - 166);
    ctx.stroke();
  } else if (guideId === 'shrimp') {
    // エビ（くるんと曲がった体・長いヒゲ・ぷりぷりしっぽ）
    ctx.beginPath();
    ctx.moveTo(cx + 185, cy - 18);
    ctx.quadraticCurveTo(cx + 110, cy - 120, cx - 30, cy - 88);
    ctx.quadraticCurveTo(cx - 160, cy - 54, cx - 175, cy + 56);
    ctx.lineTo(cx - 228, cy + 92);
    ctx.lineTo(cx - 170, cy + 128);
    ctx.lineTo(cx - 128, cy + 72);
    ctx.quadraticCurveTo(cx - 95, cy + 4, cx - 10, cy + 6);
    ctx.quadraticCurveTo(cx + 95, cy + 10, cx + 185, cy - 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 体のしましま節
    for (let i = 0; i < 4; i++) {
      const sx = cx + 55 - i * 48;
      const sy = cy - 75 + i * 16;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx - 12, sy + 42, sx + 4, sy + 76);
      ctx.stroke();
    }

    // 長いヒゲ2本と目・小さな足
    ctx.beginPath();
    ctx.arc(cx + 135, cy - 36, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 178, cy - 30);
    ctx.quadraticCurveTo(cx + 235, cy - 105, cx + 165, cy - 155);
    ctx.moveTo(cx + 182, cy - 16);
    ctx.quadraticCurveTo(cx + 245, cy - 40, cx + 220, cy + 40);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const lx = cx + 85 - i * 32;
      ctx.beginPath();
      ctx.moveTo(lx, cy + 6);
      ctx.lineTo(lx - 14, cy + 52);
      ctx.stroke();
    }
  } else if (guideId === 'crab') {
    // カニ（まるい甲羅・大きなハサミ2本・あし6本）
    ctx.beginPath();
    ctx.ellipse(cx, cy + 28, 128, 86, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 飛び出た目2つ
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy - 52);
    ctx.lineTo(cx - 56, cy - 92);
    ctx.arc(cx - 56, cy - 108, 16, Math.PI * 0.5, Math.PI * 2.5);
    ctx.moveTo(cx + 46, cy - 52);
    ctx.lineTo(cx + 56, cy - 92);
    ctx.arc(cx + 56, cy - 108, 16, Math.PI * 0.5, Math.PI * 2.5);
    ctx.stroke();

    // 左右の大きなハサミ
    const drawClaw = (dir) => {
      ctx.beginPath();
      ctx.moveTo(cx + dir * 92, cy - 28);
      ctx.quadraticCurveTo(cx + dir * 165, cy - 68, cx + dir * 155, cy - 115);
      ctx.arc(cx + dir * 155, cy - 120, 42, dir > 0 ? 0.3 : Math.PI - 0.3, dir > 0 ? Math.PI * 1.65 : Math.PI * 1.35, dir < 0);
      ctx.stroke();
    };
    drawClaw(-1);
    drawClaw(1);

    // 左右の足3本ずつ
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const ly = cy + 16 + i * 32;
        ctx.beginPath();
        ctx.moveTo(cx + dir * (122 - i * 12), ly);
        ctx.lineTo(cx + dir * (186 - i * 10), ly + 12);
        ctx.lineTo(cx + dir * (210 - i * 16), ly + 48);
        ctx.stroke();
      }
    }

    // にっこり口
    ctx.beginPath();
    ctx.arc(cx, cy + 24, 34, 0.25, Math.PI - 0.25);
    ctx.stroke();
  } else if (guideId === 'squid') {
    // イカ（三角のえんぺら・胴体・まるい目・くねくね足）
    // 三角のえんぺら
    ctx.beginPath();
    ctx.moveTo(cx + 225, cy);
    ctx.lineTo(cx + 125, cy - 96);
    ctx.lineTo(cx + 115, cy + 96);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 胴体
    ctx.beginPath();
    ctx.ellipse(cx + 42, cy, 125, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 頭と目
    ctx.beginPath();
    ctx.arc(cx - 65, cy - 22, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 65, cy + 22, 16, 0, Math.PI * 2);
    ctx.stroke();

    // くねくね足6本
    const footOffsets = [-46, -28, -10, 10, 28, 46];
    for (let i = 0; i < footOffsets.length; i++) {
      const fy = cy + footOffsets[i];
      const wave = i % 2 === 0 ? -18 : 18;
      ctx.beginPath();
      ctx.moveTo(cx - 82, fy);
      ctx.quadraticCurveTo(cx - 155, fy + wave, cx - 222, fy - wave * 0.6);
      ctx.stroke();
    }
  } else if (guideId === 'jellyfish') {
    // クラゲ（ぷっくり傘とひらひら触手）
    ctx.beginPath();
    ctx.arc(cx, cy - 30, 128, Math.PI, 0, false);
    ctx.quadraticCurveTo(cx + 85, cy + 6, cx + 45, cy - 16);
    ctx.quadraticCurveTo(cx, cy + 8, cx - 45, cy - 16);
    ctx.quadraticCurveTo(cx - 85, cy + 6, cx - 128, cy - 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 目・にっこり口
    ctx.beginPath();
    ctx.arc(cx - 42, cy - 68, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 42, cy - 68, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 52, 22, 0.25, Math.PI - 0.25);
    ctx.stroke();

    // ゆらゆら足
    for (let i = -2; i <= 2; i++) {
      const fx = cx + i * 38;
      ctx.beginPath();
      ctx.moveTo(fx, cy - 8);
      ctx.bezierCurveTo(fx - 26, cy + 56, fx + 26, cy + 110, fx - 8, cy + 168);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * アプリ内で直接指で魚を描ける「おえかきボード」コントローラー
 */
export class DrawPad {
  /**
   * @param {object} dom
   * @param {{ onComplete: (creature: { blob: Blob, width: number, height: number, facing: 'right'|'left' }) => void, onCancel: () => void, onError: (msg: string) => void }} callbacks
   */
  constructor(dom, callbacks) {
    this.dom = dom;
    this.callbacks = callbacks;

    this.canvas = dom.drawCanvas;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.guideCanvas = dom.guideCanvas;
    this.guideCtx = this.guideCanvas.getContext('2d');

    this.canvas.width = PAD_WIDTH;
    this.canvas.height = PAD_HEIGHT;
    this.guideCanvas.width = PAD_WIDTH;
    this.guideCanvas.height = PAD_HEIGHT;

    this.tool = 'pen'; // 'pen' | 'rainbow' | 'fill' | 'eraser'
    this.color = PALETTE_COLORS[1].hex; // あかスタート（楽しく描き始めやすい）
    this.sizeKey = 'medium';
    this.guideId = 'fish';
    this.facing = 'right';

    this.drawing = false;
    this.pointerId = null;
    this.lastPt = null;
    this.midPt = null;
    this.rainbowHue = 0;

    this.undoStack = [];

    this.buildColorSwatches();
    this.bindEvents();
  }

  buildColorSwatches() {
    const wrap = this.dom.colorRow;
    wrap.textContent = '';
    this.colorButtons = [];

    for (const item of PALETTE_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'draw-color-dot';
      btn.dataset.color = item.hex;
      btn.setAttribute('aria-label', item.label);
      btn.title = item.label;
      btn.style.backgroundColor = item.hex;
      if (item.id === 'white') {
        btn.classList.add('draw-color-white');
      }
      btn.addEventListener('click', () => {
        this.color = item.hex;
        if (this.tool === 'eraser' || this.tool === 'rainbow') {
          this.tool = 'pen';
        }
        this.updateUI();
      });
      wrap.appendChild(btn);
      this.colorButtons.push(btn);
    }
  }

  open() {
    this.clearCanvas(false);
    this.undoStack = [];
    this.tool = 'pen';
    this.color = PALETTE_COLORS[1].hex;
    this.sizeKey = 'medium';
    this.guideId = 'fish';
    this.facing = 'right';
    this.drawing = false;

    this.renderGuide();
    this.updateUI();
    this.dom.modal.classList.remove('hidden');
  }

  close() {
    this.dom.modal.classList.add('hidden');
    this.drawing = false;
    this.pointerId = null;
  }

  renderGuide() {
    drawGuideSilhouette(this.guideCtx, this.guideId, PAD_WIDTH, PAD_HEIGHT, this.facing);
  }

  updateUI() {
    for (const btn of this.colorButtons) {
      const active = (this.tool === 'pen' || this.tool === 'fill') && btn.dataset.color === this.color;
      btn.classList.toggle('draw-color-active', active);
    }

    for (const btn of this.dom.toolButtons) {
      btn.classList.toggle('tool-active', btn.dataset.tool === this.tool);
    }

    for (const btn of this.dom.sizeButtons) {
      btn.classList.toggle('tool-active', btn.dataset.size === this.sizeKey);
    }

    for (const btn of this.dom.guideButtons) {
      btn.classList.toggle('tool-active', btn.dataset.guide === this.guideId);
    }

    this.dom.facingText.textContent = this.facing === 'right' ? 'みぎむき →' : '← ひだりむき';
    this.dom.undoBtn.disabled = this.undoStack.length === 0;
  }

  pushUndoSnapshot() {
    const snap = this.ctx.getImageData(0, 0, PAD_WIDTH, PAD_HEIGHT);
    this.undoStack.push(snap);
    if (this.undoStack.length > 25) {
      this.undoStack.shift();
    }
    this.dom.undoBtn.disabled = false;
  }

  undo() {
    if (this.undoStack.length === 0) return;
    const snap = this.undoStack.pop();
    this.ctx.putImageData(snap, 0, 0);
    this.dom.undoBtn.disabled = this.undoStack.length === 0;
  }

  clearCanvas(saveUndo = true) {
    if (saveUndo) {
      this.pushUndoSnapshot();
    }
    this.ctx.clearRect(0, 0, PAD_WIDTH, PAD_HEIGHT);
  }

  getCanvasCoords(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * PAD_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * PAD_HEIGHT,
    };
  }

  /**
   * 輪郭の内側をポンッと色塗りできる許容差つきフラッドフィル（バケツツール）
   */
  floodFillAt(startX, startY, fillHex) {
    const sx = Math.max(0, Math.min(PAD_WIDTH - 1, Math.round(startX)));
    const sy = Math.max(0, Math.min(PAD_HEIGHT - 1, Math.round(startY)));

    const img = this.ctx.getImageData(0, 0, PAD_WIDTH, PAD_HEIGHT);
    const data = img.data;
    const [fr, fg, fb, fa] = hexToRgba(fillHex);

    const sIdx = (sy * PAD_WIDTH + sx) * 4;
    const tr = data[sIdx];
    const tg = data[sIdx + 1];
    const tb = data[sIdx + 2];
    const ta = data[sIdx + 3];

    // すでに同じ色ならスキップ
    if (ta > 235 && Math.abs(tr - fr) < 12 && Math.abs(tg - fg) < 12 && Math.abs(tb - fb) < 12) {
      return;
    }

    this.pushUndoSnapshot();

    const w = PAD_WIDTH;
    const h = PAD_HEIGHT;
    const total = w * h;
    const visited = new Uint8Array(total);
    const filled = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const targetIsTransparent = ta < 40;
    const matchesTarget = (idx) => {
      const a = data[idx + 3];
      if (targetIsTransparent) {
        return a < 90;
      }
      if (a < 90) return false;
      const dr = data[idx] - tr;
      const dg = data[idx + 1] - tg;
      const db = data[idx + 2] - tb;
      return dr * dr + dg * dg + db * db <= 42 * 42;
    };

    const startP = sy * w + sx;
    visited[startP] = 1;
    queue[tail++] = startP;

    while (head < tail) {
      const p = queue[head++];
      filled[p] = 1;
      const px = p % w;
      const py = (p - px) / w;

      const tryPush = (np) => {
        if (visited[np] === 0 && matchesTarget(np * 4)) {
          visited[np] = 1;
          queue[tail++] = np;
        }
      };

      if (px > 0) tryPush(p - 1);
      if (px < w - 1) tryPush(p + 1);
      if (py > 0) tryPush(p - w);
      if (py < h - 1) tryPush(p + w);
    }

    // 塗った領域＋アンチエイリアスの1px隙間も綺麗に埋める
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        if (filled[p] === 1) {
          const idx = p * 4;
          data[idx] = fr;
          data[idx + 1] = fg;
          data[idx + 2] = fb;
          data[idx + 3] = fa;
        } else if (targetIsTransparent) {
          const idx = p * 4;
          const a = data[idx + 3];
          if (a > 0 && a < 210) {
            const adj =
              (x > 0 && filled[p - 1] === 1) ||
              (x < w - 1 && filled[p + 1] === 1) ||
              (y > 0 && filled[p - w] === 1) ||
              (y < h - 1 && filled[p + w] === 1);
            if (adj) {
              // 輪郭の半透明フチを背景色で下塗りブレンドして白浮きを防ぐ
              const fgA = a / 255;
              data[idx] = Math.round(data[idx] * fgA + fr * (1 - fgA));
              data[idx + 1] = Math.round(data[idx + 1] * fgA + fg * (1 - fgA));
              data[idx + 2] = Math.round(data[idx + 2] * fgA + fb * (1 - fgA));
              data[idx + 3] = 255;
            }
          }
        }
      }
    }

    this.ctx.putImageData(img, 0, 0);
  }

  applyStrokeStyle() {
    const width = BRUSH_SIZES[this.sizeKey] || 14;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.lineWidth = this.tool === 'eraser' ? width * 1.6 : width;

    if (this.tool === 'eraser') {
      this.ctx.globalCompositeOperation = 'destination-out';
      this.ctx.strokeStyle = 'rgba(0,0,0,1)';
      this.ctx.fillStyle = 'rgba(0,0,0,1)';
    } else if (this.tool === 'rainbow') {
      this.ctx.globalCompositeOperation = 'source-over';
      const col = `hsl(${Math.floor(this.rainbowHue % 360)}, 92%, 58%)`;
      this.ctx.strokeStyle = col;
      this.ctx.fillStyle = col;
    } else {
      this.ctx.globalCompositeOperation = 'source-over';
      this.ctx.strokeStyle = this.color;
      this.ctx.fillStyle = this.color;
    }
  }

  onPointerDown(event) {
    event.preventDefault();
    const pt = this.getCanvasCoords(event);

    if (this.tool === 'fill') {
      this.floodFillAt(pt.x, pt.y, this.color);
      return;
    }

    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }

    this.pushUndoSnapshot();
    this.drawing = true;
    this.pointerId = event.pointerId;
    this.lastPt = pt;
    this.midPt = pt;

    this.applyStrokeStyle();
    this.ctx.beginPath();
    this.ctx.arc(pt.x, pt.y, this.ctx.lineWidth * 0.5, 0, Math.PI * 2);
    this.ctx.fill();
  }

  onPointerMove(event) {
    if (!this.drawing || event.pointerId !== this.pointerId) return;
    event.preventDefault();

    const pt = this.getCanvasCoords(event);
    const dist = Math.hypot(pt.x - this.lastPt.x, pt.y - this.lastPt.y);
    if (dist < 1.5) return;

    if (this.tool === 'rainbow') {
      this.rainbowHue = (this.rainbowHue + dist * 0.85) % 360;
    }

    const newMid = {
      x: (this.lastPt.x + pt.x) * 0.5,
      y: (this.lastPt.y + pt.y) * 0.5,
    };

    this.applyStrokeStyle();
    this.ctx.beginPath();
    this.ctx.moveTo(this.midPt.x, this.midPt.y);
    this.ctx.quadraticCurveTo(this.lastPt.x, this.lastPt.y, newMid.x, newMid.y);
    this.ctx.stroke();

    this.lastPt = pt;
    this.midPt = newMid;
  }

  onPointerUp(event) {
    if (!this.drawing || event.pointerId !== this.pointerId) return;
    this.drawing = false;
    this.pointerId = null;
    this.ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * 描いた絵だけを余白トリミング＋最大512px PNG Blob として書き出す
   */
  async exportDrawing() {
    const imgData = this.ctx.getImageData(0, 0, PAD_WIDTH, PAD_HEIGHT).data;
    let minX = PAD_WIDTH;
    let minY = PAD_HEIGHT;
    let maxX = -1;
    let maxY = -1;
    let count = 0;

    for (let y = 0; y < PAD_HEIGHT; y++) {
      for (let x = 0; x < PAD_WIDTH; x++) {
        if (imgData[(y * PAD_WIDTH + x) * 4 + 3] > 16) {
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || count < 80) {
      throw new Error('EMPTY_DRAWING');
    }

    const cropX = Math.max(0, minX - CROP_PADDING);
    const cropY = Math.max(0, minY - CROP_PADDING);
    const cropW = Math.min(PAD_WIDTH - cropX, maxX - minX + 1 + CROP_PADDING * 2);
    const cropH = Math.min(PAD_HEIGHT - cropY, maxY - minY + 1 + CROP_PADDING * 2);

    const outScale = Math.min(1, EXPORT_MAX_DIM / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * outScale));
    const outH = Math.max(1, Math.round(cropH * outScale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(this.canvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    const blob = await new Promise((resolve, reject) => {
      outCanvas.toBlob((res) => {
        if (res) resolve(res);
        else reject(new Error('画像の書き出しに失敗しました'));
      }, 'image/png');
    });

    return { blob, width: outW, height: outH, facing: this.facing };
  }

  bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));

    for (const btn of this.dom.toolButtons) {
      btn.addEventListener('click', () => {
        this.tool = btn.dataset.tool || 'pen';
        this.updateUI();
      });
    }

    for (const btn of this.dom.sizeButtons) {
      btn.addEventListener('click', () => {
        this.sizeKey = btn.dataset.size || 'medium';
        this.updateUI();
      });
    }

    for (const btn of this.dom.guideButtons) {
      btn.addEventListener('click', () => {
        this.guideId = btn.dataset.guide || 'none';
        this.renderGuide();
        this.updateUI();
      });
    }

    this.dom.flipFacingBtn.addEventListener('click', () => {
      this.facing = this.facing === 'right' ? 'left' : 'right';
      this.renderGuide();
      this.updateUI();
    });

    this.dom.undoBtn.addEventListener('click', () => this.undo());
    this.dom.clearBtn.addEventListener('click', () => this.clearCanvas(true));

    this.dom.cancelBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onCancel();
    });

    this.dom.doneBtn.addEventListener('click', async () => {
      try {
        const creature = await this.exportDrawing();
        this.close();
        this.callbacks.onComplete(creature);
      } catch (err) {
        if (err && err.message === 'EMPTY_DRAWING') {
          this.callbacks.onError('キャンバスに いきものの えを かいてね！');
        } else {
          console.error(err);
          this.callbacks.onError('えの ほぞんに しっぱいしたよ。');
        }
      }
    });
  }
}
