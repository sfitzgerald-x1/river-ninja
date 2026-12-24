// Volume, mute and the chosen version of each sound, kept in localStorage.
import { SOUNDS, SOUND_NAMES, type SoundName } from './sounds';

const KEY = 'river-ninja-sound';

export interface SoundSettings {
  /** 0..1 */
  volume: number;
  muted: boolean;
  pick(name: SoundName): 'a' | 'b';
  choose(name: SoundName, v: 'a' | 'b'): void;
  /** Called after every change; returns the way to stop it. */
  onChange(fn: () => void): () => void;
}

export function createSettings(): SoundSettings {
  let volume = 0.7;
  let muted = false;
  const b = new Set<SoundName>(); // the sounds set to B
  const listeners = new Set<() => void>();

  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { volume?: unknown; muted?: unknown; b?: unknown } | null;
    if (typeof kept?.volume === 'number' && kept.volume >= 0 && kept.volume <= 1) volume = kept.volume;
    if (typeof kept?.muted === 'boolean') muted = kept.muted;
    if (Array.isArray(kept?.b)) for (const n of SOUND_NAMES) if (SOUNDS[n].versions === 2 && kept.b.includes(n)) b.add(n);
  } catch {
    // blocked or damaged storage: the defaults
  }

  const changed = (): void => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ volume, muted, b: [...b] }));
    } catch {
      // not kept, but still in force for this visit
    }
    for (const fn of listeners) fn();
  };

  return {
    get volume() {
      return volume;
    },
    set volume(v: number) {
      const next = Math.min(1, Math.max(0, v));
      if (next === volume || !Number.isFinite(next)) return;
      volume = next;
      changed();
    },
    get muted() {
      return muted;
    },
    set muted(v: boolean) {
      if (v === muted) return;
      muted = v;
      changed();
    },
    pick: (name) => (b.has(name) ? 'b' : 'a'),
    choose(name, v) {
      if (SOUNDS[name].versions === 1 || b.has(name) === (v === 'b')) return;
      if (v === 'b') b.add(name);
      else b.delete(name);
      changed();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
