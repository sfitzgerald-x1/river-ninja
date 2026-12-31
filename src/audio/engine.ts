// The Web Audio side: the context, the files, the voices, the volume.
import type { FireZoneView } from '../core/contract';
import { Rng } from '../core/math';
import { GLIDE, LASTING, type Heard, type Places } from './lasting';
import type { Cue } from './listen';
import { Calls, FILES, type Season } from './seasons';
import type { SoundSettings } from './settings';
import { CIRCLE, ENTRANCE_OWNER, SOUNDS, SOUND_NAMES, VERSIONS, dB, type LastingName, type SoundName, type Version } from './sounds';

const VOICES = 24;
const SAME = 4; // of one sound
const SPARE = 8; // more nodes, so that a replaced voice can fade while its successor already sounds
const TOGETHER = 0.08; // s: two of one sound that begin this close are one, whoever makes them; but his own and other people's never
const SOFTER = 2; // dB: each play is up to this much softer or louder
const VOLLEY = 0.25; // s: what the same owner lets go this soon after another is one of many (`Sound.volley`)
const PLENTY = 4; // takes: with so many, the one before the last is not played either
const CUT = 0.005; // s: fade of a replaced voice
const GOES_ON = 0.15; // s: a sign that goes on fades from where it was into where it is now
const HUSH = 0.04; // s: fade of one whose blow is called off
const PAUSE = 0.06; // s: master ramp
/** The whole mix, up by one amount: measured in the running game (25 December, volume as it comes) a fight lay at -31 to -35 LUFS and a quiet path at -42,
 *  far under other games. With it a fight is near -20 and the path near -28. The limiter holds the hardest blows, and turns all down together, so every
 *  sound keeps its distance from the others; what it leaves stays under 0 dB, also with the volume at its full (-1.3 dB in the Shogun's fight). */
const LIFT = 14, UNDER = -2; // dB, before and after the limiter
const NEAR = 5; // m: full loudness up to here
const FAR = 0.35; // a warning loses no more than this by its distance
const PAN = 0.7;
const PAN_FIRST = 1;
const PAN_OWN = 0.15;
const ONSET = dB(-50); // MP3 decoders may put silence first: the sound starts where this is passed …
const ONSET_SOFT = dB(-36); // … or this much of its own peak, if that is less: a step is so soft that the first one would cut into it …
const LEAD = 0.002; // … less this much (s)
const LOOP_FROM = 0.15; // s into the file of a loop: inside its margin (tools/make.py, MARGIN), whatever silence a decoder has put first
const KEPT = 16;
const YIELDS = -6; // dB, of what gives way to a warning
const EVERY = 0.1; // s: how often the lasting sounds are worked out
const STEP = 0.01; // a smaller change is not sent
const REST = 2; // s of silence, then a lasting voice is stopped
const LATER = 30; // s after a season's file failed to come, it is asked for once more
const GONE = 0.001; // so near to its aim, a glide is over
/** What says, beside every warning, that there is a fight: the places step back at once, and come back when nothing of it has been heard for so long. */
const BLOWS: ReadonlySet<SoundName> = new Set<SoundName>(['garden-spring-rattle', 'garden-spring-open', 'garden-summer-open', 'garden-autumn-open', 'garden-winter-open', 'garden-temple-shut', 'blade-on-blade', 'hit-body', 'hit-body-heavy', 'butcher-leap', 'tower-run', 'winter-slide']);
const CALM = 4; // s
/** s between the beginnings of two roars; dB a roar is turned down by as a warning begins, and the time constant of that (s) */
const ROARS = 1.5, HUSHED = -12, TURN = 0.03;
/** s after a shout in which nothing generated is heard from the one who shouted, but these: right after a man's voice it was heard as an animal's. (His blow on the player is one of them: he must hear that he was hit) */
const ALONE = 2;
const BESIDE: ReadonlySet<SoundName> = new Set<SoundName>(SOUND_NAMES.filter((n) => /^(step-|land-|jump$|hit-body)/.test(n)));
const BACK = { to: dB(-7), glide: 0.15, home: 1.2 }; // time constants (s)
/** These last too, but are of the fight and of him: they do not step back. */
const STAYS: ReadonlySet<LastingName> = new Set<LastingName>(['berserk-on', 'phase-on', 'breath-charge', 'breath-charge-2', 'breath-charge-3', ...CIRCLE.gathers, 'fire-zone']);
/** The loops of a place: water, wind, a camp fire. Decoded they are up to 5 MB each and he hears two or three at a time, so each is decoded when
 *  he comes within hearing, silent until it is there, and let go when he has not heard it for so long (s). */
const OF_PLACES: ReadonlySet<SoundName> = new Set<SoundName>(LASTING.filter((n) => !STAYS.has(n) && !SOUNDS[n].file && SOUNDS[n].made));
const FORGET = 30;
/** The gestures that may start sound; iOS can interrupt a running context, so they stay subscribed. */
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;

interface Take {
  buffer: AudioBuffer;
  from: number;
  /** A loop: the length of one round (s). The file holds a little more than one at either end. */
  round?: number;
}
interface Files {
  index: Record<string, unknown>;
  bin: ArrayBuffer;
}
type FileName = 'first' | 'loops' | 'garden' | Season;
interface Bank extends Record<Version, Take[]> {
  /** The take played last, and the one before it; -1: none yet. */
  last: number;
  before: number;
}
interface Voice {
  gain: GainNode;
  pan: StereoPannerNode | null;
  src: AudioBufferSourceNode | null;
  name: SoundName | null;
  /** NaN: called off. */
  owner: number;
  /** The player's, not another's. */
  his: boolean;
  /** Who else announced the same in the same moment: it sounds for them too. */
  others: number[];
  /** When it is heard first: later than it was asked for if it waits. */
  begins: number;
  /** Which start of all it was: many may share one tick of the audio clock. */
  nth: number;
  /** The `nth` of the first of those that began as one: the portals of a feint. */
  flock: number;
  /** … and there is more than one of them. */
  many: boolean;
  end: number;
  /** Gain as set on the node; of one that was turned down, where it glides to. */
  level: number;
  /** When a roar was turned down, and from which gain; -Infinity: it was not. */
  turnedAt: number;
  turnedFrom: number;
  /** Gain times how loud the file is made: what voices are compared by. */
  loud: number;
  /** Already replaced, fading out. */
  leaving: boolean;
}
export interface HeardSound {
  name: SoundName;
  version: Version;
  /** performance.now() at its start, ms. */
  at: number;
  /** Without files: nothing was played. */
  silent: boolean;
}
/** A lasting sound: its own nodes, outside the voices. */
interface Long {
  name: LastingName;
  /** null: no files, so no nodes. */
  gain: GainNode | null;
  pan: StereoPannerNode | null;
  src: AudioBufferSourceNode | null;
  version: Version;
  /** Heard, or silent for less than REST. */
  on: boolean;
  /** Where loudness and side glide to, as last sent. */
  to: number;
  side: number;
  /** Time constant of the glide (s). */
  glide: number;
  /** The last time it was not silent. */
  soundedAt: number;
  /** The last time it was loud enough to begin. */
  wantedAt: number;
}

export class Engine {
  /** Newest last. The entries are reused once there are 16. */
  readonly heard: HeardSound[] = [];
  private readonly blank: HeardSound[] = Array.from({ length: KEPT }, () => ({ name: 'jump', version: 'a', at: 0, silent: false }));
  /** How loud each lasting sound is now: the same curve as its node's. */
  readonly lasting = Object.fromEntries(LASTING.map((n) => [n, 0])) as Record<LastingName, number>;
  private readonly longs: Long[] = LASTING.map((name) => ({ name, gain: null, pan: null, src: null, version: 'a', on: false, to: 0, side: 0, glide: 1, soundedAt: 0, wantedAt: 0 }));
  private starts = 0;
  private askAt = 0;
  private glidedAt = 0;
  private lost = false; // the level could not be read: not tried again
  private readonly rng: Rng;
  private readonly calls: Calls;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** the owner of the sign that has just gone on from an earlier point */
  private went = NaN;
  /** Before the master: all that lasts and does not stay in a fight. */
  private world: GainNode | null = null;
  private foughtAt = -Infinity;
  private back = false; // the places have stepped back
  /** Who let one of many go (`Sound.volley`), and when his last one began. */
  private readonly volleys = Array.from({ length: 8 }, () => ({ owner: NaN, last: -Infinity }));
  private roaredAt = -Infinity; // when the last roar begins
  private roaredBefore = -Infinity; // … and the one before it: that counts again if the last one is called off while it waits
  /** Who shouted last, and until when he is `ALONE`: two shouts at most lie within that time, and one that waits. */
  private readonly shouts = Array.from({ length: 4 }, () => ({ owner: NaN, from: Infinity, until: -Infinity }));
  private nextShout = 0;
  private readonly voices: Voice[] = [];
  private readonly banks = new Map<SoundName, Bank>();
  private files: Files | null = null;
  private loops: Files | null = null; // fetched after the others
  private far: Files | null = null; // the same file, for the loops of the places, as it came
  private readonly coming = new Set<SoundName>(); // … and which of them are being decoded
  /** Of each season's file: how often it was asked for, whether that is still on its way (or done), and not before when again. */
  private readonly asks = FILES.map(() => ({ tries: 0, out: false, at: 0 }));
  private asked = false; // load() was called
  private near: 'no' | 'yes' | 'asked' | 'there' = 'no'; // the temple garden, and its file
  private decoded = false;
  private decoding: Promise<void> = Promise.resolve();
  private hidden = false;
  private touched = false; // he has made a gesture: from then on the context may run
  private paused = false;
  private failed = false; // no Web Audio here: not tried again
  private gone = false;
  private told = false;
  private unhear: (() => void) | null = null; // from the settings
  private soon: ReturnType<typeof setTimeout> | undefined; // the opening put off by arm(true)
  // the master's last ramp, to continue from where it is (a node's own `value` is not reliable during a ramp in every browser)
  private ramp = { from: 0, to: 0, at: 0, time: 0 };
  // the camera
  private rx = 1;
  private ry = 0;
  private rz = 0;
  private px = 0;
  private py = 0;
  private pz = 0;

  constructor(
    private readonly settings: SoundSettings,
    private readonly places: Places | null = null,
    /** Of its dice. Left out, every engine has its own. */
    seed: number = anew(),
  ) {
    this.rng = new Rng(seed);
    this.calls = new Calls(seed);
  }

  /** Opens the sound device, still suspended, and waits for a gesture. Starts nothing.
   *  Now, behind the loading screen: opening it takes up to half a second, and at his first key press he would feel that. The gesture only wakes it.
   *  `later`: not in this task but in one of its own right after it, so that what the boot starts next (the shader compile, which the driver
   *  goes on with by itself) does not wait for the device; the places are sorted there too. A gesture that comes sooner opens it at once. */
  arm(later = false): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    this.hidden = document.hidden;
    for (const g of GESTURES) window.addEventListener(g, this.gesture, { capture: true, passive: true });
    document.addEventListener('visibilitychange', this.shown);
    this.unhear = this.settings.onChange(this.volume);
    if (later) this.soon = setTimeout(() => {
      this.early();
      this.sortPlaces();
    }, 0);
    else this.early();
  }

  private early(): void {
    if (this.ctx || this.gone || this.failed) return;
    try {
      this.open();
    } catch {
      // (a browser that opens none without a gesture: at the first one it is tried again, and then it is told)
    }
  }

  private sortPlaces(): void {
    if (this.gone || this.lost) return;
    try {
      this.places?.prepare();
    } catch (e) {
      this.lost = true;
      this.complain(e);
    }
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

  frame(m: ArrayLike<number>, paused: boolean, me?: Heard, fires?: readonly FireZoneView[]): void {
    this.rx = m[0];
    this.ry = m[1];
    this.rz = m[2];
    this.px = m[12];
    this.py = m[13];
    this.pz = m[14];
    if (paused !== this.paused) {
      this.paused = paused;
      if (paused) this.forget('waiting'); // (it would begin unheard, or long after he went for the player)
      this.fadeMaster();
    }
    if (!paused && this.places && !this.lost && this.ready) this.surround(this.places, m, me, fires);
    // (in a moment without a fight: decoding is work, and he is not to feel it)
    if (this.near === 'yes' && !paused && this.ready && !this.back) this.fetchGarden();
  }

  /** He comes near the temple garden: its sounds are fetched in the background. Until they are there, it is silent. */
  nearGarden(): void {
    if (this.near === 'no') this.near = 'yes';
  }

  get garden(): boolean {
    return this.near === 'there';
  }

  private fetchGarden(): void {
    this.near = 'asked';
    const { ctx } = this;
    if (!ctx) return;
    this.get('garden').then(async (files) => {
      await this.decoding;
      if (this.gone) return;
      await this.decodeAll(ctx, 'garden', files);
      this.near = 'there';
    }).catch((e) => this.complain(e));
  }

  /** A warning begins: whoever roars steps back behind it, and whoever is about to does not. */
  private quieten(now: number): void {
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (!v.name || !SOUNDS[v.name].roar || v.leaving || now >= v.end) continue;
      if (v.begins > now) this.cut(v, now);
      else if (v.turnedAt === -Infinity) { // (once: a second warning does not turn it down again)
        v.turnedAt = now;
        v.turnedFrom = v.level;
        v.level *= dB(HUSHED);
        v.loud *= dB(HUSHED);
        v.gain.gain.setTargetAtTime(v.level, now, TURN);
      }
    }
  }

  private hasShouted(owner: number, at: number): boolean {
    for (let i = 0; i < this.shouts.length; i++) {
      const s = this.shouts[i];
      if (s.owner === owner && at >= s.from && at < s.until) return true; // (one that still waits silences nothing yet)
    }
    return false;
  }

  /** Shouts are taken back: those that still wait; or this one's, whose fight begins anew: his fades too, and he has not shouted; or everybody's.
   *  When the last one was heard is forgotten with everybody's only: others may be fighting on, and the next shout keeps its distance from it. */
  forget(whose: 'waiting' | 'all' | number): void {
    const now = this.ctx?.currentTime ?? 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.name && SOUNDS[v.name].roar && !v.leaving && now < v.end && (whose === 'all' || (whose === 'waiting' ? v.begins > now : v.owner === whose))) this.cut(v, now);
    }
    if (whose === 'waiting') return;
    for (const s of this.shouts) if (whose === 'all' || s.owner === whose) s.owner = NaN;
    if (whose === 'all') this.roaredAt = this.roaredBefore = -Infinity;
  }

  play(cue: Cue): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const now = ctx.currentTime;
    const sound = SOUNDS[cue.name];
    const bank = this.banks.get(cue.name);
    if (sound.made && !bank) return;
    if (sound.openai && !BESIDE.has(cue.name) && this.hasShouted(cue.owner, now + cue.after)) return;
    const first = sound.first === true;
    const his = cue.his ?? cue.own;
    if (sound.apart && !his) return this.arrive([cue]);
    if (sound.gathers && this.goesOn(cue, now)) return;
    /** His own arrival is heard also when all `VOICES` are taken. (Not if warnings held every place there is: a running one is never cut off for it, and there are
     *  never so many enemies.) */
    const surely = sound.apart === true;

    const dx = cue.x - this.px;
    const dy = cue.y - this.py;
    const dz = cue.z - this.pz;
    const d = Math.hypot(dx, dy, dz);
    if (!bank) {
      if (cue.own || d <= sound.reach) {
        this.note(cue.name, 'a', true);
        this.fought(cue.name, now);
      }
      return;
    }
    let level = cue.gain * dB(SOFTER * (2 * this.rng.next() - 1));
    if (!cue.own) {
      if (!(d <= sound.reach)) return;
      if (d > NEAR) level *= Math.max(first ? FAR : (sound.carries ?? 0), NEAR / d);
    }

    if (sound.yields && this.voices.some((v) => v.name !== null && SOUNDS[v.name].first && !v.leaving && now < v.end)) level *= dB(YIELDS);

    // which take, and when it begins
    const wanted = this.settings.pick(cue.name);
    const version = bank[wanted].length ? wanted : 'a';
    const takes = bank[version];
    if (!takes.length) return;
    const n = this.another(bank, takes.length, sound.kin);
    const take = takes[n];
    const speed = cue.speed * (1 + sound.vary * (2 * this.rng.next() - 1));
    let from = take.from;
    let after = cue.after;
    if (cue.ends !== undefined) {
      const spare = (take.buffer.duration - from) / speed - cue.ends;
      if (spare > 0) from += spare * speed;
      else after = -spare;
    } else if (cue.falls !== undefined && sound.thud !== undefined) {
      const spare = sound.thud / speed - cue.falls;
      if (spare > 0) from += spare * speed;
      else after = -spare;
    }
    if (sound.roar) {
      // it gives way to every warning; and one at a time: the next waits, but not so long that nobody knows any more whose it is
      for (let i = 0; i < this.voices.length; i++) {
        const v = this.voices[i];
        if (v.name && SOUNDS[v.name].first && !v.leaving && now < v.end) return;
      }
      const wait = this.roaredAt + ROARS - now;
      if (wait > ROARS + 1e-6) return; // (two who notice him in the same step: the sum is a hair off, and the second one waits all the same)
      if (wait > after) after = wait;
    } else if (first) this.quieten(now);
    const begins = now + after;
    /** till when it has to be heard: a warning, as long as it warns */
    const needed = cue.ends === undefined ? now : now + cue.ends;
    if (sound.volley !== undefined && this.oneOfMany(cue.owner, begins)) level *= dB(sound.volley);
    const loud = sound.least ? 0 : level * dB(sound.level); // (0: it is louder than nobody, and everybody is louder)

    let free: Voice | null = null;
    let quietest: Voice | null = null;
    let quietestSame: Voice | null = null;
    let last: Voice | null = null; // of those that are `kept`
    let leaving: Voice | null = null;
    let oldest: Voice | null = null;
    let running = 0;
    let same = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      // (only one that still sounds can stand for another, and only a warning that lasts as long as the other's)
      if (v.name === cue.name && v.his === his && !(sound.gathers && v.owner !== cue.owner) && !v.leaving && now < v.end && v.end > needed - TOGETHER && Math.abs(begins - v.begins) < TOGETHER) {
        if (sound.calledOff && v.owner !== cue.owner && !v.others.includes(cue.owner)) v.others.push(cue.owner);
        return;
      }
      if (now >= v.end) {
        free = v;
        continue;
      }
      if (v.leaving) {
        leaving = v;
        continue;
      }
      running++;
      if (!oldest || v.nth < oldest.nth) oldest = v;
      // (a warning that sounds gives its place to nothing)
      if (v.name && this.kept(v)) {
        if (!last || v.loud < last.loud) last = v;
      } else if (!(v.name && SOUNDS[v.name].first) && (!quietest || v.loud < quietest.loud)) quietest = v;
      if (v.name !== cue.name || (sound.apart && !v.his)) continue; // (his own never gives way to theirs, nor theirs to his)
      same++;
      if (!quietestSame || v.loud < quietestSame.loud) quietestSame = v;
    }
    if (first) quietest ??= last;
    const full = running >= VOICES;
    let out = same >= (sound.atOnce ?? SAME) && !first ? quietestSame : full ? quietest : null;
    if (first) {
      free ??= leaving ?? quietest ?? oldest; // (no node to spare: one that fades already, else any but a warning, else the oldest warning)
      if (out === free) out = null;
    } else if (surely) free ??= leaving ?? quietest;
    else if ((full && !out) || (out && out.loud >= loud)) return;
    if (!free) return;

    if (out) this.drop(out, now);
    if (free.many && now < free.end) this.drop(free, now);
    this.begin(free, cue, version, n, speed, from, begins, level, loud);
    if (sound.roar) {
      // (only now: one that found no place has not roared, and keeps nobody else from it)
      this.roaredBefore = this.roaredAt;
      this.roaredAt = begins;
      const shout = this.shouts[this.nextShout];
      this.nextShout = (this.nextShout + 1) % this.shouts.length;
      shout.owner = cue.owner;
      shout.from = begins;
      shout.until = begins + ALONE;
    }

    this.fought(cue.name, now);
  }

  /** From where he hears it: -1 left, 1 right. */
  private side(x: number, y: number, z: number): number {
    const dx = x - this.px, dy = y - this.py, dz = z - this.pz, d = Math.hypot(dx, dy, dz);
    return d > 1e-6 ? Math.min(1, Math.max(-1, (dx * this.rx + dy * this.ry + dz * this.rz) / d)) : 0;
  }

  /** Is this place's sign heard already? Then it goes on as it is, unless they come out later than was said: then it goes back to where it still has so long to
   *  swell. What belongs only to its beginning (the birds: it names no moment) is not heard again. */
  private goesOn(cue: Cue, now: number): boolean {
    if (cue.falls === undefined && this.went === cue.owner) return true;
    this.went = NaN;
    for (const v of this.voices) {
      const thud = v.name && v.owner === cue.owner && !v.leaving && now < v.end && SOUNDS[v.name].gathers ? SOUNDS[v.name].thud : undefined;
      if (thud === undefined) continue;
      const out = v.end - ((v.src?.buffer?.duration ?? 0) - thud); // when they were to come out
      if (out <= now) continue;
      if (cue.falls === undefined) return v.begins < now - 1e-3;
      if (now + cue.falls <= out + TOGETHER) return true;
      this.cut(v, now, GOES_ON);
      this.went = cue.owner;
      return false;
    }
    return false;
  }

  /** He has died, or a battle begins anew: nobody gathers any more. */
  scatter(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const v of this.voices) if (v.name && SOUNDS[v.name].gathers && !v.leaving && now < v.end) this.cut(v, now, GOES_ON);
  }

  /** `nth` take of this version begins in this place. */
  private begin(free: Voice, cue: Cue, version: Version, nth: number, speed: number, from: number, begins: number, level: number, loud: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const sound = SOUNDS[cue.name];
    const bank = this.banks.get(cue.name)!;
    const take = bank[version][nth];
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = speed;
    bank.before = bank.last;
    bank.last = nth;
    free.src?.disconnect();
    src.connect(free.gain);
    const g = free.pan ? level : level * Math.SQRT1_2; // a centred panner takes 3 dB off: the same without one
    free.gain.gain.cancelScheduledValues(0);
    if (from > take.from) {
      // (it begins in the middle of the take: without a fade it would knock)
      free.gain.gain.setValueAtTime(0, now);
      free.gain.gain.linearRampToValueAtTime(g, now + CUT);
    } else free.gain.gain.setValueAtTime(g, now);
    if (free.pan) {
      const wide = cue.own ? PAN_OWN : sound.first ? PAN_FIRST : PAN, { pan } = free.pan, { to } = cue;
      pan.cancelScheduledValues(0);
      pan.value = this.side(cue.x, cue.y, cue.z) * wide;
      if (to) {
        pan.setValueAtTime(this.side(cue.x, cue.y, cue.z) * wide, begins);
        pan.linearRampToValueAtTime(this.side(to.x, cue.y, to.z) * wide, begins + (take.buffer.duration - from) / speed);
      }
    }
    src.start(begins > now ? begins : 0, from);
    free.src = src;
    free.name = cue.name;
    free.owner = cue.owner;
    free.his = cue.his ?? cue.own;
    free.others.length = 0;
    free.begins = begins;
    free.nth = ++this.starts;
    free.flock = free.nth;
    free.many = false;
    free.end = begins + (take.buffer.duration - from) / speed;
    free.level = g;
    free.turnedAt = -Infinity;
    free.loud = loud;
    free.leaving = false;
    this.note(cue.name, version, false);
  }

  /** One enemy appears, in one place or, for a feint, in several at once: all of them are heard, equally loud, or none is, for a silent one
   *  would tell which is false. Together they are as loud as one, and count as one among those who may be heard at a time. */
  arrive(cues: readonly Cue[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready || !cues.length) return;
    const now = ctx.currentTime;
    const { name, owner, gain, after } = cues[0];
    const sound = SOUNDS[name];
    const bank = this.banks.get(name);
    if (sound.made && !bank) return;
    if (sound.openai && !BESIDE.has(name) && this.hasShouted(owner, now + after)) return;
    let d = Infinity;
    for (const c of cues) d = Math.min(d, Math.hypot(c.x - this.px, c.y - this.py, c.z - this.pz));
    if (!(d <= sound.reach)) return;
    if (!bank) {
      for (const c of cues) this.note(c.name, 'a', true);
      return;
    }
    const wanted = this.settings.pick(name);
    const version = bank[wanted].length ? wanted : 'a';
    if (!bank[version].length) return;
    const near = d > NEAR ? NEAR / d : 1;
    const whole = gain * dB(SOFTER * (2 * this.rng.next() - 1)) * Math.max(sound.carries ?? 0, near);
    const loud = gain * near * dB(sound.level); // (who gives way to whom goes by the distance: also where it carries, and not by the dice)

    const running = this.voices.filter((v) => v.name !== null && !v.leaving && now < v.end);
    const theirs = running.filter((v) => v.name === name && !v.his);
    let goes: Voice | null = null;
    if (new Set(theirs.map((v) => v.flock)).size >= (sound.atOnce ?? SAME)) {
      goes = theirs.reduce((a, b) => (b.loud < a.loud ? b : a));
      if (goes.loud >= loud) return;
    }
    const flock = goes?.flock;
    const stay = running.filter((v) => v.flock !== flock);
    const over = stay.length + cues.length - VOICES;
    const give = stay.filter((v) => !SOUNDS[v.name!].first && !this.kept(v) && v.loud < loud).sort((a, b) => a.loud - b.loud);
    const places = this.voices.filter((v) => now >= v.end);
    if (over > give.length || places.length < cues.length) return;
    if (goes) this.drop(goes, now);
    for (let i = 0; i < over; i++) this.cut(give[i], now);
    const id = this.starts + 1;
    cues.forEach((c, i) => {
      const n = this.another(bank, bank[version].length, SOUNDS[name].kin);
      const speed = c.speed * (1 + sound.vary * (2 * this.rng.next() - 1));
      this.begin(places[i], c, version, n, speed, bank[version][n].from, now + after, whole / Math.sqrt(cues.length), loud);
      places[i].flock = id;
      places[i].many = cues.length > 1;
    });
  }

  /** Nothing but a warning takes its place, and that only if there is no other: his own arrival, and a feint, which is heard whole or not at all. */
  private kept(v: Voice): boolean {
    return v.many || (v.his && SOUNDS[v.name!].apart === true);
  }

  /** It leaves, and with one portal of a feint the others. */
  private drop(v: Voice, now: number): void {
    if (!v.many) return this.cut(v, now);
    const { flock } = v;
    for (const o of this.voices) if (o.many && o.flock === flock && !o.leaving && now < o.end) this.cut(o, now);
  }

  private fought(name: SoundName, now: number): void {
    if (!SOUNDS[name].first && !BLOWS.has(name)) return;
    this.foughtAt = now;
    if (this.back) return;
    this.back = true;
    this.world?.gain.setTargetAtTime(BACK.to, now, BACK.glide);
  }

  /** He has let one go just before: this is one more of a volley. (Asked of him and not of the voices: his first may have been one with another's.) */
  private oneOfMany(owner: number, begins: number): boolean {
    let his = this.volleys[0];
    for (let i = 0; i < this.volleys.length; i++) {
      const v = this.volleys[i];
      if (v.owner === owner) {
        his = v;
        break;
      }
      if (v.last < his.last) his = v; // (nobody's yet, or longest ago)
    }
    const more = his.owner === owner && begins - his.last < VOLLEY;
    his.owner = owner;
    his.last = begins;
    return more;
  }

  /** Any take but the last one played; of plenty, also not the one before it. `kin`: nor any of their kin. */
  private another(bank: Bank, takes: number, kin = 1): number {
    if (takes < 2) return 0;
    const of = (n: number): number => Math.floor(n / kin); // (-1 stays -1)
    const last = of(bank.last);
    const before = takes >= PLENTY * kin ? of(bank.before) : -1;
    const barred = (n: number): boolean => of(n) === last || of(n) === before;
    let left = 0;
    for (let n = 0; n < takes; n++) if (!barred(n)) left++;
    let k = Math.floor(this.rng.next() * left);
    for (let n = 0; n < takes; n++) if (!barred(n) && k-- === 0) return n;
    return 0;
  }

  /** What this enemy had announced is called off: its sounds fade, and those that wait never begin. One that sounds for another enemy too goes on for him.
   *  `dies`: he is dead, and that ends his roar as well. */
  hush(owner: number, dies = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (!v.name || v.leaving || now >= v.end) continue;
      const also = v.others.indexOf(owner);
      if (also >= 0) v.others.splice(also, 1);
      if (v.owner !== owner) continue;
      const how = owner < ENTRANCE_OWNER ? 'always' : SOUNDS[v.name].calledOff; // (an entrance that is skipped is over, whatever it was made of)
      if (!how || (how === 'waiting' && now >= v.begins) || (how === 'death' && !dies)) continue;
      const heir = v.others.pop();
      if (heir !== undefined) {
        v.owner = heir;
        continue;
      }
      this.cut(v, now, HUSH);
      v.owner = NaN; // (a new warning in the same moment is no repetition of this one)
    }
  }

  private note(name: SoundName, version: Version, silent: boolean): void {
    const h = this.blank.pop() ?? this.heard.shift()!;
    h.name = name;
    h.version = version;
    h.at = performance.now();
    h.silent = silent;
    this.heard.push(h);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.decoded = false;
    clearTimeout(this.soon);
    if (typeof window !== 'undefined') for (const g of GESTURES) window.removeEventListener(g, this.gesture, { capture: true });
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.shown);
    this.unhear?.();
    this.unhear = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.voices.length = 0;
    this.banks.clear();
    this.files = this.far = null;
    if (ctx) ctx.close().catch(() => undefined);
  }

  private cut(v: Voice, now: number, fade = CUT): void {
    if (v.name && SOUNDS[v.name].roar && v.begins > now) { // (it never begins; and only the last one can still wait)
      this.roaredAt = this.roaredBefore;
      for (const s of this.shouts) if (s.owner === v.owner && s.from > now) s.owner = NaN;
    }
    v.leaving = true;
    const g = v.gain.gain;
    g.cancelScheduledValues(now);
    if (v.begins > now) { // it has not begun: no fade, or it would be heard in it if it was about to
      v.end = now;
      g.setValueAtTime(0, now);
      v.src?.stop(now);
      return;
    }
    v.end = now + fade + CUT;
    // (one that was turned down fades from where it is by now, not from its full loudness)
    g.setValueAtTime(v.turnedAt === -Infinity ? v.level : v.level + (v.turnedFrom - v.level) * Math.exp(-(now - v.turnedAt) / TURN), now);
    g.linearRampToValueAtTime(0, now + fade);
    v.src?.stop(now + fade + CUT);
  }

  // ---------------------------------------------------------------- what lasts

  private surround(places: Places, m: ArrayLike<number>, me: Heard | undefined, fires: readonly FireZoneView[] | undefined): void {
    const now = this.ctx!.currentTime;
    const dt = now - this.glidedAt;
    this.glidedAt = now;
    if (this.back && now - this.foughtAt > CALM) {
      this.back = false;
      this.world?.gain.setTargetAtTime(1, now, BACK.home);
    }
    for (let i = 0; i < this.longs.length; i++) {
      const l = this.longs[i];
      const at = this.lasting[l.name];
      if (at === l.to) continue;
      const v = l.to + (at - l.to) * Math.exp(-dt / l.glide);
      this.lasting[l.name] = Math.abs(v - l.to) < GONE ? l.to : v;
    }
    const at = me?.pos;
    const x = at ? at.x : this.px, z = at ? at.z : this.pz;
    const call = this.calls.step(dt, x, at ? at.y : this.py, z, places.shares, places.roof, this.back, places);
    if (call) this.play(call);
    if (now < this.askAt) return;
    this.askAt = now + EVERY;
    try {
      places.ask(m, now, me, fires);
    } catch (e) {
      this.lost = true;
      for (const l of this.longs) {
        this.aim(l, 0, 0, now);
        this.lasting[l.name] = 0;
        l.src?.stop(now + REST);
      }
      throw e;
    }
    for (let i = 0; i < this.longs.length; i++) {
      const l = this.longs[i];
      const want = places.loud[l.name];
      if (want >= STEP) l.wantedAt = now;
      this.aim(l, (want >= STEP || l.on) && this.here(l.name) ? want : 0, places.side[l.name], now);
      // (an empty bank stays: its loop could not be had, and is not to be tried again and again)
      if (!l.on && now - l.wantedAt > FORGET && OF_PLACES.has(l.name) && this.banks.get(l.name)?.a.length) this.banks.delete(l.name);
    }
    for (let i = 0; i < FILES.length; i++) if (places.seasons.near(i, x, z)) this.need(i, now);
  }

  /** Is it there to be heard? A season's bed is silent until its file has come, and a place's loop until it is decoded: only then it begins to rise. */
  private here(name: LastingName): boolean {
    if (!SOUNDS[name].file && !OF_PLACES.has(name)) return true;
    if (this.banks.get(name)?.a.length) return true;
    const { far, ctx } = this;
    if (far && ctx && OF_PLACES.has(name) && !this.coming.has(name) && !this.banks.has(name)) { // (one that failed stays away: its bank is empty)
      this.coming.add(name);
      this.decoding = this.decoding.then(() => this.decodeAll(ctx, 'loops', far, (n) => n === name)).catch((e) => this.complain(e)).then(() => { this.coming.delete(name); });
    }
    return false;
  }

  /** He comes near this season: its file is fetched, once, and once more if it did not come. */
  private need(i: number, now: number): void {
    const ask = this.asks[i];
    if (ask.out || ask.tries > 1 || now < ask.at) return;
    ask.out = true;
    ask.tries++;
    this.get(FILES[i]).then((files) => {
      const { ctx } = this;
      if (ctx) this.decoding = this.decoding.then(() => this.decodeAll(ctx, FILES[i], files)).catch((e) => this.complain(e));
    }, (e) => {
      ask.out = false;
      ask.at = (this.ctx?.currentTime ?? 0) + LATER;
      this.complain(e);
    });
  }

  private aim(l: Long, want: number, side: number, now: number): void {
    const to = want > 0 ? Math.min(1, want) : 0; // (also of NaN)
    const moved = Math.abs(to - l.to) >= STEP || (to === 0 && l.to !== 0);
    if (moved && !l.on) {
      l.on = true;
      l.side = side;
      l.pan?.pan.setValueAtTime(side * PAN, now);
      if (!SOUNDS[l.name].made) this.note(l.name, 'a', true);
      else if (this.loop(l)) this.note(l.name, l.version, false);
    }
    if (!l.on) return;
    if (l.src) {
      if (l.version !== this.settings.pick(l.name)) this.loop(l);
    } else if (this.banks.has(l.name) && this.loop(l)) this.note(l.name, l.version, false); // (its file came after he did)
    if (moved) {
      l.glide = GLIDE[l.name][to > l.to ? 0 : 1];
      l.to = to;
      l.gain?.gain.setTargetAtTime(l.pan ? to : to * Math.SQRT1_2, now, l.glide);
    }
    if (l.to > 0 && Math.abs(side - l.side) >= STEP) {
      l.side = side;
      l.pan?.pan.setTargetAtTime(side * PAN, now, l.glide);
    }
    if (l.to > 0 || this.lasting[l.name] > 0) l.soundedAt = now;
    else if (now - l.soundedAt >= REST) {
      l.on = false;
      l.src?.stop();
      l.src?.disconnect();
      l.src = null;
    }
  }

  /** Starts its loop in the chosen version, also in place of the other one. The loudness is the node's and goes on. */
  private loop(l: Long): boolean {
    const bank = this.banks.get(l.name);
    l.version = this.settings.pick(l.name);
    const take = bank && (bank[l.version][0] ?? bank.a[0]);
    if (!take || !l.gain) return false;
    l.src?.stop();
    l.src?.disconnect();
    const src = this.ctx!.createBufferSource();
    src.buffer = take.buffer;
    src.loop = true;
    const from = take.round ? LOOP_FROM : take.from;
    src.loopStart = from;
    src.loopEnd = take.round ? from + take.round : take.buffer.duration;
    src.connect(l.gain);
    src.start(0, from);
    l.src = src;
    return true;
  }

  // ---------------------------------------------------------------- context

  private readonly gesture = (): void => {
    try {
      if (this.gone || this.failed) return;
      this.touched = true;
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
    if (this.touched && this.ctx && !this.hidden && this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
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
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    const master = ctx.createGain(); // (the volume)
    const lift = ctx.createGain();
    lift.gain.value = dB(LIFT);
    const under = ctx.createGain();
    under.gain.value = dB(UNDER);
    master.connect(lift);
    lift.connect(limiter);
    limiter.connect(under);
    under.connect(ctx.destination);
    const pans = typeof ctx.createStereoPanner === 'function'; // (not in old Safari)
    for (let i = 0; i < VOICES + SPARE; i++) {
      const gain = ctx.createGain();
      const pan = pans ? ctx.createStereoPanner() : null;
      if (pan) {
        gain.connect(pan);
        pan.connect(master);
      } else gain.connect(master);
      this.voices.push({ gain, pan, src: null, name: null, owner: 0, his: false, others: [], begins: 0, nth: 0, flock: 0, many: false, end: 0, level: 0, turnedAt: -Infinity, turnedFrom: 0, loud: 0, leaving: false });
    }
    const world = ctx.createGain();
    world.connect(master);
    this.world = world;
    this.back = false;
    for (const l of this.longs) {
      if (!SOUNDS[l.name].made) continue;
      const mix = STAYS.has(l.name) ? master : world;
      l.gain = ctx.createGain();
      l.gain.gain.value = 0;
      l.pan = pans ? ctx.createStereoPanner() : null;
      if (l.pan) {
        l.gain.connect(l.pan);
        l.pan.connect(mix);
      } else l.gain.connect(mix);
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

  private async get(name: FileName): Promise<Files> {
    // a relative build shares one chunk between game.html and pages/*.html: from that chunk, not from the page
    const base = import.meta.env.BASE_URL;
    const dir = base === './' ? new URL(/* @vite-ignore */ '../sfx/', import.meta.url).href : `${base}sfx/`;
    const [index, bin] = await Promise.all([
      fetch(`${dir}${name}.json`).then((r) => (r.ok ? (r.json() as Promise<unknown>) : Promise.reject(new Error(`${name}.json: ${r.status}`)))),
      fetch(`${dir}${name}.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${name}.bin: ${r.status}`)))),
    ]);
    if (!index || typeof index !== 'object') throw new Error(`${name}.json: not a table`);
    return { index: index as Record<string, unknown>, bin };
  }

  private async fetchFiles(): Promise<void> {
    this.files = await this.get('first');
    if (this.gone) return;
    this.decode();
    if (!SOUND_NAMES.some(lasts)) return;
    this.loops = await this.get('loops');
    if (!this.gone) this.decode();
  }

  /** Runs for each of the two files once, when both it and the context are there. */
  private decode(): void {
    const { files, loops, ctx } = this;
    if (!ctx) return;
    this.files = this.loops = null;
    if (files) this.decoding = this.decodeAll(ctx, 'first', files).catch((e) => this.complain(e));
    if (loops) {
      this.far = loops;
      this.decoding = this.decoding.then(() => this.decodeAll(ctx, 'loops', loops, (n) => !OF_PLACES.has(n))).catch((e) => this.complain(e));
    }
  }

  /** One after another, so that no frame has to take them all. */
  private async decodeAll(ctx: AudioContext, file: FileName, { index, bin }: Files, only: (n: SoundName) => boolean = () => true): Promise<void> {
    let any = false;
    for (const name of SOUND_NAMES) {
      if (fileOf(name) !== file || !only(name)) continue;
      const bank: Bank = { a: [], b: [], c: [], d: [], last: -1, before: -1 };
      for (const version of VERSIONS.slice(0, SOUNDS[name].versions)) {
        const rows = index[`${name}/${version}`];
        if (!Array.isArray(rows)) {
          this.complain(new Error(`${file}.json has no ${name}/${version}`));
          continue;
        }
        for (const row of rows as unknown[]) {
          try {
            const [at, bytes, length] = row as [number, number, number?];
            const round = lasts(name) ? length : undefined;
            if (!(at >= 0 && bytes > 0 && at + bytes <= bin.byteLength)) throw new Error(`${name}/${version}: outside ${file}.bin`);
            const buffer = await decodeOne(ctx, bin.slice(at, at + bytes));
            if (this.gone) return;
            if (round !== undefined && !(round > 0 && LOOP_FROM + round <= buffer.duration)) throw new Error(`${name}/${version}: shorter than its round`);
            // (a loop with a round starts at LOOP_FROM: reading through its half minute for an onset would be for nothing, and in mid-play)
            bank[version].push({ buffer, from: round === undefined ? onset(buffer) : 0, round });
            any = true;
          } catch (e) {
            this.complain(e);
          }
        }
      }
      this.banks.set(name, bank);
    }
    if (file === 'first') this.decoded = any && !this.gone;
  }
}

let seeds = 0;
/** A seed for this visit: the sounds must not come in the same order each time. (The game's own chance is not touched.) */
function anew(): number {
  seeds = (seeds + 0x9e3779b9) >>> 0; // (two engines in one moment differ all the same)
  return (Date.now() ^ seeds) >>> 0;
}

const lasts = (n: SoundName): boolean => (LASTING as readonly SoundName[]).includes(n);
const fileOf = (n: SoundName): FileName => SOUNDS[n].file ?? (lasts(n) ? 'loops' : SOUNDS[n].garden ? 'garden' : 'first');

/** Old Safari knows only the callbacks, newer browsers also return a promise: whichever comes first. */
function decodeOne(ctx: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((done, fail) => {
    const p = ctx.decodeAudioData(bytes, done, fail) as Promise<AudioBuffer> | undefined;
    p?.then(done, fail);
  });
}

/** Where to start in a decoded file (s). tools/make.py measures the start in the same way. */
function onset(b: AudioBuffer): number {
  const x = b.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const least = Math.min(ONSET, peak * ONSET_SOFT);
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > least) return Math.max(0, i / b.sampleRate - LEAD);
  return 0;
}
