// Volume, mute and the chosen version of each sound, kept in localStorage.
import { SOUNDS, SOUND_NAMES, VERSIONS, type SoundName, type Version } from './sounds';

const KEY = 'river-ninja-sound';

export interface SoundSettings {
  /** 0..1 */
  volume: number;
  muted: boolean;
  /** Of a sound that is `like` another one: the other one's. */
  pick(name: SoundName): Version;
  /** Does nothing for a version the sound does not have, or a sound that is `like` another one. */
  choose(name: SoundName, v: Version): void;
  /** Called after every change; returns the way to stop it. */
  onChange(fn: () => void): () => void;
}

const may = (name: SoundName, v: unknown): v is Version => {
  const n = VERSIONS.indexOf(v as Version);
  return !SOUNDS[name].like && n >= 0 && n < SOUNDS[name].versions;
};

export function createSettings(): SoundSettings {
  let volume = 0.7;
  let muted = false;
  const picked = new Map<SoundName, Version>(); // those that are not at A
  const listeners = new Set<() => void>();

  try {
    // (`b` in an old one: choices between the first sounds. Of those only the steel is still the same, so only its choice counts)
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { volume?: unknown; muted?: unknown; b?: unknown; picked?: Partial<Record<SoundName, unknown>> | null } | null;
    if (typeof kept?.volume === 'number' && kept.volume >= 0 && kept.volume <= 1) volume = kept.volume;
    if (typeof kept?.muted === 'boolean') muted = kept.muted;
    if (!kept?.picked && Array.isArray(kept?.b) && kept.b.includes('blade-on-blade')) picked.set('blade-on-blade', 'b');
    for (const n of SOUND_NAMES) {
      const v = kept?.picked?.[n];
      if (v !== 'a' && may(n, v)) picked.set(n, v);
    }
  } catch {
    // blocked or damaged storage: the defaults
  }

  const changed = (): void => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ volume, muted, picked: Object.fromEntries(picked) }));
    } catch {
      // not kept, but still in force for this visit
    }
    for (const fn of listeners) fn();
  };
  const pick = (name: SoundName): Version => picked.get(SOUNDS[name].like ?? name) ?? 'a';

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
    pick,
    choose(name, v) {
      if (!may(name, v) || pick(name) === v) return;
      if (v === 'a') picked.delete(name);
      else picked.set(name, v);
      changed();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
