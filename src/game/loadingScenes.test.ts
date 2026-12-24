// Exercise the actual inline loader: no second implementation of the selection or media policy.
import { describe, expect, it } from 'vitest';
import html from '../../game.html?raw';
import { SAVE_VERSION, parseSave, saveKey, serializeSave } from './runSave';
import { MAP_EDITIONS } from './mapEdition';

const script = /<script id="boot-scene-script">([\s\S]*?)<\/script>/.exec(html)![1];
const ids = ['sakura', 'ridge', 'maple', 'winter'];
const key = saveKey({ level: 'journey', seed: 1 });
const edition = MAP_EDITIONS[MAP_EDITIONS.length - 1].edition;
const save = (shrine: number | null, z?: number, seed = 1) => {
  const world = { level: 'journey', seed };
  const raw = JSON.stringify({ ...world, v: SAVE_VERSION, edition, shrine, shrines: shrine ? [shrine] : [],
    pose: z === undefined ? null : { x: 1, y: 12, z, yaw: 0.2 }, time: 38, deaths: 1, kills: 6, bosses: 0,
    beaten: [], killed: [], counted: [], spent: [] });
  return serializeSave(parseSave(raw, world)!);
};

interface Options {
  query?: string; raw?: string; blocked?: boolean; portrait?: boolean; reduced?: boolean;
  net?: { saveData?: boolean; effectiveType?: string }; webm?: boolean; offline?: boolean;
}
function boot(opts: Options = {}) {
  const reads: string[] = [];
  const store = { getItem(k: string) {
    reads.push(k);
    if (opts.blocked) throw new Error('private storage');
    return opts.raw ?? null;
  } };
  const film = {
    src: '', muted: false, loop: false, playsInline: false, className: '', isConnected: true,
    canPlayType: (codec: string) => opts.webm && codec.includes('mp4') ? '' : 'probably',
    play: async () => {}, onplaying: () => {}, onerror: () => {}, parentNode: {},
    remove: () => { film.isConnected = false; }, removeAttribute: () => { film.src = ''; }, load: () => {},
  };
  const still = { src: '', isConnected: true, onload: () => {}, parentNode: { appendChild: () => {} } };
  const doc = { getElementById: () => still, createElement: () => film };
  const match = (q: string) => ({ matches: q.includes('portrait') ? opts.portrait : opts.reduced });
  class Observer { observe() {} disconnect() {} }
  const code = opts.offline ? script.replace('var offline = null;', 'var offline = {sakura:"data:image/webp;base64,test"};') : script;
  new Function('document', 'location', 'localStorage', 'matchMedia', 'navigator', 'MutationObserver', code)(
    doc, { search: opts.query ?? '' }, store, match, { connection: opts.net }, Observer,
  );
  return { still, film, reads };
}

describe('the scene before the game module', () => {
  it('falls back to the campfire with no save, unavailable storage, malformed or obsolete data', () => {
    for (const opts of [{}, { blocked: true }, { raw: '{' }, { raw: '{}' }, { raw: 'null' }]) {
      expect(boot(opts).still.src).toBe('./loading/sakura.webp');
    }
  });

  it('uses the latest saved pose, not a previous shrine, on each continue', () => {
    for (const [z, id] of [[-119, 'sakura'], [-118, 'ridge'], [246.9, 'ridge'], [247, 'maple'], [520.9, 'maple'], [521, 'winter']] as const) {
      const { still, film, reads } = boot({ raw: save(8, z) });
      expect(reads).toEqual([key]);
      expect(still.src).toBe(`./loading/${id}.webp`);
      still.onload();
      expect(film.src).toBe(`./loading/${id}.mp4`);
    }
    const custom = boot({ raw: save(1, 750, 3), query: '?seed=3.5', portrait: true });
    expect(custom.reads).toEqual([saveKey({ level: 'journey', seed: 3 })]);
    expect(custom.still.src).toBe('./loading/winter-phone.webp');
  });

  it('returns to the shrine season after death, or the campfire on a new run', () => {
    for (const [i, group] of [[null, 1, 31], [8, 10], [15], [18, 21, 22, 23, 24, 25]].entries()) {
      for (const shrine of group) expect(boot({ raw: save(shrine) }).still.src).toBe(`./loading/${ids[i]}.webp`);
    }
    const raw = save(22, 855);
    for (const query of ['?newrun', '?newrun=1', '?at=arena4', '?level=ascent', '?seed=2', '?test', '?skip=2', '?bosshp=1']) {
      expect(boot({ raw, query }).still.src).toBe('./loading/sakura.webp');
    }
    // the game carries on saves of every map edition, so they keep their season
    for (const old of [edition - 1, 1, undefined, edition + 1]) {
      expect(boot({ raw: JSON.stringify({ ...JSON.parse(raw), edition: old }) }).still.src).toBe('./loading/winter.webp');
    }
    for (const patch of [{ v: 0 }, { spent: null }, { time: 'lost' }, { level: 'ascent' }]) {
      expect(boot({ raw: JSON.stringify({ ...JSON.parse(raw), ...patch }) }).still.src).toBe('./loading/sakura.webp');
    }
  });

  it('waits for the first frame picture before asking for a single muted inline loop', () => {
    for (const portrait of [false, true]) for (const webm of [false, true]) {
      const { still, film } = boot({ portrait, webm });
      const stem = `./loading/sakura${portrait ? '-phone' : ''}`;
      expect(still.src).toBe(`${stem}.webp`);
      expect(film.src).toBe('');
      still.onload();
      expect(film.src).toBe(stem + (webm ? '.webm' : '.mp4'));
      expect(film.muted && film.loop && film.playsInline).toBe(true);
      expect(film.className).toBe('');
      film.onplaying();
      expect(film.className).toBe('playing');
      film.onerror();
      expect(film.isConnected).toBe(false);
      expect(still.src).toBe(`${stem}.webp`);
    }
  });

  it('does not request video for reduced motion, slow or metered networks, offline exports or late loads', () => {
    for (const opts of [{ reduced: true }, { net: { saveData: true } }, { net: { effectiveType: '3g' } }, { offline: true }]) {
      const { still, film } = boot(opts);
      still.onload();
      expect(still.src).toMatch(opts.offline ? /^data:image/ : /sakura.webp$/);
      expect(film.src).toBe('');
    }
    const { still, film } = boot();
    still.isConnected = false;
    still.onload();
    expect(film.src).toBe('');
  });

  it('keeps the progress and failure hooks and preloads only the game models', () => {
    for (const id of ['boot-veil', 'boot-bar', 'boot-fill', 'boot-stage']) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('window.__rnBootFail = fail');
    expect(html.indexOf('id="boot-scene-script"')).toBeLessThan(html.indexOf('src="./src/game/main.ts"'));
    const preloads = [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((m) => /href="([^"]*)"/.exec(m[0])?.[1]);
    expect(preloads).toEqual(['./models/ual-body.glb', './models/ual-moves.glb', './nature/forest.glb']);
  });

  it('ships a small first frame and both codecs for each framing', async () => {
    const fs = await import(/* @vite-ignore */ 'node:fs' as string) as { statSync(path: URL): { size: number } };
    for (const id of ids) for (const suffix of ['', '-phone']) for (const format of ['webp', 'mp4', 'webm']) {
      const path = `../../public/loading/${id}${suffix}.${format}`;
      const { size } = fs.statSync(new URL(path, import.meta.url));
      expect(size, path).toBeGreaterThan(0);
      expect(size, path).toBeLessThan(format === 'webp' ? 80_000 : suffix ? 1_000_000 : 2_000_000);
    }
  });
});
