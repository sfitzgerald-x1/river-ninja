// The Web Audio side: the context, the files, the voices, the volume.
import { Rng } from '../core/math';
import type { Cue } from './listen';
import type { SoundSettings } from './settings';
import { SOUNDS, SOUND_NAMES, dB, type SoundName } from './sounds';

const VOICES = 24;
const SAME = 4; // of one sound
const SPARE = 8; // more nodes, so that a replaced voice can fade while its successor already sounds
const AGAIN = 0.035; // s: the same sound of the same owner plays once
const CUT = 0.005; // s: fade of a replaced voice
const PAUSE = 0.06; // s: master ramp
const NEAR = 5; // m: full loudness up to here
const PAN = 0.7;
const PAN_OWN = 0.15;
const ONSET = dB(-50); // MP3 decoders may put silence first: the sound starts where this is passed …
const LEAD = 0.002; // … less this much (s)
const KEPT = 16;
/** The gestures that may start sound; iOS can interrupt a running context, so they stay subscribed. */
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;

interface Take {
  buffer: AudioBuffer;
  from: number;
}
interface Bank {
  a: Take[];
  b: Take[];
  last: number;
}
interface Voice {
  gain: GainNode;
  pan: StereoPannerNode | null;
  src: AudioBufferSourceNode | null;
  name: SoundName | null;
  owner: number;
  start: number;
  end: number;
  /** Gain as set on the node. */
  level: number;
  /** Gain times how loud the file is made: what voices are compared by. */
  loud: number;
  /** Already replaced, fading out. */
  leaving: boolean;
}
export interface HeardSound {
  name: SoundName;
  version: 'a' | 'b';
  /** performance.now() at its start, ms. */
  at: number;
}

export class Engine {
  /** Newest last. The entries are reused once there are 16. */
  readonly heard: HeardSound[] = [];
  private readonly blank: HeardSound[] = Array.from({ length: KEPT }, () => ({ name: 'jump', version: 'a', at: 0 }));
  private readonly rng = new Rng(0x50f7);
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly voices: Voice[] = [];
  private readonly banks = new Map<SoundName, Bank>();
  private files: { index: Record<string, unknown>; bin: ArrayBuffer } | null = null;
  private asked = false; // load() was called
  private decoded = false;
  private hidden = false;
  private paused = false;
  private failed = false; // no Web Audio here: not tried again
  private gone = false;
  private told = false;
  private unhear: (() => void) | null = null; // from the settings
  // the master's last ramp, to continue from where it is (a node's own `value` is not reliable during a ramp in every browser)
  private ramp = { from: 0, to: 0, at: 0, time: 0 };
  // the camera
  private rx = 1;
  private ry = 0;
  private rz = 0;
  private px = 0;
  private py = 0;
  private pz = 0;

  constructor(private readonly settings: SoundSettings) {}

  /** Wait for a gesture. Starts nothing. */
  arm(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    this.hidden = document.hidden;
    for (const g of GESTURES) window.addEventListener(g, this.gesture, { capture: true, passive: true });
    document.addEventListener('visibilitychange', this.shown);
    this.unhear = this.settings.onChange(this.volume);
  }

  get ready(): boolean {
    return this.decoded && !this.hidden && this.ctx?.state === 'running';
  }

  /** One console line in all: sound that is missing must not fill the log. */
  complain(e: unknown): void {
    if (this.told || this.gone) return;
    this.told = true;
    console.warn('[sound] off, or partly off:', e);
  }

  load(): void {
    if (this.asked || this.gone) return;
    this.asked = true;
    this.fetchFiles().catch((e) => this.complain(e));
  }

  frame(m: ArrayLike<number>, paused: boolean): void {
    this.rx = m[0];
    this.ry = m[1];
    this.rz = m[2];
    this.px = m[12];
    this.py = m[13];
    this.pz = m[14];
    if (paused === this.paused) return;
    this.paused = paused;
    this.fadeMaster();
  }

  play(cue: Cue): void {
    const ctx = this.ctx;
    const bank = this.banks.get(cue.name);
    if (!ctx || !bank || !this.ready) return;
    const now = ctx.currentTime;
    const sound = SOUNDS[cue.name];

    const dx = cue.x - this.px;
    const dy = cue.y - this.py;
    const dz = cue.z - this.pz;
    const d = Math.hypot(dx, dy, dz);
    let level = cue.gain * dB(-2 * this.rng.next());
    if (!cue.own) {
      if (!(d <= sound.reach)) return;
      if (d > NEAR) level *= NEAR / d;
    }
    const loud = level * dB(sound.level);

    let free: Voice | null = null;
    let quietest: Voice | null = null;
    let quietestSame: Voice | null = null;
    let running = 0;
    let same = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.name === cue.name && v.owner === cue.owner && now - v.start < AGAIN) return;
      if (now >= v.end) {
        free = v;
        continue;
      }
      if (v.leaving) continue;
      running++;
      if (!quietest || v.loud < quietest.loud) quietest = v;
      if (v.name !== cue.name) continue;
      same++;
      if (!quietestSame || v.loud < quietestSame.loud) quietestSame = v;
    }
    const out = same >= SAME ? quietestSame : running >= VOICES ? quietest : null;
    if (!free || (out && out.loud >= loud)) return;

    const version = this.settings.pick(cue.name) === 'b' && bank.b.length ? 'b' : 'a';
    const takes = bank[version];
    if (!takes.length) return;
    let n = 0;
    if (takes.length > 1) {
      // any but the last one
      const last = bank.last < takes.length ? bank.last : 0;
      n = Math.floor(this.rng.next() * (takes.length - 1));
      if (n >= last) n++;
    }
    bank.last = n;
    const take = takes[n];

    const speed = cue.speed * (1 + sound.vary * (2 * this.rng.next() - 1));
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = speed;
    if (out) this.cut(out, now);
    free.src?.disconnect();
    src.connect(free.gain);
    const g = free.pan ? level : level * Math.SQRT1_2; // a centred panner takes 3 dB off: the same without one
    free.gain.gain.cancelScheduledValues(0);
    free.gain.gain.setValueAtTime(g, now);
    if (free.pan) {
      const side = d > 1e-6 ? (dx * this.rx + dy * this.ry + dz * this.rz) / d : 0;
      free.pan.pan.value = Math.min(1, Math.max(-1, side)) * (cue.own ? PAN_OWN : PAN);
    }
    src.start(0, take.from);
    free.src = src;
    free.name = cue.name;
    free.owner = cue.owner;
    free.start = now;
    free.end = now + (take.buffer.duration - take.from) / speed;
    free.level = g;
    free.loud = loud;
    free.leaving = false;

    const h = this.blank.pop() ?? this.heard.shift()!;
    h.name = cue.name;
    h.version = version;
    h.at = performance.now();
    this.heard.push(h);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.decoded = false;
    if (typeof window !== 'undefined') for (const g of GESTURES) window.removeEventListener(g, this.gesture, { capture: true });
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.shown);
    this.unhear?.();
    this.unhear = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.voices.length = 0;
    this.banks.clear();
    this.files = null;
    if (ctx) ctx.close().catch(() => undefined);
  }

  private cut(v: Voice, now: number): void {
    v.leaving = true;
    v.end = now + CUT * 2;
    const g = v.gain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(v.level, now);
    g.linearRampToValueAtTime(0, now + CUT);
    v.src?.stop(now + CUT * 2);
  }

  // ---------------------------------------------------------------- context

  private readonly gesture = (): void => {
    try {
      if (this.gone || this.failed) return;
      if (!this.ctx) this.open();
      this.wake();
    } catch (e) {
      this.failed = !this.ctx;
      this.complain(e);
    }
  };

  private readonly shown = (): void => {
    try {
      this.hidden = document.hidden;
      if (!this.ctx) return;
      if (this.hidden) this.ctx.suspend().catch((e) => this.complain(e));
      else this.wake();
    } catch (e) {
      this.complain(e);
    }
  };

  /** Also out of iOS's 'interrupted'. A refusal is no fault: the next gesture asks again. */
  private wake(): void {
    if (this.ctx && !this.hidden && this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
  }

  private open(): void {
    const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Context = g.AudioContext ?? g.webkitAudioContext;
    if (!Context) throw new Error('no Web Audio in this browser');
    const ctx = new Context();
    let master: GainNode;
    try {
      master = this.wire(ctx);
    } catch (e) {
      // half built, it would stay open for good: nobody else knows it
      this.voices.length = 0;
      ctx.close().catch(() => undefined);
      throw e;
    }
    this.ctx = ctx;
    this.master = master;
    const to = this.wanted();
    master.gain.value = to;
    this.ramp = { from: to, to, at: ctx.currentTime, time: PAUSE };
    this.decode();
  }

  /** Voices, their mix and the limiter. */
  private wire(ctx: AudioContext): GainNode {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(limiter);
    const pans = typeof ctx.createStereoPanner === 'function'; // (not in old Safari)
    for (let i = 0; i < VOICES + SPARE; i++) {
      const gain = ctx.createGain();
      const pan = pans ? ctx.createStereoPanner() : null;
      if (pan) {
        gain.connect(pan);
        pan.connect(master);
      } else gain.connect(master);
      this.voices.push({ gain, pan, src: null, name: null, owner: 0, start: 0, end: 0, level: 0, loud: 0, leaving: false });
    }
    return master;
  }

  // ---------------------------------------------------------------- volume

  private wanted(): number {
    return this.paused || this.settings.muted ? 0 : this.settings.volume;
  }

  private readonly volume = (): void => {
    try {
      this.fadeMaster();
    } catch (e) {
      this.complain(e);
    }
  };

  private fadeMaster(): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const r = this.ramp;
    const at = r.from + (r.to - r.from) * Math.min(1, Math.max(0, (now - r.at) / r.time));
    r.from = at;
    r.to = this.wanted();
    r.at = now;
    const g = this.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(at, now);
    g.linearRampToValueAtTime(r.to, now + r.time);
  }

  // ---------------------------------------------------------------- files

  private async fetchFiles(): Promise<void> {
    // a relative build shares one chunk between game.html and pages/*.html: from that chunk, not from the page
    const base = import.meta.env.BASE_URL;
    const dir = base === './' ? new URL(/* @vite-ignore */ '../sfx/', import.meta.url).href : `${base}sfx/`;
    const [index, bin] = await Promise.all([
      fetch(`${dir}first.json`).then((r) => (r.ok ? (r.json() as Promise<unknown>) : Promise.reject(new Error(`first.json: ${r.status}`)))),
      fetch(`${dir}first.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`first.bin: ${r.status}`)))),
    ]);
    if (this.gone) return;
    if (!index || typeof index !== 'object') throw new Error('first.json: not a table');
    this.files = { index: index as Record<string, unknown>, bin };
    this.decode();
  }

  /** Runs once, when both the files and the context are there. */
  private decode(): void {
    const { files, ctx } = this;
    if (!files || !ctx) return;
    this.files = null;
    this.decodeAll(ctx, files.index, files.bin).catch((e) => this.complain(e));
  }

  /** One after another, so that no frame has to take them all. */
  private async decodeAll(ctx: AudioContext, index: Record<string, unknown>, bin: ArrayBuffer): Promise<void> {
    let any = false;
    for (const name of SOUND_NAMES) {
      const bank: Bank = { a: [], b: [], last: 0 };
      for (const version of ['a', 'b'] as const) {
        if (version === 'b' && SOUNDS[name].versions === 1) continue;
        const rows = index[`${name}/${version}`];
        if (!Array.isArray(rows)) {
          this.complain(new Error(`first.json has no ${name}/${version}`));
          continue;
        }
        for (const row of rows as unknown[]) {
          try {
            const [at, bytes] = row as [number, number];
            if (!(at >= 0 && bytes > 0 && at + bytes <= bin.byteLength)) throw new Error(`${name}/${version}: outside first.bin`);
            const buffer = await decodeOne(ctx, bin.slice(at, at + bytes));
            if (this.gone) return;
            bank[version].push({ buffer, from: onset(buffer) });
            any = true;
          } catch (e) {
            this.complain(e);
          }
        }
      }
      this.banks.set(name, bank);
    }
    this.decoded = any && !this.gone;
  }
}

/** Old Safari knows only the callbacks, newer browsers also return a promise: whichever comes first. */
function decodeOne(ctx: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((done, fail) => {
    const p = ctx.decodeAudioData(bytes, done, fail) as Promise<AudioBuffer> | undefined;
    p?.then(done, fail);
  });
}

/** Where to start in a decoded file (s). */
function onset(b: AudioBuffer): number {
  const x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > ONSET) return Math.max(0, i / b.sampleRate - LEAD);
  return 0;
}
