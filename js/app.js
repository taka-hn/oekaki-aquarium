import {
  addCreature,
  clearAllCreatures,
  getAllCreatures,
  requestPersistentStorage,
} from './db.js';
import { loadNormalizedSourceCanvas } from './imageProcessor.js';
import { CutoutEditor } from './cropEditor.js';
import { LaunchStage } from './launchStage.js';
import { AquariumEngine, createSwimProfile } from './aquarium.js';

const elements = {
  appShell: document.getElementById('app-shell'),
  canvas: document.getElementById('aquarium-canvas'),
  creatureCount: document.getElementById('creature-count'),
  emptyGuide: document.getElementById('empty-guide'),
  cameraInput: document.getElementById('camera-input'),
  fileInput: document.getElementById('file-input'),
  dropOverlay: document.getElementById('drop-overlay'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingText: document.getElementById('loading-text'),
  infoBtn: document.getElementById('info-btn'),
  infoModal: document.getElementById('info-modal'),
  infoCloseBtn: document.getElementById('info-close-btn'),
  infoCount: document.getElementById('info-count'),
  clearAllBtn: document.getElementById('clear-all-btn'),
  toast: document.getElementById('toast'),
};

const aquarium = new AquariumEngine(elements.canvas);
let toastTimer = null;
const activeObjectUrls = [];

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `creature-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function showToast(message, duration = 3200) {
  elements.toast.textContent = message;
  elements.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elements.toast.classList.add('hidden');
  }, duration);
}

function setLoading(visible, message = 'よみこんでるよ...') {
  elements.loadingText.textContent = message;
  elements.loadingOverlay.classList.toggle('hidden', !visible);
}

function updateCounts() {
  const count = aquarium.creatures.length;
  elements.creatureCount.textContent = `${count} ひき`;
  elements.infoCount.textContent = String(count);
  elements.emptyGuide.classList.toggle('hidden', count > 0);
}

/**
 * Blob から描画用の HTMLImageElement を生成する
 * @param {Blob} blob
 * @returns {Promise<HTMLImageElement>}
 */
function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    activeObjectUrls.push(url);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像の展開に失敗しました'));
    img.src = url;
  });
}

// スワイプ発射ステージ
const launchStage = new LaunchStage(
  {
    stage: document.getElementById('launch-stage'),
    cancelBtn: document.getElementById('launch-cancel-btn'),
    promptText: document.getElementById('launch-prompt-text'),
    subHint: document.getElementById('launch-sub-hint'),
    card: document.getElementById('launch-card'),
    image: document.getElementById('launch-image'),
  },
  {
    onLaunch: async ({ creature, splashX, splashY, vx, vy }) => {
      elements.appShell.classList.remove('is-launching');

      const record = {
        id: createId(),
        name: '',
        memo: '',
        imageBlob: creature.blob,
        width: creature.width,
        height: creature.height,
        facing: creature.facing,
        swimProfile: createSwimProfile(),
        visibleInTank: true,
        createdAt: Date.now(),
      };

      try {
        await addCreature(record);
        const img = await blobToImage(record.imageBlob);
        aquarium.addCreature(record, img, {
          animateEntry: true,
          startX: splashX,
          startY: splashY,
          vx,
          vy,
        });
        updateCounts();
        showToast('ザブーン！ あたらしい いきものが およぎだしたよ！');
      } catch (err) {
        console.error(err);
        showToast('ほぞんに しっぱいしたよ。端末の あきようりょうを かくにんしてね。', 4000);
      }
    },
    onCancel: () => {
      elements.appShell.classList.remove('is-launching');
    },
  }
);

// 1タップ自動切り抜き ＆ 必要時のみ補正エディタ
const cutoutEditor = new CutoutEditor(
  {
    modal: document.getElementById('cutout-modal'),
    title: document.getElementById('cutout-title'),
    stepCrop: document.getElementById('step-crop'),
    stepRefine: document.getElementById('step-refine'),
    cropCanvas: document.getElementById('crop-canvas'),
    rotateBtn: document.getElementById('rotate-btn'),
    cropCancelBtn: document.getElementById('crop-cancel-btn'),
    cropNextBtn: document.getElementById('crop-next-btn'),
    refineCanvas: document.getElementById('refine-canvas'),
    brushHint: document.getElementById('brush-hint'),
    tintButtons: Array.from(document.querySelectorAll('.tint-dot')),
    toggleTweaksBtn: document.getElementById('toggle-tweaks-btn'),
    tweaksPanel: document.getElementById('tweaks-panel'),
    thresholdSlider: document.getElementById('threshold-slider'),
    enhanceToggle: document.getElementById('enhance-toggle'),
    innerWhiteToggle: document.getElementById('inner-white-toggle'),
    lassoToolBtn: document.getElementById('lasso-tool-btn'),
    eraseToolBtn: document.getElementById('erase-tool-btn'),
    restoreToolBtn: document.getElementById('restore-tool-btn'),
    undoBrushBtn: document.getElementById('undo-brush-btn'),
    flipFacingBtn: document.getElementById('flip-facing-btn'),
    facingText: document.getElementById('facing-text'),
    backToCropBtn: document.getElementById('back-to-crop-btn'),
    previewCancelBtn: document.getElementById('preview-cancel-btn'),
    confirmBtn: document.getElementById('cutout-confirm-btn'),
  },
  {
    onComplete: (creature) => {
      elements.appShell.classList.add('is-launching');
      launchStage.open(creature);
    },
    onCancel: () => {},
    onError: (msg) => showToast(msg, 4000),
  }
);

/**
 * 選択・撮影された画像ファイルを読み込み、自動切り抜きプレビューを即表示する
 * @param {File} file
 */
async function handleSelectedFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('がぞうファイルを えらんでね！');
    return;
  }

  setLoading(true, 'じどうで きりぬいてるよ...');
  try {
    const sourceCanvas = await loadNormalizedSourceCanvas(file);
    // ローディング表示を描画してから重い自動切り抜きを実行
    await new Promise((r) => requestAnimationFrame(() => r()));
    cutoutEditor.open(sourceCanvas);
    setLoading(false);
  } catch (err) {
    console.error(err);
    setLoading(false);
    showToast('がぞうの よみこみに しっぱいしたよ。もういちど ためしてね。', 3600);
  }
}

async function loadSavedCreatures() {
  try {
    const records = await getAllCreatures();
    for (const record of records) {
      if (!record.imageBlob || record.visibleInTank === false) continue;
      const img = await blobToImage(record.imageBlob);
      aquarium.addCreature(record, img, { animateEntry: false });
    }
    updateCounts();
  } catch (err) {
    console.error('保存データの読み込みに失敗しました:', err);
    showToast('ほぞんデータの よみこみに しっぱいしたよ。');
  }
}

function bindEvents() {
  const onInputChange = (event) => {
    const input = event.target;
    const file = input.files && input.files[0];
    if (file) {
      handleSelectedFile(file);
    }
    input.value = '';
  };

  elements.cameraInput.addEventListener('change', onInputChange);
  elements.fileInput.addEventListener('change', onInputChange);

  // おうちの方へモーダル
  elements.infoBtn.addEventListener('click', () => {
    updateCounts();
    elements.infoModal.classList.remove('hidden');
  });

  elements.infoCloseBtn.addEventListener('click', () => {
    elements.infoModal.classList.add('hidden');
  });

  elements.infoModal.addEventListener('click', (event) => {
    if (event.target === elements.infoModal) {
      elements.infoModal.classList.add('hidden');
    }
  });

  elements.clearAllBtn.addEventListener('click', async () => {
    if (aquarium.creatures.length === 0) {
      showToast('けす データが ありません。');
      return;
    }
    const ok = window.confirm('すいそうの 生き物を すべて けしますか？（もとには もどせません）');
    if (!ok) return;

    await clearAllCreatures();
    aquarium.clearCreatures();
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
    updateCounts();
    elements.infoModal.classList.add('hidden');
    showToast('すべての データを けしました。');
  });

  // デスクトップ向けドラッグ＆ドロップ
  let dragCounter = 0;
  window.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragCounter++;
    elements.dropOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
  });
  window.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
      elements.dropOverlay.classList.add('hidden');
    }
  });
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    dragCounter = 0;
    elements.dropOverlay.classList.add('hidden');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      handleSelectedFile(file);
    }
  });
}

async function init() {
  bindEvents();
  aquarium.start();
  await requestPersistentStorage();
  await loadSavedCreatures();
}

init();
