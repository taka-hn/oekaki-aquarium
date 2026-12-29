import {
  addCreature,
  clearAllCreatures,
  deleteCreature,
  exportBackupJson,
  getAllCreatures,
  getSetting,
  importBackupJson,
  requestPersistentStorage,
  setSetting,
  updateCreature,
} from './db.js';
import { loadNormalizedSourceCanvas } from './imageProcessor.js';
import { CutoutEditor } from './cropEditor.js';
import { DrawPad } from './drawPad.js';
import { LaunchStage } from './launchStage.js';
import { AquariumEngine, createSwimProfile } from './aquarium.js';
import { ZukanController } from './zukan.js';
import { SoundEffects } from './sound.js';

const elements = {
  appShell: document.getElementById('app-shell'),
  canvas: document.getElementById('aquarium-canvas'),
  zukanBtn: document.getElementById('zukan-btn'),
  creatureCount: document.getElementById('creature-count'),
  themeBtn: document.getElementById('theme-btn'),
  themeDayIcon: document.getElementById('theme-day-icon'),
  themeNightIcon: document.getElementById('theme-night-icon'),
  themeModal: document.getElementById('theme-modal'),
  themeCloseBtn: document.getElementById('theme-close-btn'),
  timeDayBtn: document.getElementById('time-day-btn'),
  timeNightBtn: document.getElementById('time-night-btn'),
  oceanCards: Array.from(document.querySelectorAll('.ocean-card')),
  thumbKanagawa: document.getElementById('thumb-kanagawa'),
  thumbOkinawa: document.getElementById('thumb-okinawa'),
  thumbAustralia: document.getElementById('thumb-australia'),
  soundBtn: document.getElementById('sound-btn'),
  soundOnIcon: document.getElementById('sound-on-icon'),
  soundOffIcon: document.getElementById('sound-off-icon'),
  emptyGuide: document.getElementById('empty-guide'),
  foodBar: document.getElementById('food-bar'),
  foodButtons: Array.from(document.querySelectorAll('.food-btn')),
  foodShowerBtn: document.getElementById('food-shower-btn'),
  challengeBar: document.getElementById('challenge-bar'),
  challengeStartBtn: document.getElementById('challenge-start-btn'),
  challengeHud: document.getElementById('challenge-hud'),
  hudTimeVal: document.getElementById('hud-time-val'),
  hudScoreVal: document.getElementById('hud-score-val'),
  hudComboPill: document.getElementById('hud-combo-pill'),
  hudComboVal: document.getElementById('hud-combo-val'),
  challengeStopBtn: document.getElementById('challenge-stop-btn'),
  waveDanceBtn: document.getElementById('wave-dance-btn'),
  challengeResultModal: document.getElementById('challenge-result-modal'),
  challengeRecordBadge: document.getElementById('challenge-record-badge'),
  resultScoreVal: document.getElementById('result-score-val'),
  resultComboVal: document.getElementById('result-combo-val'),
  resultBestVal: document.getElementById('result-best-val'),
  challengeCloseBtn: document.getElementById('challenge-close-btn'),
  challengeRetryBtn: document.getElementById('challenge-retry-btn'),
  cameraInput: document.getElementById('camera-input'),
  fileInput: document.getElementById('file-input'),
  openDrawBtn: document.getElementById('open-draw-btn'),
  dropOverlay: document.getElementById('drop-overlay'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingText: document.getElementById('loading-text'),
  infoBtn: document.getElementById('info-btn'),
  infoModal: document.getElementById('info-modal'),
  infoCloseBtn: document.getElementById('info-close-btn'),
  infoCount: document.getElementById('info-count'),
  bgmToggle: document.getElementById('bgm-toggle'),
  pwaInstallBox: document.getElementById('pwa-install-box'),
  pwaInstallDesc: document.getElementById('pwa-install-desc'),
  pwaInstallBtn: document.getElementById('pwa-install-btn'),
  exportBackupBtn: document.getElementById('export-backup-btn'),
  importBackupInput: document.getElementById('import-backup-input'),
  clearAllBtn: document.getElementById('clear-all-btn'),
  toast: document.getElementById('toast'),
};

const OCEAN_LABELS = {
  kanagawa: 'かながわの うみ',
  okinawa: 'おきなわの うみ',
  australia: 'オーストラリアの うみ',
};

const sound = new SoundEffects();
const recordMap = new Map(); // id -> IndexedDB creature record
const imageCache = new Map(); // id -> { img, url }
let toastTimer = null;
let deferredInstallPrompt = null;
let currentOcean = 'okinawa';
let currentTimeOfDay = 'day';
let showerCooldownTimer = null;
let waveCooldownTimer = null;
const pendingEatSaves = new Map();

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

function updateSoundUI() {
  elements.soundOnIcon.classList.toggle('hidden', !sound.enabled);
  elements.soundOffIcon.classList.toggle('hidden', sound.enabled);
}

function updateThemeUI() {
  const isNight = currentTimeOfDay === 'night';
  elements.themeDayIcon.classList.toggle('hidden', isNight);
  elements.themeNightIcon.classList.toggle('hidden', !isNight);

  elements.timeDayBtn.classList.toggle('time-btn-active', !isNight);
  elements.timeNightBtn.classList.toggle('time-btn-active', isNight);
  elements.timeNightBtn.classList.add('time-btn-night');

  for (const card of elements.oceanCards) {
    card.classList.toggle('ocean-card-active', card.dataset.ocean === currentOcean);
  }

  // サムネイルも昼・夜に連動して切替
  elements.thumbKanagawa.src = `./assets/bg/kanagawa-${currentTimeOfDay}.jpg`;
  elements.thumbOkinawa.src = `./assets/bg/okinawa-${currentTimeOfDay}.jpg`;
  elements.thumbAustralia.src = `./assets/bg/australia-${currentTimeOfDay}.jpg`;

  // ブラウザ上部バーの色も昼・夜に合わせて自然に変化
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isNight ? '#051d3a' : '#0b6fa4');
  }
}

async function applyTheme(ocean, timeOfDay, notify = false) {
  currentOcean = ocean;
  currentTimeOfDay = timeOfDay;
  aquarium.setTheme(ocean, timeOfDay);
  sound.setMood(timeOfDay);
  updateThemeUI();
  await setSetting('oceanTheme', ocean);
  await setSetting('timeOfDay', timeOfDay);
  if (notify) {
    const label = OCEAN_LABELS[ocean] || '';
    const timeLabel = timeOfDay === 'night' ? 'よる' : 'ひる';
    showToast(`${label}（${timeLabel}）に したよ！`, 2000);
  }
}

function updateCounts() {
  const totalCount = recordMap.size;
  const tankCount = aquarium.creatures.length;
  elements.creatureCount.textContent = `ずかん ${totalCount}`;
  elements.infoCount.textContent = String(totalCount);
  elements.emptyGuide.classList.toggle('hidden', tankCount > 0 || totalCount > 0);
  elements.foodBar.classList.toggle('hidden', tankCount === 0);
  elements.challengeBar.classList.toggle('hidden', tankCount === 0);
}

async function getOrCreateImage(record) {
  if (imageCache.has(record.id)) {
    return imageCache.get(record.id).img;
  }
  const url = URL.createObjectURL(record.imageBlob);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('画像の展開に失敗しました'));
    el.src = url;
  });
  imageCache.set(record.id, { img, url });
  return img;
}

function releaseImage(id) {
  const entry = imageCache.get(id);
  if (entry) {
    URL.revokeObjectURL(entry.url);
    imageCache.delete(id);
  }
}

/**
 * エサを食べた回数を IndexedDB へ軽くデバウンスして保存（連続食べでも軽快動作）
 */
function scheduleEatCountSave(id, eatCount) {
  const rec = recordMap.get(id);
  if (!rec) return;
  rec.eatCount = eatCount;

  clearTimeout(pendingEatSaves.get(id));
  const timer = setTimeout(() => {
    pendingEatSaves.delete(id);
    const latest = recordMap.get(id);
    if (latest) {
      updateCreature(latest).catch(() => {});
    }
  }, 500);
  pendingEatSaves.set(id, timer);
}

// リアル水槽エンジン（4種エサ・シャワー・貝がら・成長王冠・30秒チャレンジ・長押し連携）
const aquarium = new AquariumEngine(elements.canvas, {
  onFoodDrop: () => sound.playPlop(),
  onShellOpen: () => sound.playShellOpen(),
  onCreatureEat: ({ id, eatCount, foodType, leveledUp, combo }) => {
    scheduleEatCountSave(id, eatCount);
    if (leveledUp) {
      sound.playLevelUp();
    } else if (foodType === 'dash') {
      sound.playDash();
    } else if (foodType === 'float') {
      sound.playSpin();
    } else if (foodType === 'rainbow') {
      sound.playRainbow();
    } else {
      sound.playEat(combo);
    }
  },
  onCreatureTap: () => sound.playBubble(),
  onCreatureLongPress: (id) => {
    const rec = recordMap.get(id);
    if (rec) {
      zukan.openCreatureMenu(rec);
    }
  },
  onChallengeUpdate: ({ timeLeft, score, combo }) => {
    elements.hudTimeVal.textContent = String(timeLeft);
    elements.hudScoreVal.textContent = String(score);
    elements.hudComboVal.textContent = String(combo);
    elements.hudComboPill.classList.toggle('hidden', combo < 2);
  },
  onChallengeEnd: async ({ score, maxCombo }) => {
    elements.challengeHud.classList.add('hidden');
    elements.challengeStartBtn.classList.remove('hidden');
    sound.playGameFinish();

    const prevBest = Number(await getSetting('challengeBestScore', 0)) || 0;
    const isNewRecord = score > prevBest && score > 0;
    const best = isNewRecord ? score : prevBest;
    if (isNewRecord) {
      await setSetting('challengeBestScore', best);
    }

    elements.challengeRecordBadge.classList.toggle('hidden', !isNewRecord);
    elements.resultScoreVal.textContent = String(score);
    elements.resultComboVal.textContent = String(maxCombo);
    elements.resultBestVal.textContent = String(best);
    elements.challengeResultModal.classList.remove('hidden');
  },
});

// 図鑑＆長押しメニューコントローラー
const zukan = new ZukanController(
  {
    zukanModal: document.getElementById('zukan-modal'),
    zukanCloseBtn: document.getElementById('zukan-close-btn'),
    zukanEmpty: document.getElementById('zukan-empty'),
    zukanGrid: document.getElementById('zukan-grid'),
    menuModal: document.getElementById('creature-modal'),
    menuCloseBtn: document.getElementById('creature-menu-close-btn'),
    menuImage: document.getElementById('menu-creature-image'),
    menuDate: document.getElementById('menu-creature-date'),
    menuNameInput: document.getElementById('menu-name-input'),
    menuMemoInput: document.getElementById('menu-memo-input'),
    menuSizeButtons: Array.from(document.querySelectorAll('.menu-size-btn')),
    menuFacingBtn: document.getElementById('menu-facing-btn'),
    menuFacingText: document.getElementById('menu-facing-text'),
    menuVisibleToggle: document.getElementById('menu-visible-toggle'),
    menuSaveBtn: document.getElementById('menu-save-btn'),
    menuDeleteBtn: document.getElementById('menu-delete-btn'),
  },
  {
    getRecords: () => Array.from(recordMap.values()),
    onSave: async (updated) => {
      await updateCreature(updated);
      recordMap.set(updated.id, updated);

      const inTank = aquarium.creatures.some((c) => c.id === updated.id);
      if (updated.visibleInTank === false) {
        if (inTank) aquarium.removeCreature(updated.id);
      } else if (inTank) {
        aquarium.updateCreatureData(updated);
      } else {
        const img = await getOrCreateImage(updated);
        aquarium.addCreature(updated, img, { animateEntry: true });
      }
      updateCounts();
      showToast('ほぞん したよ！');
    },
    onDelete: async (id) => {
      await deleteCreature(id);
      recordMap.delete(id);
      aquarium.removeCreature(id);
      releaseImage(id);
      updateCounts();
      showToast('いきものを けしました。');
    },
  }
);

// 上スワイプ発射ステージ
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
      sound.playSplash();

      const record = {
        id: createId(),
        name: '',
        memo: '',
        imageBlob: creature.blob,
        width: creature.width,
        height: creature.height,
        facing: creature.facing,
        swimProfile: createSwimProfile(),
        eatCount: 0,
        visibleInTank: true,
        createdAt: Date.now(),
      };

      try {
        // まず画面の水槽へ即座に飛び込ませて泳ぎ出させる（体感を最優先）
        recordMap.set(record.id, record);
        const img = await getOrCreateImage(record);
        aquarium.addCreature(record, img, {
          animateEntry: true,
          startX: splashX,
          startY: splashY,
          vx,
          vy,
        });
        updateCounts();
        showToast('ザブーン！ ながおしで なまえや さくじょも できるよ');

        // 端末内 IndexedDB へ永続保存
        await addCreature(record);
      } catch (err) {
        console.error(err);
        showToast('ほぞんに しっぱいしたよ。ほかのタブを とじて ためしてね。', 4000);
      }
    },
    onCancel: () => {
      elements.appShell.classList.remove('is-launching');
    },
  }
);

// アプリ内手書きおえかきボード
const drawPad = new DrawPad(
  {
    modal: document.getElementById('draw-modal'),
    drawCanvas: document.getElementById('draw-canvas'),
    guideCanvas: document.getElementById('draw-guide-canvas'),
    colorRow: document.getElementById('draw-color-row'),
    toolButtons: Array.from(document.querySelectorAll('.draw-tool-btn')),
    sizeButtons: Array.from(document.querySelectorAll('.draw-size-btn')),
    guideButtons: Array.from(document.querySelectorAll('.draw-guide-btn')),
    flipFacingBtn: document.getElementById('draw-flip-facing-btn'),
    facingText: document.getElementById('draw-facing-text'),
    undoBtn: document.getElementById('draw-undo-btn'),
    clearBtn: document.getElementById('draw-clear-btn'),
    cancelBtn: document.getElementById('draw-cancel-btn'),
    doneBtn: document.getElementById('draw-done-btn'),
  },
  {
    onComplete: (creature) => {
      elements.appShell.classList.add('is-launching');
      launchStage.open(creature);
    },
    onCancel: () => {},
    onError: (msg) => showToast(msg, 3400),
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

async function handleSelectedFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('がぞうファイルを えらんでね！');
    return;
  }

  setLoading(true, 'じどうで きりぬいてるよ...');
  try {
    const sourceCanvas = await loadNormalizedSourceCanvas(file);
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
    aquarium.clearCreatures();
    for (const id of Array.from(imageCache.keys())) {
      releaseImage(id);
    }
    recordMap.clear();

    const records = await getAllCreatures();
    for (const record of records) {
      if (!record.imageBlob) continue;
      recordMap.set(record.id, record);
      if (record.visibleInTank === false) continue;
      const img = await getOrCreateImage(record);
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
    if (file) handleSelectedFile(file);
    input.value = '';
  };

  elements.cameraInput.addEventListener('change', onInputChange);
  elements.fileInput.addEventListener('change', onInputChange);
  elements.openDrawBtn.addEventListener('click', () => {
    sound.playPlop();
    drawPad.open();
  });

  // 🌊 なみ＆ダンスボタン
  elements.waveDanceBtn.addEventListener('click', () => {
    if (elements.waveDanceBtn.disabled) return;
    aquarium.triggerWaveDance();
    sound.playWaveDance();
    elements.waveDanceBtn.disabled = true;
    clearTimeout(waveCooldownTimer);
    waveCooldownTimer = setTimeout(() => {
      elements.waveDanceBtn.disabled = false;
    }, 3200);
  });

  // 図鑑を開く
  elements.zukanBtn.addEventListener('click', () => zukan.openZukan());

  // エサ4種類の切替パレット
  for (const btn of elements.foodButtons) {
    btn.addEventListener('click', () => {
      const foodType = btn.dataset.food || 'normal';
      aquarium.setFoodType(foodType);
      for (const b of elements.foodButtons) {
        b.classList.toggle('food-btn-active', b === btn);
      }
      sound.playPlop();
    });
  }

  // エサシャワー（フィーバーボタン）
  elements.foodShowerBtn.addEventListener('click', () => {
    if (elements.foodShowerBtn.disabled) return;
    aquarium.triggerFoodShower();
    sound.playShower();
    elements.foodShowerBtn.disabled = true;
    clearTimeout(showerCooldownTimer);
    showerCooldownTimer = setTimeout(() => {
      elements.foodShowerBtn.disabled = false;
    }, 2400);
  });

  // 30秒まんぷくチャレンジ
  const launchChallenge = () => {
    elements.challengeResultModal.classList.add('hidden');
    elements.challengeStartBtn.classList.add('hidden');
    elements.challengeHud.classList.remove('hidden');
    sound.playShower();
    aquarium.startChallenge();
  };

  elements.challengeStartBtn.addEventListener('click', launchChallenge);
  elements.challengeRetryBtn.addEventListener('click', launchChallenge);

  elements.challengeStopBtn.addEventListener('click', () => {
    aquarium.stopChallenge();
    elements.challengeHud.classList.add('hidden');
    elements.challengeStartBtn.classList.remove('hidden');
  });

  elements.challengeCloseBtn.addEventListener('click', () => {
    elements.challengeResultModal.classList.add('hidden');
  });

  elements.challengeResultModal.addEventListener('click', (event) => {
    if (event.target === elements.challengeResultModal) {
      elements.challengeResultModal.classList.add('hidden');
    }
  });

  // 海・昼夜テーマモーダル
  elements.themeBtn.addEventListener('click', () => {
    updateThemeUI();
    elements.themeModal.classList.remove('hidden');
  });

  elements.themeCloseBtn.addEventListener('click', () => {
    elements.themeModal.classList.add('hidden');
  });

  elements.themeModal.addEventListener('click', (event) => {
    if (event.target === elements.themeModal) {
      elements.themeModal.classList.add('hidden');
    }
  });

  elements.timeDayBtn.addEventListener('click', () => {
    sound.playPlop();
    applyTheme(currentOcean, 'day', true);
  });

  elements.timeNightBtn.addEventListener('click', () => {
    sound.playPlop();
    applyTheme(currentOcean, 'night', true);
  });

  for (const card of elements.oceanCards) {
    card.addEventListener('click', () => {
      const ocean = card.dataset.ocean || 'okinawa';
      sound.playBubble();
      applyTheme(ocean, currentTimeOfDay, true);
      elements.themeModal.classList.add('hidden');
    });
  }

  // 最初のタップ操作でやさしい水中BGMを静かにアンロック開始（ブラウザ自動再生ポリシー準拠）
  const unlockAudio = () => {
    sound.unlockAndStartBgm();
  };
  window.addEventListener('pointerdown', unlockAudio, { once: true });

  // 効果音・BGM 全体オン／オフ
  elements.soundBtn.addEventListener('click', async () => {
    sound.setEnabled(!sound.enabled);
    updateSoundUI();
    await setSetting('soundEnabled', sound.enabled);
    if (sound.enabled) {
      sound.unlockAndStartBgm();
      sound.playBubble();
    }
    showToast(sound.enabled ? 'おと：オン' : 'おと：オフ', 1800);
  });

  // やさしい水中BGM 個別オン／オフ
  elements.bgmToggle.addEventListener('change', async (event) => {
    const on = Boolean(event.target.checked);
    sound.setBgmEnabled(on);
    await setSetting('bgmEnabled', on);
    if (on && sound.enabled) {
      sound.unlockAndStartBgm();
    }
    showToast(on ? 'すいちゅうBGM：オン' : 'すいちゅうBGM：オフ', 1800);
  });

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

  // オフラインバックアップ書き出し
  elements.exportBackupBtn.addEventListener('click', async () => {
    if (recordMap.size === 0) {
      showToast('かきだす データが ありません。');
      return;
    }
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `oekaki-aquarium-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('バックアップを ほぞんしました！');
    } catch (err) {
      console.error(err);
      showToast('かきだしに しっぱいしました。');
    }
  });

  // オフラインバックアップ読み込み
  elements.importBackupInput.addEventListener('change', async (event) => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const importedCount = await importBackupJson(text);
      await loadSavedCreatures();
      elements.infoModal.classList.add('hidden');
      showToast(`${importedCount} ひきの データを よみこみました！`);
    } catch (err) {
      console.error(err);
      showToast('バックアップファイルが 正しく読み込めませんでした。', 4000);
    }
  });

  // 全データ削除
  elements.clearAllBtn.addEventListener('click', async () => {
    if (recordMap.size === 0) {
      showToast('けす データが ありません。');
      return;
    }
    const ok = window.confirm('すいそうの 生き物を すべて けしますか？（もとには もどせません）');
    if (!ok) return;

    await clearAllCreatures();
    aquarium.clearCreatures();
    for (const id of Array.from(imageCache.keys())) {
      releaseImage(id);
    }
    recordMap.clear();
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
    if (file) handleSelectedFile(file);
  });
}

function setupPwa() {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone) {
    elements.pwaInstallBox.classList.add('hidden');
  } else {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIos) {
      elements.pwaInstallDesc.textContent =
        'Safari の共有ボタン（□↑）→「ホーム画面に追加」で、全画面アプリとしてオフラインでも遊べます。';
    } else {
      elements.pwaInstallDesc.textContent =
        'ブラウザメニューの「ホーム画面に追加」または下のボタンから、全画面アプリとして追加できます（オフライン起動対応）。';
    }
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!isStandalone) {
      elements.pwaInstallBtn.classList.remove('hidden');
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    elements.pwaInstallBox.classList.add('hidden');
    showToast('ホーム画面に ついか できたよ！');
  });

  elements.pwaInstallBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch {
      // ignore
    }
    deferredInstallPrompt = null;
    elements.pwaInstallBtn.classList.add('hidden');
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('Service Worker registration skipped:', err);
      });
    });
  }
}

async function init() {
  bindEvents();
  setupPwa();

  // 保存されていた海テーマ・昼夜・音量を即座に復元（localStorageなので高速・非ブロッキング）
  const savedOcean = await getSetting('oceanTheme', 'okinawa');
  const savedTime = await getSetting('timeOfDay', 'day');
  currentOcean = ['kanagawa', 'okinawa', 'australia'].includes(savedOcean) ? savedOcean : 'okinawa';
  currentTimeOfDay = savedTime === 'night' ? 'night' : 'day';
  aquarium.setTheme(currentOcean, currentTimeOfDay);
  sound.setMood(currentTimeOfDay);
  updateThemeUI();

  // DB読み込みを待たずに水槽描画を最優先で開始する
  aquarium.start();

  const savedSound = await getSetting('soundEnabled', true);
  const savedBgm = await getSetting('bgmEnabled', true);
  sound.setEnabled(savedSound !== false);
  sound.setBgmEnabled(savedBgm !== false);
  elements.bgmToggle.checked = sound.bgmEnabled;
  updateSoundUI();

  await requestPersistentStorage();
  await loadSavedCreatures();
}

init();
