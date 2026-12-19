import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// The portrait in node: WebGL, the character renderer and the ink are stand-ins. What is under test is when the
// portrait builds its player from the loaded model: only in a warm-up step (behind the loading veil or on a pause),
// never as the model arrives (which can be mid-play).
const loads: { resolve: () => void }[] = [];
const syncs = vi.fn();
vi.mock('three', async (actual) => ({
  ...(await actual<typeof import('three')>()),
  WebGLRenderer: class {
    setPixelRatio() {} setSize() {} setClearColor() {} render() {} initTexture() {} dispose() {} forceContextLoss() {}
    compile() {} compileAsync() { return Promise.resolve(); }
  },
}));
vi.mock('../render/characters', () => ({
  InkCharacterRenderer: class {
    ready = new Promise<void>((resolve) => loads.push({ resolve }));
    init() {} attach() {} dispose() {}
    sync(...a: unknown[]) { syncs(...a); }
  },
}));
vi.mock('../render/vfx', () => ({ InkVfx: class { init() {} attach() {} update() {} dispose() {} } }));

const doc = (globalThis as { document?: unknown }).document;
beforeAll(() => { (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0 }) }; });
afterAll(() => { (globalThis as { document?: unknown }).document = doc; });

it('builds its player from a model that arrives in play only in a warm-up step, not between frames', async () => {
  const { Portrait } = await import('./portrait');
  const p = new Portrait();
  expect(p.waiting).toBe(true);
  loads[0].resolve(); await Promise.resolve(); await Promise.resolve(); // the model arrives
  expect(syncs).not.toHaveBeenCalled(); // nothing built on arrival
  expect(p.waiting).toBe(false); // ready for the next warm-up step
  p.warmUp(); expect(syncs).toHaveBeenCalledTimes(1); // the first warm-up step builds him
  expect(p.warmed).toBe(false);
});
