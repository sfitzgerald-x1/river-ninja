// Exercise the actual inline loader: no second implementation of the selection or media policy.
import { describe, expect, it } from 'vitest';
import html from '../../game.html?raw';
import { SAVE_VERSION, parseSave, saveKey, serializeSave } from './runSave';
import { MAP_EDITIONS } from './mapEdition';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';

const script = /<script id="boot-scene-script">([\s\S]*?)<\/script>/.exec(html)![1];
/** the picture from the garden on (z 845, shrines 23 to 25): the Garden of the Four Seasons where it is built, winter without it */
const palace = TEMPLE_COURT_ON.on ? 'garden' : 'winter';
const ids = ['sakura', 'ridge', 'maple', 'bamboo', palace];
const allIds = ['sakura', 'ridge', 'maple', 'bamboo', 'winter', 'garden'];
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
  width?: number; query?: string; raw?: string; blocked?: boolean; portrait?: boolean; reduced?: boolean;
  net?: { saveData?: boolean; effectiveType?: string }; noH264?: boolean; offline?: boolean; mainOnly?: boolean; gardenOn?: boolean;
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
    canPlayType: (codec: string) => {
      if (opts.noH264) return codec.includes('mp4') ? '' : 'probably';
      if (opts.mainOnly) return codec.includes('4D401F') ? 'probably' : '';
      return 'probably';
    },
    play: async () => {}, onplaying: () => {}, onerror: () => {}, parentNode: {},
    remove: () => { film.isConnected = false; }, removeAttribute: () => { film.src = ''; }, load: () => {},
  };
  const still = { src: '', fetchPriority: '', isConnected: true, parentNode: { appendChild: () => {} } };
  const doc = { getElementById: () => still, createElement: () => film };
  const match = (q: string) => ({ matches: q.includes('portrait') ? opts.portrait : opts.reduced });
  class Observer { observe() {} disconnect() {} }
  let code = opts.offline ? script.replace('var offline = null;', 'var offline = {sakura:"data:image/webp;base64,test"};') : script;
  if (opts.gardenOn !== undefined) code = code.replace(/var gardenOn = (true|false);/, `var gardenOn = ${opts.gardenOn};`);
  new Function('innerWidth', 'document', 'location', 'localStorage', 'matchMedia', 'navigator', 'MutationObserver', code)(
    opts.width ?? 960, doc, { search: `${opts.query ? `${opts.query}&` : '?'}menu=0` }, store, match, { connection: opts.net }, Observer,
  );
  return { still, film, reads };
}

it('the start menu comes first, except on a link that starts somewhere, for a new run, or with ?menu=0', () => {
  const rule = /function menuFirst\(q\) \{[\s\S]*?\n          \}/.exec(html)![0];
  const first = (query: string) => new Function('q', `${rule}; return menuFirst(q);`)(new URLSearchParams(query)) as boolean;
  for (const q of ['', '?seed=3', '?level=journey&seed=1', '?utm_source=x', '?look=1']) expect(first(q), q).toBe(true);
  for (const q of ['?newrun=1', '?at=1,2,3&yaw=90', '?autumn=1&skip=3', '?level=ascent', '?menu=0', '?test=1']) expect(first(q), q).toBe(false);
});

describe('the scene before the game module', () => {
  it('falls back to the campfire with no save, unavailable storage, malformed or obsolete data', () => {
    for (const opts of [{}, { blocked: true }, { raw: '{' }, { raw: '{}' }, { raw: 'null' }]) {
      expect(boot(opts).still.src).toBe('./loading/sakura.webp');
    }
  });

  it('uses the latest saved pose, not a previous shrine, on each continue (bamboo before the garden, its own picture from z 845 on)', () => {
    for (const [z, id] of [[-119, 'sakura'], [-118, 'ridge'], [246.9, 'ridge'], [247, 'maple'], [520.9, 'maple'], [521, 'bamboo'], [844.9, 'bamboo'], [845, palace], [910, palace]] as const) {
      const { still, film, reads } = boot({ raw: save(8, z) });
      expect(reads).toEqual([key]);
      expect(still.src).toBe(`./loading/${id}.webp`);
      expect(film.src).toBe(`./loading/${id}.mp4`);
    }
    const custom = boot({ raw: save(1, 750, 3), query: '?seed=3.5', portrait: true });
    expect(custom.reads).toEqual([saveKey({ level: 'journey', seed: 3 })]);
    expect(custom.still.src).toBe('./loading/bamboo-phone.webp');
  });

  it('returns to the shrine season after death, or the campfire on a new run', () => {
    for (const [i, group] of [[null, 1, 31], [8, 10], [15], [18, 21, 22], [23, 24, 25]].entries()) {
      for (const shrine of group) expect(boot({ raw: save(shrine) }).still.src).toBe(`./loading/${ids[i]}.webp`);
    }
    const raw = save(23, 855);
    for (const query of ['?newrun', '?newrun=1', '?at=start', '?at=nowhere', '?at=1,,3', '?opening=1&skip=3&newrun', '?seed=2', '?test', '?skip=2', '?bosshp=1']) {
      expect(boot({ raw, query }).still.src).toBe('./loading/sakura.webp');
    }
    // an old link to another level lands on the journey: its save, its places
    for (const query of ['?level=ascent', '?level=valley', '?level=ascent&at=0,900']) {
      expect(boot({ raw, query }).still.src, query).toBe(`./loading/${palace}.webp`);
    }
    // the game carries on saves of every map edition, so they keep their season (including old saves without a pose)
    for (const old of [edition - 1, 1, undefined, edition + 1]) {
      expect(boot({ raw: JSON.stringify({ ...JSON.parse(raw), edition: old }) }).still.src).toBe(`./loading/${palace}.webp`);
      expect(boot({ raw: JSON.stringify({ ...JSON.parse(save(18)), edition: old }) }).still.src).toBe('./loading/bamboo.webp');
    }
    for (const patch of [{ v: 0 }, { spent: null }, { time: 'lost' }, { level: 'ascent' }]) {
      expect(boot({ raw: JSON.stringify({ ...JSON.parse(raw), ...patch }) }).still.src).toBe('./loading/sakura.webp');
    }
  });

  it('shows the season a link starts in, whatever the save says', () => {
    const cases: [string, string][] = [
      ['?spring=1&skip=3&newrun', 'sakura'], ['?summer=1&skip=3&newrun', 'ridge'], ['?autumn=1&skip=3&newrun', 'maple'], ['?winter=1&skip=3&newrun', 'bamboo'],
      ['?at=28,-146', 'sakura'], ['?at=-23,60,31&yaw=0&newrun', 'ridge'], ['?at=-48,70,300', 'maple'], ['?at=32,81.6,640&newrun', 'bamboo'], ['?at=32,81.6,855&newrun', palace],
      ['?at=boss1', 'sakura'], ['?at=arena2', 'ridge'], ['?at=boss3', 'maple'], ['?at=arena4', 'bamboo'], ['?at=cp15', 'maple'], ['?at=cp18', 'bamboo'], ['?at=cp23', palace],
      ['?at=some-section&skip=1', 'ridge'], ['?at=some-section&skip=9', 'bamboo'],
    ];
    for (const raw of [undefined, save(22, 855), save(1, -400)]) {
      for (const [query, id] of cases) expect(boot({ raw, query }).still.src, query).toBe(`./loading/${id}.webp`);
    }
  });

  it('starts a single muted inline MP4 loop without waiting for the picture to load', () => {
    for (const portrait of [false, true]) {
      const { still, film } = boot({ portrait });
      const stem = `./loading/sakura${portrait ? '-phone' : ''}`;
      expect(still.src).toBe(`${stem}.webp`);
      expect(film.src).toBe(`${stem}.mp4`);
      expect(film.muted && film.loop && film.playsInline).toBe(true);
      expect(film.className).toBe('');
      film.onplaying();
      expect(film.className).toBe('playing');
      film.onerror();
      expect(film.isConnected).toBe(false);
      expect(still.src).toBe(`${stem}.webp`);
    }
  });

  it('keeps the still picture without requesting video when H.264 is unavailable (MP4-only; Captain 6e18d50d)', () => {
    for (const opts of [{ width: 960, noH264: true }, { width: 1920, noH264: true }, { portrait: true, noH264: true }]) {
      const { still, film } = boot(opts);
      expect(still.src).toMatch(/\.webp$/);
      expect(film.src).toBe('');
    }
  });

  it('does not request video for reduced motion, slow or metered networks, or offline exports', () => {
    for (const opts of [{ reduced: true }, { net: { saveData: true } }, { net: { effectiveType: '3g' } }, { offline: true }]) {
      const { still, film } = boot(opts);
      expect(still.src).toMatch(opts.offline ? /^data:image/ : /sakura.webp$/);
      expect(film.src).toBe('');
    }
  });

  it('requests one high priority desktop painting and leaves small screens and limited connections small', () => {
    for (const [z, id] of [[-119, 'sakura'], [0, 'ridge'], [300, 'maple'], [640, 'bamboo'], [860, palace]] as const) {
      const { still, film } = boot({ raw: save(8, z), width: 2000 });
      expect(still.fetchPriority).toBe('high');
      expect(still.src).toBe(`./loading/${id}-hd.webp`);
      expect(film.src).toBe(`./loading/${id}-hd.mp4`);
      expect(boot({ raw: save(8, z), width: 1000, noH264: true }).film.src).toBe('');
      expect(boot({ raw: save(8, z), width: 1920, mainOnly: true }).film.src).toBe(`./loading/${id}.mp4`);
    }
    expect(boot({ width: 1920, reduced: true }).still.src).toBe('./loading/sakura-hd.webp');
    expect(boot({ width: 1920, net: { saveData: true } }).still.src).toBe('./loading/sakura.webp');
    expect(boot({ width: 1920, net: { effectiveType: '3g' } }).still.src).toBe('./loading/sakura.webp');
    expect(boot({ width: 1920, offline: true }).still.src).toMatch(/^data:image/);
    expect(boot({ width: 1920, portrait: true }).still.src).toBe('./loading/sakura-phone.webp');
    expect(boot({ width: 932 }).still.src).toBe('./loading/sakura.webp');
  });

  it('retries a failed HD decode at small resolution once, leaving the HD still underneath', () => {
    const { film, still } = boot({ width: 1920 });
    film.onplaying();
    film.onerror();
    expect(film.className).toBe('');
    expect(film.src).toBe('./loading/sakura.mp4');
    expect(still.src).toBe('./loading/sakura-hd.webp');
    film.onerror();
    expect(film.isConnected).toBe(false);
    const { film: mainFilm } = boot({ width: 1920, mainOnly: true });
    mainFilm.onerror();
    expect(mainFilm.isConnected).toBe(false);
  });

  it('opens the game once even if the movie is unavailable or does not answer', async () => {
    // Run the actual entry, replacing only the network import and the clock.
    const entry = /<script type="module">([\s\S]*?)<\/script>/.exec(html)![1].replace('import(', 'openGame(');
    const run = new Function('window', 'document', 'setTimeout', 'clearTimeout', 'openGame', `return (async () => {${entry}})()`);
    for (const state of ['absent', 'ready', 'hidden', 'metadata', 'error', 'timeout']) {
      const film = Object.assign(new EventTarget(), { readyState: state === 'ready' ? 1 : 0 });
      const doc = { hidden: state === 'hidden', querySelector: () => state === 'absent' ? null : film };
      let opened = 0, delay = 0, expire = () => {};
      const schedule = (fn: () => void, ms: number) => { expire = fn; delay = ms; };
      const started = run({}, doc, schedule, () => {}, async () => { ++opened; });
      if (['absent', 'ready', 'hidden'].includes(state)) {
        expect(delay).toBe(0);
      } else {
        expect(opened).toBe(0);
        expect(delay).toBeGreaterThan(0);
        expect(delay).toBeLessThanOrEqual(500);
        if (state === 'timeout') expire();
        else film.dispatchEvent(new Event(state === 'metadata' ? 'loadedmetadata' : 'error'));
      }
      await started;
      expect(opened).toBe(1);
    }
  });

  it('keeps the progress and failure hooks and preloads only the game models', () => {
    for (const id of ['boot-veil', 'boot-bar', 'boot-fill', 'boot-stage']) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('window.__rnBootFail = fail');
    expect(html).toContain("import('./src/game/main.ts').catch");
    expect(html.indexOf('id="boot-scene-script"')).toBeLessThan(html.indexOf("import('./src/game/main.ts')"));
    const preloads = [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((m) => /href="([^"]*)"/.exec(m[0])?.[1]);
    expect(preloads).toEqual(['./models/ual-body.glb', './models/ual-moves.glb', './nature/forest.glb']);
  });

  it('ties the garden loading screen to TEMPLE_COURT_ON: stays winter while garden is off, switches to garden when on (saves, shrines, old saves, links, desktop/HD/phone; Captain d378daa5)', () => {
    const flag = /var gardenOn = (true|false);/.exec(script);
    expect(flag?.[1]).toBe(String(TEMPLE_COURT_ON.on));
    // While garden is off (today on main), palace saves & shrines keep 'winter', never 'garden'
    expect(boot({ raw: save(23, 866), gardenOn: false }).still.src).toBe('./loading/winter.webp');
    expect(boot({ raw: save(23), gardenOn: false }).still.src).toBe('./loading/winter.webp');
    // Once garden is switched on, continues inside the garden show 'garden' (all sizes, old saves, shrines, links), while winter before z=845 stays 'bamboo'
    expect(boot({ raw: save(18, 700), gardenOn: true }).still.src).toBe('./loading/bamboo.webp');
    expect(boot({ raw: save(22), gardenOn: true }).still.src).toBe('./loading/bamboo.webp');
    expect(boot({ raw: save(23, 866), gardenOn: true }).still.src).toBe('./loading/garden.webp');
    expect(boot({ raw: save(23, 866), gardenOn: true }).film.src).toBe('./loading/garden.mp4');
    expect(boot({ raw: save(23, 866), width: 1920, gardenOn: true }).still.src).toBe('./loading/garden-hd.webp');
    expect(boot({ raw: save(23, 866), width: 1920, gardenOn: true }).film.src).toBe('./loading/garden-hd.mp4');
    expect(boot({ raw: save(23, 866), portrait: true, gardenOn: true }).still.src).toBe('./loading/garden-phone.webp');
    expect(boot({ raw: save(23, 866), portrait: true, gardenOn: true }).film.src).toBe('./loading/garden-phone.mp4');
    for (const shrine of [23, 24, 25]) expect(boot({ raw: save(shrine), gardenOn: true }).still.src).toBe('./loading/garden.webp');
    const oldSave = JSON.stringify({ ...JSON.parse(save(23)), edition: 1 });
    expect(boot({ raw: oldSave, gardenOn: true }).still.src).toBe('./loading/garden.webp');
    expect(boot({ query: '?at=32,81.6,866&newrun', gardenOn: true }).still.src).toBe('./loading/garden.webp');
    expect(boot({ query: '?at=cp23', gardenOn: true }).still.src).toBe('./loading/garden.webp');
  });

  it('ships a small first frame and MP4 video for each framing (WebM removed; Captain 6e18d50d)', async () => {
    const fs = await import(/* @vite-ignore */ 'node:fs' as string) as { statSync(path: URL): { size: number } };
    for (const id of allIds) for (const suffix of ['', '-phone', '-hd']) for (const format of ['webp', 'mp4']) {
      const path = `../../public/loading/${id}${suffix}.${format}`;
      const { size } = fs.statSync(new URL(path, import.meta.url));
      expect(size, path).toBeGreaterThan(0);
      const poster = suffix === '-hd' ? 600_000 : 80_000;
      const video = suffix === '-hd' ? 6_000_000 : suffix === '-phone' ? 1_000_000 : 2_000_000;
      expect(size, path).toBeLessThan(format === 'webp' ? poster : video);
    }
  });
});
