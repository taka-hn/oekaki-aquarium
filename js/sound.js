const COMBO_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

/**
 * 外部音声ファイル不要の Web Audio API 水中効果音ジェネレーター
 */
export class SoundEffects {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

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

  /** ポチャン（エサやり・水面タップ） */
  playPlop() {
    this.playTone(340, 0, 0.11, 'sine', 0.11, 690);
  }

  /** ブクブク（魚タップ・喜び） */
  playBubble() {
    this.playTone(480, 0, 0.09, 'sine', 0.09, 780);
    this.playTone(620, 0.07, 0.09, 'sine', 0.09, 980);
  }

  /** パクッ！（通常エサ・コンボ数に応じて音階が上がる！） */
  playEat(combo = 1) {
    const idx = Math.min(COMBO_SCALE.length - 1, Math.max(0, combo - 1));
    const base = COMBO_SCALE[idx];
    this.playTone(base, 0, 0.1, 'triangle', 0.095);
    this.playTone(base * 1.25, 0.045, 0.11, 'triangle', 0.085);
  }

  /** ビュン！（ダッシュエサ） */
  playDash() {
    this.playTone(380, 0, 0.16, 'sawtooth', 0.055, 1120);
    this.playTone(760, 0.05, 0.14, 'triangle', 0.08, 1380);
  }

  /** くるりん！（ぷかぷかエサの宙返り） */
  playSpin() {
    this.playTone(540, 0, 0.08, 'sine', 0.09, 860);
    this.playTone(860, 0.06, 0.08, 'sine', 0.09, 640);
    this.playTone(720, 0.12, 0.12, 'sine', 0.09, 1180);
  }

  /** キラキラ〜！（にじいろエサ） */
  playRainbow() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      this.playTone(f, i * 0.045, 0.18, 'sine', 0.085);
    });
  }

  /** パラパラ〜！（エサシャワー） */
  playShower() {
    const freqs = [420, 520, 620, 740, 880, 1020];
    freqs.forEach((f, i) => {
      this.playTone(f, i * 0.045, 0.09, 'sine', 0.08, f * 1.35);
    });
  }

  /** キラーン！（海底の貝がら・真珠オープン） */
  playShellOpen() {
    [659.25, 880, 1174.66, 1567.98].forEach((f, i) => {
      this.playTone(f, i * 0.055, 0.22, 'sine', 0.09);
    });
  }

  /** ファンファーレ！（王冠・レベルアップ！） */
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

  /** お祝いチャイム（30秒まんぷくチャレンジ終了） */
  playGameFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i * 0.08, i === notes.length - 1 ? 0.36 : 0.14, 'triangle', 0.1);
    });
  }

  /** 🌊 なみ＆ダンス！（大きな波しぶき＋リズミカルなダンスメロディ） */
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

  /** ザブーン＆チャラーン（スワイプで水槽へ飛び込んだ！） */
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
