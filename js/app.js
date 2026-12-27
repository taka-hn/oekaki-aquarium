import {
  addCreature,
  clearAllCreatures,
  getAllCreatures,
  requestPersistentStorage,
} from './db.js';
import { processDrawingFile } from './imageProcessor.js';
import { AquariumEngine, createSwimProfile } from './aquarium.js';

const elements = {
  canvas: document.getElementById('aquarium-canvas'),
  creatureCount: document.getElementById('creature-count'),
  emptyGuide: document.getElementById('empty-guide'),
  cameraInput: document.getElementById('camera-input'),
  fileInput: document.getElementById('file-input'),
  dropOverlay: document.getElementById('drop-overlay'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingText: document.getElementById('loading-text'),
  previewModal: document.getElementById('preview-modal'),
  previewImage: document.getElementById('preview-image'),
  flipFacingBtn: document.getElementById('flip-facing-btn'),
  facingText: document.getElementById('facing-text'),
  previewCancelBtn: document.getElementById('preview-cancel-btn'),
  previewConfirmBtn: document.getElementById('preview-confirm-btn'),
  infoBtn: document.getElementById('info-btn'),
  infoModal: document.getElementById('info-modal'),
  infoCloseBtn: document.getElementById('info-close-btn'),
  infoCount: document.getElementById('info-count'),
  clearAllBtn: document.getElementById('clear-all-btn'),
  toast: document.getElementById('toast'),
};

const aquarium = new AquariumEngine(elements.canvas);
let pendingCreature = null; // プレビュー確認中の一時データ
let toastTimer = null;
const activeObjectUrls = [];

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `creature-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function showToast(message, duration = 3000) {
  elements.toast.textContent = message;
  elements.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elements.toast.classList.add('hidden');
  }, duration);
}

function setLoading(visible, message = 'きりぬき してるよ...') {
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

function updateFacingUI() {
  if (!pendingCreature) return;
  elements.facingText.textContent =
    pendingCreature.facing === 'right' ? 'みぎむき →' : '← ひだりむき';
}

function closePreviewModal() {
  if (pendingCreature && pendingCreature.previewUrl) {
    URL.revokeObjectURL(pendingCreature.previewUrl);
  }
  pendingCreature = null;
  elements.previewImage.removeAttribute('src');
  elements.previewModal.classList.add('hidden');
}

/**
 * 選択・撮影された画像ファイルを処理してプレビューモーダルを表示する
 * @param {File} file
 */
async function handleSelectedFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('がぞうファイルを えらんでね！');
    return;
  }

  setLoading(true, 'きりぬき してるよ...');

  try {
    const result = await processDrawingFile(file);
    const previewUrl = URL.createObjectURL(result.blob);

    pendingCreature = {
      blob: result.blob,
      width: result.width,
      height: result.height,
      facing: 'right',
      previewUrl,
    };

    elements.previewImage.src = previewUrl;
    updateFacingUI();
    elements.previewModal.classList.remove('hidden');
  } catch (err) {
    if (err && err.message === 'NO_DRAWING_FOUND') {
      showToast('えが うまく みつからなかったよ。あかるい ばしょで こく かいた えを とってみてね！', 4200);
    } else {
      console.error(err);
      showToast('がぞうの とりこみに しっぱいしたよ。もういちど ためしてね。', 3600);
    }
  } finally {
    setLoading(false);
  }
}

async function confirmPendingCreature() {
  if (!pendingCreature) return;

  const { blob, width, height, facing } = pendingCreature;
  const record = {
    id: createId(),
    name: '',
    memo: '',
    imageBlob: blob,
    width,
    height,
    facing,
    swimProfile: createSwimProfile(),
    visibleInTank: true,
    createdAt: Date.now(),
  };

  setLoading(true, 'すいそうに いれてるよ...');
  try {
    await addCreature(record);
    const img = await blobToImage(record.imageBlob);
    aquarium.addCreature(record, img, { animateEntry: true });
    updateCounts();
    closePreviewModal();
    showToast('あたらしい いきものが およぎだしたよ！');
  } catch (err) {
    console.error(err);
    showToast('ほぞんに しっぱいしたよ。端末の あきようりょうを かくにんしてね。', 4000);
  } finally {
    setLoading(false);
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
    // 同じ画像を連続で選んでも change が発火するようにリセット
    input.value = '';
  };

  elements.cameraInput.addEventListener('change', onInputChange);
  elements.fileInput.addEventListener('change', onInputChange);

  // プレビュー確認モーダル
  elements.flipFacingBtn.addEventListener('click', () => {
    if (!pendingCreature) return;
    pendingCreature.facing = pendingCreature.facing === 'right' ? 'left' : 'right';
    updateFacingUI();
  });

  elements.previewCancelBtn.addEventListener('click', closePreviewModal);
  elements.previewConfirmBtn.addEventListener('click', confirmPendingCreature);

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

  // デスクトップ検証・利用向けのドラッグ＆ドロップ対応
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
