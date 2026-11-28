// Sounds, synthesised with Web Audio, so there are no files to ship or license.
// Swap any of these for real samples: `new Audio('sounds/move.mp3').play()`.

let ctx = null;
const audio = () => (ctx ??= new AudioContext());

/** A short pitched tone. */
function tone({ freq, to, dur = 0.12, type = 'sine', gain = 0.06, delay = 0 }) {
  const a = audio();
  const t = a.currentTime + delay;
  const osc = a.createOscillator();
  const env = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(env).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** A wooden "tock": a burst of filtered noise. */
function knock({ gain = 0.35, dur = 0.05, cutoff = 2200, delay = 0 } = {}) {
  const a = audio();
  const t = a.currentTime + delay;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const env = a.createGain();
  env.gain.value = gain;
  src.connect(filter).connect(env).connect(a.destination);
  src.start(t);
}

const SOUNDS = {
  move: () => knock(),
  capture: () => {
    knock({ gain: 0.5, dur: 0.07, cutoff: 1300 });
    knock({ gain: 0.2, dur: 0.04, cutoff: 3000, delay: 0.03 });
  },
  check: () => {
    knock();
    tone({ freq: 880, dur: 0.14, gain: 0.04, delay: 0.03 });
  },
  start: () => {
    tone({ freq: 523, dur: 0.14 });
    tone({ freq: 784, dur: 0.2, delay: 0.1 });
  },
  end: () => [523, 659, 784].forEach((freq, i) => tone({ freq, dur: 0.3, gain: 0.05, delay: i * 0.09 })),
  notify: () => tone({ freq: 740, to: 988, dur: 0.16 }),
  lowTime: () => {
    tone({ freq: 1180, dur: 0.06, gain: 0.04 });
    tone({ freq: 1180, dur: 0.06, gain: 0.04, delay: 0.13 });
  },
};

export const sounds = {
  enabled: true,
  play(name) {
    if (!this.enabled) return;
    try {
      SOUNDS[name]?.();
    } catch {
      // No audio device, or the page isn't allowed to play yet: stay quiet.
    }
  },
};
