import { useSyncExternalStore } from 'react';

/**
 * The sound at the end of the rest between sets, chosen in Ajustes (stored
 * per device). The files are made by scripts/rest-sounds.mjs.
 *
 * Over music: on iPhone (Safari 16.4+) the page asks for a «transient» audio
 * session, which lowers the other app's audio while the sound plays. Chrome
 * plays a short <audio> as a brief sound too; whether the music goes down
 * there depends on the phone. The Android app does not use this: its
 * notification plays the sound, and Android always lowers music for those.
 */

export type RestSound = 'campana' | 'gong' | 'alarma' | 'pitido' | 'vibracion';

export const REST_SOUNDS: { value: RestSound; label: string }[] = [
  { value: 'campana', label: 'Campana de boxeo' },
  { value: 'gong', label: 'Gong' },
  { value: 'alarma', label: 'Alarma digital' },
  { value: 'pitido', label: 'Pitido suave' },
  { value: 'vibracion', label: 'Solo vibración' },
];

export const DEFAULT_REST_SOUND: RestSound = 'campana';
const KEY = 'gt.restSound';

const isSound = (v: unknown): v is RestSound => REST_SOUNDS.some((s) => s.value === v);

let cached: RestSound | undefined;
const listeners = new Set<() => void>();

export function getRestSound(): RestSound {
  if (cached === undefined) {
    try {
      const v = localStorage.getItem(KEY);
      cached = isSound(v) ? v : DEFAULT_REST_SOUND;
    } catch {
      cached = DEFAULT_REST_SOUND;
    }
  }
  return cached;
}

export function setRestSound(sound: RestSound): void {
  cached = sound;
  try {
    localStorage.setItem(KEY, sound);
  } catch {
    // Private mode: it still works until the page reloads.
  }
  listeners.forEach((l) => l());
}

export function resetRestSoundCache(): void {
  cached = undefined;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useRestSound(): RestSound {
  return useSyncExternalStore(subscribe, getRestSound);
}

export const soundUrl = (sound: Exclude<RestSound, 'vibracion'>) => `/sounds/descanso-${sound}.wav`;

/** The buzz at the end of the rest: three long pulses, easy to feel in a pocket. */
export const REST_VIBRATION = [500, 200, 500, 200, 500];

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

/** Ask the browser to lower other audio while ours plays (iPhone); harmless elsewhere. */
function duckOthers(on: boolean | 'mix') {
  const session = (navigator as AudioSessionNav).audioSession;
  if (!session) return;
  try {
    // 'ambient' mixes with the music without touching it (for the silent warm-up).
    session.type = on === 'mix' ? 'ambient' : on ? 'transient' : 'auto';
  } catch {
    // Read-only or unknown value in this browser.
  }
}

let player: HTMLAudioElement | null = null;

function audio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  player ??= new Audio();
  return player;
}

/**
 * Call from a tap (the «Serie hecha» button): browsers only let a page play
 * sound later if it started playing after a touch. Plays the chosen sound
 * muted for a moment, which also downloads it.
 */
export function unlockRestSound(sound: RestSound = getRestSound()): void {
  const a = audio();
  if (!a || sound === 'vibracion') return;
  try {
    duckOthers('mix');
    a.src = soundUrl(sound);
    a.muted = true;
    const p = a.play();
    const stop = () => {
      a.pause();
      a.currentTime = 0;
      a.muted = false;
    };
    if (p && typeof p.then === 'function') p.then(stop, () => (a.muted = false));
    else stop();
  } catch {
    // No sound in this browser.
  }
}

/** Play the sound and buzz. Used when the rest is over and to try a sound in Ajustes. */
export function playRestSound(sound: RestSound = getRestSound(), vibrate = true): void {
  if (vibrate) {
    try {
      navigator.vibrate?.(REST_VIBRATION);
    } catch {
      // Not every device vibrates.
    }
  }
  if (sound === 'vibracion') return;
  const a = audio();
  if (!a) return;
  try {
    duckOthers(true);
    a.muted = false;
    a.volume = 1;
    if (!a.src.endsWith(soundUrl(sound))) a.src = soundUrl(sound);
    a.currentTime = 0;
    a.onended = () => duckOthers(false);
    const p = a.play();
    if (p && typeof p.catch === 'function') p.catch(() => duckOthers(false));
  } catch {
    duckOthers(false);
  }
}
