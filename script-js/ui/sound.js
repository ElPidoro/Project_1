let focusAudioCtx = null;

function ensureAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!focusAudioCtx) {
    focusAudioCtx = new AudioCtx();
  }
  if (focusAudioCtx.state === "suspended") {
    focusAudioCtx.resume().catch(() => {});
  }
  return focusAudioCtx;
}

function playToneSequence(notes, options = {}) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const { type = "sine", attack = 0.01 } = options;
  const now = ctx.currentTime;

  notes.forEach(({ freq, delay = 0, duration = 0.14, gain = 0.08 }) => {
    const start = now + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  });
}

export function playFocusCompleteSound() {
  playToneSequence([
    { freq: 587.33, delay: 0, duration: 0.16, gain: 0.09 },
    { freq: 783.99, delay: 0.14, duration: 0.22, gain: 0.1 },
    { freq: 1046.5, delay: 0.3, duration: 0.32, gain: 0.09 }
  ], { type: "triangle" });
}

export function playAllCompleteSound() {
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.14, gain: 0.08 },
    { freq: 659.25, delay: 0.1, duration: 0.16, gain: 0.09 },
    { freq: 783.99, delay: 0.2, duration: 0.18, gain: 0.09 },
    { freq: 1046.5, delay: 0.31, duration: 0.32, gain: 0.1 }
  ], { type: "triangle" });
}

export function playCheckSound() {
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.09, gain: 0.06 },
    { freq: 659.25, delay: 0.07, duration: 0.12, gain: 0.07 }
  ], { type: "sine" });
}

export function playWaterSound() {
  playToneSequence([
    { freq: 440, delay: 0, duration: 0.08, gain: 0.05 },
    { freq: 587.33, delay: 0.06, duration: 0.11, gain: 0.06 }
  ], { type: "sine" });
}

export function playWaterCompleteSound() {
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.14, gain: 0.08 },
    { freq: 659.25, delay: 0.1, duration: 0.16, gain: 0.09 },
    { freq: 783.99, delay: 0.2, duration: 0.18, gain: 0.09 },
    { freq: 1046.5, delay: 0.31, duration: 0.32, gain: 0.1 }
  ], { type: "triangle" });
}
