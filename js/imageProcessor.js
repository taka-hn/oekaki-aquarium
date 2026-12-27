const SOURCE_MAX_DIM = 1400;
const EDIT_MAX_DIM = 560;
const EXPORT_MAX_DIM = 512;
const CROP_PADDING = 8;

const TINT_PRESETS = {
  none: null,
  coral: [255, 172, 138],
  yellow: [255, 232, 126],
  mint: [148, 238, 206],
  sky: [150, 218, 255],
  pink: [255, 184, 218],
};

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
 * 写真の中から「白い紙（画用紙・ノート）」の領域を自動検出し、
 * 周りに映り込んだ机やテーブルを自動で除外した正規化クロップ座標 (0..1) を返す。
 * これによりユーザーの手動トリミングなしで一発切り抜きが可能になる。
 * @param {HTMLCanvasElement} sourceCanvas
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function autoDetectPaperCrop(sourceCanvas) {
  const maxDetectDim = 240;
  const scale = Math.min(1, maxDetectDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(16, Math.round(sourceCanvas.width * scale));
  const h = Math.max(16, Math.round(sourceCanvas.height * scale));

  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const total = w * h;
  const lum = new Float32Array(total);
  const sat = new Float32Array(total);
  const lowSatLums = [];

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const s = mx === 0 ? 0 : (mx - mn) / mx;
    lum[p] = l;
    sat[p] = s;
    if (s < 0.38 && (p & 1) === 0) {
      lowSatLums.push(l);
    }
  }

  if (lowSatLums.length < 30) {
    return { x: 0.03, y: 0.03, w: 0.94, h: 0.94 };
  }

  lowSatLums.sort((a, b) => a - b);
  const paperPeak = lowSatLums[Math.floor(lowSatLums.length * 0.8)];
  const paperMinLum = paperPeak * 0.62;

  const isPaper = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (sat[p] < 0.38 && lum[p] >= paperMinLum) {
      isPaper[p] = 1;
    }
  }

  // 最大の連結した「紙領域」を抽出
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let bestPixels = null;
  let bestSize = 0;

  for (let s = 0; s < total; s++) {
    if (isPaper[s] === 0 || visited[s] === 1) continue;
    let head = 0;
    let tail = 0;
    visited[s] = 1;
    queue[tail++] = s;

    while (head < tail) {
      const p = queue[head++];
      const px = p % w;
      const py = (p - px) / w;
      if (px > 0 && isPaper[p - 1] === 1 && visited[p - 1] === 0) { visited[p - 1] = 1; queue[tail++] = p - 1; }
      if (px < w - 1 && isPaper[p + 1] === 1 && visited[p + 1] === 0) { visited[p + 1] = 1; queue[tail++] = p + 1; }
      if (py > 0 && isPaper[p - w] === 1 && visited[p - w] === 0) { visited[p - w] = 1; queue[tail++] = p - w; }
      if (py < h - 1 && isPaper[p + w] === 1 && visited[p + w] === 0) { visited[p + w] = 1; queue[tail++] = p + w; }
    }

    if (tail > bestSize) {
      bestSize = tail;
      bestPixels = queue.slice(0, tail);
    }
  }

  if (!bestPixels || bestSize < total * 0.14) {
    return { x: 0.03, y: 0.03, w: 0.94, h: 0.94 };
  }

  // 各行・各列での紙ピクセル分布から、斜め映り込みや細長いノイズ端を除外した安定した紙矩形を算出
  const rowCounts = new Int32Array(h);
  const colCounts = new Int32Array(w);
  for (let i = 0; i < bestPixels.length; i++) {
    const p = bestPixels[i];
    const px = p % w;
    const py = (p - px) / w;
    rowCounts[py]++;
    colCounts[px]++;
  }

  let maxRow = 0;
  let maxCol = 0;
  for (let y = 0; y < h; y++) if (rowCounts[y] > maxRow) maxRow = rowCounts[y];
  for (let x = 0; x < w; x++) if (colCounts[x] > maxCol) maxCol = colCounts[x];

  const minRowKeep = Math.max(4, Math.floor(maxRow * 0.35));
  const minColKeep = Math.max(4, Math.floor(maxCol * 0.35));

  let minY = 0;
  while (minY < h - 1 && rowCounts[minY] < minRowKeep) minY++;
  let maxY = h - 1;
  while (maxY > minY && rowCounts[maxY] < minRowKeep) maxY--;
  let minX = 0;
  while (minX < w - 1 && colCounts[minX] < minColKeep) minX++;
  let maxX = w - 1;
  while (maxX > minX && colCounts[maxX] < minColKeep) maxX--;

  // 紙のフチの影を 3% だけ内側に削る
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < w * 0.25 || bh < h * 0.25) {
    return { x: 0.03, y: 0.03, w: 0.94, h: 0.94 };
  }

  const insetX = Math.max(2, Math.round(bw * 0.03));
  const insetY = Math.max(2, Math.round(bh * 0.03));
  const x0 = Math.min(w - 8, minX + insetX) / w;
  const y0 = Math.min(h - 8, minY + insetY) / h;
  const x1 = Math.max(minX + insetX + 8, maxX - insetX) / w;
  const y1 = Math.max(minY + insetY + 8, maxY - insetY) / h;

  return {
    x: Math.max(0, x0),
    y: Math.max(0, y0),
    w: Math.max(0.2, Math.min(1 - x0, x1 - x0)),
    h: Math.max(0.2, Math.min(1 - y0, y1 - y0)),
  };
}

/**
 * 2パス Chamfer 距離変換による高速・真円に近い膨張 (isDilate=true) / 収縮 (isDilate=false)
 */
function morphCircular(fg, w, h, radius, isDilate, dst, distBuf) {
  const total = w * h;
  const inf = 1e6;
  const targetVal = isDilate ? 1 : 0;

  for (let i = 0; i < total; i++) {
    distBuf[i] = fg[i] === targetVal ? 0 : inf;
  }

  // Forward pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      let d = distBuf[p];
      if (d === 0) continue;
      if (x > 0) {
        const c = distBuf[p - 1] + 1;
        if (c < d) d = c;
      }
      if (y > 0) {
        const up = p - w;
        const c = distBuf[up] + 1;
        if (c < d) d = c;
        if (x > 0) {
          const cd = distBuf[up - 1] + 1.414;
          if (cd < d) d = cd;
        }
        if (x < w - 1) {
          const cd = distBuf[up + 1] + 1.414;
          if (cd < d) d = cd;
        }
      }
      distBuf[p] = d;
    }
  }

  // Backward pass
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const p = row + x;
      let d = distBuf[p];
      if (x < w - 1) {
        const c = distBuf[p + 1] + 1;
        if (c < d) d = c;
      }
      if (y < h - 1) {
        const dn = p + w;
        const c = distBuf[dn] + 1;
        if (c < d) d = c;
        if (x < w - 1) {
          const cd = distBuf[dn + 1] + 1.414;
          if (cd < d) d = cd;
        }
        if (x > 0) {
          const cd = distBuf[dn - 1] + 1.414;
          if (cd < d) d = cd;
        }
      }
      distBuf[p] = d;
      if (isDilate) {
        dst[p] = d <= radius ? 1 : 0;
      } else {
        dst[p] = d > radius ? 1 : 0;
      }
    }
  }
}

/**
 * ローカル照明ムラ正規化 ＋ 積分画像ハイパスによる鉛筆線検出
 */
function analyzePaperIllumination(srcData, width, height) {
  const gridCols = 10;
  const gridRows = 10;
  const tileW = width / gridCols;
  const tileH = height / gridRows;

  const gridR = new Float32Array(gridCols * gridRows);
  const gridG = new Float32Array(gridCols * gridRows);
  const gridB = new Float32Array(gridCols * gridRows);
  const gridConf = new Float32Array(gridCols * gridRows);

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
          if (sat < 0.34) lowSatSamples.push(item);
        }
      }

      const pool = lowSatSamples.length >= 4 ? lowSatSamples : allLums;
      const gIdx = gy * gridCols + gx;
      if (pool.length === 0) {
        gridR[gIdx] = 240; gridG[gIdx] = 240; gridB[gIdx] = 240; gridConf[gIdx] = 0;
        continue;
      }

      pool.sort((a, b) => a.lum - b.lum);
      const pIdx = Math.min(pool.length - 1, Math.floor(pool.length * 0.88));
      const start = Math.max(0, pIdx - 2);
      const end = Math.min(pool.length, pIdx + 3);

      let sr = 0, sg = 0, sb = 0;
      for (let i = start; i < end; i++) {
        sr += pool[i].r; sg += pool[i].g; sb += pool[i].b;
      }
      const cnt = end - start;
      gridR[gIdx] = sr / cnt;
      gridG[gIdx] = sg / cnt;
      gridB[gIdx] = sb / cnt;
      const lum = 0.299 * gridR[gIdx] + 0.587 * gridG[gIdx] + 0.114 * gridB[gIdx];
      gridConf[gIdx] = lum > 80 ? 1.0 : 0.15;
    }
  }

  for (let pass = 0; pass < 3; pass++) {
    const nextR = new Float32Array(gridR);
    const nextG = new Float32Array(gridG);
    const nextB = new Float32Array(gridB);
    const nextC = new Float32Array(gridConf);

    for (let gy = 0; gy < gridRows; gy++) {
      for (let gx = 0; gx < gridCols; gx++) {
        let wr = 0, wg = 0, wb = 0, wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = gy + dy;
          if (ny < 0 || ny >= gridRows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gridCols) continue;
            const nIdx = ny * gridCols + nx;
            const w = (gridConf[nIdx] + 0.05) * (dx === 0 && dy === 0 ? 1.5 : 1.0);
            wr += gridR[nIdx] * w; wg += gridG[nIdx] * w; wb += gridB[nIdx] * w;
            wSum += w;
          }
        }
        const idx = gy * gridCols + gx;
        nextR[idx] = wr / wSum; nextG[idx] = wg / wSum; nextB[idx] = wb / wSum;
        nextC[idx] = Math.min(1, gridConf[idx] + 0.25);
      }
    }
    gridR.set(nextR); gridG.set(nextG); gridB.set(nextB); gridConf.set(nextC);
  }

  const total = width * height;
  const normRgb = new Uint8ClampedArray(total * 3);
  const normLumArr = new Float32Array(total);
  const chromaArr = new Float32Array(total);

  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tileH - 0.5;
    const gy0 = Math.max(0, Math.min(gridRows - 1, Math.floor(fy)));
    const gy1 = Math.min(gridRows - 1, gy0 + 1);
    const ty = Math.max(0, Math.min(1, fy - gy0));

    let rowSum = 0;
    const iRowOff = (y + 1) * stride;
    const iPrevOff = y * stride;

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

      const paperR = Math.max(45, gridR[i00] * w00 + gridR[i10] * w10 + gridR[i01] * w01 + gridR[i11] * w11);
      const paperG = Math.max(45, gridG[i00] * w00 + gridG[i10] * w10 + gridG[i01] * w01 + gridG[i11] * w11);
      const paperB = Math.max(45, gridB[i00] * w00 + gridB[i10] * w10 + gridB[i01] * w01 + gridB[i11] * w11);

      const p = y * width + x;
      const idx = p * 4;
      const nr = Math.min(255, (srcData[idx] / paperR) * 255);
      const ng = Math.min(255, (srcData[idx + 1] / paperG) * 255);
      const nb = Math.min(255, (srcData[idx + 2] / paperB) * 255);

      const nIdx = p * 3;
      normRgb[nIdx] = nr;
      normRgb[nIdx + 1] = ng;
      normRgb[nIdx + 2] = nb;

      const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      normLumArr[p] = lum;

      const maxN = nr > ng ? (nr > nb ? nr : nb) : (ng > nb ? ng : nb);
      const minN = nr < ng ? (nr < nb ? nr : nb) : (ng < nb ? ng : nb);
      chromaArr[p] = maxN - minN;

      rowSum += lum;
      integral[iRowOff + x + 1] = integral[iPrevOff + x + 1] + rowSum;
    }
  }

  const inkScore = new Float32Array(total);
  const lineDropArr = new Float32Array(total);
  const rad = 7;

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(height, y + rad + 1);
    const off0 = y0 * stride;
    const off1 = y1 * stride;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(width, x + rad + 1);
      const area = (x1 - x0) * (y1 - y0);
      const localMean = (integral[off1 + x1] - integral[off0 + x1] - integral[off1 + x0] + integral[off0 + x0]) / area;

      const p = y * width + x;
      const lum = normLumArr[p];
      const lineDrop = Math.max(0, localMean - lum);
      lineDropArr[p] = lineDrop;

      const darkness = Math.max(0, 255 - lum);
      const chroma = chromaArr[p];
      inkScore[p] = Math.max(darkness * 1.12, chroma * 1.55, lineDrop * 2.15);
    }
  }

  return { inkScore, normRgb, normLumArr, chromaArr, lineDropArr };
}

/**
 * ゼロ手間・一発自動切り抜き ＋ 必要時のみ微調整できるセッションクラス
 */
export class CutoutSession {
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
    this.normLumArr = analysis.normLumArr;
    this.chromaArr = analysis.chromaArr;
    this.lineDropArr = analysis.lineDropArr;

    // 自由なぞり（ラッソ）用のくっきり下絵キャンバス
    this.guideCanvas = document.createElement('canvas');
    this.guideCanvas.width = this.width;
    this.guideCanvas.height = this.height;
    this.buildGuideCanvas();

    const total = this.width * this.height;
    this.manualMask = new Int8Array(total);
    this.lassoMask = null;
    this.undoStack = [];

    this.threshold = 36; // デフォルト最適値（鉛筆・クレヨン両対応）
    this.removeInnerWhite = false;
    this.enhanceClean = true;
    this.tintKey = 'none';

    this.resultCanvas = document.createElement('canvas');
    this.resultCanvas.width = this.width;
    this.resultCanvas.height = this.height;
    this.resultCtx = this.resultCanvas.getContext('2d');

    // 円形クロージング用パディング付きバッファ
    this.closeRadius = Math.max(14, Math.min(28, Math.round(Math.max(this.width, this.height) * 0.058)));
    this.pad = this.closeRadius + 3;
    this.pw = this.width + this.pad * 2;
    this.ph = this.height + this.pad * 2;
    const pTotal = this.pw * this.ph;

    this._bgMask = new Uint8Array(total);
    this._inkMask = new Uint8Array(total);
    this._inkPad = new Uint8Array(total);
    this._distSmall = new Float32Array(total);
    this._compVisited = new Uint8Array(total);
    this._smallQueue = new Int32Array(total);

    this._paddedInk = new Uint8Array(pTotal);
    this._paddedDilated = new Uint8Array(pTotal);
    this._paddedOuterBg = new Uint8Array(pTotal);
    this._paddedFilled = new Uint8Array(pTotal);
    this._paddedEroded = new Uint8Array(pTotal);
    this._paddedDist = new Float32Array(pTotal);
    this._paddedQueue = new Int32Array(pTotal);

    this.recompute();
  }

  buildGuideCanvas() {
    const ctx = this.guideCanvas.getContext('2d');
    const img = ctx.createImageData(this.width, this.height);
    const out = img.data;
    const total = this.width * this.height;
    for (let p = 0; p < total; p++) {
      const nIdx = p * 3;
      const idx = p * 4;
      out[idx] = this.normRgb[nIdx];
      out[idx + 1] = this.normRgb[nIdx + 1];
      out[idx + 2] = this.normRgb[nIdx + 2];
      out[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  pushUndoSnapshot() {
    this.undoStack.push({
      manualMask: new Int8Array(this.manualMask),
      lassoMask: this.lassoMask ? new Uint8Array(this.lassoMask) : null,
    });
    if (this.undoStack.length > 20) this.undoStack.shift();
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const snap = this.undoStack.pop();
    this.manualMask = snap.manualMask;
    this.lassoMask = snap.lassoMask;
    this.recompute();
    return true;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  setThreshold(value) {
    this.threshold = Math.max(8, Math.min(92, Number(value)));
    this.recompute();
  }

  setRemoveInnerWhite(enabled) {
    this.removeInnerWhite = Boolean(enabled);
    this.recompute();
  }

  setEnhanceClean(enabled) {
    this.enhanceClean = Boolean(enabled);
    this.recompute();
  }

  setTint(tintKey) {
    this.tintKey = Object.prototype.hasOwnProperty.call(TINT_PRESETS, tintKey) ? tintKey : 'none';
    this.recompute();
  }

  applyLassoPolygon(points) {
    if (!points || points.length < 5) return false;
    this.pushUndoSnapshot();

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = this.width;
    maskCanvas.height = this.height;
    const mctx = maskCanvas.getContext('2d');
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) mctx.lineTo(points[i].x, points[i].y);
    mctx.closePath();
    mctx.fill();

    const data = mctx.getImageData(0, 0, this.width, this.height).data;
    const mask = new Uint8Array(this.width * this.height);
    let insideCount = 0;
    for (let p = 0; p < mask.length; p++) {
      if (data[p * 4 + 3] > 128) {
        mask[p] = 1;
        insideCount++;
      }
    }

    if (insideCount < 80) {
      this.undoStack.pop();
      return false;
    }

    this.lassoMask = mask;
    this.manualMask.fill(0);
    this.recompute();
    return true;
  }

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

  recompute() {
    const w = this.width;
    const h = this.height;
    const total = w * h;
    const ink = this.inkScore;
    const bgMask = this._bgMask;
    bgMask.fill(0);

    const scoreCutoff = 10 + this.threshold * 0.9;

    if (this.lassoMask) {
      for (let p = 0; p < total; p++) {
        bgMask[p] = this.lassoMask[p] === 1 ? 0 : 1;
      }
      if (this.removeInnerWhite) {
        for (let p = 0; p < total; p++) {
          if (bgMask[p] === 0 && ink[p] < scoreCutoff) bgMask[p] = 1;
        }
      }
    } else if (this.removeInnerWhite) {
      for (let p = 0; p < total; p++) {
        bgMask[p] = ink[p] < scoreCutoff ? 1 : 0;
      }
      this.keepMainComponents(bgMask, w, h, 0.008);
    } else {
      // ★ パディング付き円形クロージングによる自動一発切り抜き
      // 鉛筆の薄い線や「開いたしっぽ」でも穴が開かず、輪郭ぴったりに切り抜く！
      const inkMask = this._inkMask;
      for (let p = 0; p < total; p++) {
        inkMask[p] = ink[p] >= scoreCutoff ? 1 : 0;
      }

      // 孤立1pxノイズを軽く除去
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const p = row + x;
          if (inkMask[p] === 0) continue;
          const n =
            inkMask[p - w - 1] + inkMask[p - w] + inkMask[p - w + 1] +
            inkMask[p - 1] + inkMask[p + 1] +
            inkMask[p + w - 1] + inkMask[p + w] + inkMask[p + w + 1];
          if (n < 2) inkMask[p] = 0;
        }
      }

      // 1) 周囲に透明余白パディングを足したバッファへコピー（画像端に絵が近くても綺麗に閉じる）
      const pad = this.pad;
      const pw = this.pw;
      const ph = this.ph;
      const pTotal = pw * ph;
      const paddedInk = this._paddedInk;
      paddedInk.fill(0);

      for (let y = 0; y < h; y++) {
        const srcRow = y * w;
        const dstRow = (y + pad) * pw + pad;
        for (let x = 0; x < w; x++) {
          paddedInk[dstRow + x] = inkMask[srcRow + x];
        }
      }

      // 2) 円形膨張で輪郭の大きなすき間（開いたしっぽ・ヒレ等）を完全に閉じる
      const dilated = this._paddedDilated;
      morphCircular(paddedInk, pw, ph, this.closeRadius, true, dilated, this._paddedDist);

      // 3) パディング外周（確実に0の領域）からフラッドフィルで外側だけマーク
      const outerBg = this._paddedOuterBg;
      const queue = this._paddedQueue;
      outerBg.fill(0);
      let head = 0;
      let tail = 0;
      outerBg[0] = 1;
      queue[tail++] = 0;

      while (head < tail) {
        const p = queue[head++];
        const px = p % pw;
        const py = (p - px) / pw;
        if (px > 0 && outerBg[p - 1] === 0 && dilated[p - 1] === 0) { outerBg[p - 1] = 1; queue[tail++] = p - 1; }
        if (px < pw - 1 && outerBg[p + 1] === 0 && dilated[p + 1] === 0) { outerBg[p + 1] = 1; queue[tail++] = p + 1; }
        if (py > 0 && outerBg[p - pw] === 0 && dilated[p - pw] === 0) { outerBg[p - pw] = 1; queue[tail++] = p - pw; }
        if (py < ph - 1 && outerBg[p + pw] === 0 && dilated[p + pw] === 0) { outerBg[p + pw] = 1; queue[tail++] = p + pw; }
      }

      // 4) 塗りつぶされた内側 (!outerBg) を同じ半径だけ円形収縮して元の輪郭にピタッと戻す
      const filled = this._paddedFilled;
      for (let i = 0; i < pTotal; i++) {
        filled[i] = outerBg[i] === 0 ? 1 : 0;
      }

      const eroded = this._paddedEroded;
      morphCircular(filled, pw, ph, Math.max(1, this.closeRadius - 1.5), false, eroded, this._paddedDist);

      // 5) 元の線 (+2px) と合成して、尖ったヒレやしっぽの先も欠けずに残す
      const inkPad = this._inkPad;
      morphCircular(inkMask, w, h, 2.0, true, inkPad, this._distSmall);

      for (let y = 0; y < h; y++) {
        const dstRow = y * w;
        const srcRow = (y + pad) * pw + pad;
        for (let x = 0; x < w; x++) {
          const p = dstRow + x;
          const isFg = eroded[srcRow + x] === 1 || inkPad[p] === 1;
          bgMask[p] = isFg ? 0 : 1;
        }
      }

      // 6) メインの生き物本体を残し、端に残った小さな影・ゴミを自動除去
      this.keepMainComponents(bgMask, w, h, 0.08);
    }

    // 手動けしごむ／もどすブラシの反映
    for (let p = 0; p < total; p++) {
      const m = this.manualMask[p];
      if (m === -1) bgMask[p] = 1;
      else if (m === 1) bgMask[p] = 0;
    }

    this.renderOutputCanvas(bgMask, scoreCutoff);
  }

  /**
   * 最大パーツとその一定割合以上のパーツだけを残し、細かいゴミ・影のカケラを除去する
   */
  keepMainComponents(bgMask, w, h, minRatioOfLargest) {
    const total = w * h;
    const visited = this._compVisited;
    const queue = this._smallQueue;
    visited.fill(0);

    const comps = [];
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
        if (px > 0 && bgMask[p - 1] === 0 && visited[p - 1] === 0) { visited[p - 1] = 1; queue[tail++] = p - 1; }
        if (px < w - 1 && bgMask[p + 1] === 0 && visited[p + 1] === 0) { visited[p + 1] = 1; queue[tail++] = p + 1; }
        if (py > 0 && bgMask[p - w] === 0 && visited[p - w] === 0) { visited[p - w] = 1; queue[tail++] = p - w; }
        if (py < h - 1 && bgMask[p + w] === 0 && visited[p + w] === 0) { visited[p + w] = 1; queue[tail++] = p + w; }
      }

      if (tail > largestSize) largestSize = tail;
      comps.push({ size: tail, pixels: queue.slice(0, tail) });
    }

    if (largestSize < 80) return;

    const minKeep = Math.max(60, largestSize * minRatioOfLargest);
    for (const comp of comps) {
      if (comp.size < minKeep) {
        const pxList = comp.pixels;
        for (let i = 0; i < pxList.length; i++) {
          bgMask[pxList[i]] = 1;
        }
      }
    }
  }

  renderOutputCanvas(bgMask, scoreCutoff) {
    const w = this.width;
    const h = this.height;
    const out = this.resultCtx.createImageData(w, h);
    const outData = out.data;
    const orig = this.originalData;
    const norm = this.normRgb;
    const lumArr = this.normLumArr;
    const chromaArr = this.chromaArr;
    const lineDropArr = this.lineDropArr;
    const ink = this.inkScore;
    const tint = TINT_PRESETS[this.tintKey];

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        const idx = p * 4;

        if (bgMask[p] === 1) {
          outData[idx + 3] = 0;
          continue;
        }

        const nIdx = p * 3;
        let r;
        let g;
        let b;

        if (this.enhanceClean) {
          r = norm[nIdx];
          g = norm[nIdx + 1];
          b = norm[nIdx + 2];

          const lum = lumArr[p];
          const chroma = chromaArr[p];
          const lineDrop = lineDropArr[p];

          if (chroma > 22) {
            const satBoost = 1.28;
            r = Math.max(0, Math.min(255, lum + (r - lum) * satBoost)) * 0.94;
            g = Math.max(0, Math.min(255, lum + (g - lum) * satBoost)) * 0.94;
            b = Math.max(0, Math.min(255, lum + (b - lum) * satBoost)) * 0.94;
          } else {
            const strokeStrength = Math.max(255 - lum, lineDrop * 2.1);
            if (strokeStrength > scoreCutoff * 0.72) {
              const excess = Math.min(1, (strokeStrength - scoreCutoff * 0.55) / 78);
              const mul = Math.max(0.12, 1 - excess * 0.86);
              r *= mul;
              g *= mul;
              b *= mul;
            } else {
              r = r * 0.25 + 253 * 0.75;
              g = g * 0.25 + 254 * 0.75;
              b = b * 0.25 + 255 * 0.75;
            }
          }
        } else {
          r = orig[idx];
          g = orig[idx + 1];
          b = orig[idx + 2];
        }

        if (tint) {
          r = (r * tint[0]) / 255;
          g = (g * tint[1]) / 255;
          b = (b * tint[2]) / 255;
        }

        outData[idx] = Math.max(0, Math.min(255, Math.round(r)));
        outData[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        outData[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));

        let alpha = 255;
        if (this.manualMask[p] !== 1) {
          let bgAdj = 0;
          if (x > 0 && bgMask[p - 1] === 1) bgAdj++;
          if (x < w - 1 && bgMask[p + 1] === 1) bgAdj++;
          if (y > 0 && bgMask[p - w] === 1) bgAdj++;
          if (y < h - 1 && bgMask[p + w] === 1) bgAdj++;
          if (bgAdj >= 2 && ink[p] < scoreCutoff + 18) {
            alpha = 185;
          }
        }
        outData[idx + 3] = alpha;
      }
    }

    this.resultCtx.putImageData(out, 0, 0);
  }

  /**
   * 切り抜き結果のトリミング済み矩形を取得してプレビューや書き出しに使う
   */
  findTightBounds() {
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

    return { minX, minY, maxX, maxY, opaqueCount };
  }

  async exportCutout() {
    const w = this.width;
    const h = this.height;
    const bounds = this.findTightBounds();

    if (bounds.maxX < bounds.minX || bounds.opaqueCount < 80) {
      throw new Error('NO_DRAWING_FOUND');
    }

    const cropX = Math.max(0, bounds.minX - CROP_PADDING);
    const cropY = Math.max(0, bounds.minY - CROP_PADDING);
    const cropW = Math.min(w - cropX, bounds.maxX - bounds.minX + 1 + CROP_PADDING * 2);
    const cropH = Math.min(h - cropY, bounds.maxY - bounds.minY + 1 + CROP_PADDING * 2);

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
