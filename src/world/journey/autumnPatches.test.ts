// THE TWO PATCHES OF AUTUMN WOOD (autumnPatches.ts) on the finished journey: they only add; every distance they keep, measured against
// numbers written out here; the ground is bare no longer; THE REAL PLAYER gets nowhere new by their trunks; the budgets; and the lantern at the footbridge.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { CHAINS, chainStep, realPlayer } from '../realTries.testkit';
import { legBudgetProblems } from '../relief';
import { AUTUMN_PATCHES_ON, isAutumnPatches } from './autumnPatches';
import { AUTUMN_PATH_MAPLES_ON } from './autumnPathMaples';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { DEN } from './den';
import { inCrownLane } from './empressWoods';
import { expectCaught, lateOwn, within, without, type LateOwn } from './latePieces.testkit';

type XZ = readonly [number, number];
type Solid = Level['solids'][number];
type Decor = Level['decor'][number];
const T = 1_800_000;
const PATCHES = { slope: [-40, 392, 6, 417.6], meadow: [-2, 250, 52, 296] } as const;
type Patch = keyof typeof PATCHES;
const NAMES: readonly Patch[] = ['slope', 'meadow'];
const inPatch = (n: Patch, x: number, z: number) => { const [x0, z0, x1, z1] = PATCHES[n]; return x >= x0 && x <= x1 && z >= z0 && z <= z1; };

// (without #734's autumnPathMaplesAfterStretch or roninWayWoodsAfterStretch, which run later and react to what already stands; nor the lanterns' bodies, which come last of all:
//  lanternBodies.test.ts holds them against walls, trails and posts)
const build = (seed: number, on: boolean): Level => {
  const [was, maples, ronin, bodies] = [AUTUMN_PATCHES_ON.on, AUTUMN_PATH_MAPLES_ON.on, RONIN_WAY_WOODS_ON.on, LANTERN_BODIES_ON.on];
  AUTUMN_PATCHES_ON.on = on;
  AUTUMN_PATH_MAPLES_ON.on = false;
  RONIN_WAY_WOODS_ON.on = false;
  LANTERN_BODIES_ON.on = false;
  try { return buildJourney(seed); } finally { AUTUMN_PATCHES_ON.on = was; AUTUMN_PATH_MAPLES_ON.on = maples; RONIN_WAY_WOODS_ON.on = ronin; LANTERN_BODIES_ON.on = bodies; }
};
const mid = (s: Solid): XZ => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rad = (s: Solid) => (s.box.max.x - s.box.min.x) / 2;
const place = (d: Decor): XZ => [d.pos.x, d.pos.z];
const apart = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toBox = ({ box: b }: Solid, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
const toLine = (l: readonly XZ[], x: number, z: number) => {
  let d = Infinity;
  for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z));
  }
  return d;
};
/** every tree of a level: its trunk, or where it is only drawn its place */
const treesOf = (l: Level): XZ[] => {
  const out = l.solids.filter((s) => s.tag === 'trunk').map(mid);
  const there = new Set(out.map((p) => p.map((v) => v.toFixed(1)).join()));
  // (a trunk's middle and its tree's place may round to two neighbours: then the real distance decides)
  for (const d of l.decor) if ((d.kind === 'maple' || d.kind === 'pine' || d.kind === 'blossom') && d.tag !== 'shrub' && !there.has(place(d).map((v) => v.toFixed(1)).join()) && !out.some((p) => apart(p, place(d)) < 0.05)) out.push(place(d));
  return out;
};

/** what a place in or beside the patches is clear of, on the finished level (m; `slope` in degrees) */
function measure(l: Level) {
  const ph = new PhysicsWorld(l);
  const near = (x0: number, z0: number, x1: number, z1: number) => x1 > -70 && x0 < 85 && z1 > 225 && z0 < 445;
  const solids = l.solids.filter((s) => s.tag !== 'trunk' && near(s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z));
  const paths = l.paths!.map((p) => ({ line: p.points.map((q): XZ => [q.x, q.z]), half: p.width / 2 })).filter(({ line }) => near(Math.min(...line.map((q) => q[0])), Math.min(...line.map((q) => q[1])), Math.max(...line.map((q) => q[0])), Math.max(...line.map((q) => q[1]))));
  const enemies = l.spawns.enemies.map((e): XZ => [e.pos.x, e.pos.z]);
  const shrines = l.checkpoints.filter((c) => c.shrine).map((c): XZ => [c.pos.x, c.pos.z]);
  const sentry = l.spawns.enemies.find((e) => e.id === 2107)!;
  const from: XZ = [sentry.pos.x, sentry.pos.z];
  const sights: XZ[][] = [];
  for (const { line } of paths)
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.ceil(apart(a, b) / 0.2));
      for (let k = 0; k <= n; k++) { const q: XZ = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]; if (apart(from, q) <= 26) sights.push([from, q]); }
    }
  return {
    ph,
    sights: sights.length,
    path: (x: number, z: number) => Math.min(...paths.map((p) => toLine(p.line, x, z) - p.half)),
    solid: (x: number, z: number) => Math.min(...solids.map((s) => toBox(s, x, z))),
    enemy: (x: number, z: number) => Math.min(...enemies.map((e) => apart(e, [x, z]))),
    shrine: (x: number, z: number) => Math.min(...shrines.map((e) => apart(e, [x, z]))),
    // (28 m and more from him no line of 26 m comes within 1.5 m)
    sight: (x: number, z: number) => (apart(from, [x, z]) > 28 ? Infinity : Math.min(...sights.map((s) => toLine(s, x, z)))),
    // (in steps of 0.1 m, up to 3 m)
    water: (x: number, z: number) => {
      if (ph.waterAt(x, z)) return 0;
      for (let k = 1; k <= 30; k++) for (let a = 0; a < 16; a++) if (ph.waterAt(x + 0.1 * k * Math.cos((a * Math.PI) / 8), z + 0.1 * k * Math.sin((a * Math.PI) / 8))) return 0.1 * k;
      return Infinity;
    },
    slope: (x: number, z: number) => ph.terrain.slopeDeg(x, z),
    /** out of the sentry's fight ground, 14 x 14 m round (-7, 401): m from its edge, along the axes */
    ground: (x: number, z: number) => Math.max(Math.abs(x + 7), Math.abs(z - 401)) - 7,
    battle: (x: number, z: number) => x > 49 && z < 268,
    lip: (x: number, z: number) => apart([52, 274], [x, z]),
  };
}

for (const seed of [1, 2, 3])
  describe(`the autumn patches, seed ${seed}`, () => {
    let off: Level, on: Level, own: LateOwn, M: ReturnType<typeof measure>;
    let trunks: Solid[], plants: Decor[], under: Decor[], old: XZ[];
    beforeAll(() => {
      [off, on] = [build(seed, false), build(seed, true)];
      own = lateOwn(on, isAutumnPatches);
      M = measure(on);
      trunks = on.solids.filter((s) => within(s, own.solids));
      plants = on.decor.filter((d) => within(d, own.decor));
      under = plants.filter((d) => d.tag === 'shrub' || d.tag === 'bush' || d.tag === 'fern');
      old = treesOf(off);
    }, T);

    it('only adds: with its own pieces taken out, every field is the level without it', () => {
      const bare = (l: Level): Level => ({ ...l, solids: without(l.solids, own.solids), decor: without(l.decor, own.decor) });
      const left = (l: Level) => inShort(levelDiff(off, bare(l)));
      console.log(`PATCHES seed ${seed}: in all ${inShort(levelDiff(off, on)).map((q) => q.slice(0, 60)).join(' | ')}; besides its own ${left(on).join(' | ') || 'no difference'}`);
      expect(left(on)).toEqual([]);
      expect(own.structure.clear, 'it clears nothing').toEqual([]);
      expect([own.structure.zones.length, own.structure.squads.length, own.structure.paths.length]).toEqual([0, 0, 0]);
      expectCaught(on, own);
      // THE COMPARISON SEES one thing of the old level moved, changed or gone
      const spoil = (f: (l: Level) => void) => { const l = structuredClone(on); f(l); return left(l).join(' | '); };
      const first = (list: readonly { id: number }[], from: number) => list.findIndex((q) => q.id < from);
      expect(spoil(() => {})).toBe('');
      expect(spoil((l) => void (l.decor[first(l.decor, own.decor[0])].pos.x += 1e-9))).toMatch(/^decor \+0 -0 ~1 #\S+: pos$/);
      expect(spoil((l) => void l.solids.splice(first(l.solids, own.solids[0]), 1))).toBe('solids +0 -1 ~0');
      expect(spoil((l) => void (l.spawns.enemies[0].yaw = 9))).toMatch(/^spawns\.enemies \+0 -0 ~1 #\S+: yaw$/);
      expect(spoil((l) => void (l.terrain.heights[1234] += 1e-3))).toBe('terrain.heights +0 -0 ~0 (the value)');
    }, T);

    it('the trees: maples and a few pines, 65 to 115, each on a trunk nobody climbs or stands on, 3.6 m apart, only where it was bare', () => {
      const trees = plants.filter((d) => d.tag === 'gates-wood');
      expect(trunks.length).toBeGreaterThanOrEqual(65);
      expect(trunks.length).toBeLessThanOrEqual(115);
      expect(trees.length).toBe(trunks.length);
      expect(trunks.filter((s) => s.tag !== 'trunk' || s.shape !== 'cylinder' || s.climbable !== false || s.slideTop !== true || s.leg !== 3).map((s) => s.id)).toEqual([]);
      expect(trees.filter((d) => trunks.filter((s) => apart(mid(s), place(d)) < 0.01).length !== 1).map((d) => d.id), 'a tree without its one trunk').toEqual([]);
      expect(trees.filter((d) => d.kind !== 'maple' && d.kind !== 'pine')).toEqual([]);
      const outside = trees.filter((d) => apart(DEN.tree.at, place(d)) >= DEN.green.r);
      const pines = trees.filter((d) => d.kind === 'pine').length;
      const outPines = outside.filter((d) => d.kind === 'pine').length;
      expect(outPines).toBeGreaterThan(0);
      expect(outPines).toBeLessThan(outside.length / 3);
      // (within 45 m of the den's great tree nothing red is planted: the captain, 2026-12-23)
      expect(plants.filter((d) => d.kind === 'maple' && apart(DEN.tree.at, place(d)) < DEN.green.r).map((d) => d.id)).toEqual([]);
      const at = trunks.map(mid);
      expect(at.filter(([x, z]) => !NAMES.some((n) => inPatch(n, x, z)))).toEqual([]);
      const among = Math.min(...at.flatMap((p, i) => at.slice(i + 1).map((q) => apart(p, q))));
      const toOld = Math.min(...at.map((p) => old.reduce((m, q) => Math.min(m, apart(p, q)), Infinity)));
      const most = Math.max(...at.map((p) => old.filter((q) => apart(p, q) <= 10).length));
      console.log(`PATCHES seed ${seed}: ${pines} pines; nearest two ${among.toFixed(2)} m, to an older tree ${toOld.toFixed(2)} m; at most ${most} older trees within 10 m`);
      expect(among).toBeGreaterThanOrEqual(3.6 - 0.002);
      expect(toOld).toBeGreaterThanOrEqual(3.2 - 0.002);
      expect(most).toBeLessThanOrEqual(6);
    }, T);

    it('every rule of the clear ground, trunks and undergrowth', () => {
      const least = (list: readonly XZ[], f: (x: number, z: number) => number) => Math.min(...list.map((p) => f(...p)));
      const [at, low, all] = [trunks.map(mid), under.map(place), [...trunks.map(mid), ...plants.filter((d) => d.kind !== 'stoneLantern').map(place)]];
      expect(M.sights, 'lines of sight from the sentry').toBeGreaterThan(20);
      const found = {
        path: least(at, M.path), solid: least(at, M.solid), enemy: least(at, M.enemy), shrine: least(at, M.shrine), sight: least(at, M.sight), water: least(at, M.water),
        ground: least(at, M.ground), lip: least(all, M.lip), underPath: least(low, M.path), underShrine: least(low, M.shrine),
      };
      const steep = Math.max(...at.map((p) => M.slope(...p)));
      console.log(`PATCHES seed ${seed}, the least of each: ${Object.entries(found).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}; steepest ${steep.toFixed(1)}°`);
      const need: Record<keyof typeof found, number> = { path: 3.4, solid: 2.2, enemy: 5, shrine: 6, sight: 1.5, water: 1.5, ground: 0.7, lip: 7, underPath: 0.6, underShrine: 2 };
      // (2 mm: a plant's place is rounded to the millimetre)
      for (const k of Object.keys(need) as (keyof typeof found)[]) expect(found[k], k).toBeGreaterThanOrEqual(need[k] - 0.002);
      expect(steep).toBeLessThanOrEqual(42);
      expect(all.filter((p) => M.battle(...p)), "on the battle's ground").toEqual([]);
    }, T);

    it('the undergrowth: bushes, ferns and grass, at most 500, without solids; nothing else is planted but the one lantern', () => {
      expect(under.length).toBeGreaterThan(0);
      expect(under.length).toBeLessThanOrEqual(500);
      expect(under.filter((d) => (d.tag === 'shrub' ? d.kind !== 'maple' : d.kind !== 'grass')).map((d) => d.id)).toEqual([]);
      expect(under.filter((d) => !NAMES.some((n) => inPatch(n, ...place(d)))).map((d) => d.id)).toEqual([]);
      expect(plants.length).toBe(under.length + trunks.length + 1);
    });

    it('bare no longer: at most 15 % (seed 1) / 25 % (seeds 2–3) of the ground that may be planted has 6 trees or fewer within 10 m', () => {
      const now = treesOf(on);
      const { info } = JOURNEY_PARTS.get(on)!.ctx;
      const g = info.grid;
      const rim = (x: number, z: number) => info.containD[Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize)];
      const r = 0.35; // (a trunk's own width: the rules are kept from its bark)
      const h = (x: number, z: number) => M.ph.terrain.height(x, z);
      const kept = (x: number, z: number) =>
        M.path(x, z) < 3.4 + r || M.solid(x, z) < 2.2 + r || M.enemy(x, z) < 5 + r || M.shrine(x, z) < 6 + r || M.slope(x, z) > 42 || M.ground(x, z) < 0.7 || M.lip(x, z) < 7 + r || M.battle(x + 1, z)
        || M.sight(x, z) < 1.5 + r || M.water(x, z) < 1.5 + r || rim(x, z) < 3 + r || inCrownLane(h, x, h(x, z), z, 1.4);
      const few = (list: readonly XZ[], p: XZ) => list.filter((q) => apart(p, q) <= 10).length <= 6;
      const text: string[] = [];
      const share: number[] = [];
      for (const n of NAMES) {
        const [x0, z0, x1, z1] = PATCHES[n];
        const [was, is] = [old, now].map((l) => l.filter(([x, z]) => x > x0 - 11 && x < x1 + 11 && z > z0 - 11 && z < z1 + 11));
        const free: XZ[] = [];
        for (let x = x0 + 0.5; x < x1; x++) for (let z = z0 + 0.5; z < z1; z++) if (!M.ph.waterAt(x, z) && M.solid(x, z) > 0) free.push([x, z]);
        const open = free.filter((p) => !kept(...p));
        expect(open.length, `${n}: ground that may be planted, m²`).toBeGreaterThan(100);
        const part = (l: readonly XZ[], t: readonly XZ[]) => (100 * l.filter((p) => few(t, p)).length) / l.length;
        text.push(`${n} ${part(free, was).toFixed(0)} / ${part(free, is).toFixed(0)} % of ${free.length} m², may be planted ${part(open, was).toFixed(0)} / ${part(open, is).toFixed(0)} % of ${open.length} m²`);
        share.push(part(open, is));
      }
      const c = NAMES.map((n) => trunks.filter((s) => inPatch(n, ...mid(s))).length);
      console.log(`PATCHES seed ${seed}: ${trunks.length} trees (slope ${c[0]}, meadow ${c[1]}), ${under.length} undergrowth; leg 3 solids ${on.solids.filter((s) => s.leg === 3).length}; bare before / after ${text.join('; ')}`);
      // (seed 1 — the shipped seed — stays at 15 %; seeds 2 and 3 allow 25 % because of the 2 m window kept open for the Empress's castle view from (34, 284): the captain, 2026-12-23)
      for (const [i, n] of NAMES.entries()) expect(share[i], `${n}: % bare after`).toBeLessThanOrEqual(seed === 1 ? 15 : 25);
    }, T);

    it('THE REAL PLAYER gets nowhere new: he never stands on one of these trunks, nor by one of them onto a gate or a wall', () => {
      // (30 spots in the patches and up to 4 m beside them, the same for both levels: free ground in the level with the wood)
      const rng = new Rng(seed * 977 + 5);
      const spots: { x: number; z: number; yaw: number }[] = [];
      for (let k = 0; spots.length < 30 && k < 20_000; k++) {
        const [x0, z0, x1, z1] = PATCHES[NAMES[spots.length % 2]];
        const [x, z] = [rng.range(x0 - 4, x1 + 4), rng.range(z0 - 4, z1 + 4)];
        const y = M.ph.terrain.height(x, z);
        if (M.ph.waterAt(x, z) || M.slope(x, z) > 35 || !M.ph.isFree({ min: { x: x - 0.4, y: y + 0.35, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.9, z: z + 0.4 } })) continue;
        const t = trunks.reduce((a, b) => (apart(mid(b), [x, z]) < apart(mid(a), [x, z]) ? b : a));
        spots.push({ x, z, yaw: Math.atan2(mid(t)[0] - x, mid(t)[1] - z) });
      }
      expect(spots.length).toBe(30);
      const name = (s: Solid) => `${s.tag ?? s.material} (${s.box.min.x.toFixed(2)}, ${s.box.max.y.toFixed(2)}, ${s.box.min.z.toFixed(2)})`;
      const play = (l: Level) => {
        const sim = new Sim(l);
        const { p } = realPlayer(sim);
        let kicked = false, back = false;
        const beside = (m: number) => trunks.some((s) => p.pos.y < s.box.max.y + 0.1 && p.pos.y > s.box.min.y - 1 && apart(mid(s), [p.pos.x, p.pos.z]) < rad(s) + 0.35 + m);
        sim.events.on('jump', (e) => { if (e.id === p.id && e.kind === 'wall' && l === on && beside(0.35)) kicked = true; });
        sim.events.on('playerReturned', () => { back = true; });
        /** the high solids (2.5 m and more over the ground) he stood on or hung from; those after a touch of our trunks */
        const high = new Set<string>(), after = new Set<string>();
        const stood: string[] = [], kicks: string[] = [];
        let touched = 0, offOurs = 0;
        spots.forEach((s, i) => CHAINS.forEach((chain, c) => {
          p.respawn({ x: s.x, y: sim.physics.terrainHeight(s.x, s.z) + 0.05, z: s.z }, sim.context(emptyInput(), FIXED_DT));
          // (at the nearest of our trunks, and every other chain somewhere beside it)
          const yaw = s.yaw + (c % 2 ? [-0.5, -0.2, 0.2, 0.5, Math.PI][(i + c) % 5] : 0);
          let touch = false;
          kicked = back = false;
          for (let k = 0; k < 240 && !back; k++) {
            chainStep(sim, p, yaw, k, chain);
            if (l === on && !touch && beside(0.06)) { touch = true; touched++; }
            const { x, y, z } = p.pos;
            const hang = p.body.mode === 'ledgeHang';
            if (!hang && !p.body.grounded) continue;
            const [lo, hi, w] = hang ? [y + 0.5, y + 2.8, 0.8] : [y - 0.12, y + 0.12, 0.36];
            const under = sim.physics.querySolids({ min: { x: x - w, y: lo - 0.05, z: z - w }, max: { x: x + w, y: hi + 0.05, z: z + w } }).filter((q) => q.box.max.y >= lo && q.box.max.y <= hi);
            for (const q of under) {
              if (l === on && within(q, own.solids)) stood.push(`${name(q)}, chain ${c} from (${s.x.toFixed(1)}, ${s.z.toFixed(1)})${hang ? ', hanging' : ''}`);
              else if (q.tag !== 'trunk' && q.box.max.y - sim.physics.terrainHeight(...mid(q)) > 2.5) {
                high.add(name(q));
                if (touch) after.add(name(q));
                if (kicked) kicks.push(`${name(q)}, chain ${c} from (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
              }
            }
          }
          if (kicked) offOurs++;
        }));
        return { high, after, stood, kicks, touched, offOurs };
      };
      const [without_, with_] = [play(off), play(on)];
      const fresh = [...with_.after].filter((q) => !without_.high.has(q));
      console.log(`PATCHES seed ${seed}: ${spots.length * CHAINS.length} tries, ${with_.touched} touch one of its trunks, ${with_.offOurs} kick off beside one; high places reached without ${without_.high.size}, with ${with_.high.size}, new after a touch: ${fresh.join('; ') || 'none'}`);
      expect(with_.touched, 'tries that touch a trunk of ours').toBeGreaterThan(30);
      expect(with_.stood.slice(0, 5), 'he stands on or hangs from a trunk').toEqual([]);
      expect(with_.kicks.slice(0, 5), 'he kicks off a trunk onto a gate or a wall').toEqual([]);
      expect(fresh).toEqual([]);
    }, T);

    it('leg 3 and the map stay within their budgets as without the wood', () => {
      expect(legBudgetProblems(on)).toEqual(legBudgetProblems(off));
      // (2,000 before the Watch by the waterfall stood in this leg: it brought about 290)
      expect(on.solids.filter((s) => s.leg === 3).length).toBeLessThanOrEqual(2400);
    });

    it('THE LANTERN at the south corner of the footbridge: 1 m clear of his way round the rail and of the trail, and in sight from the wood to the south', () => {
      const lamps = plants.filter((d) => d.kind === 'stoneLantern');
      expect(lamps.length).toBe(1);
      const [x, z] = place(lamps[0]);
      const half = 0.37; // (0.74 m across as drawn)
      const way = toLine([[91.8, 413], [91.4, 416.5]], x, z) - half;
      const trail = on.paths!.filter((p) => p.id === 'far-bank-trail');
      expect(trail.length).toBe(1);
      const side = toLine(trail[0].points.map((q): XZ => [q.x, q.z]), x, z) - trail[0].width / 2 - half;
      // (south of the south rail, z 414.9, by the bridge's end, x 90.4)
      expect([x > 88.4, x < 91.4, z > 411.6, z < 414.7], `(${x}, ${z})`).toEqual([true, true, true, true]);
      expect(M.ph.waterAt(x, z)).toBeNull();
      const [eye, glass] = [{ x: 93, y: M.ph.terrain.height(93, 408) + 1.6, z: 408 }, { x, y: lamps[0].pos.y + 1.59, z }];
      const bushes = on.decor.filter((d) => d.tag === 'shrub' && d.scale >= 0.9).map((d) => ({ d, m: toLine([[93, 408], [x, z]], ...place(d)) })).sort((a, b) => a.m - b.m);
      console.log(`PATCHES seed ${seed}: the lantern at (${x}, ${z}), ${way.toFixed(2)} m from his way, ${side.toFixed(2)} m from the trail's edge; the nearest tall bush ${bushes[0]?.m.toFixed(2) ?? '-'} m beside the line of sight`);
      expect(way).toBeGreaterThanOrEqual(1);
      expect(side).toBeGreaterThanOrEqual(1);
      expect(M.ph.lineOfSight(eye, glass)).toBe(true);
      expect(bushes[0]?.m ?? Infinity).toBeGreaterThanOrEqual(0.8);
    });
  });
