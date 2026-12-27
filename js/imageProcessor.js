const WORK_MAX_DIM = 1024;
const EXPORT_MAX_DIM = 512;
const CROP_PADDING = 6;

/**
 * 画像ファイルを読み込み、EXIFの回転を補正して描画可能なソースを返す
 * @param {File|Blob} file
 * @returns {Promise<{ source: ImageBitmap|HTMLImageElement, width: number, height: number, cleanup: () => void }>}
 */
async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // imageOrientation オプション未対応ブラウザ向けのフォールバック
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // HTMLImageElement へフォールバック
      }
    }
  }

  return new Promise((resolve, reject) => {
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
}

/**
 * RGB から輝度(0-255)と彩度(0-1)を計算する
 */
function rgbStats(r, g, b) {
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const sat = max === 0 ? 0 : (max - min) / max;
  return { lum, sat };
}

/**
 * 画像外周のピクセルから紙の背景色（代表色・輝度）を推定する
 */
function estimatePaperBackground(data, width, height) {
  const samples = [];
  const stepX = Math.max(1, Math.floor(width / 80));
  const stepY = Math.max(1, Math.floor(height / 80));
  const margin = Math.max(2, Math.floor(Math.min(width, height) * 0.02));

  const pushSample = (x, y) => {
    const idx = (y * width + x) * 4;
    const a = data[idx + 3];
    if (a < 20) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const { lum, sat } = rgbStats(r, g, b);
    samples.push({ r, g, b, lum, sat });
  };

  for (let x = 0; x < width; x += stepX) {
    pushSample(x, margin);
    pushSample(x, height - 1 - margin);
  }
  for (let y = 0; y < height; y += stepY) {
    pushSample(margin, y);
    pushSample(width - 1 - margin, y);
  }

  if (samples.length === 0) {
    return { r: 245, g: 245, b: 245, lum: 245 };
  }

  // 低彩度（白〜クリーム〜薄いグレーの紙）サンプルを優先し、上位の明るい領域を基準にする
  const lowSat = samples.filter((s) => s.sat < 0.28);
  const pool = lowSat.length >= samples.length * 0.25 ? lowSat : samples;
  pool.sort((a, b) => a.lum - b.lum);

  // 上位 50%〜90% の平均を紙の基準色とする（机の暗い影や極端な白飛びを除外）
  const start = Math.floor(pool.length * 0.45);
  const end = Math.max(start + 1, Math.floor(pool.length * 0.92));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = start; i < end; i++) {
    sumR += pool[i].r;
    sumG += pool[i].g;
    sumB += pool[i].b;
    count++;
  }

  const r = sumR / count;
  const g = sumG / count;
  const b = sumB / count;
  const { lum } = rgbStats(r, g, b);
  return { r, g, b, lum };
}

/**
 * 外周からの連結塗りつぶし（フラッドフィル）で背景を透過する。
 * 輪郭線の内側にある白い目玉・白いお腹が透過されにくい設計。
 */
function removePaperBackground(imageData, options = {}) {
  const { width, height, data } = imageData;
  const total = width * height;
  const sensitivity = options.sensitivity ?? 1.0; // Phase 2 でスライダー連動可能

  const bg = estimatePaperBackground(data, width, height);

  // 紙色との色味差・明るさ許容値
  const maxRgbDistSq = (54 * sensitivity) ** 2;
  const minPaperLum = Math.max(95, bg.lum * (0.64 / sensitivity));
  const maxPaperSat = Math.min(0.32, 0.21 * sensitivity);
  const maxChromaShift = 38 * sensitivity;
  const maxStepDiffSq = (26 * sensitivity) ** 2;

  const isPaperLike = (idx) => {
    const a = data[idx + 3];
    if (a < 25) return true;

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const dr = r - bg.r;
    const dg = g - bg.g;
    const db = b - bg.b;
    const distSq = dr * dr + dg * dg + db * db;
    if (distSq <= maxRgbDistSq) return true;

    // 影で少し暗くなった紙の領域を判定（彩度が低く、紙の色味比率から大きくズレていない）
    const { lum, sat } = rgbStats(r, g, b);
    if (lum >= minPaperLum && sat <= maxPaperSat) {
      const meanDelta = (dr + dg + db) / 3;
      const chromaShift =
        Math.abs(dr - meanDelta) + Math.abs(dg - meanDelta) + Math.abs(db - meanDelta);
      if (chromaShift <= maxChromaShift) {
        return true;
      }
    }
    return false;
  };

  // 0 = 未訪問, 1 = 背景と確定
  const mask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x, y) => {
    const p = y * width + x;
    if (mask[p] !== 0) return;
    if (isPaperLike(p * 4)) {
      mask[p] = 1;
      queue[tail++] = p;
    }
  };

  // 画像の4辺すべてをシード候補として登録
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  // BFS フラッドフィル（4近傍）
  while (head < tail) {
    const p = queue[head++];
    const px = p % width;
    const py = (p - px) / width;
    const pIdx = p * 4;
    const pr = data[pIdx];
    const pg = data[pIdx + 1];
    const pb = data[pIdx + 2];

    const checkNeighbor = (nx, ny) => {
      const np = ny * width + nx;
      if (mask[np] !== 0) return;
      const nIdx = np * 4;
      if (!isPaperLike(nIdx)) return;

      // 急激な色の変化（濃い輪郭線との境界）をまたがないようにする
      const nr = data[nIdx];
      const ng = data[nIdx + 1];
      const nb = data[nIdx + 2];
      const stepSq = (nr - pr) ** 2 + (ng - pg) ** 2 + (nb - pb) ** 2;
      if (stepSq <= maxStepDiffSq || data[nIdx + 3] < 25) {
        mask[np] = 1;
        queue[tail++] = np;
      }
    };

    if (px > 0) checkNeighbor(px - 1, py);
    if (px < width - 1) checkNeighbor(px + 1, py);
    if (py > 0) checkNeighbor(px, py - 1);
    if (py < height - 1) checkNeighbor(px, py + 1);
  }

  // 孤立した1pxノイズの簡易除去（周囲8近傍のうち7つ以上が背景なら背景化）
  const cleaned = new Uint8Array(mask);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (mask[p] === 1) continue;
      let bgNeighbors = 0;
      bgNeighbors += mask[p - width - 1] + mask[p - width] + mask[p - width + 1];
      bgNeighbors += mask[p - 1] + mask[p + 1];
      bgNeighbors += mask[p + width - 1] + mask[p + width] + mask[p + width + 1];
      if (bgNeighbors >= 7) {
        cleaned[p] = 1;
      }
    }
  }

  // 背景マスク適用 ＋ 輪郭1pxの白フチ軽減（ソフトフェザー）
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p * 4;
      if (cleaned[p] === 1) {
        data[idx + 3] = 0;
        continue;
      }

      // 境界ピクセル（背景に隣接する前景）をチェック
      const touchesBg =
        (x > 0 && cleaned[p - 1] === 1) ||
        (x < width - 1 && cleaned[p + 1] === 1) ||
        (y > 0 && cleaned[p - width] === 1) ||
        (y < height - 1 && cleaned[p + width] === 1);

      if (touchesBg) {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const { lum, sat } = rgbStats(r, g, b);
        const dist = Math.hypot(r - bg.r, g - bg.g, b - bg.b);
        // 紙に近い白フチなら半透明にして馴染ませる
        if (sat < 0.24 && lum > bg.lum * 0.72 && dist < 90) {
          const factor = Math.max(0.15, Math.min(1, (dist - 30) / 60));
          data[idx + 3] = Math.round(data[idx + 3] * factor);
        }
      }
    }
  }

  return cleaned;
}

/**
 * 透過済み ImageData から前景の最小外接矩形（バウンディングボックス）を求める
 */
function findForegroundBounds(imageData) {
  const { width, height, data } = imageData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let opaqueCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 24) {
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

/**
 * 撮影した画像ファイルを「背景透過・余白トリミング・長辺512px以下」の PNG Blob に変換する
 * @param {File|Blob} file
 * @param {{ sensitivity?: number }} [options]
 * @returns {Promise<{ blob: Blob, width: number, height: number }>}
 */
export async function processDrawingFile(file, options = {}) {
  const loaded = await loadImageSource(file);

  try {
    // 1. 処理用に適度な解像度へ縮小（高速化・メモリ節約）
    const scale = Math.min(1, WORK_MAX_DIM / Math.max(loaded.width, loaded.height));
    const workW = Math.max(1, Math.round(loaded.width * scale));
    const workH = Math.max(1, Math.round(loaded.height * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = workW;
    workCanvas.height = workH;
    const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    workCtx.drawImage(loaded.source, 0, 0, workW, workH);

    // 2. 紙の背景を自動透過
    const imageData = workCtx.getImageData(0, 0, workW, workH);
    removePaperBackground(imageData, options);
    workCtx.putImageData(imageData, 0, 0);

    // 3. 余白をトリミング
    const bounds = findForegroundBounds(imageData);
    const minArea = Math.max(120, workW * workH * 0.002);
    if (bounds.maxX < bounds.minX || bounds.opaqueCount < minArea) {
      throw new Error('NO_DRAWING_FOUND');
    }

    const cropX = Math.max(0, bounds.minX - CROP_PADDING);
    const cropY = Math.max(0, bounds.minY - CROP_PADDING);
    const cropW = Math.min(workW - cropX, bounds.maxX - bounds.minX + 1 + CROP_PADDING * 2);
    const cropH = Math.min(workH - cropY, bounds.maxY - bounds.minY + 1 + CROP_PADDING * 2);

    // 4. 保存用に長辺最大 512px にリサイズ
    const outScale = Math.min(1, EXPORT_MAX_DIM / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * outScale));
    const outH = Math.max(1, Math.round(cropH * outScale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    // 5. 透過 PNG Blob として書き出し
    const blob = await new Promise((resolve, reject) => {
      outCanvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('画像データの生成に失敗しました'));
      }, 'image/png');
    });

    return { blob, width: outW, height: outH };
  } finally {
    loaded.cleanup();
  }
}
