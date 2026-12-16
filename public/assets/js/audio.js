const desired = {
  volume: 0.5,
  active: { rain: false, wind: false, waves: false },
};

const SOUND_NAMES = ['rain', 'wind', 'waves'];
const SOUND_BASE_GAIN = { rain: 0.16, wind: 0.28, waves: 0.38 };

let ctx = null;
let master = null;
let graphBuilt = false;
let unlockBound = false;
const nodes = new Map();

function AudioCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

export function ambientSupported() {
  return Boolean(AudioCtor());
}

function buildNoiseBuffer(color) {
  const seconds = 5;
  const frames = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, frames, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    if (color === 'white') {
      for (let index = 0; index < frames; index += 1) data[index] = Math.random() * 2 - 1;
    } else {
      let last = 0;
      for (let index = 0; index < frames; index += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[index] = last * 3.2;
      }
    }
  }
  return buffer;
}

function addSlowLfo(target, rate, depth, baseValue) {
  target.value = baseValue;
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = rate;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = depth;
  lfo.connect(lfoGain).connect(target);
  lfo.start();
}

function buildSound(name) {
  const source = ctx.createBufferSource();
  source.buffer = buildNoiseBuffer(name === 'rain' ? 'white' : 'brown');
  source.loop = true;

  const out = ctx.createGain();
  out.gain.value = 0.0001;
  out.connect(master);

  if (name === 'rain') {
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 850;
    highpass.Q.value = 0.4;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 6500;
    lowpass.Q.value = 0.3;
    source.connect(highpass).connect(lowpass).connect(out);
  } else if (name === 'wind') {
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.Q.value = 0.9;
    addSlowLfo(lowpass.frequency, 0.07, 220, 520);
    source.connect(lowpass).connect(out);
  } else {
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 460;
    bandpass.Q.value = 0.6;
    const swell = ctx.createGain();
    addSlowLfo(swell.gain, 0.11, 0.42, 0.55);
    source.connect(bandpass).connect(swell).connect(out);
  }

  source.start();
  nodes.set(name, { source, out });
}

function applySound(name, immediate = false) {
  const node = nodes.get(name);
  if (!node || !ctx) return;
  const target = desired.active[name] ? SOUND_BASE_GAIN[name] : 0.0001;
  const time = ctx.currentTime;
  if (immediate) node.out.gain.setValueAtTime(target, time);
  else node.out.gain.setTargetAtTime(target, time, desired.active[name] ? 0.35 : 0.16);
}

function applyMaster() {
  if (!master || !ctx) return;
  master.gain.setTargetAtTime(Math.max(0.0001, desired.volume * 0.8), ctx.currentTime, 0.06);
}

function ensureGraph() {
  const Ctor = AudioCtor();
  if (!Ctor) return false;
  try {
    if (!ctx) {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = Math.max(0.0001, desired.volume * 0.8);
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!graphBuilt) {
      for (const name of SOUND_NAMES) buildSound(name);
      graphBuilt = true;
    }
    for (const name of SOUND_NAMES) applySound(name);
    applyMaster();
    return true;
  } catch {
    return false;
  }
}

function bindUnlock() {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const events = ['pointerdown', 'keydown', 'touchstart'];
  const unlock = () => {
    for (const eventName of events) window.removeEventListener(eventName, unlock, true);
    if (SOUND_NAMES.some((name) => desired.active[name])) ensureGraph();
  };
  for (const eventName of events) window.addEventListener(eventName, unlock, { capture: true, passive: true });
}

export function initAmbient(ambient) {
  desired.volume = Math.min(1, Math.max(0, Number(ambient?.volume ?? 0.5) || 0));
  for (const name of SOUND_NAMES) desired.active[name] = Boolean(ambient?.active?.[name]);
  bindUnlock();
  if (graphBuilt) {
    for (const name of SOUND_NAMES) applySound(name);
    applyMaster();
  }
  return ambientSupported();
}

export function setAmbientSound(name, on) {
  if (!SOUND_NAMES.includes(name)) return;
  desired.active[name] = Boolean(on);
  if (!ambientSupported()) return;
  if (on || ctx) ensureGraph();
  applySound(name);
}

export function setAmbientVolume(volume) {
  desired.volume = Math.min(1, Math.max(0, Number(volume) || 0));
  applyMaster();
}

export function playChime(kind = 'focus-end') {
  if (!ambientSupported()) return;
  if (!ensureGraph()) return;
  if (!ctx) return;

  const notes = kind === 'focus-end' ? [523.25, 659.25, 783.99] : [659.25, 523.25, 392];
  const start = ctx.currentTime + 0.04;

  notes.forEach((frequency, index) => {
    const at = start + index * 0.15;
    const oscillator = ctx.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.11, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.85);

    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.9);
  });
}
