// The loops of a place (water, wind, a camp fire) are decoded when he comes within hearing and let go when he has long left.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Level } from '../core/contract';
import { v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { Engine } from './engine';
import { FakeContext, camera, fakeBrowser } from './fakeAudio.testkit';
import { Places } from './lasting';
import { SOUND_NAMES, type SoundName } from './sounds';

/** An empty plain with one river along z = 0 and one camp fire at (0, 100). */
const plain: Level = {
  ...makeTestLevel(), solids: [], zones: [], falls: [], paths: [], terrain: terrainFromFn(-400, -400, 8, 101, 101, () => 0),
  rivers: [{ points: [{ x: -300, y: 0 }, { x: 300, y: 0 }], widths: [10, 10], surfaceY: [0, 0], flow: 1.5 }],
  decor: [{ id: 1, kind: 'campfire', pos: v3(0, 0, 100), yaw: 0, scale: 1, seed: 1 }] as Level['decor'],
};
const settings = { volume: 1, muted: false, pick: () => 'a' as const, choose: () => undefined, onChange: () => () => undefined };
let engine: Engine, ctx: FakeContext, broken: boolean;
const decoded: SoundName[] = [];

const settle = () => new Promise((r) => setTimeout(r, 5));
/** `seconds` go by with him at (0, z). */
async function stay(z: number, seconds: number): Promise<void> {
  for (let t = 0; t < seconds; t += 0.25) {
    ctx.currentTime += 0.25;
    engine.frame(camera(0, 2, z), false);
    if (t < 2) await settle();
  }
  await settle();
}
const count = (n: SoundName) => decoded.filter((d) => d === n).length;
const banks = () => (engine as unknown as { banks: Map<SoundName, { a: unknown[] }> }).banks;

beforeEach(async () => {
  decoded.length = 0; broken = false;
  // (every file is one table of all names, four bytes each: the first two say which sound it is)
  const index = Object.fromEntries(SOUND_NAMES.flatMap((n, i) => ['a', 'b', 'c', 'd'].map((v) => [`${n}/${v}`, [[4 * i, 4, 1]]])));
  const bin = new Uint8Array(4 * SOUND_NAMES.length);
  SOUND_NAMES.forEach((_, i) => { bin[4 * i] = i & 255; bin[4 * i + 1] = i >> 8; });
  fakeBrowser((name, value) => vi.stubGlobal(name, value), []);
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? new Response(JSON.stringify(index)) : new Response(bin)));
  vi.stubGlobal('AudioContext', class extends FakeContext {
    override decodeAudioData(bytes: ArrayBuffer) {
      const [low, high] = new Uint8Array(bytes), name = SOUND_NAMES[low + 256 * high];
      decoded.push(name);
      return broken && name === 'river' ? Promise.reject(new Error('no')) : super.decodeAudioData(bytes);
    }
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  engine = new Engine(settings, new Places(plain, new PhysicsWorld(plain)), 1);
  engine.arm(); engine.load();
  window.dispatchEvent(new Event('pointerup'));
  ctx = FakeContext.all[0];
  await vi.waitFor(() => expect(decoded).toContain('berserk-on'));
  await settle();
});
afterEach(() => { engine.dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('decodes none of them before he is there, and the loops of the fight at once', () => {
  for (const n of ['river', 'stream', 'waterfall-near', 'waterfall-far', 'wind-bamboo', 'wind-leaves', 'wind-snow', 'campfire'] as const) expect(count(n), n).toBe(0);
  for (const n of ['berserk-on', 'phase-on', 'breath-charge', 'circle-charge'] as const) expect(count(n), n).toBe(1);
});

it('decodes each once when he comes near, and it rises from silence', async () => {
  await stay(200, 3);
  expect([count('river'), count('campfire')]).toEqual([0, 0]);
  await stay(100, 6);
  expect([count('river'), count('campfire')]).toEqual([0, 1]);
  expect(engine.lasting.campfire).toBeGreaterThan(0.5);
  await stay(8, 1);
  const { river } = engine.lasting;
  expect(river).toBeLessThan(1);
  await stay(8, 6);
  expect([count('river'), engine.lasting.river > 0.9]).toEqual([1, true]);
  expect(ctx.sources.filter((s) => s.loop && !s.stopped).length).toBeGreaterThan(0);
});

it('keeps it for a short way off, lets it go after half a minute, and decodes it again when he is back', async () => {
  await stay(8, 5);
  await stay(200, 15); await stay(8, 5);
  expect(count('river')).toBe(1);
  await stay(200, 45);
  expect(banks().has('river')).toBe(false);
  expect(banks().has('berserk-on')).toBe(true);
  await stay(8, 6);
  expect([count('river'), engine.lasting.river > 0.9]).toEqual([2, true]);
});

it('tries one that cannot be decoded only once', async () => {
  broken = true;
  await stay(8, 6); await stay(200, 45); await stay(8, 6);
  expect([count('river'), engine.lasting.river]).toEqual([1, 0]);
});
