// Makes the sounds for the end of the rest between sets: plain WAV files
// synthesised here from sine waves and noise (no recordings), so they are ours
// to ship under the AGPL. Run with `node scripts/rest-sounds.mjs` after a
// change; it writes public/sounds/ (web) and the Android raw resources (the
// notification channels of the app play those, so the phone lowers music).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RATE = 22050;

/** Deterministic noise, so every run writes the same bytes. */
function noise(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 2 ** 32) * 2 - 1;
  };
}

function buffer(seconds) {
  return new Float32Array(Math.round(seconds * RATE));
}

/** One strike of a bell: inharmonic partials, each fading at its own speed, and a short metallic click. */
function strike(out, at, f0, partials, rnd) {
  const start = Math.round(at * RATE);
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / RATE;
    let v = 0;
    for (const [ratio, amp, decay] of partials) v += amp * Math.exp(-t / decay) * Math.sin(2 * Math.PI * f0 * ratio * t);
    if (t < 0.012) v += 0.6 * (1 - t / 0.012) * rnd();
    out[i] += v;
  }
}

/** Boxing-ring bell: three quick, bright strikes. The default. */
function campana() {
  const out = buffer(2.4);
  const rnd = noise(7);
  const partials = [
    [1, 1, 0.9],
    [2.02, 0.7, 0.6],
    [2.76, 0.55, 0.45],
    [4.07, 0.35, 0.3],
    [5.4, 0.25, 0.2],
    [8.93, 0.12, 0.1],
  ];
  for (const at of [0, 0.32, 0.64]) strike(out, at, 760, partials, rnd);
  return out;
}

/** A deep gong, one long strike. */
function gong() {
  const out = buffer(3);
  const rnd = noise(11);
  strike(
    out,
    0,
    150,
    [
      [1, 1, 1.6],
      [1.48, 0.8, 1.3],
      [2.13, 0.6, 1.1],
      [2.9, 0.45, 0.8],
      [3.76, 0.3, 0.6],
      [5.12, 0.2, 0.4],
    ],
    rnd,
  );
  return out;
}

/** Digital alarm: four short square-ish beeps. */
function alarma() {
  const out = buffer(1.6);
  for (const at of [0, 0.2, 0.4, 0.6, 1.0, 1.2]) {
    const start = Math.round(at * RATE);
    const len = Math.round(0.12 * RATE);
    for (let i = 0; i < len && start + i < out.length; i++) {
      const t = i / RATE;
      // Odd harmonics of 1 kHz: buzzy and easy to hear over music.
      const v = Math.sin(2 * Math.PI * 1000 * t) + Math.sin(2 * Math.PI * 3000 * t) / 3 + Math.sin(2 * Math.PI * 5000 * t) / 5;
      const edge = Math.min(1, i / 60, (len - i) / 60);
      out[start + i] += v * edge;
    }
  }
  return out;
}

/** The soft double beep the app had before. */
function pitido() {
  const out = buffer(0.6);
  for (const at of [0, 0.25]) {
    const start = Math.round(at * RATE);
    const len = Math.round(0.15 * RATE);
    for (let i = 0; i < len; i++) {
      const edge = Math.min(1, i / 80, (len - i) / 80);
      out[start + i] += Math.sin((2 * Math.PI * 880 * i) / RATE) * edge;
    }
  }
  return out;
}

/** Loud but never clipping: peak at -0.5 dBFS, with a short fade at the very end. */
function normalise(x, peak = 0.94) {
  let max = 0;
  for (const v of x) max = Math.max(max, Math.abs(v));
  const k = max > 0 ? peak / max : 1;
  const fade = Math.round(0.05 * RATE);
  return x.map((v, i) => v * k * Math.min(1, (x.length - i) / fade));
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Near silence, for the Android channel «Solo vibración» (a channel always has a sound). */
function silencio() {
  return buffer(0.3);
}

const SOUNDS = { campana, gong, alarma, pitido, silencio };
const web = join(ROOT, 'public', 'sounds');
const raw = join(ROOT, 'android', 'app', 'src', 'main', 'res', 'raw');
mkdirSync(web, { recursive: true });
mkdirSync(raw, { recursive: true });
for (const [name, make] of Object.entries(SOUNDS)) {
  const bytes = wav(normalise(make()));
  if (name !== 'silencio') writeFileSync(join(web, `descanso-${name}.wav`), bytes);
  // Android resource names: lowercase letters, digits and underscores.
  writeFileSync(join(raw, `descanso_${name}.wav`), bytes);
  console.log(`${name}: ${(bytes.length / 1024).toFixed(0)} KB`);
}
