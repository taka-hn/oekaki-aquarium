const COMBO_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

// 昼モード：明るく澄んだ水族館のペンタトニック＆メジャー9和音
const DAY_CHORDS = [
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0],  // Am7
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [196.0, 246.94, 293.66, 392.0],  // G6
];
const DAY_MELODY = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

// 夜モード：幻想的で落ち着いたオルゴール風の深海和音
const NIGHT_CHORDS = [
  [220.0, 261.63, 329.63, 392.0],  // Am7
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [146.83, 220.0, 261.63, 329.63], // Dm9
  [164.81, 246.94, 293.66, 392.0], // Em7
];
const NIGHT_MELODY = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

/**
 * 外部音声ファイル不要の Web Audio API 水中効果音 ＆ やさしい水中BGMジェネレーター
 */
export class SoundEffects {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.bgmEnabled = true;
    this.mood = 'day'; // 'day' | 'night'

    // BGM 制御ステート
    this.bgmRunning = false;
    this.bgmMaster = null;
    this.ambientNoiseNode = null;
    this.chordTimer = null;
    this.melodyTimer = null;
    this.chordIndex = 0;

    // タブがバックグラウンドに入ったら自動で音を一時停止
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        this.ctx.suspend().catch(() => {});
      } else if (this.enabled) {
        this.ctx.resume().catch(() => {});
      }
    });
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.syncBgmState();
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
    this.syncBgmState();
  }

  setMood(mood) {
    this.mood = mood === 'night' ? 'night' : 'day';
  }

  /**
   * 最初のユーザー操作で AudioContext をアンロックし、BGM が有効なら静かにフェードインする
   */
  unlockAndStartBgm() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (ctx && this.bgmEnabled && !this.bgmRunning) {
      this.startBgm();
    }
  }

  syncBgmState() {
    if (this.enabled && this.bgmEnabled) {
      if (this.ctx && !this.bgmRunning) {
        this.startBgm();
      } else if (this.bgmMaster && this.ctx) {
        const now = this.ctx.currentTime;
        this.bgmMaster.gain.cancelScheduledValues(now);
        this.bgmMaster.gain.setTargetAtTime(0.95, now, 0.35);
      }
    } else if (this.bgmRunning) {
      this.stopBgm();
    }
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // ===== やさしい水中BGM（和音パッド ＋ 水中ゆらぎ環境音 ＋ 柔らかな水琴ベル） =====

  startBgm() {
    if (this.bgmRunning || !this.enabled || !this.bgmEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.bgmRunning = true;

    // BGM 専用マスターゲイン（優しくフェードイン）
    this.bgmMaster = ctx.createGain();
    this.bgmMaster.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.bgmMaster.gain.linearRampToValueAtTime(0.95, ctx.currentTime + 1.8);
    this.bgmMaster.connect(ctx.destination);

    // 1. 柔らかな深海ゆらぎ環境音（低域フィルタノイズ）
    this.startOceanAmbience(ctx);

    // 2. ゆったり移り変わる水中和音パッド
    this.scheduleNextChord();

    // 3. 水滴・オルゴール風のやさしい単音アルペジオ
    this.scheduleNextMelodyNote();
  }

  stopBgm() {
    this.bgmRunning = false;
    clearTimeout(this.chordTimer);
    clearTimeout(this.melodyTimer);
    this.chordTimer = null;
    this.melodyTimer = null;

    if (this.ambientNoiseNode) {
      try { this.ambientNoiseNode.stop(); } catch { /* ignore */ }
      try { this.ambientNoiseNode.disconnect(); } catch { /* ignore */ }
      this.ambientNoiseNode = null;
    }

    if (this.bgmMaster && this.ctx) {
      const master = this.bgmMaster;
      this.bgmMaster = null;
      const now = this.ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0.0001, now + 0.35);
        setTimeout(() => {
          try { master.disconnect(); } catch { /* ignore */ }
        }, 420);
      } catch {
        // ignore
      }
    }
  }

  startOceanAmbience(ctx) {
    const bufferLen = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // やさしいブラウンノイズ生成
    let last = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.4;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;

    // ゆっくり波のように揺らぐ LFO
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.14;
    lfoGain.gain.value = 75;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.045;

    src.connect(filter);
    filter.connect(ambGain);
    ambGain.connect(this.bgmMaster);
    src.start();

    this.ambientNoiseNode = src;
  }

  scheduleNextChord() {
    if (!this.bgmRunning || !this.ctx || !this.bgmMaster) return;

    const ctx = this.ctx;
    const chords = this.mood === 'night' ? NIGHT_CHORDS : DAY_CHORDS;
    const notes = chords[this.chordIndex % chords.length];
    this.chordIndex = (this.chordIndex + 1) % chords.length;

    const dur = this.mood === 'night' ? 6.2 : 5.2;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.mood === 'night' ? 520 : 680;
    filter.connect(this.bgmMaster);

    for (const freq of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.015, now + 1.4);
      g.gain.setValueAtTime(0.015, now + dur - 1.6);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.4);

      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.5);
    }

    this.chordTimer = setTimeout(() => this.scheduleNextChord(), (dur - 0.6) * 1000);
  }

  scheduleNextMelodyNote() {
    if (!this.bgmRunning || !this.ctx || !this.bgmMaster) return;

    const ctx = this.ctx;
    const scale = this.mood === 'night' ? NIGHT_MELODY : DAY_MELODY;
    const freq = scale[Math.floor(Math.random() * scale.length)];
    const now = ctx.currentTime;

    // 柔らかなマリンバ／オルゴール風の一滴音
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = this.mood === 'night' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    const peak = this.mood === 'night' ? 0.022 : 0.024;
    const decay = this.mood === 'night' ? 1.9 : 1.3;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = this.mood === 'night' ? 1400 : 1900;

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.bgmMaster);
    osc.start(now);
    osc.stop(now + decay + 0.05);

    const nextDelay = this.mood === 'night'
      ? 1400 + Math.random() * 1800
      : 950 + Math.random() * 1400;
    this.melodyTimer = setTimeout(() => this.scheduleNextMelodyNote(), nextDelay);
  }

  // ===== 効果音 =====

  playTone(freq, startOffset, duration, type = 'sine', volume = 0.09, endFreq = null) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.015);
  }

  playPlop() {
    this.playTone(340, 0, 0.11, 'sine', 0.11, 690);
  }

  playBubble() {
    this.playTone(480, 0, 0.09, 'sine', 0.09, 780);
    this.playTone(620, 0.07, 0.09, 'sine', 0.09, 980);
  }

  playEat(combo = 1) {
    const idx = Math.min(COMBO_SCALE.length - 1, Math.max(0, combo - 1));
    const base = COMBO_SCALE[idx];
    this.playTone(base, 0, 0.1, 'triangle', 0.095);
    this.playTone(base * 1.25, 0.045, 0.11, 'triangle', 0.085);
  }

  playDash() {
    this.playTone(380, 0, 0.16, 'sawtooth', 0.055, 1120);
    this.playTone(760, 0.05, 0.14, 'triangle', 0.08, 1380);
  }

  playSpin() {
    this.playTone(540, 0, 0.08, 'sine', 0.09, 860);
    this.playTone(860, 0.06, 0.08, 'sine', 0.09, 640);
    this.playTone(720, 0.12, 0.12, 'sine', 0.09, 1180);
  }

  playRainbow() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      this.playTone(f, i * 0.045, 0.18, 'sine', 0.085);
    });
  }

  playShower() {
    const freqs = [420, 520, 620, 740, 880, 1020];
    freqs.forEach((f, i) => {
      this.playTone(f, i * 0.045, 0.09, 'sine', 0.08, f * 1.35);
    });
  }

  playShellOpen() {
    [659.25, 880, 1174.66, 1567.98].forEach((f, i) => {
      this.playTone(f, i * 0.055, 0.22, 'sine', 0.09);
    });
  }

  playLevelUp() {
    const melody = [
      [523.25, 0.0, 0.12],
      [659.25, 0.1, 0.12],
      [783.99, 0.2, 0.12],
      [1046.5, 0.3, 0.35],
    ];
    for (const [f, offset, dur] of melody) {
      this.playTone(f, offset, dur, 'triangle', 0.1);
    }
  }

  playGameFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i * 0.08, i === notes.length - 1 ? 0.36 : 0.14, 'triangle', 0.1);
    });
  }

  /**
   * 好きなエサを初めて発見したときのきらめき音
   */
  playDiscover() {
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, i) => {
      this.playTone(f, i * 0.06, i === notes.length - 1 ? 0.34 : 0.14, 'sine', 0.095);
    });
  }

  /**
   * 好みじゃないエサ（ぷいっ）・まちがえ時のやさしい「うーん」音
   */
  playNope() {
    this.playTone(320, 0, 0.11, 'triangle', 0.075, 250);
    this.playTone(250, 0.11, 0.14, 'triangle', 0.07, 210);
  }

  /**
   * 算数クイズ・ミッション正解のピンポン音
   */
  playCorrect() {
    this.playTone(659.25, 0, 0.11, 'sine', 0.1);
    this.playTone(880.0, 0.09, 0.22, 'sine', 0.1);
  }

  playWaveDance() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const duration = 0.65;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
    filter.frequency.exponentialRampToValueAtTime(360, now + duration);
    filter.Q.value = 0.9;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.01, now);
    nGain.gain.linearRampToValueAtTime(0.18, now + 0.22);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    const danceNotes = [
      [523.25, 0.18],
      [659.25, 0.3],
      [783.99, 0.42],
      [659.25, 0.54],
      [880.0, 0.66],
      [1046.5, 0.78],
      [880.0, 0.92],
      [1046.5, 1.06],
    ];
    for (const [freq, offset] of danceNotes) {
      this.playTone(freq, offset, 0.15, 'triangle', 0.085);
    }
  }

  playSplash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.28);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.26);
    filter.Q.value = 1.2;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.playTone(freq, 0.08 + i * 0.065, 0.22, 'sine', 0.09);
    });
  }
}
