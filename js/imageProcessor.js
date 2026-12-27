const SOURCE_MAX_DIM = 1400;
const EDIT_MAX_DIM = 640;
const EXPORT_MAX_DIM = 512;
const CROP_PADDING = 6;

/**
 * 画像ファイルを読み込み、EXIFの回転を補正して描画用キャンバスに変換する
 * @param {File|Blob} file
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function loadNormalizedSourceCanvas(file) {
  let source;
  let width;
  let height;
  let cleanup = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
      cleanup = () => bitmap.close();
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        source = bitmap;
        width = bitmap.width;
        height = bitmap.height;
        cleanup = () => bitmap.close();
      } catch {
        source = null;
      }
    }
  }

  if (!source) {
    const loaded = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        resolve({
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          cleanup: () => URL.revokeObjectURL(url),
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('画像の読み込みに失敗しました'));
      };
      img.src = url;
    });
    source = loaded.source;
    width = loaded.width;
    height = loaded.height;
    cleanup = loaded.cleanup;
  }

  try {
    const scale = Math.min(1, SOURCE_MAX_DIM / Math.max(width, height));
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, outW, outH);
    return canvas;
  } finally {
    cleanup();
  }
}

/**
 * キャンバスを時計回りに90度回転した新しいキャンバスを返す
 * @param {HTMLCanvasElement} srcCanvas
 * @returns {HTMLCanvasElement}
 */
export function rotateCanvas90(srcCanvas) {
  const dst = document.createElement('canvas');
  dst.width = srcCanvas.height;
  dst.height = srcCanvas.width;
  const ctx = dst.getContext('2d');
  ctx.translate(dst.width / 2, dst.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  return dst;
}

/**
 * 領域ごとの「紙の白さ（照明・影ムラ）」を推定し、各ピクセルの「絵らしさスコア」を事前計算する。
 * スマホ撮影の照明ムラ・手の影・暖色ライトによる黄ばみを自動補正するコア処理。
 */
function analyzePaperIllumination(srcData, width, height) {
  const gridCols = 14;
  const gridRows = 14;
  const tileW = width / gridCols;
  const tileH = height / gridRows;

  const gridR = new Float32Array(gridCols * gridRows);
  const gridG = new Float32Array(gridCols * gridRows);
  const gridB = new Float32Array(gridCols * gridRows);
  const gridConf = new Float32Array(gridCols * gridRows);

  // 各タイル内で明るく低彩度なピクセル（＝紙の領域）の88パーセンタイル色を推定
  for (let gy = 0; gy < gridRows; gy++) {
    const y0 = Math.floor(gy * tileH);
    const y1 = Math.min(height, Math.ceil((gy + 1) * tileH));
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor(gx * tileW);
      const x1 = Math.min(width, Math.ceil((gx + 1) * tileW));

      const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 14));
      const allLums = [];
      const lowSatSamples = [];

      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const idx = (y * width + x) * 4;
          const r = srcData[idx];
          const g = srcData[idx + 1];
          const b = srcData[idx + 2];
          const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = max === 0 ? 0 : (max - min) / max;
          const item = { r, g, b, lum };
          allLums.push(item);
          if (sat < 0.34) {
            lowSatSamples.push(item);
          }
        }
      }

      const pool = lowSatSamples.length >= 4 ? lowSatSamples : allLums;
      const gIdx = gy * gridCols + gx;
      if (pool.length === 0) {
        gridR[gIdx] = 240;
        gridG[gIdx] = 240;
        gridB[gIdx] = 240;
        gridConf[gIdx] = 0;
        continue;
      }

      pool.sort((a, b) => a.lum - b.lum);
      const pIdx = Math.min(pool.length - 1, Math.floor(pool.length * 0.88));
      const start = Math.max(0, pIdx - 2);
      const end = Math.min(pool.length, pIdx + 3);

      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = start; i < end; i++) {
        sr += pool[i].r;
        sg += pool[i].g;
        sb += pool[i].b;
      }
      const cnt = end - start;
      gridR[gIdx] = sr / cnt;
      gridG[gIdx] = sg / cnt;
      gridB[gIdx] = sb / cnt;
      // 暗い塗りつぶしタイル（絵の真ん中など）は信頼度を下げ、周囲の紙色から補間されやすくする
      const lum = 0.299 * gridR[gIdx] + 0.587 * gridG[gIdx] + 0.114 * gridB[gIdx];
      gridConf[gIdx] = lum > 110 ? 1.0 : 0.15;
    }
  }

  // 信頼度付き平滑化（3パス）で、絵の中央部にも自然な照明グラデーションを伝播させる
  for (let pass = 0; pass < 3; pass++) {
    const nextR = new Float32Array(gridR);
    const nextG = new Float32Array(gridG);
    const nextB = new Float32Array(gridB);
    const nextC = new Float32Array(gridConf);

    for (let gy = 0; gy < gridRows; gy++) {
      for (let gx = 0; gx < gridCols; gx++) {
        let wr = 0;
        let wg = 0;
        let wb = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = gy + dy;
          if (ny < 0 || ny >= gridRows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gridCols) continue;
            const nIdx = ny * gridCols + nx;
            const centerBoost = dx === 0 && dy === 0 ? 1.5 : 1.0;
            const w = (gridConf[nIdx] + 0.05) * centerBoost;
            wr += gridR[nIdx] * w;
            wg += gridG[nIdx] * w;
            wb += gridB[nIdx] * w;
            wSum += w;
          }
        }
        const idx = gy * gridCols + gx;
        nextR[idx] = wr / wSum;
        nextG[idx] = wg / wSum;
        nextB[idx] = wb / wSum;
        nextC[idx] = Math.min(1, gridConf[idx] + 0.25);
      }
    }
    gridR.set(nextR);
    gridG.set(nextG);
    gridB.set(nextB);
    gridConf.set(nextC);
  }

  // 各ピクセルをローカル紙色で正規化し、「絵らしさスコア (inkScore)」を算出
  const total = width * height;
  const inkScore = new Float32Array(total);
  const normRgb = new Uint8ClampedArray(total * 3);

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tileH - 0.5;
    const gy0 = Math.max(0, Math.min(gridRows - 1, Math.floor(fy)));
    const gy1 = Math.min(gridRows - 1, gy0 + 1);
    const ty = Math.max(0, Math.min(1, fy - gy0));

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / tileW - 0.5;
      const gx0 = Math.max(0, Math.min(gridCols - 1, Math.floor(fx)));
      const gx1 = Math.min(gridCols - 1, gx0 + 1);
      const tx = Math.max(0, Math.min(1, fx - gx0));

      const i00 = gy0 * gridCols + gx0;
      const i10 = gy0 * gridCols + gx1;
      const i01 = gy1 * gridCols + gx0;
      const i11 = gy1 * gridCols + gx1;

      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;

      const paperR = Math.max(55, gridR[i00] * w00 + gridR[i10] * w10 + gridR[i01] * w01 + gridR[i11] * w11);
      const paperG = Math.max(55, gridG[i00] * w00 + gridG[i10] * w10 + gridG[i01] * w01 + gridG[i11] * w11);
      const paperB = Math.max(55, gridB[i00] * w00 + gridB[i10] * w10 + gridB[i01] * w01 + gridB[i11] * w11);

      const p = y * width + x;
      const idx = p * 4;
      const r = srcData[idx];
      const g = srcData[idx + 1];
      const b = srcData[idx + 2];

      // ローカル紙色で割って白バランス＆影ムラを除去
      const nr = Math.min(255, (r / paperR) * 255);
      const ng = Math.min(255, (g / paperG) * 255);
      const nb = Math.min(255, (b / paperB) * 255);

      const nIdx = p * 3;
      normRgb[nIdx] = nr;
      normRgb[nIdx + 1] = ng;
      normRgb[nIdx + 2] = nb;

      const normLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      const darkness = Math.max(0, 255 - normLum);

      const maxN = nr > ng ? (nr > nb ? nr : nb) : (ng > nb ? ng : nb);
      const minN = nr < ng ? (nr < nb ? nr : nb) : (ng < nb ? ng : nb);
      const chroma = maxN - minN;

      // 暗い線（鉛筆・黒ペン）と鮮やかな色（黄色・水色・ピンク等のクレヨン）の両方を高スコア化
      inkScore[p] = Math.max(darkness, chroma * 1.45);
    }
  }

  return { inkScore, normRgb };
}

/**
 * リアルタイム切り抜き・微調整セッション。
 * トリミング済みの画像に対してスライダーや消しゴム／もどすブラシを高速に反映する。
 */
export class CutoutSession {
  /**
   * @param {HTMLCanvasElement} sourceCanvas
   * @param {{ x: number, y: number, w: number, h: number }} cropRect 0..1 の正規化クロップ座標
   */
  constructor(sourceCanvas, cropRect) {
    const sx = Math.max(0, Math.round(cropRect.x * sourceCanvas.width));
    const sy = Math.max(0, Math.round(cropRect.y * sourceCanvas.height));
    const sw = Math.max(16, Math.round(cropRect.w * sourceCanvas.width));
    const sh = Math.max(16, Math.round(cropRect.h * sourceCanvas.height));

    const scale = Math.min(1, EDIT_MAX_DIM / Math.max(sw, sh));
    this.width = Math.max(16, Math.round(sw * scale));
    this.height = Math.max(16, Math.round(sh * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = this.width;
    workCanvas.height = this.height;
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, this.width, this.height);

    const imgData = ctx.getImageData(0, 0, this.width, this.height);
    this.originalData = new Uint8ClampedArray(imgData.data);

    const analysis = analyzePaperIllumination(this.originalData, this.width, this.height);
    this.inkScore = analysis.inkScore;
    this.normRgb = analysis.normRgb;

    // 手動補正マスク: 0=自動, -1=強制けしごむ, 1=強制もどす
    this.manualMask = new Int8Array(this.width * this.height);
    this.undoStack = [];

    this.threshold = 36; // 0..100 スライダー値（高いほど紙や影を強く抜く）
    this.removeInnerWhite = false;
    this.resultCanvas = document.createElement('canvas');
    this.resultCanvas.width = this.width;
    this.resultCanvas.height = this.height;
    this.resultCtx = this.resultCanvas.getContext('2d');

    // BFS 再利用バッファ
    this._queue = new Int32Array(this.width * this.height);
    this._bgMask = new Uint8Array(this.width * this.height);
    this._compVisited = new Uint8Array(this.width * this.height);

    this.recompute();
  }

  pushUndoSnapshot() {
    this.undoStack.push(new Int8Array(this.manualMask));
    if (this.undoStack.length > 20) {
      this.undoStack.shift();
    }
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    this.manualMask = this.undoStack.pop();
    this.recompute();
    return true;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  setThreshold(value) {
    this.threshold = Math.max(5, Math.min(95, Number(value)));
    this.recompute();
  }

  setRemoveInnerWhite(enabled) {
    this.removeInnerWhite = Boolean(enabled);
    this.recompute();
  }

  /**
   * ブラシストロークで手動けしごむ (-1) / もどす (+1) を適用
   */
  applyBrushStroke(x0, y0, x1, y1, radius, mode) {
    const val = mode === 'erase' ? -1 : 1;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(2, radius * 0.35)));
    const rSq = radius * radius;
    const w = this.width;
    const h = this.height;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      const minX = Math.max(0, Math.floor(cx - radius));
      const maxX = Math.min(w - 1, Math.ceil(cx + radius));
      const minY = Math.max(0, Math.floor(cy - radius));
      const maxY = Math.min(h - 1, Math.ceil(cy + radius));

      for (let y = minY; y <= maxY; y++) {
        const dy = y - cy;
        for (let x = minX; x <= maxX; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy <= rSq) {
            this.manualMask[y * w + x] = val;
          }
        }
      }
    }

    this.recompute();
  }

  /**
   * 現在のスライダー設定と手動補正マスクから透過画像を再生成する
   */
  recompute() {
    const w = this.width;
    const h = this.height;
    const total = w * h;
    const ink = this.inkScore;
    const bgMask = this._bgMask;
    const queue = this._queue;
    bgMask.fill(0);

    // スライダー(5..95)を inkScore しきい値(12..98)へマッピング
    const scoreCutoff = 8 + this.threshold * 0.95;

    if (this.removeInnerWhite) {
      // 「なかの白もぬく」ON：スコア未満の領域をすべて背景化
      for (let p = 0; p < total; p++) {
        if (ink[p] < scoreCutoff) {
          bgMask[p] = 1;
        }
      }
    } else {
      // 通常モード：外周（＋外周5%リング内の紙領域）からフラッドフィルで外側だけ背景化
      // これにより、輪郭線の中にある白い目玉・白いお腹を保護できる！
      let head = 0;
      let tail = 0;
      const ringMargin = Math.max(3, Math.floor(Math.min(w, h) * 0.04));

      const trySeed = (p) => {
        if (bgMask[p] === 0 && ink[p] < scoreCutoff) {
          bgMask[p] = 1;
          queue[tail++] = p;
        }
      };

      for (let y = 0; y < h; y++) {
        const isEdgeRow = y < ringMargin || y >= h - ringMargin;
        if (isEdgeRow) {
          for (let x = 0; x < w; x++) {
            trySeed(y * w + x);
          }
        } else {
          for (let x = 0; x < ringMargin; x++) {
            trySeed(y * w + x);
          }
          for (let x = w - ringMargin; x < w; x++) {
            trySeed(y * w + x);
          }
        }
      }

      while (head < tail) {
        const p = queue[head++];
        const px = p % w;
        const py = (p - px) / w;

        if (px > 0) trySeed(p - 1);
        if (px < w - 1) trySeed(p + 1);
        if (py > 0) trySeed(p - w);
        if (py < h - 1) trySeed(p + w);
      }

      // フォールバック：外周が机や暗い縁で囲まれていて背景がほぼ抜けなかった場合、
      // 画像内で最大の「紙らしい領域」を自動検出して背景として透過する
      if (tail < total * 0.05) {
        const visited = this._compVisited;
        visited.fill(0);
        let bestSeed = -1;
        let bestSize = 0;

        for (let start = 0; start < total; start++) {
          if (bgMask[start] === 1 || visited[start] === 1 || ink[start] >= scoreCutoff) continue;
          let cHead = 0;
          let cTail = 0;
          visited[start] = 1;
          queue[cTail++] = start;
          while (cHead < cTail) {
            const p = queue[cHead++];
            const px = p % w;
            const py = (p - px) / w;
            const pushPaper = (np) => {
              if (visited[np] === 0 && bgMask[np] === 0 && ink[np] < scoreCutoff) {
                visited[np] = 1;
                queue[cTail++] = np;
              }
            };
            if (px > 0) pushPaper(p - 1);
            if (px < w - 1) pushPaper(p + 1);
            if (py > 0) pushPaper(p - w);
            if (py < h - 1) pushPaper(p + w);
          }
          if (cTail > bestSize) {
            bestSize = cTail;
            bestSeed = start;
          }
        }

        if (bestSeed >= 0 && bestSize >= total * 0.08) {
          let fHead = 0;
          let fTail = 0;
          bgMask[bestSeed] = 1;
          queue[fTail++] = bestSeed;
          while (fHead < fTail) {
            const p = queue[fHead++];
            const px = p % w;
            const py = (p - px) / w;
            if (px > 0) { const np = p - 1; if (bgMask[np] === 0 && ink[np] < scoreCutoff) { bgMask[np] = 1; queue[fTail++] = np; } }
            if (px < w - 1) { const np = p + 1; if (bgMask[np] === 0 && ink[np] < scoreCutoff) { bgMask[np] = 1; queue[fTail++] = np; } }
            if (py > 0) { const np = p - w; if (bgMask[np] === 0 && ink[np] < scoreCutoff) { bgMask[np] = 1; queue[fTail++] = np; } }
            if (py < h - 1) { const np = p + w; if (bgMask[np] === 0 && ink[np] < scoreCutoff) { bgMask[np] = 1; queue[fTail++] = np; } }
          }
        }
      }
    }

    // 小さなゴミ（画面の0.25%未満の孤立した影・カス）を自動除去
    this.removeTinyIslands(bgMask, w, h);

    // 手動補正（けしごむ／もどす）を上書き適用
    for (let p = 0; p < total; p++) {
      const m = this.manualMask[p];
      if (m === -1) bgMask[p] = 1;
      else if (m === 1) bgMask[p] = 0;
    }

    // 出力 ImageData を合成（白バランス補正を少しだけ混ぜて発色を綺麗に＋境界をソフトフェザー）
    const out = this.resultCtx.createImageData(w, h);
    const outData = out.data;
    const orig = this.originalData;
    const norm = this.normRgb;
    const featherBand = 16;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const idx = p * 4;

        if (bgMask[p] === 1) {
          outData[idx + 3] = 0;
          continue;
        }

        // 元の自然な色味(60%) + 照明ムラ補正後の鮮やかな色味(40%)で水中で映える発色に
        const nIdx = p * 3;
        outData[idx] = Math.round(orig[idx] * 0.6 + norm[nIdx] * 0.4);
        outData[idx + 1] = Math.round(orig[idx + 1] * 0.6 + norm[nIdx + 1] * 0.4);
        outData[idx + 2] = Math.round(orig[idx + 2] * 0.6 + norm[nIdx + 2] * 0.4);

        let alpha = 255;

        // 手動復元でない境界ピクセルは白フチ軽減のため滑らかに半透明化
        if (this.manualMask[p] !== 1) {
          const touchesBg =
            (x > 0 && bgMask[p - 1] === 1) ||
            (x < w - 1 && bgMask[p + 1] === 1) ||
            (y > 0 && bgMask[p - w] === 1) ||
            (y < h - 1 && bgMask[p + w] === 1);

          if (touchesBg && ink[p] < scoreCutoff + featherBand) {
            const ratio = Math.max(0.18, Math.min(1, (ink[p] - scoreCutoff + 4) / (featherBand + 4)));
            alpha = Math.round(255 * ratio);
          }
        }

        outData[idx + 3] = alpha;
      }
    }

    this.resultCtx.putImageData(out, 0, 0);
  }

  /**
   * 紙のゴミや小さな影の島（総ピクセル数の0.2%未満かつ120px未満）を背景として除去する
   */
  removeTinyIslands(bgMask, w, h) {
    const total = w * h;
    const visited = this._compVisited;
    const queue = this._queue;
    visited.fill(0);

    const minKeepSize = Math.max(36, Math.min(260, Math.floor(total * 0.002)));
    const components = [];
    let largestSize = 0;

    for (let start = 0; start < total; start++) {
      if (bgMask[start] === 1 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      visited[start] = 1;
      queue[tail++] = start;

      while (head < tail) {
        const p = queue[head++];
        const px = p % w;
        const py = (p - px) / w;

        const tryPush = (np) => {
          if (bgMask[np] === 0 && visited[np] === 0) {
            visited[np] = 1;
            queue[tail++] = np;
          }
        };

        if (px > 0) tryPush(p - 1);
        if (px < w - 1) tryPush(p + 1);
        if (py > 0) tryPush(p - w);
        if (py < h - 1) tryPush(p + w);
      }

      if (tail > largestSize) largestSize = tail;
      if (tail < minKeepSize) {
        components.push(queue.slice(0, tail));
      }
    }

    // 最大のパーツが十分大きいときだけ小さなゴミを消去
    if (largestSize >= minKeepSize) {
      for (const comp of components) {
        for (let i = 0; i < comp.length; i++) {
          bgMask[comp[i]] = 1;
        }
      }
    }
  }

  /**
   * 切り抜き結果を余白トリミング＆長辺最大512pxの透過PNG Blobとして書き出す
   * @returns {Promise<{ blob: Blob, width: number, height: number }>}
   */
  async exportCutout() {
    const w = this.width;
    const h = this.height;
    const data = this.resultCtx.getImageData(0, 0, w, h).data;

    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let opaqueCount = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 24) {
          opaqueCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || opaqueCount < 80) {
      throw new Error('NO_DRAWING_FOUND');
    }

    const cropX = Math.max(0, minX - CROP_PADDING);
    const cropY = Math.max(0, minY - CROP_PADDING);
    const cropW = Math.min(w - cropX, maxX - minX + 1 + CROP_PADDING * 2);
    const cropH = Math.min(h - cropY, maxY - minY + 1 + CROP_PADDING * 2);

    const outScale = Math.min(1, EXPORT_MAX_DIM / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * outScale));
    const outH = Math.max(1, Math.round(cropH * outScale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(this.resultCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    const blob = await new Promise((resolve, reject) => {
      outCanvas.toBlob((res) => {
        if (res) resolve(res);
        else reject(new Error('画像データの生成に失敗しました'));
      }, 'image/png');
    });

    return { blob, width: outW, height: outH };
  }
}
