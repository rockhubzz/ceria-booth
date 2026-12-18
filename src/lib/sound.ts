/**
 * Tiny synthesised shutter click using the Web Audio API. No audio file needed,
 * and the sound can be turned off from the camera step.
 */

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

export function createShutterAudio(): AudioContext | null {
  try {
    const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!Ctor) return null;
    return new Ctor();
  } catch {
    return null;
  }
}

function noiseBurst(ctx: AudioContext, startAt: number, duration: number, frequency: number, level: number): void {
  const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) {
    const t = i / frames;
    // White noise with a fast exponential decay sounds like a mechanical click.
    channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.4);
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(frequency, startAt);
  filter.Q.setValueAtTime(0.9, startAt);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, startAt);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(startAt);
  source.stop(startAt + duration + 0.01);
}

export function playShutterSound(ctx: AudioContext): void {
  const now = ctx.currentTime;
  // Two quick clicks (mirror up, shutter) plus a soft low thump.
  noiseBurst(ctx, now, 0.055, 2600, 0.34);
  noiseBurst(ctx, now + 0.07, 0.07, 1700, 0.26);

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(170, now);
  osc.frequency.exponentialRampToValueAtTime(72, now + 0.09);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.16, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.12);
}
