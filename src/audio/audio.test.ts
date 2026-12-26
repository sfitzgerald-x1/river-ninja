import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { Engine } from './engine';
import { FIXED_DT, type Actor, type CharacterView, type GameEvents, type Level, type SimContext } from '../core/contract';
import { EventBus } from '../core/events';
import { scriptedInput } from '../core/input';
import { v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { makeTestLevel } from '../core/testLevel';
import { createAudio, type GameAudio } from './index';
import { LASTING, Places } from './lasting';
import { FIGHT } from './listen';
import { FILES, type Season } from './seasons';
import { SOUNDS, SOUND_NAMES, VERSIONS, dB, type SoundName } from './sounds';

type FS = { existsSync(p: URL): boolean; readFileSync(p: URL, e: string): string; readdirSync(p: URL): string[]; statSync(p: URL): { size: number } };
const { existsSync, readFileSync, readdirSync, statSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;

const ME = 1;

// ---------------------------------------------------------------- a small Web Audio

class Param {
  value = 0;
  calls: [string, number, number][] = [];
  setValueAtTime(v: number, t: number) {
    this.calls.push(['set', v, t]);
    this.value = v;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.calls.push(['ramp', v, t]);
    this.value = v;
  }
  cancelScheduledValues(t: number) {
    this.calls.push(['cancel', 0, t]);
  }
}
class Node {
  gain = new Param();
  pan = new Param();
  threshold = new Param();
  ratio = new Param();
  knee = new Param();
  attack = new Param();
  release = new Param();
  playbackRate = new Param();
  buffer: unknown = null;
  to: Node | null = null;
  started: number | null = null; // the offset
  stopped: number | null = null;
  connect(n: Node) {
    this.to = n;
  }
  disconnect() {
    this.to = null;
  }
  start(_when: number, offset: number) {
    this.started = offset;
  }
  stop(t: number) {
    this.stopped = t;
  }
}
class FakeContext {
  static all: FakeContext[] = [];
  state = 'suspended';
  currentTime = 0;
  destination = new Node();
  nodes = 0;
  sources: Node[] = [];
  gains: Node[] = [];
  suspends = 0;
  resumes = 0;
  constructor() {
    FakeContext.all.push(this);
  }
  private node(): Node {
    this.nodes++;
    return new Node();
  }
  createGain() {
    const n = this.node();
    this.gains.push(n);
    return n;
  }
  createStereoPanner() {
    return this.node();
  }
  createDynamicsCompressor() {
    return this.node();
  }
  createBufferSource() {
    const n = this.node();
    this.sources.push(n);
    return n;
  }
  decodeAudioData(_b: ArrayBuffer) {
    // 100 ms of the decoder's silence, then sound to 0.3 s
    const x = new Float32Array(300).fill(0.1);
    x.fill(0, 0, 100);
    return Promise.resolve({ duration: 0.3, sampleRate: 1000, getChannelData: () => x });
  }
  resume() {
    this.resumes++;
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.suspends++;
    this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  get master(): Node {
    return this.gains[0];
  }
}

function files(): { index: Record<string, [number, number][]>; bin: ArrayBuffer } {
  const index: Record<string, [number, number][]> = {};
  let at = 0;
  for (const n of SOUND_NAMES)
    for (const v of VERSIONS.slice(0, SOUNDS[n].versions))
      index[`${n}/${v}`] = Array.from({ length: SOUNDS[n].takes }, () => [(at += 4) - 4, 4] as [number, number]);
  return { index, bin: new ArrayBuffer(at) };
}
const serve = (o: { index?: string; bin?: ArrayBuffer; ok?: boolean } = {}) => {
  const f = files();
  return vi.fn((url: string) => Promise.resolve(url.endsWith('.json') ? new Response(o.index ?? JSON.stringify(f.index), { status: o.ok === false ? 404 : 200 }) : new Response(o.bin ?? f.bin, { status: o.ok === false ? 404 : 200 })));
};

const open: GameAudio[] = [];
let warn: MockInstance<typeof console.warn>;
let page: EventTarget & { hidden: boolean };
let store: Map<string, string>;

beforeEach(() => {
  FakeContext.all = [];
  store = new Map();
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', page);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('fetch', serve());
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const a of open.splice(0)) a.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const gesture = (type = 'pointerup') => window.dispatchEvent(new Event(type));
const settle = () => new Promise((r) => setTimeout(r, 30));
const camera = (x = 0, y = 0, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

function make(o: { all?: boolean; openLater?: boolean } = {}) {
  const events = new EventBus<GameEvents>();
  const level = makeTestLevel();
  const audio = createAudio({ events, level, physics: new PhysicsWorld(level), playerId: () => ME, ...o });
  open.push(audio);
  audio.frame(camera(), false);
  return { events, audio };
}
async function playing(o: { all?: boolean } = {}) {
  const m = make(o);
  m.audio.load();
  gesture();
  await vi.waitFor(() => expect(m.audio.ready).toBe(true));
  return { ...m, ctx: FakeContext.all[0] };
}
const step = (id = ME, pos = v3()): GameEvents['footstep'] => ({ id, pos, run: true, surface: 'wood' });
const jump = (id: number, pos = v3()): GameEvents['jump'] => ({ id, pos, kind: 'ground' });
/** Its sounds last 2.2 s: several that begin one after another still sound together. */
class LongContext extends FakeContext {
  override decodeAudioData(_b: ArrayBuffer) {
    const x = new Float32Array(2300).fill(0.1);
    x.fill(0, 0, 100);
    return Promise.resolve({ duration: 2.3, sampleRate: 1000, getChannelData: () => x });
  }
}
/** One of every listened event, all of them audible. */
function every(events: EventBus<GameEvents>, id = ME): void {
  const pos = v3(0, 1, 2);
  const up = v3(0, 1, 0);
  events.emit('footstep', { id, pos, run: true, surface: 'terrain' });
  events.emit('dodge', { id, pos, dir: up, air: false });
  events.emit('jump', { id, pos, kind: 'double' });
  events.emit('land', { id, pos, impact: 15 });
  events.emit('swipe', { ownerId: id, pos, dir: up, planeNormal: up, radius: 2, arc: 2, comboIndex: 0, air: false });
  events.emit('chargeRelease', { ownerId: id, pos, radius: 2, charge: 1 });
  events.emit('hit', { attackerId: id, targetId: 9, pos, damage: 1, kind: 'swipe', dir: up, killed: false, heavy: false });
  events.emit('deflect', { attackerId: id, targetId: 9, pos, guard: true, kind: 'swipe' });
  events.emit('throw', { ownerId: id, projectileId: 5, pos, vel: up });
  events.emit('projectileImpact', { projectileId: 5, pos, normal: up, onEntity: false });
}

describe('when sound may start', () => {
  it('opens the device while the page loads, but suspended: it fetches nothing and starts nothing by itself', async () => {
    const { events, audio } = make();
    every(events);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(FakeContext.all.map((c) => [c.state, c.resumes, c.sources.length])).toEqual([['suspended', 0, 0]]);
    audio.load();
    audio.load();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(4); // (two files, each with its table)
    expect(FakeContext.all.map((c) => [c.state, c.resumes, c.sources.length])).toEqual([['suspended', 0, 0]]);
    expect(audio.ready).toBe(false);
  });

  it('openLater: the device opens in the next task by itself, or at once at a gesture that comes sooner, and never twice', async () => {
    make({ openLater: true });
    expect(FakeContext.all, 'not inside the call').toHaveLength(0);
    await settle();
    expect(FakeContext.all.map((c) => [c.state, c.resumes]), 'with no gesture').toEqual([['suspended', 0]]);
    FakeContext.all = [];
    const sooner = make({ openLater: true }).audio;
    sooner.load();
    gesture('keydown');
    expect(FakeContext.all.map((c) => c.state)).toEqual(['running']);
    await vi.waitFor(() => expect(sooner.ready).toBe(true));
    expect(FakeContext.all).toHaveLength(1);
  });

  it('openLater: the places are sorted before his first key, and a level that cannot be read is told once and does no harm', async () => {
    const prepare = vi.spyOn(Places.prototype, 'prepare');
    const ask = vi.spyOn(Places.prototype, 'ask');
    const { audio } = make({ openLater: true });
    await settle();
    expect([prepare.mock.calls.length, ask.mock.calls.length]).toEqual([1, 0]);
    audio.dispose();
    prepare.mockImplementation(() => { throw new Error('no level'); });
    const { audio: bad } = make({ openLater: true });
    bad.load();
    gesture();
    await vi.waitFor(() => expect(bad.ready).toBe(true));
    expect(() => bad.frame(camera(), false)).not.toThrow();
    expect(ask).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('openLater: after the boot his first key only wakes the device: it builds no node and sorts no place', async () => {
    const prepare = vi.spyOn(Places.prototype, 'prepare');
    const { audio } = make({ openLater: true });
    audio.load();
    await settle();
    const ctx = FakeContext.all[0];
    const nodes = ctx.nodes;
    expect(nodes).toBeGreaterThan(0);
    gesture('keydown');
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    expect([FakeContext.all.length, ctx.nodes, ctx.resumes, prepare.mock.calls.length]).toEqual([1, nodes, 1, 1]);
  });

  it('openLater: a key before the task opens the device at once, and the task then only sorts the places', async () => {
    const prepare = vi.spyOn(Places.prototype, 'prepare');
    make({ openLater: true });
    gesture('keydown');
    expect([FakeContext.all.length, prepare.mock.calls.length]).toEqual([1, 0]);
    await settle();
    expect([FakeContext.all.length, FakeContext.all[0].resumes, prepare.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it('openLater: disposed before it opened, it opens none', async () => {
    make({ openLater: true }).audio.dispose();
    await settle();
    expect(FakeContext.all).toHaveLength(0);
  });

  it('all is decoded before his first key, and that one only wakes the device', async () => {
    let decoded = 0;
    vi.stubGlobal('AudioContext', class extends FakeContext { override decodeAudioData(b: ArrayBuffer) { decoded++; return super.decodeAudioData(b); } });
    const { audio } = make();
    audio.load();
    await vi.waitFor(() => expect(decoded).toBeGreaterThan(0));
    await settle();
    const before = decoded, nodes = FakeContext.all[0];
    gesture('keydown');
    expect(audio.ready, 'at once').toBe(true);
    await settle();
    expect(decoded).toBe(before);
    expect(FakeContext.all).toEqual([nodes]);
    expect(nodes.resumes).toBe(1);
  });

  it('who goes to another page and comes back before his first key does not wake it by that', () => {
    make();
    for (const away of [true, false]) {
      page.hidden = away;
      page.dispatchEvent(new Event('visibilitychange'));
    }
    expect(FakeContext.all.map((c) => [c.state, c.resumes])).toEqual([['suspended', 0]]);
  });

  it('a browser that opens none without a gesture is asked again at the first one', async () => {
    let may = false;
    vi.stubGlobal('AudioContext', class extends FakeContext { constructor() { if (!may) throw new Error('not yet'); super(); } });
    const { audio } = make();
    audio.load();
    await settle();
    expect(warn).not.toHaveBeenCalled();
    may = true;
    gesture();
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    expect(FakeContext.all).toHaveLength(1);
  });

  it('no sound before a gesture, and none of it later', async () => {
    const { events, audio } = make();
    audio.load();
    await settle();
    every(events);
    gesture();
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    expect(FakeContext.all[0].sources).toHaveLength(0);
    events.emit('footstep', step());
    expect(FakeContext.all[0].sources).toHaveLength(1);
    expect(audio.heard.map((h) => h.name)).toEqual(['step-wood']);
  });

  it.each(['pointerup', 'touchend', 'click', 'keydown'])('%s is a gesture, also before load(), and wakes an interrupted context', async (type) => {
    const { audio } = make();
    gesture(type);
    audio.load();
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    FakeContext.all[0].state = 'interrupted';
    expect(audio.ready).toBe(false);
    gesture(type);
    expect(audio.ready).toBe(true);
    expect(FakeContext.all).toHaveLength(1);
  });

  it('hidden: suspended and silent; back: resumed', async () => {
    const { events, audio, ctx } = await playing();
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.suspends).toBe(1);
    events.emit('footstep', step());
    expect(ctx.sources).toHaveLength(0);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(audio.ready).toBe(true);
    events.emit('footstep', step());
    expect(ctx.sources).toHaveLength(1);
  });

  it('after dispose nothing is heard', async () => {
    const { events, audio, ctx } = await playing();
    audio.dispose();
    every(events);
    gesture();
    expect(ctx.state).toBe('closed');
    expect(ctx.sources).toHaveLength(0);
    expect(FakeContext.all).toHaveLength(1);
  });

  it('dispose also leaves the settings', () => {
    let subscribed = 0;
    const settings = { volume: 1, muted: false, pick: () => 'a' as const, choose: () => undefined, onChange: () => (subscribed++, () => void subscribed--) };
    const engine = new Engine(settings);
    engine.arm();
    expect(subscribed).toBe(1);
    engine.dispose();
    expect(subscribed).toBe(0);
  });

  it('a context whose nodes cannot be made is closed again', async () => {
    vi.stubGlobal('AudioContext', class extends FakeContext { override createDynamicsCompressor(): never { throw new Error('no node'); } });
    const { audio } = make();
    audio.load();
    gesture();
    // (one while the page loads, one more at the first gesture, and then no other)
    expect(FakeContext.all.map((c) => c.state)).toEqual(['closed', 'closed']);
    gesture();
    expect(FakeContext.all).toHaveLength(2);
    audio.dispose();
  });
});

describe('voices', () => {
  it('two of one sound within 80 ms are one, also of two enemies; his own and an enemy’s are two', async () => {
    const { events, ctx } = await playing();
    events.emit('footstep', step(10));
    events.emit('footstep', step(11));
    events.emit('footstep', step(10));
    expect(ctx.sources, 'two enemies').toHaveLength(1);
    events.emit('footstep', step(ME));
    expect(ctx.sources, 'and he').toHaveLength(2);
    ctx.currentTime = 0.079;
    events.emit('footstep', step(11));
    events.emit('footstep', step(ME));
    expect(ctx.sources).toHaveLength(2);
    ctx.currentTime = 0.09;
    events.emit('footstep', step(11));
    expect(ctx.sources, 'an enemy, 90 ms after the first').toHaveLength(3);
    events.emit('footstep', step(ME));
    expect(ctx.sources, 'and he, 90 ms after his own').toHaveLength(4);
  });

  it('four of one sound: a louder one replaces the quietest with a fade, a quieter one is dropped', async () => {
    vi.stubGlobal('AudioContext', LongContext);
    const { events, ctx } = await playing();
    // (far enough apart that 2 dB more or less change nothing in the order)
    for (let i = 0; i < 4; i++) {
      ctx.currentTime = i * 0.1;
      events.emit('footstep', step(10 + i, v3(0, 0, i === 2 ? 9.5 : 5)));
    }
    expect(ctx.sources).toHaveLength(4);
    ctx.currentTime = 0.4;
    events.emit('footstep', step(20, v3(0, 0, 17.9)));
    expect(ctx.sources).toHaveLength(4);
    ctx.currentTime = 0.5;
    events.emit('footstep', step(21, v3(0, 0, 1)));
    expect(ctx.sources).toHaveLength(5);
    expect(ctx.sources.map((s) => s.stopped !== null)).toEqual([false, false, true, false, false]);
    const faded = ctx.sources[2].to!.gain.calls.at(-1)!;
    expect(faded[0]).toBe('ramp');
    expect(faded[1]).toBe(0);
    expect(faded[2]).toBeCloseTo(0.505);
    expect(ctx.sources[4].to).not.toBe(ctx.sources[2].to);
  });

  it('24 at most, and a finished one gives its place back', async () => {
    vi.stubGlobal('AudioContext', LongContext);
    const { events, ctx } = await playing({ all: true });
    for (let id = 100; id < 110; id++) {
      ctx.currentTime += 0.1;
      every(events, id);
    }
    const sounding = () => ctx.sources.filter((s) => s.stopped === null).length;
    expect(sounding()).toBeLessThanOrEqual(24);
    expect(sounding()).toBeGreaterThan(20);
    ctx.currentTime = 10;
    const before = ctx.sources.length;
    events.emit('footstep', step(1));
    expect(ctx.sources).toHaveLength(before + 1);
  });

  it('never the same take twice in a row, and all of them in time', async () => {
    const { events, ctx } = await playing();
    for (let i = 0; i < 60; i++) {
      ctx.currentTime += 1;
      events.emit('footstep', step());
    }
    const takes = ctx.sources.map((s) => s.buffer);
    for (let i = 1; i < takes.length; i++) expect(takes[i]).not.toBe(takes[i - 1]);
    expect(new Set(takes).size).toBe(SOUNDS['step-wood'].takes);
  });

  it('starts 2 ms before the first sound in the file, and varies speed and gain within bounds', async () => {
    const { events, ctx } = await playing();
    // (each one at once: a finished sound is disconnected as soon as its voice is needed again)
    for (let i = 0; i < 60; i++) {
      ctx.currentTime += 1;
      events.emit('footstep', step());
      expect(ctx.sources).toHaveLength(i + 1);
      const s = ctx.sources[i];
      expect(s.started).toBeCloseTo(0.098);
      expect(s.playbackRate.value).toBeGreaterThanOrEqual(0.94);
      expect(s.playbackRate.value).toBeLessThanOrEqual(1.06);
      expect(s.to!.gain.value).toBeGreaterThan(0.79);
      expect(s.to!.gain.value).toBeLessThan(1.26);
    }
  });

  it('distance and side: another’s sound; his own is near and in the middle', async () => {
    const { events, ctx } = await playing();
    const at = (id: number, pos: ReturnType<typeof v3>) => {
      ctx.currentTime += 1;
      const n = ctx.sources.length;
      events.emit('chargeRelease', { ownerId: id, pos, radius: 3, charge: 1 });
      const s = ctx.sources[n];
      return s && { gain: s.to!.gain.value / dB(FIGHT), pan: s.to!.to!.pan.value };
    };
    const far = at(5, v3(10, 0, 0));
    expect(far.gain).toBeLessThan(0.63);
    expect(far.gain).toBeGreaterThan(0.39);
    expect(far.pan).toBeCloseTo(0.7);
    expect(at(5, v3(-3, 0, 0)).pan).toBeCloseTo(-0.7);
    expect(at(5, v3(SOUNDS['sword-swish-heavy'].reach + 0.1, 0, 0))).toBeUndefined();
    const own = at(ME, v3(10, 0, 0));
    expect(own.gain).toBeGreaterThan(0.79);
    expect(own.pan).toBeCloseTo(0.15);
  });

  it('plays without a panner where there is none', async () => {
    vi.stubGlobal('AudioContext', class extends FakeContext { override createStereoPanner = undefined as never; });
    const { events, ctx } = await playing();
    events.emit('footstep', step());
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0].to!.to).toBe(ctx.master);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the last sixteen names, newest last', async () => {
    const { events, audio, ctx } = await playing();
    for (let i = 0; i < 20; i++) {
      ctx.currentTime += 1;
      events.emit('footstep', step());
    }
    ctx.currentTime += 1;
    events.emit('jump', jump(ME));
    expect(audio.heard).toHaveLength(16);
    expect(audio.heard.at(-1)).toMatchObject({ name: 'jump', version: 'a' });
    expect(audio.heard[0].name).toBe('step-wood');
  });
});

describe('frame and settings', () => {
  it('ten thousand frames create no node', async () => {
    const { audio, ctx } = await playing();
    const n = ctx.nodes;
    const m = camera();
    for (let i = 0; i < 10_000; i++) {
      m[12] = i;
      audio.frame(m, i % 100 > 50);
    }
    expect(ctx.nodes).toBe(n);
  });

  it('a pause takes the master to 0 in 60 ms and back', async () => {
    const { audio, ctx } = await playing();
    const g = ctx.master.gain;
    expect(g.value).toBeCloseTo(0.7);
    ctx.currentTime = 2;
    audio.frame(camera(), true);
    expect(g.calls.at(-1)!.slice(0, 2)).toEqual(['ramp', 0]);
    expect(g.calls.at(-1)![2]).toBeCloseTo(2.06);
    const calls = g.calls.length;
    audio.frame(camera(), true);
    expect(g.calls).toHaveLength(calls);
    ctx.currentTime = 2.03; // back halfway: from where it is
    audio.frame(camera(), false);
    expect(g.calls.at(-2)![1]).toBeCloseTo(0.35);
    expect(g.calls.at(-1)![1]).toBeCloseTo(0.7);
  });

  it('the whole mix goes up by one amount, through one limiter that all share, and what comes out stays under 0 dB', async () => {
    const { ctx, audio } = await playing(), lift = ctx.master.to!, limiter = lift.to!, under = limiter.to!;
    expect(under.to).toBe(ctx.destination);
    expect(20 * Math.log10(lift.gain.value)).toBeCloseTo(14);
    expect(20 * Math.log10(under.gain.value)).toBeCloseTo(-2);
    expect([limiter.threshold.value, limiter.ratio.value, limiter.knee.value]).toEqual([-6, 20, 6]);
    audio.settings.volume = 0.2; // the player's volume is before it, and changes nothing there
    expect([ctx.master.gain.value, +lift.gain.value.toFixed(3)]).toEqual([0.2, 5.012]);
  });

  it('volume and mute take effect at once and are kept', async () => {
    const { audio, ctx } = await playing();
    const s = audio.settings;
    let told = 0;
    const off = s.onChange(() => told++);
    expect([s.volume, s.muted]).toEqual([0.7, false]);
    s.volume = 0.4;
    expect(ctx.master.gain.value).toBeCloseTo(0.4);
    s.muted = true;
    expect(ctx.master.gain.value).toBe(0);
    expect(told).toBe(2);
    off();
    const again = make().audio.settings;
    expect([again.volume, again.muted]).toEqual([0.4, true]);
    s.volume = 7;
    s.volume = NaN;
    expect(s.volume).toBe(1);
    expect(told).toBe(2);
  });

  it('damaged settings are the defaults', () => {
    for (const bad of ['{', 'null', '[]', '{"volume":9,"muted":"x","b":["nonsense",3]}', '{"picked":null}', '{"set":5,"picked":{"nonsense":"b","hit-body":"g","sword-swish":3}}']) {
      store.set('river-ninja-sound', bad);
      const s = make().audio.settings;
      expect([s.volume, s.muted, ...SOUND_NAMES.map((n) => s.pick(n))]).toEqual([0.7, false, ...SOUND_NAMES.map(() => 'a')]);
    }
  });
});

describe('nothing that breaks reaches the game', () => {
  const broken: Record<string, () => void> = {
    'no Web Audio': () => vi.stubGlobal('AudioContext', undefined),
    'a context that cannot be made': () => vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no device'); } }),
    'a node that cannot be made': () => vi.stubGlobal('AudioContext', class extends FakeContext { override createBufferSource(): never { throw new Error('no node'); } }),
    'resume and suspend that throw': () => vi.stubGlobal('AudioContext', class extends FakeContext { override resume(): never { throw new Error('no'); } override suspend(): never { throw new Error('no'); } }),
    'a decoder that fails': () => vi.stubGlobal('AudioContext', class extends FakeContext { override decodeAudioData(): Promise<never> { return Promise.reject(new Error('bad file')); } }),
    'missing files': () => vi.stubGlobal('fetch', serve({ ok: false })),
    'no network': () => vi.stubGlobal('fetch', () => Promise.reject(new Error('offline'))),
    'a fetch that throws': () => vi.stubGlobal('fetch', () => { throw new Error('blocked'); }),
    'broken JSON': () => vi.stubGlobal('fetch', serve({ index: '<!doctype html>' })),
    'JSON of another kind': () => vi.stubGlobal('fetch', serve({ index: '{"jump/a": [[0, 99999], "x", null], "roll/a": 3}' })),
    'an empty file': () => vi.stubGlobal('fetch', serve({ bin: new ArrayBuffer(0) })),
    'blocked storage': () => {
      const no = () => { throw new Error('denied'); };
      vi.stubGlobal('localStorage', { getItem: no, setItem: no });
    },
    'no window at all': () => { vi.stubGlobal('document', undefined); },
  };
  it.each(Object.keys(broken))('%s', async (what) => {
    broken[what]();
    const { events, audio } = make({ all: true });
    const all = () => {
      every(events);
      audio.load();
      audio.frame(camera(1), true);
      audio.frame(camera(2), false);
      gesture();
      audio.settings.volume = audio.settings.volume === 0.5 ? 0.6 : 0.5;
    };
    expect(all).not.toThrow();
    await settle();
    expect(all).not.toThrow();
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(() => audio.dispose()).not.toThrow();
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('a payload it cannot read', async () => {
    const { events } = await playing();
    for (const type of ['footstep', 'hit', 'throw', 'projectileImpact'] as const) expect(() => events.emit(type, undefined as never)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- the simulation is untouched

/** A body from core alone (src/audio may not import the real player): it runs, jumps, lands and throws, and says so. */
function walker(): Actor {
  const body = { pos: v3(), vel: v3(), radius: 0.35, height: 1.7 };
  let grounded = true;
  let n = 0;
  return {
    id: ME, kind: 'player', faction: 'player', pos: body.pos, vel: body.vel, yaw: 0,
    alive: () => true, awareness: () => 'unaware',
    update(ctx: SimContext) {
      const { events, physics } = ctx;
      const at = () => ({ ...body.pos });
      n++;
      body.vel.x = ctx.input.move.x * 7;
      body.vel.z = ctx.input.move.y * 7;
      body.vel.y -= 25 * ctx.dt;
      if (ctx.input.pressed.jump && grounded) {
        body.vel.y = 9;
        grounded = false;
        events.emit('jump', { id: ME, pos: at(), kind: 'ground' });
      }
      const was = grounded;
      const c = physics.moveAndCollide(body, ctx.dt, { wasGrounded: was });
      grounded = c.grounded;
      if (grounded && !was) events.emit('land', { id: ME, pos: at(), impact: -c.impact.y });
      if (grounded && n % 15 === 0) events.emit('footstep', { id: ME, pos: at(), run: true, surface: c.groundSolid ? c.groundSolid.material : 'terrain' });
      if (n % 25 === 0) {
        const from = { ...body.pos, y: body.pos.y + 1.4 };
        const to = { x: from.x + 6, y: from.y - 4, z: from.z + 20 };
        events.emit('throw', { ownerId: ME, projectileId: n, pos: from, vel: v3(6, -4, 20) });
        const hit = physics.raycast(from, to);
        if (hit) events.emit('projectileImpact', { projectileId: n, pos: hit.point, normal: hit.normal, onEntity: false });
      }
    },
  } as unknown as Actor;
}

describe('it only listens', () => {
  it('a run with the sound attached is step for step the run without it', async () => {
    const run = async (sound: boolean) => {
      const level: Level = { ...makeTestLevel(), paths: [{ id: 'p', surface: 'stone', width: 3, points: [v3(0, 0, 0), v3(0, 0, 15)] }] };
      const sim = new Sim(level);
      sim.add(walker());
      let audio: GameAudio | null = null;
      if (sound) {
        audio = createAudio({ events: sim.events, level, physics: sim.physics, playerId: () => ME, all: true });
        open.push(audio);
        audio.load();
        gesture();
        await vi.waitFor(() => expect(audio!.ready).toBe(true));
      }
      const log: string[] = [];
      sim.events.onAny((type, e) => log.push(`${type} ${JSON.stringify(e)}`)); // after the sound: it would see a changed payload
      for (let i = 0; i < 600; i++) {
        const side = i % 200 > 150 ? (['right'] as const) : [];
        sim.step(scriptedInput(['forward', ...side], i % 70 === 40 ? ['jump'] : []), FIXED_DT);
        const p = sim.player!.pos;
        log.push(`${p.x} ${p.y} ${p.z}`);
        audio?.frame(camera(p.x, p.y + 2, p.z - 5), false, { pos: p, anim: 'run' } as CharacterView, undefined, i % 15 === 0 ? [{ landing: false }] : null);
        if (sound) FakeContext.all[0].currentTime += FIXED_DT;
      }
      return log;
    };
    const without = await run(false);
    const withSound = await run(true);
    expect(withSound).toEqual(without);
    for (const type of ['footstep', 'jump', 'land', 'throw', 'projectileImpact']) expect(without.some((l) => l.startsWith(`${type} `)), type).toBe(true);
    expect(FakeContext.all[0].sources.length).toBeGreaterThan(30);
  });

  it('imports nothing outside src/core, and leaves Math.random alone', () => {
    const here = new URL('./', import.meta.url);
    const names = readdirSync(here).filter((f) => f.endsWith('.ts'));
    expect(names).toContain('engine.ts');
    for (const f of names) {
      const text = readFileSync(new URL(f, here), 'utf8');
      const test = f.endsWith('.test.ts');
      for (const m of text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"\s]+)['"]/g)) expect(/^\.\/[\w.]+$|^\.\.\/core\/\w+$/.test(m[1]) || (test && m[1] === 'vitest'), `${f}: ${m[1]}`).toBe(true);
      if (!test) expect(text.includes('Math.random'), f).toBe(false);
    }
  });
});

// ---------------------------------------------------------------- the files made by tools/make.py

describe('public/sfx', () => {
  const sfx = (name: string) => new URL(`../../public/sfx/${name}`, import.meta.url);
  const made = existsSync(sfx('first.json')) && existsSync(sfx('first.bin'));
  const lasts = (n: SoundName) => (LASTING as readonly SoundName[]).includes(n);
  /** Every version of these sounds has its rows in the table, and the rows fill the file without a gap. Returns the rows. */
  const fits = (file: 'first' | 'loops' | 'garden' | Season, names: SoundName[]) => {
    const index = JSON.parse(readFileSync(sfx(`${file}.json`), 'utf8')) as Record<string, [number, number, number?][]>;
    expect(Object.keys(index).sort()).toEqual(names.flatMap((n) => VERSIONS.slice(0, SOUNDS[n].versions).map((v) => `${n}/${v}`)).sort());
    let end = 0;
    for (const key of Object.keys(index)) {
      expect(index[key].length, key).toBeGreaterThanOrEqual(SOUNDS[key.split('/')[0] as SoundName].takes);
      for (const [at, bytes] of index[key]) {
        expect(at, key).toBe(end);
        expect(bytes, key).toBeGreaterThan(0);
        end = at + bytes;
      }
    }
    expect(end).toBe(statSync(sfx(`${file}.bin`)).size);
    return index;
  };
  it.skipIf(!made)(made ? 'first.json names every take and fits first.bin' : 'SKIPPED, the files are not made yet: python3 src/audio/tools/make.py <raw folder> public/sfx', () => {
    fits('first', SOUND_NAMES.filter((n) => !lasts(n) && !SOUNDS[n].garden && !SOUNDS[n].file));
  });

  it.skipIf(!made)('garden.json names every sound of the temple garden, none of them is in the file that everybody fetches, and fits garden.bin', () => {
    fits('garden', SOUND_NAMES.filter((n) => SOUNDS[n].garden));
  });

  it.skipIf(!made)('loops.json names every sound that lasts, each with the length of its round, and fits loops.bin', () => {
    for (const [key, rows] of Object.entries(fits('loops', SOUND_NAMES.filter((n) => lasts(n) && !SOUNDS[n].file)))) {
      expect(rows, key).toHaveLength(1);
      expect(rows[0][2], `${key}: s`).toBeGreaterThan(1); // (make.py takes none shorter: four times its MARGIN)
    }
  });

  it.skipIf(!made)('each season that is heard has its bed, if any, and its calls in a file of its own, not over 360 kB, and the credits name them; the others have none', () => {
    const cc0 = readFileSync(sfx('CREDITS.txt'), 'utf8').split('Made with OpenAI')[0].split(/[\s,]+/);
    const ROUND: Partial<Record<Season, number>> = { spring: 20.48, summer: 24.48 };
    expect(FILES).toEqual(['spring', 'summer', 'autumn']);
    (['spring', 'summer', 'autumn', 'winter'] as const).forEach((s) => {
      expect(existsSync(sfx(`${s}.json`)), s).toBe(FILES.includes(s));
      if (!FILES.includes(s)) return;
      const names = SOUND_NAMES.filter((n) => SOUNDS[n].file === s), index = fits(s, names);
      for (const n of names) {
        if (lasts(n)) expect(index[`${n}/a`].map((row) => row[2]), n).toEqual([ROUND[s]]);
        else expect(index[`${n}/a`], n).toHaveLength(SOUNDS[n].takes);
        expect(cc0, n).toContain(`${n}/a`);
      }
      expect(statSync(sfx(`${s}.bin`)).size, s).toBeLessThanOrEqual(360_000);
    });
  });

  it.skipIf(!made)('the credits name what is made with OpenAI, and never among the CC0 recordings but for the temple’s gate; of that and of the warp they say that it is so only in part', () => {
    const text = readFileSync(new URL('../../public/sfx/CREDITS.txt', import.meta.url), 'utf8'), [cc0, rest] = text.split('Made with OpenAI'), GATE = ['garden-temple-shut/a', 'garden-temple-lift/a'], MIXED = ['phase-out/a', 'phase-in/a', ...GATE];
    const theirs = SOUND_NAMES.filter((n) => SOUNDS[n].openai).flatMap((n) => VERSIONS.slice(0, SOUNDS[n].versions).map((v) => `${n}/${v}`));
    expect(theirs).toHaveLength(80);
    for (const key of theirs) {
      if (!GATE.includes(key)) expect(cc0.split(/[\s,]+/), key).not.toContain(key);
      expect(rest.split(/[\s,]+/), key).toContain(key);
    }
    for (const pack of ['"RPG Audio"', '"100 CC0 SFX"']) expect(cc0.split(pack)[1]?.match(/Used in: (.*)/)?.[1], `${pack}: iron and timber of the gate, no wood in the warp`).toBe(GATE.join(', '));
    expect(rest).toContain(`Only in part: ${MIXED.join(', ')}`);
  });

  it.skipIf(!made)('the credits name every real recording among the CC0 ones, and never with OpenAI’s', () => {
    const [cc0, rest] = readFileSync(sfx('CREDITS.txt'), 'utf8').split('Made with OpenAI');
    for (const n of SOUND_NAMES.filter((m) => SOUNDS[m].real)) {
      expect(cc0.split(/[\s,]+/), n).toContain(`${n}/a`);
      expect(rest.split(/[\s,]+/), n).not.toContain(`${n}/a`);
    }
  });

  const loud = new URL('../../public/sfx/loudness.json', import.meta.url);
  const told = existsSync(loud);
  it.skipIf(!told)(told ? 'loudness.json has every version, as loud to the ear as the table says' : 'SKIPPED, loudness.json is not made yet: python3 src/audio/tools/make.py <raw folder> public/sfx', () => {
    const rows = JSON.parse(readFileSync(loud, 'utf8')) as Record<string, { db: number }>;
    expect(Object.keys(rows).sort()).toEqual(SOUND_NAMES.flatMap((n) => VERSIONS.slice(0, SOUNDS[n].versions).map((v) => `${n}/${v}`)).sort());
    expect(rows['blade-on-blade/a'].db).toBe(0);
    for (const [key, { db }] of Object.entries(rows)) {
      const name = key.split('/')[0] as SoundName;
      if (name === 'blade-on-blade') continue; // (made to a plain level)
      expect(Math.abs(db - (SOUNDS[name].level - SOUNDS['blade-on-blade'].level)), key).toBeLessThanOrEqual(1);
    }
  });
});
