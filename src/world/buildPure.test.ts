// A LEVEL IS A FUNCTION OF ITS SEED AND OPTIONS ONLY (the lead 1826ce64; the world coder's find on #451): the canonical level
// is the one a FRESH process builds — what a player's page builds. (The order dependence #451 found — 621 trunks and ~11,600
// decor records of the journey's seed 2 built after today's level — was the grove's sight-line memo in `ascent/build.ts`,
// keyed to its layout since; NOT the landforms pool, whose reuse is zeroed defensively and held by `landforms.pool.test.ts`.) Each level here is built in fresh modules (`vi.resetModules`:
// a new process's module state), and again after other builds in one module state, in both orders; the two must be equal
// record by record: every solid (id, tag, box), every decor record, every zone, every enemy, the checkpoints, the forts and
// every terrain height.
//  - default: the pair the bug showed (the journey's seed 2 after today's seed 1, the journey's seed 1 and today's seed 2), and
//    the shipped prebuild's order (`vite.config.ts`: the journey's seed 1, then today's seed 1 — the shipped ascent asset is
//    the level built second) both ways; the journey's row then builds today's seed 1 again in the same modules (today → the
//    journey → today);
//  - the long form: seeds 1, 2 and 3, both layouts, each after the other five in two orders, plus the seed-1 round trip.
// (The today → journey → today chain was `ascent/buildOrder.test.ts`, folded in here: that file built seed 1 only and
// compared decor and enemies by COUNT, so it could not see #451.)
import { describe, expect, it, vi } from 'vitest';
import type { Level } from '../core/contract';
import { longForm } from './journey/mode';

type Builds = { buildAscent: (seed?: number) => Level; buildJourney: (seed?: number) => Level };
const fresh = async (): Promise<Builds> => {
  vi.resetModules();
  return { ...(await import('./ascent/build')), ...(await import('./ascent/journey')) };
};
type Job = { kind: 'ascent' | 'journey'; seed: number };
const name = (j: Job) => `${j.kind === 'ascent' ? 'today' : 'the journey'} ${j.seed}`;
const run = (m: Builds, j: Job) => (j.kind === 'ascent' ? m.buildAscent(j.seed) : m.buildJourney(j.seed));

const f3 = (v: number) => v.toFixed(4);
const boxCoords = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) =>
  [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
const bx = (b: Parameters<typeof boxCoords>[0]) => boxCoords(b).map(f3).join(',');
function records(l: Level): Record<string, string[]> {
  return {
    // An extra decimal place still lets some pairs straddle the old three-place rounding boundary unnoticed.
    solids: l.solids.map((s) => `#${s.id} ${s.tag ?? ''} ${s.material ?? ''} ${boxCoords(s.box).join(',')}`),
    decor: l.decor.map((d) => JSON.stringify(d)),
    zones: l.zones.map((z) => `#${z.id} ${z.kind} ${bx(z.box)}`),
    enemies: l.spawns.enemies.map((e) => JSON.stringify(e)),
    checkpoints: l.checkpoints.map((c) => JSON.stringify(c)),
    forts: (l.forts ?? []).map((f) => JSON.stringify(f)),
    heights: [Array.from(l.terrain.heights, (h) => h.toFixed(5)).join(',')],
  };
}
/** the records that differ, per kind (count and the first few) */
function diff(a: Record<string, string[]>, b: Record<string, string[]>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(a)) {
    const A = a[k];
    const B = b[k];
    let n = Math.abs(A.length - B.length);
    const ex: string[] = [];
    for (let i = 0; i < Math.min(A.length, B.length); i++)
      if (A[i] !== B[i]) {
        n++;
        if (ex.length < 2) ex.push(`${A[i].slice(0, 90)} → ${B[i].slice(0, 90)}`);
      }
    if (n) out.push(`${k}: ${n} differ (${A.length} → ${B.length})${ex.length ? ` e.g. ${ex.join(' | ')}` : ''}`);
  }
  return out;
}

const J = (seed: number): Job => ({ kind: 'journey', seed });
const A = (seed: number): Job => ({ kind: 'ascent', seed });
/** `then`: built after the target in the same modules, and held to its own cold build too */
type BuildOrder = { target: Job; before: Job[]; then?: Job };
const seedOneRoundTrip: BuildOrder = { target: J(1), before: [A(1)], then: A(1) };
const CASES: BuildOrder[] = longForm()
  ? [
      ...[1, 2, 3].flatMap((s) =>
        [J(s), A(s)].flatMap((target) => {
          const others = [1, 2, 3].flatMap((q) => [A(q), J(q)]).filter((o) => !(o.kind === target.kind && o.seed === target.seed));
          return [{ target, before: others }, { target, before: others.slice().reverse() }];
        }),
      ),
      seedOneRoundTrip,
    ]
  : [
      { target: J(2), before: [A(1), J(1), A(2)] },
      { target: J(2), before: [A(2), J(1), A(1)] },
      { target: A(1), before: [J(1)] }, // (the shipped prebuild's order: `vite.config.ts`)
      seedOneRoundTrip,
    ];

describe('a level is a function of its seed and options only', () => {
  const cold = new Map<string, Record<string, string[]>>();
  for (const c of CASES)
    it(c.then ? 'seed 1: Ascent → Journey → Ascent matches independent cold builds' : `${name(c.target)} after ${c.before.map(name).join(', ')}`, { timeout: 3_600_000 }, async () => {
      const key = name(c.target);
      // cold builds first, each in modules of its own, before the shared modules `m`: the same records whichever row fills the
      // cache, and with one row run alone (`-t`)
      for (const j of c.then ? [c.target, c.then] : [c.target])
        if (!cold.has(name(j))) cold.set(name(j), records(run(await fresh(), j)));
      const m = await fresh();
      for (const b of c.before) run(m, b);
      const d = diff(cold.get(key)!, records(run(m, c.target)));
      console.log(`BUILD ORDER ${key} after ${c.before.map(name).join(', ')}: ${d.length ? d.join('; ') : 'identical'}`);
      expect(d).toEqual([]);
      if (!c.then) return;
      const again = name(c.then);
      const d2 = diff(cold.get(again)!, records(run(m, c.then)));
      console.log(`BUILD ORDER ${again} after ${[...c.before, c.target].map(name).join(', ')}: ${d2.length ? d2.join('; ') : 'identical'}`);
      expect(d2).toEqual([]);
    });
});

// AN EDITED LAYOUT (Sol on #475): the same layout object, edited in place between two builds, must build what a fresh build of
// the edited layout builds — whatever was built before it. Sol's repro: the camp stop moved 8 m up between two builds with the
// same options object; the build after the edit, and a rebuild after an unrelated build, must be equal (bamboo decor #94's scale
// was 1.145 against 1.229 while the sight-line memo outlived its build).
describe('an edited layout builds the same in any order (Sol on #475)', () => {
  it('the camp stop raised 8 m between two builds with one options object', { timeout: 1_800_000 }, async () => {
    vi.resetModules();
    const { buildAscent } = await import('./ascent/build');
    const { ASCENT } = await import('./ascent/layout');
    const layout = structuredClone(ASCENT);
    const opts = { layout };
    buildAscent(1, opts);
    layout.stops.find((s) => s.id === 'camp')!.y += 8;
    const stale = buildAscent(1, opts);
    buildAscent(1);
    const rebuilt = buildAscent(1, opts);
    const key = (L: Level) => [L.solids.map((s) => `${s.id}:${s.tag}:${bx(s.box)}`).join('|'), L.decor.map((d) => `${d.id}:${d.kind}:${f3(d.pos.x)},${f3(d.pos.z)}:${f3(d.scale)}`).join('|')];
    const a = key(stale), b = key(rebuilt);
    expect(a[0] === b[0]).toBe(true);
    expect(a[1] === b[1]).toBe(true);
  });
});

// A LAYOUT EDITED IN PLACE BUILDS WHAT A FRESH COPY OF IT BUILDS (Sol on #475, the class): a cloned layout built once, edited in
// place, built again ("warm": every cache that remembers the layout by its identity would answer from the first build), against a
// cold build of a fresh copy of the edited layout — every record and every terrain height equal. One row per stop field the repros
// touch: the camp stop raised 8 m (the grove's sight lines), the spawn stop's pad deleted (the valley's river width, 5 m against
// 10 m south of z −250 while `hasValley` remembered the first build).
describe('a layout edited in place builds what a fresh copy of it builds (Sol on #475)', () => {
  type Stop = { id?: string; kind?: string; y: number; pad?: unknown };
  const EDITS: { name: string; edit: (stops: Stop[]) => void }[] = [
    { name: 'the camp stop raised 8 m', edit: (stops) => void (stops.find((s) => s.id === 'camp')!.y += 8) },
    { name: "the spawn stop's pad deleted", edit: (stops) => void delete stops.find((s) => s.kind === 'spawn')!.pad },
  ];
  for (const e of EDITS)
    it(e.name, { timeout: 1_800_000 }, async () => {
      vi.resetModules();
      const { buildAscent } = await import('./ascent/build');
      const { ASCENT } = await import('./ascent/layout');
      const layout = structuredClone(ASCENT);
      buildAscent(1, { layout });
      e.edit(layout.stops as unknown as Stop[]);
      const warm = records(buildAscent(1, { layout }));
      const cold = records(buildAscent(1, { layout: structuredClone(layout) }));
      expect(diff(warm, cold)).toEqual([]);
    });
});

// THE RIVER VALLEY's MODULE DATA EDITED IN PLACE (Sol on #475, the last case): the valley's keep-out sites (`valleySites`, read by
// the landform pass) were memoised across builds; MAIN_ROUTE moved 40 m between two builds left the first build's route keep-out
// (72 heights and solids, zones and decor different). A warm build after the edit must equal a cold one in a fresh module state.
describe("the river valley's route edited in place builds what a fresh module builds (Sol on #475)", () => {
  it('MAIN_ROUTE[0] moved 40 m, the landform pass on', { timeout: 1_800_000 }, async () => {
    const build = async (warm: boolean) => {
      vi.resetModules();
      const { buildRiverValley, MAIN_ROUTE } = await import('./riverValley');
      const { valleyLandforms } = await import('./landforms');
      const opts = { landforms: valleyLandforms };
      if (warm) buildRiverValley(1, opts);
      MAIN_ROUTE[0].x += 40;
      return records(buildRiverValley(1, opts));
    };
    const warm = await build(true), cold = await build(false);
    expect(diff(warm, cold)).toEqual([]);
  });
});
