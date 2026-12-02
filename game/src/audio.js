// All sound is synthesised with WebAudio — no audio files, no network.
// Engine hum follows speed, tyres hiss when the car drifts, and the
// countdown, lap and finish moments get their own beeps.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let skidSource = null;
  let skidGain = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);

      // Engine: two detuned saws through a low-pass filter.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineOsc2.frequency.value = 28;
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 700;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();

      // Skid: looped white noise through a band-pass filter.
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSource = ctx.createBufferSource();
      skidSource.buffer = buf;
      skidSource.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 900;
      skidFilter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSource.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSource.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (ensure() && ctx.state === 'suspended') ctx.resume();
  }

  function beep(freq, dur, when = 0, type = 'sine', vol = 0.35) {
    if (!ensure()) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  return {
    get muted() { return muted; },
    unlock() { resume(); },
    /** Call every frame while racing: speedRatio 0..1, throttle 0..1. */
    engine(speedRatio, throttle, drifting) {
      if (!ensure() || !started) return;
      const t = ctx.currentTime;
      const rpm = 0.25 + speedRatio * 0.75 + throttle * 0.08;
      engineOsc.frequency.setTargetAtTime(52 + rpm * 210, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(26 + rpm * 105, t, 0.06);
      engineFilter.frequency.setTargetAtTime(500 + rpm * 1600, t, 0.08);
      engineGain.gain.setTargetAtTime(muted ? 0 : 0.045 + throttle * 0.05, t, 0.09);
      skidGain.gain.setTargetAtTime(muted || !drifting ? 0 : 0.11, t, 0.05);
    },
    engineOff() {
      if (!ctx) return;
      const t = ctx.currentTime;
      engineGain.gain.setTargetAtTime(0, t, 0.1);
      skidGain.gain.setTargetAtTime(0, t, 0.1);
    },
    countBeep(final) {
      if (final) { beep(1320, 0.5, 0, 'sine', 0.5); beep(660, 0.5, 0, 'triangle', 0.25); }
      else beep(880, 0.22, 0, 'sine', 0.45);
    },
    lapBeep() { beep(1046, 0.16, 0, 'sine', 0.4); beep(1568, 0.28, 0.12, 'sine', 0.35); },
    scrape() { beep(220, 0.08, 0, 'sawtooth', 0.12); },
    fanfare() {
      [523, 659, 784, 1046, 1318].forEach((f, i) => beep(f, 0.34, i * 0.13, 'triangle', 0.4));
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
  };
}
