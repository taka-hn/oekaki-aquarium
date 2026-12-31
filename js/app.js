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
import {
  AquariumEngine,
  FAVORITE_FOOD_TYPES,
  FOOD_INFO,
  createSwimProfile,
  pickFavoriteFoodById,
  pickRandomFavoriteFood,
} from './aquarium.js';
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
  foodRainbowBtn: document.getElementById('food-rainbow-btn'),
  foodCooldownPill: document.getElementById('food-cooldown-pill'),
  foodCooldownText: document.getElementById('food-cooldown-text'),
  foodCooldownFill: document.getElementById('food-cooldown-fill'),
  challengeBar: document.getElementById('challenge-bar'),
  challengeStartBtn: document.getElementById('challenge-start-btn'),
  challengeHud: document.getElementById('challenge-hud'),
  hudStepVal: document.getElementById('hud-step-val'),
  hudMissionText: document.getElementById('hud-mission-text'),
  hudProgressPill: document.getElementById('hud-progress-pill'),
  hudProgressVal: document.getElementById('hud-progress-val'),
  challengeHintBtn: document.getElementById('challenge-hint-btn'),
  challengeStopBtn: document.getElementById('challenge-stop-btn'),
  waveDanceBtn: document.getElementById('wave-dance-btn'),
  mathQuizCard: document.getElementById('math-quiz-card'),
  mathQuizQuestion: document.getElementById('math-quiz-question'),
  mathQuizDots: document.getElementById('math-quiz-dots'),
  mathQuizChoices: document.getElementById('math-quiz-choices'),
  mathQuizFeedback: document.getElementById('math-quiz-feedback'),
  challengeResultModal: document.getElementById('challenge-result-modal'),
  challengeStarsBadge: document.getElementById('challenge-stars-badge'),
  resultSummaryText: document.getElementById('result-summary-text'),
  resultRestNote: document.getElementById('result-rest-note'),
  challengeCloseBtn: document.getElementById('challenge-close-btn'),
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
  parentLockBox: document.getElementById('parent-lock-box'),
  parentQuizQuestion: document.getElementById('parent-quiz-question'),
  parentQuizInput: document.getElementById('parent-quiz-input'),
  parentUnlockBtn: document.getElementById('parent-unlock-btn'),
  parentLockError: document.getElementById('parent-lock-error'),
  parentSettingsPanel: document.getElementById('parent-settings-panel'),
  settingChallengeEnabled: document.getElementById('setting-challenge-enabled'),
  settingCooldownButtons: Array.from(document.querySelectorAll('.setting-cooldown-btn')),
  settingDailyButtons: Array.from(document.querySelectorAll('.setting-daily-btn')),
  settingFeedCdButtons: Array.from(document.querySelectorAll('.setting-feed-cd-btn')),
  parentTodayStat: document.getElementById('parent-today-stat'),
  parentResetLimitBtn: document.getElementById('parent-reset-limit-btn'),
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

const DEFAULT_PARENT_SETTINGS = {
  challengeEnabled: true,
  challengeCooldownMin: 10,
  challengeDailyLimit: 3,
  foodCooldownSec: 4,
};

const sound = new SoundEffects();
const recordMap = new Map(); // id -> IndexedDB creature record
const imageCache = new Map(); // id -> { img, url }
let toastTimer = null;
let deferredInstallPrompt = null;
let currentOcean = 'okinawa';
let currentTimeOfDay = 'day';
let waveCooldownTimer = null;
let cooldownBumpTimer = null;
let nextMissionTimer = null;
const pendingEatSaves = new Map();

// 保護者設定 & 本日のチャレンジ制限ステート
let parentSettings = { ...DEFAULT_PARENT_SETTINGS };
let challengeUsage = { date: '', count: 0, lastEndedAt: 0 };
let parentQuizAnswer = 56;

// 🎯 おせわチャレンジ（3問ミッション制）ステート
const careChallenge = {
  active: false,
  missions: [],
  index: 0,
  mistakes: 0,
  discoveredInRun: 0,
};

function getTodayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeUsage(usage) {
  const today = getTodayKey();
  if (!usage || usage.date !== today) {
    return { date: today, count: 0, lastEndedAt: 0 };
  }
  return {
    date: today,
    count: Math.max(0, Number(usage.count) || 0),
    lastEndedAt: Number(usage.lastEndedAt) || 0,
  };
}

function selectFoodButtonUI(foodType) {
  aquarium.setFoodType(foodType);
  for (const b of elements.foodButtons) {
    b.classList.toggle('food-btn-active', b.dataset.food === foodType);
  }
}

function updateFoodCooldownUI(left, max) {
  const safeMax = Math.max(0.1, Number(max) || parentSettings.foodCooldownSec || 4);
  const clampedLeft = Math.max(0, Number(left) || 0);
  if (clampedLeft <= 0.05) {
    elements.foodCooldownPill.classList.remove('cooldown-waiting');
    elements.foodCooldownPill.classList.add('cooldown-ready');
    elements.foodCooldownText.textContent = '✨ 1つぶOK';
    elements.foodCooldownFill.style.width = '100%';
  } else {
    elements.foodCooldownPill.classList.remove('cooldown-ready');
    elements.foodCooldownPill.classList.add('cooldown-waiting');
    elements.foodCooldownText.textContent = `⏳ あと${Math.ceil(clampedLeft)}びょう`;
    const pct = Math.max(0, Math.min(100, ((safeMax - clampedLeft) / safeMax) * 100));
    elements.foodCooldownFill.style.width = `${pct.toFixed(1)}%`;
  }
}

function bumpCooldownPill() {
  elements.foodCooldownPill.classList.add('cooldown-bump');
  clearTimeout(cooldownBumpTimer);
  cooldownBumpTimer = setTimeout(() => {
    elements.foodCooldownPill.classList.remove('cooldown-bump');
  }, 180);
}

function getChallengeLockStatus() {
  challengeUsage = normalizeUsage(challengeUsage);
  if (!parentSettings.challengeEnabled) {
    return { allowed: false, reason: 'disabled', label: '' };
  }
  const limit = parentSettings.challengeDailyLimit;
  if (challengeUsage.count >= limit) {
    return {
      allowed: false,
      reason: 'daily_limit',
      label: `🌙 きょうは おしまい（${challengeUsage.count}/${limit}）`,
    };
  }
  const cooldownMs = parentSettings.challengeCooldownMin * 60 * 1000;
  const elapsed = Date.now() - challengeUsage.lastEndedAt;
  if (challengeUsage.lastEndedAt > 0 && elapsed < cooldownMs) {
    const remainMin = Math.max(1, Math.ceil((cooldownMs - elapsed) / 60000));
    return {
      allowed: false,
      reason: 'cooldown',
      remainMin,
      label: `💤 きゅうけいちゅう（あと${remainMin}ふん）`,
    };
  }
  const remainCount = Math.max(1, limit - challengeUsage.count);
  return {
    allowed: true,
    reason: 'ok',
    remainCount,
    label: `🎯 おせわチャレンジ（あと${remainCount}かい）`,
  };
}

function refreshChallengeButtonState() {
  const status = getChallengeLockStatus();
  if (elements.parentTodayStat) {
    elements.parentTodayStat.textContent = `きょうの チャレンジ：${challengeUsage.count} / ${parentSettings.challengeDailyLimit} かい`;
  }
  if (careChallenge.active) return;

  if (status.reason === 'disabled') {
    elements.challengeStartBtn.classList.add('hidden');
    return;
  }
  elements.challengeStartBtn.classList.remove('hidden');
  elements.challengeStartBtn.disabled = !status.allowed;
  elements.challengeStartBtn.textContent = status.label;
}

function refreshParentSettingsUI() {
  elements.settingChallengeEnabled.checked = Boolean(parentSettings.challengeEnabled);
  for (const btn of elements.settingCooldownButtons) {
    btn.classList.toggle('tool-active', Number(btn.dataset.min) === parentSettings.challengeCooldownMin);
  }
  for (const btn of elements.settingDailyButtons) {
    btn.classList.toggle('tool-active', Number(btn.dataset.limit) === parentSettings.challengeDailyLimit);
  }
  for (const btn of elements.settingFeedCdButtons) {
    btn.classList.toggle('tool-active', Number(btn.dataset.sec) === parentSettings.foodCooldownSec);
  }
  if (elements.parentTodayStat) {
    elements.parentTodayStat.textContent = `きょうの チャレンジ：${challengeUsage.count} / ${parentSettings.challengeDailyLimit} かい`;
  }
}

function lockParentSettings() {
  const a = 6 + Math.floor(Math.random() * 4); // 6..9
  const b = 6 + Math.floor(Math.random() * 4); // 6..9
  parentQuizAnswer = a * b;
  elements.parentQuizQuestion.textContent = `${a} × ${b} =`;
  elements.parentQuizInput.value = '';
  elements.parentLockError.classList.add('hidden');
  elements.parentLockBox.classList.remove('hidden');
  elements.parentSettingsPanel.classList.add('hidden');
}

async function saveParentSettings() {
  await setSetting('parentSettings', parentSettings);
  aquarium.setFoodCooldown(parentSettings.foodCooldownSec);
  refreshParentSettingsUI();
  refreshChallengeButtonState();
}

// ===== 🎯 おせわチャレンジ（好みあて＆かず）3問ミッションロジック =====

function pickOne(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildChallengeMissions() {
  const creatures = aquarium.creatures;
  if (creatures.length === 0) return [];

  const availableTypes = Array.from(
    new Set(creatures.map((c) => c.favoriteFood).filter((t) => FAVORITE_FOOD_TYPES.includes(t)))
  );
  if (availableTypes.length === 0) availableTypes.push('normal');

  // 第1問：かず＆好み おせわミッション
  const type1 = pickOne(availableTypes);
  const target1 = 2 + Math.floor(Math.random() * 2); // 2 または 3つぶ
  const mission1 = {
    kind: 'count',
    foodType: type1,
    target: target1,
    eaten: 0,
  };

  // 第2問：小1向け たしざんお世話ミッション（クイズ → 実際にエサやり）
  let mission2;
  if (availableTypes.length >= 2) {
    const shuffledTypes = shuffleArray(availableTypes);
    const typeA = shuffledTypes[0];
    const typeB = shuffledTypes[1];
    const numA = 1 + Math.floor(Math.random() * 3); // 1..3
    const numB = 1 + Math.floor(Math.random() * 2); // 1..2（合計 2..5つぶ）
    const sum = numA + numB;
    mission2 = {
      kind: 'math',
      phase: 'quiz',
      typeA,
      typeB,
      numA,
      numB,
      sum,
      needMap: { [typeA]: numA, [typeB]: numB },
      eatenMap: { [typeA]: 0, [typeB]: 0 },
    };
  } else {
    const typeA = availableTypes[0];
    const numA = 1 + Math.floor(Math.random() * 3); // 1..3
    const numB = 1 + Math.floor(Math.random() * 2); // 1..2（合計 2..5つぶ）
    const sum = numA + numB;
    mission2 = {
      kind: 'math',
      phase: 'quiz',
      typeA,
      typeB: null,
      numA,
      numB,
      sum,
      needMap: { [typeA]: sum },
      eatenMap: { [typeA]: 0 },
    };
  }

  // 第3問：観察・ひみつの好みあてミッション（未発見の魚を最優先）
  const undiscovered = creatures.filter((c) => !c.favoriteDiscovered);
  const targetCreature = pickOne(undiscovered.length > 0 ? undiscovered : creatures);
  const mission3 = {
    kind: 'discover',
    targetId: targetCreature.id,
    targetName: targetCreature.name || 'マークのおさかな',
    favoriteFood: targetCreature.favoriteFood,
    done: false,
  };

  return [mission1, mission2, mission3];
}

function getCurrentMission() {
  if (!careChallenge.active) return null;
  return careChallenge.missions[careChallenge.index] || null;
}

function renderMathQuizCard(mission) {
  const metaA = FOOD_INFO[mission.typeA] || FOOD_INFO.normal;
  const metaB = mission.typeB ? FOOD_INFO[mission.typeB] || FOOD_INFO.normal : null;

  if (metaB) {
    elements.mathQuizQuestion.textContent = `${metaA.icon}${metaA.short} ${mission.numA}つぶ と ${metaB.icon}${metaB.short} ${mission.numB}つぶ、あわせて いくつ？`;
  } else {
    elements.mathQuizQuestion.textContent = `${metaA.icon}${metaA.short} ${mission.numA}つぶ と あと ${mission.numB}つぶ、あわせて いくつ？`;
  }

  // 小1の子が指で数えられるドット表示
  elements.mathQuizDots.textContent = '';
  const dotColorMap = { normal: '#ffcf56', dash: '#ff5a5f', float: '#ff99cc' };
  const makeDotGroup = (count, type) => {
    const group = document.createElement('span');
    group.className = 'quiz-dot-group';
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'quiz-dot';
      dot.style.background = dotColorMap[type] || '#ffcf56';
      group.appendChild(dot);
    }
    return group;
  };
  elements.mathQuizDots.appendChild(makeDotGroup(mission.numA, mission.typeA));
  const plusEl = document.createElement('span');
  plusEl.className = 'quiz-dot-plus';
  plusEl.textContent = '＋';
  elements.mathQuizDots.appendChild(plusEl);
  elements.mathQuizDots.appendChild(makeDotGroup(mission.numB, mission.typeB || mission.typeA));

  // 3択ボタン（正解を含む近い数字）
  const wrongSet = new Set();
  const candidates = [mission.sum - 1, mission.sum + 1, mission.sum + 2, mission.sum - 2].filter(
    (n) => n >= 1 && n !== mission.sum
  );
  for (const cand of shuffleArray(candidates)) {
    if (wrongSet.size < 2) wrongSet.add(cand);
  }
  const choices = shuffleArray([mission.sum, ...Array.from(wrongSet)]);

  elements.mathQuizChoices.textContent = '';
  elements.mathQuizFeedback.classList.add('hidden');

  for (const val of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'math-choice-btn';
    btn.textContent = `${val}`;
    btn.addEventListener('click', () => {
      if (!careChallenge.active) return;
      if (val === mission.sum) {
        sound.playCorrect();
        mission.phase = 'feed';
        elements.mathQuizCard.classList.add('hidden');
        showToast(`せいかい！ ${mission.sum}つぶ あげてみよう！`, 2600);
        renderChallengeHud();
      } else {
        careChallenge.mistakes += 1;
        sound.playNope();
        elements.mathQuizFeedback.textContent = 'おしい！ うえの ● を 1・2・3 と かぞえてみよう！';
        elements.mathQuizFeedback.classList.remove('hidden');
      }
    });
    elements.mathQuizChoices.appendChild(btn);
  }

  elements.mathQuizCard.classList.remove('hidden');
}

function renderChallengeHud() {
  const m = getCurrentMission();
  if (!m) return;

  elements.hudStepVal.textContent = `${careChallenge.index + 1}/${careChallenge.missions.length}`;
  elements.challengeHintBtn.classList.add('hidden');
  elements.hudProgressPill.classList.remove('hidden');

  if (m.kind === 'count') {
    const meta = FOOD_INFO[m.foodType] || FOOD_INFO.normal;
    elements.hudMissionText.textContent = `${meta.icon}${meta.short}を ${m.target}つぶ あげよう`;
    elements.hudProgressVal.textContent = `${m.eaten}/${m.target}`;
    aquarium.setChallengeHighlight(null);
    elements.mathQuizCard.classList.add('hidden');
  } else if (m.kind === 'math') {
    aquarium.setChallengeHighlight(null);
    if (m.phase === 'quiz') {
      elements.hudMissionText.textContent = 'たしざん クイズに こたえよう！';
      elements.hudProgressPill.classList.add('hidden');
      renderMathQuizCard(m);
    } else {
      elements.mathQuizCard.classList.add('hidden');
      const metaA = FOOD_INFO[m.typeA] || FOOD_INFO.normal;
      if (m.typeB) {
        const metaB = FOOD_INFO[m.typeB] || FOOD_INFO.normal;
        elements.hudMissionText.textContent = `${metaA.icon}${m.eatenMap[m.typeA]}/${m.numA} ・ ${metaB.icon}${m.eatenMap[m.typeB]}/${m.numB}`;
        const totalEaten = m.eatenMap[m.typeA] + m.eatenMap[m.typeB];
        elements.hudProgressVal.textContent = `${totalEaten}/${m.sum}`;
      } else {
        const totalEaten = m.eatenMap[m.typeA];
        elements.hudMissionText.textContent = `${metaA.icon}${metaA.short}を ${m.sum}つぶ あげよう`;
        elements.hudProgressVal.textContent = `${totalEaten}/${m.sum}`;
      }
    }
  } else if (m.kind === 'discover') {
    elements.mathQuizCard.classList.add('hidden');
    elements.hudMissionText.textContent = `「${m.targetName}」の すきなエサは？`;
    elements.hudProgressVal.textContent = m.done ? '1/1' : '0/1';
    elements.challengeHintBtn.classList.remove('hidden');
    aquarium.setChallengeHighlight(m.targetId);
  }
}

function startCareChallenge() {
  const status = getChallengeLockStatus();
  if (!status.allowed) {
    if (status.label) showToast(status.label, 2800);
    return;
  }
  if (aquarium.creatures.length === 0) {
    showToast('まず おさかなを すいそうに いれてね！');
    return;
  }

  clearTimeout(nextMissionTimer);
  const missions = buildChallengeMissions();
  if (missions.length === 0) return;

  careChallenge.active = true;
  careChallenge.missions = missions;
  careChallenge.index = 0;
  careChallenge.mistakes = 0;
  careChallenge.discoveredInRun = 0;

  aquarium.setChallengeMode(true);
  if (aquarium.selectedFoodType === 'rainbow') {
    selectFoodButtonUI('normal');
  }
  elements.foodRainbowBtn.disabled = true;
  elements.challengeStartBtn.classList.add('hidden');
  elements.waveDanceBtn.classList.add('hidden');
  elements.challengeHud.classList.remove('hidden');

  sound.playBubble();
  renderChallengeHud();
}

function stopCareChallenge(restAllAfter = false) {
  clearTimeout(nextMissionTimer);
  careChallenge.active = false;
  careChallenge.missions = [];
  aquarium.setChallengeMode(false, { restAllAfter });
  elements.mathQuizCard.classList.add('hidden');
  elements.challengeHud.classList.add('hidden');
  elements.waveDanceBtn.classList.remove('hidden');
  elements.foodRainbowBtn.disabled = false;
  refreshChallengeButtonState();
}

async function completeCareChallenge() {
  const mistakes = careChallenge.mistakes;
  const discovered = careChallenge.discoveredInRun;

  // 完了時に1回カウント＋休憩タイマー開始（リロードしても連続プレイ不可）
  challengeUsage = normalizeUsage(challengeUsage);
  challengeUsage.count += 1;
  challengeUsage.lastEndedAt = Date.now();
  await setSetting('challengeUsage', challengeUsage);

  stopCareChallenge(true);
  sound.playGameFinish();

  let starsLabel = '⭐⭐⭐ おせわマスター！';
  let summary = 'まちがえずに じっくり かんがえて おせわ できたね！';
  if (mistakes >= 4) {
    starsLabel = '⭐ さいごまで えらいね！';
    summary = 'あきらめずに 3もん ぜんぶ クリア したよ！';
  } else if (mistakes >= 2) {
    starsLabel = '⭐⭐ よく がんばったね！';
    summary = 'よく みて おさかなの おせわ が できたよ！';
  }
  if (discovered > 0) {
    summary += `（すきなエサも ${discovered}ひき はっけん！）`;
  }

  const limit = parentSettings.challengeDailyLimit;
  const remainToday = Math.max(0, limit - challengeUsage.count);
  const restNote =
    remainToday === 0
      ? `きょうの チャレンジ（${limit}かい）は ぜんぶ おしまい！ また あした あそぼうね。（おえかきや かんさつは できるよ）`
      : `おさかなは まんぷくで おやすみちゅう♪ つぎは ${parentSettings.challengeCooldownMin}ふん やすんでから あそべるよ（きょう あと ${remainToday}かい）。`;

  elements.challengeStarsBadge.textContent = starsLabel;
  elements.resultSummaryText.textContent = summary;
  elements.resultRestNote.textContent = restNote;
  elements.challengeResultModal.classList.remove('hidden');
}

function advanceChallengeStep() {
  clearTimeout(nextMissionTimer);
  aquarium.clearFoods();
  if (careChallenge.index + 1 >= careChallenge.missions.length) {
    nextMissionTimer = setTimeout(() => {
      completeCareChallenge();
    }, 650);
  } else {
    showToast('せいかい！ つぎの もんだいへ いくよ！', 1800);
    nextMissionTimer = setTimeout(() => {
      if (!careChallenge.active) return;
      careChallenge.index += 1;
      renderChallengeHud();
    }, 850);
  }
}

function handleChallengeBeforeFoodDrop({ type }) {
  const m = getCurrentMission();
  if (!m) return true;

  if (m.kind === 'count') {
    const meta = FOOD_INFO[m.foodType] || FOOD_INFO.normal;
    if (type !== m.foodType) {
      careChallenge.mistakes += 1;
      sound.playNope();
      showToast(`おだいは ${meta.icon}${meta.short} だよ！ パレットを えらびなおしてね`, 2600);
      return false;
    }
    const inTank = aquarium.foods.filter((f) => f.type === m.foodType).length;
    if (m.eaten + inTank >= m.target) {
      careChallenge.mistakes += 1;
      sound.playNope();
      showToast(`ぴったり ${m.target}つぶ だよ！ おさかなが たべるまで まってみよう`, 2400);
      return false;
    }
    return true;
  }

  if (m.kind === 'math') {
    if (m.phase === 'quiz') {
      sound.playNope();
      showToast('まず たしざん クイズに こたえてね！', 2000);
      return false;
    }
    const need = m.needMap[type] || 0;
    if (need <= 0) {
      careChallenge.mistakes += 1;
      sound.playNope();
      showToast('おだいの エサを えらんでね！', 2200);
      return false;
    }
    const eaten = m.eatenMap[type] || 0;
    const inTank = aquarium.foods.filter((f) => f.type === type).length;
    if (eaten + inTank >= need) {
      const meta = FOOD_INFO[type] || FOOD_INFO.normal;
      careChallenge.mistakes += 1;
      sound.playNope();
      showToast(`${meta.icon}${meta.short}は もう ${need}つぶ たりてるよ！`, 2200);
      return false;
    }
    return true;
  }

  if (m.kind === 'discover') {
    if (aquarium.foods.length >= 1) {
      showToast('おさかなが みるまで 1つぶずつ まってみよう！', 2000);
      return false;
    }
    return true;
  }

  return true;
}

function handleChallengeEat({ id, foodType, discoveredFavorite }) {
  if (discoveredFavorite) {
    careChallenge.discoveredInRun += 1;
  }
  const m = getCurrentMission();
  if (!m) return;

  if (m.kind === 'count') {
    if (foodType === m.foodType) {
      m.eaten = Math.min(m.target, m.eaten + 1);
      renderChallengeHud();
      if (m.eaten >= m.target) {
        sound.playCorrect();
        advanceChallengeStep();
      }
    }
  } else if (m.kind === 'math' && m.phase === 'feed') {
    if (m.needMap[foodType]) {
      m.eatenMap[foodType] = Math.min(m.needMap[foodType], (m.eatenMap[foodType] || 0) + 1);
      renderChallengeHud();
      const allDone = Object.keys(m.needMap).every(
        (k) => (m.eatenMap[k] || 0) >= m.needMap[k]
      );
      if (allDone) {
        sound.playCorrect();
        advanceChallengeStep();
      }
    }
  } else if (m.kind === 'discover') {
    if (id === m.targetId && foodType === m.favoriteFood && !m.done) {
      m.done = true;
      renderChallengeHud();
      sound.playCorrect();
      advanceChallengeStep();
    }
  }
}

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
 * 食べた回数・好み発見状態を IndexedDB へ軽くデバウンスして保存
 */
function scheduleCreatureProgressSave(id, eatCount, favoriteFood, discoveredFavorite) {
  const rec = recordMap.get(id);
  if (!rec) return;
  rec.eatCount = eatCount;
  if (FAVORITE_FOOD_TYPES.includes(favoriteFood)) {
    rec.favoriteFood = favoriteFood;
  }
  if (discoveredFavorite) {
    rec.favoriteDiscovered = true;
  }

  clearTimeout(pendingEatSaves.get(id));
  const timer = setTimeout(() => {
    pendingEatSaves.delete(id);
    const latest = recordMap.get(id);
    if (latest) {
      updateCreature(latest).catch(() => {});
    }
  }, 450);
  pendingEatSaves.set(id, timer);
}

// リアル水槽エンジン（1粒ゆっくり給餌・満腹・魚ごとの好み・おせわチャレンジ連携）
const aquarium = new AquariumEngine(elements.canvas, {
  onBeforeFoodDrop: (payload) => {
    if (careChallenge.active) {
      return handleChallengeBeforeFoodDrop(payload);
    }
    return true;
  },
  onFoodDrop: () => sound.playPlop(),
  onFoodCooldownUpdate: ({ left, max }) => updateFoodCooldownUI(left, max),
  onFoodCooldownBlocked: () => bumpCooldownPill(),
  onShellOpen: () => sound.playShellOpen(),
  onCreatureReject: ({ id }) => {
    sound.playNope();
    if (careChallenge.active) {
      const m = getCurrentMission();
      if (m && m.kind === 'discover' && m.targetId === id) {
        careChallenge.mistakes += 1;
        aquarium.clearFoods();
        showToast('ちがうエサ だったみたい！ べつの エサを ためしてみよう（💡ヒントもあるよ）', 2800);
      }
    }
  },
  onCreatureEat: ({ id, eatCount, foodType, favoriteFood, discoveredFavorite, leveledUp }) => {
    scheduleCreatureProgressSave(id, eatCount, favoriteFood, discoveredFavorite);
    if (discoveredFavorite) {
      sound.playDiscover();
      const favMeta = FOOD_INFO[favoriteFood] || FOOD_INFO.normal;
      showToast(`⭐ すきなエサ（${favMeta.icon}${favMeta.short}）を ずかんに きろくしたよ！`, 3000);
    } else if (leveledUp) {
      sound.playLevelUp();
    } else if (foodType === 'dash') {
      sound.playDash();
    } else if (foodType === 'float') {
      sound.playSpin();
    } else if (foodType === 'rainbow') {
      sound.playRainbow();
    } else {
      sound.playEat(1);
    }

    if (careChallenge.active) {
      handleChallengeEat({ id, foodType, discoveredFavorite });
    }
  },
  onCreatureTap: () => sound.playBubble(),
  onCreatureLongPress: (id) => {
    if (careChallenge.active) return;
    const rec = recordMap.get(id);
    if (rec) {
      zukan.openCreatureMenu(rec);
    }
  },
});

// 図鑑＆長押しメニューコントローラー
const zukan = new ZukanController(
  {
    zukanModal: document.getElementById('zukan-modal'),
    zukanCloseBtn: document.getElementById('zukan-close-btn'),
    zukanProgress: document.getElementById('zukan-progress'),
    zukanEmpty: document.getElementById('zukan-empty'),
    zukanGrid: document.getElementById('zukan-grid'),
    menuModal: document.getElementById('creature-modal'),
    menuCloseBtn: document.getElementById('creature-menu-close-btn'),
    menuImage: document.getElementById('menu-creature-image'),
    menuDate: document.getElementById('menu-creature-date'),
    menuFavoriteBox: document.getElementById('menu-favorite-box'),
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
      if (careChallenge.active) {
        stopCareChallenge(false);
      }
      updateCounts();
      refreshChallengeButtonState();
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
        favoriteFood: pickRandomFavoriteFood(),
        favoriteDiscovered: false,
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
        refreshChallengeButtonState();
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
      if (!FAVORITE_FOOD_TYPES.includes(record.favoriteFood)) {
        record.favoriteFood = pickFavoriteFoodById(record.id);
      }
      recordMap.set(record.id, record);
      if (record.visibleInTank === false) continue;
      const img = await getOrCreateImage(record);
      aquarium.addCreature(record, img, { animateEntry: false });
    }
    updateCounts();
    refreshChallengeButtonState();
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

  // エサ種類の切替パレット
  for (const btn of elements.foodButtons) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const foodType = btn.dataset.food || 'normal';
      selectFoodButtonUI(foodType);
      sound.playPlop();
    });
  }

  // 🎯 おせわチャレンジ（好みあて＆かず）
  elements.challengeStartBtn.addEventListener('click', startCareChallenge);

  elements.challengeHintBtn.addEventListener('click', () => {
    const m = getCurrentMission();
    if (!m || m.kind !== 'discover') return;
    const favMeta = FOOD_INFO[m.favoriteFood] || FOOD_INFO.normal;
    sound.playBubble();
    showToast(`💡 ヒント：${favMeta.hint}`, 3600);
  });

  elements.challengeStopBtn.addEventListener('click', () => {
    stopCareChallenge(false);
    showToast('チャレンジを やめたよ', 1800);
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

  // おうちの方へモーダル（開くたびに保護者ロックを初期化）
  elements.infoBtn.addEventListener('click', () => {
    updateCounts();
    lockParentSettings();
    refreshParentSettingsUI();
    elements.infoModal.classList.remove('hidden');
  });

  const closeInfoModal = () => {
    elements.infoModal.classList.add('hidden');
    lockParentSettings();
  };

  elements.infoCloseBtn.addEventListener('click', closeInfoModal);

  elements.infoModal.addEventListener('click', (event) => {
    if (event.target === elements.infoModal) {
      closeInfoModal();
    }
  });

  // 保護者ロック解除（九九チェック）
  const tryUnlockParent = () => {
    const val = Number(elements.parentQuizInput.value.trim());
    if (val === parentQuizAnswer) {
      elements.parentLockError.classList.add('hidden');
      elements.parentLockBox.classList.add('hidden');
      refreshParentSettingsUI();
      elements.parentSettingsPanel.classList.remove('hidden');
      sound.playCorrect();
    } else {
      elements.parentLockError.classList.remove('hidden');
      elements.parentQuizInput.value = '';
      sound.playNope();
    }
  };

  elements.parentUnlockBtn.addEventListener('click', tryUnlockParent);
  elements.parentQuizInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      tryUnlockParent();
    }
  });

  // 保護者設定の変更ハンドラ
  elements.settingChallengeEnabled.addEventListener('change', async (event) => {
    parentSettings.challengeEnabled = Boolean(event.target.checked);
    if (!parentSettings.challengeEnabled && careChallenge.active) {
      stopCareChallenge(false);
    }
    await saveParentSettings();
    showToast(parentSettings.challengeEnabled ? 'チャレンジ：オン' : 'チャレンジ：オフ', 1800);
  });

  for (const btn of elements.settingCooldownButtons) {
    btn.addEventListener('click', async () => {
      parentSettings.challengeCooldownMin = Number(btn.dataset.min) || 10;
      await saveParentSettings();
      showToast(`きゅうけい：${parentSettings.challengeCooldownMin}ふん にしました`, 1800);
    });
  }

  for (const btn of elements.settingDailyButtons) {
    btn.addEventListener('click', async () => {
      parentSettings.challengeDailyLimit = Number(btn.dataset.limit) || 3;
      await saveParentSettings();
      showToast(`1にち ${parentSettings.challengeDailyLimit}かい まで にしました`, 1800);
    });
  }

  for (const btn of elements.settingFeedCdButtons) {
    btn.addEventListener('click', async () => {
      parentSettings.foodCooldownSec = Number(btn.dataset.sec) || 4;
      await saveParentSettings();
      showToast(`エサまちじかん：${parentSettings.foodCooldownSec}びょう にしました`, 1800);
    });
  }

  elements.parentResetLimitBtn.addEventListener('click', async () => {
    challengeUsage = { date: getTodayKey(), count: 0, lastEndedAt: 0 };
    await setSetting('challengeUsage', challengeUsage);
    refreshParentSettingsUI();
    refreshChallengeButtonState();
    showToast('きょうの チャレンジ制限を リセットしました', 2000);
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

  // 保護者設定・本日のチャレンジ制限を復元
  const savedParent = await getSetting('parentSettings', null);
  if (savedParent && typeof savedParent === 'object') {
    parentSettings = {
      challengeEnabled: savedParent.challengeEnabled !== false,
      challengeCooldownMin: Number(savedParent.challengeCooldownMin) || 10,
      challengeDailyLimit: Number(savedParent.challengeDailyLimit) || 3,
      foodCooldownSec: Number(savedParent.foodCooldownSec) || 4,
    };
  }
  aquarium.setFoodCooldown(parentSettings.foodCooldownSec);
  updateFoodCooldownUI(0, parentSettings.foodCooldownSec);

  const savedUsage = await getSetting('challengeUsage', null);
  challengeUsage = normalizeUsage(savedUsage);
  refreshParentSettingsUI();
  refreshChallengeButtonState();

  // 休憩タイマーの表示を10秒ごとに自動更新
  setInterval(() => {
    refreshChallengeButtonState();
  }, 10000);

  await requestPersistentStorage();
  await loadSavedCreatures();
}

init();
