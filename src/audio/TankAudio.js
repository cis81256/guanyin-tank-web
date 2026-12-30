export class TankAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = false;
    this.started = false;
    this.clatterAcc = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.72;
    this.master.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // 1. Engine rumble
    this.engOsc1 = this.ctx.createOscillator();
    this.engOsc2 = this.ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc2.type = 'triangle';
    this.engOsc1.frequency.value = 34;
    this.engOsc2.frequency.value = 68;
    this.engFilter = this.ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 120;
    this.engFilter.Q.value = 3.2;
    this.engGain = this.ctx.createGain();
    this.engGain.gain.value = 0.14;
    this.engOsc1.connect(this.engFilter);
    this.engOsc2.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.engOsc1.start();
    this.engOsc2.start();

    // 2. Mud drag continuous filtered noise
    this.mudSrc = this.ctx.createBufferSource();
    this.mudSrc.buffer = this.noiseBuf;
    this.mudSrc.loop = true;
    this.mudFilter = this.ctx.createBiquadFilter();
    this.mudFilter.type = 'lowpass';
    this.mudFilter.frequency.value = 280;
    this.mudFilter.Q.value = 1.6;
    this.mudGain = this.ctx.createGain();
    this.mudGain.gain.value = 0.0001;
    this.mudSrc.connect(this.mudFilter);
    this.mudFilter.connect(this.mudGain);
    this.mudGain.connect(this.master);
    this.mudSrc.start();

    this.started = true;
  }

  update(dt, { speedKmh = 0, rpmRatio = 0, throttle = 0, surface = 'road' }) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const load = Math.min(1, Math.max(rpmRatio, Math.abs(throttle) * 0.5));
    this.engOsc1.frequency.setTargetAtTime(34 + load * 42, now, 0.12);
    this.engOsc2.frequency.setTargetAtTime(68 + load * 84, now, 0.12);
    this.engFilter.frequency.setTargetAtTime(115 + load * 260, now, 0.12);
    this.engGain.gain.setTargetAtTime(0.13 + load * 0.14, now, 0.12);

    // Track clatter: metallic pulses scaling linearly with speed
    const spd = Math.abs(speedKmh);
    if (spd > 1.2) {
      const rate = 2.8 + spd * 0.42;
      this.clatterAcc += dt * rate;
      if (this.clatterAcc >= 1) {
        this.clatterAcc %= 1;
        this._playTrackClank(Math.min(1, spd / 35));
      }
    }

    // Mud squelch/drag
    const inMud = (surface === 'mud' || surface === 'water') && spd > 0.8;
    const mudTarget = inMud ? Math.min(0.32, 0.06 + spd * 0.014) : 0.0001;
    this.mudGain.gain.setTargetAtTime(mudTarget, now, 0.15);
    this.mudFilter.frequency.setTargetAtTime(220 + spd * 14, now, 0.15);
  }

  _playTrackClank(intensity) {
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520 + Math.random() * 240;
    bp.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055 + intensity * 0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.05);
  }

  playFire(ammo = 'APFSDS') {
    this.init();
    const now = this.ctx.currentTime;
    const cfg = ammo === 'HE'
      ? { subF: 115, cut: 1300, dur: 1.5, vol: 1.0 }
      : ammo === 'HEAT'
        ? { subF: 135, cut: 1650, dur: 1.2, vol: 0.9 }
        : { subF: 170, cut: 2200, dur: 0.95, vol: 0.85 };

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(cfg.subF, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.4);
    og.gain.setValueAtTime(cfg.vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(og);
    og.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.5);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cfg.cut, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + cfg.dur);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(cfg.vol * 0.9, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + cfg.dur);
    ns.connect(lp);
    lp.connect(ng);
    ng.connect(this.master);
    ns.start(now);
    ns.stop(now + cfg.dur + 0.05);

    // Breech eject + reload clank
    this._clank(now + 0.42, 560, 0.18, 0.22);
    this._clank(now + 2.35, 430, 0.22, 0.24);
  }

  playCollapse() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const ns = this.ctx.createBufferSource();
    ns.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(75, now + 1.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    ns.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    ns.start(now);
    ns.stop(now + 1.25);
  }

  playExplosion(big = false) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = big ? 1.4 : 0.9;
    const ns = this.ctx.createBufferSource();
    ns.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(big ? 800 : 620, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(big ? 0.85 : 0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    ns.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    ns.start(now);
    ns.stop(now + dur + 0.05);
  }

  playRcImpact() {
    if (!this.ctx) return;
    this._clank(this.ctx.currentTime, 240, 0.25, 0.35);
  }

  _clank(t, freq, dur, vol) {
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
    bp.type = 'bandpass';
    bp.frequency.value = freq * 1.4;
    bp.Q.value = 5;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  toggleMute() {
    this.init();
    this.muted = !this.muted;
    this.master.gain.value = this.muted ? 0 : 0.72;
    return this.muted;
  }
}
