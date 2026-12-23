// THE VILLAGE's SIDE WOOD (summerSide.ts) on the finished journey, built with it off and on, the village and the maze standing: it only adds; every
// trunk and plant keeps its distances, measured here on the level itself; the ground beside the village is bare no more; archer 2008 sees the
// road as before; and the real player gets nowhere new by its trunks. Seeds 1-3.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { chainStep, CHAINS, realPlayer } from '../realTries.testkit';
import { legBudgetProblems } from '../relief';
import { lateFaults, lateOwn, within, without, type LateOwn } from './latePieces.testkit';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD_ID } from './summerRoad';
import { SUMMER_SIDE_ON } from './summerSide';
import { summerSwitches } from './summerWood';

const SEEDS = [1, 2, 3];
const T = 1_800_000;
/** the boxes and the distances are rounded to the millimetre */
const EPS = 0.003;

// ---- the brief's numbers, written out here: a slip in the builder's own table must not pass
type XZ = readonly [number, number];
type Rect = readonly [number, number, number, number];
const AREAS: readonly Rect[] = [[49.5, 91, 72, 125], [14, 124, 72, 151]];
const INSIDE: Rect = [-20, 85, 72, 156.5];
const SQUAD: Rect = [25, 103, 40, 116];
const PADDIES: Rect = [-16.5, 89, 1, 116];
const SHRINE: XZ = [-32, 140.5];
const RINGS: readonly (readonly [string, number, number, number])[] = [
  ['the berserker', -8, 144.2, 12],
  ...TOWN_FIGHTS.duel.trees.map(([x, z], k) => [`his tree ${k + 1}`, x, z, 4] as const),
  ['the ink cache', 23.4, 138.9, 3.5],
  ['the bridge guard', 34.3, 111.6, 4],
];
const WALLS = ['town-wall', 'town-tower', 'town-gate-head'];
const HOUSES = ['village-roof', 'porch', 'farm-thatch', 'farm-tile', 'teahouse', 'lodging', 'storehouse', 'bell-tower'];
const TOP = 28.5;
const ARCHER = 2008;

const mid = (b: Box3): XZ => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
const inside = (x: number, z: number, [x0, z0, x1, z1]: Rect, m = 0) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
const dist = (x: number, z: number, [a, b]: XZ) => Math.hypot(x - a, z - b);
/** m on the plan to a solid: a round one by its circle, any other by its box */
const toSolid = (x: number, z: number, s: Solid) =>
  s.shape === 'cylinder' ? Math.max(0, dist(x, z, mid(s.box)) - Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2)
    : Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z));
const toSegment = (x: number, z: number, [ax, az]: XZ, [bx, bz]: XZ) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(ax + ex * t - x, az + ez * t - z);
};
const nearest = (x: number, z: number, at: readonly XZ[]) => at.reduce((m, p) => Math.min(m, dist(x, z, p)), Infinity);
const isTree = (d: Level['decor'][number]) => ['maple', 'pine', 'blossom'].includes(d.kind) && d.tag !== 'shrub';
const isPlant = (d: Level['decor'][number]) => ['maple', 'pine', 'blossom', 'bamboo', 'grass', 'reeds'].includes(d.kind);
const at = (d: Level['decor'][number]): XZ => [d.pos.x, d.pos.z];
const say = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;

const make = (seed: number, on: boolean): Level => {
  const was = SUMMER_SIDE_ON.on;
  const undo = summerSwitches(true);
  SUMMER_SIDE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    SUMMER_SIDE_ON.on = was;
    undo();
  }
};

/** the finished level's own places, and the ground's rules asked of it */
function measure(l: Level) {
  const ph = new PhysicsWorld(l);
  const close = l.solids.filter((s) => s.box.max.x > INSIDE[0] - 15 && s.box.min.x < INSIDE[2] + 15 && s.box.max.z > INSIDE[1] - 15 && s.box.min.z < INSIDE[3] + 15);
  const tagged = (tags: readonly string[]) => close.filter((s) => tags.includes(s.tag ?? ''));
  const [walls, houses] = [tagged(WALLS), tagged(HOUSES)];
  const road = l.paths!.find((p) => p.id === TOWN_ROAD_ID)!.points.map((p): XZ => [p.x, p.z]);
  const fires = l.decor.filter((d) => d.kind === 'campfire').map(at);
  const her = l.spawns.enemies.find((e) => e.id === ARCHER)!;
  const post: XZ = [her.pos.x, her.pos.z];
  const sights = road.filter(([x, z]) => z > 97 && dist(x, z, post) <= 34);
  /** 2 m in front of every porch, on the side its house is not */
  const doors = houses.filter((s) => s.tag === 'porch' && s.group !== undefined).map((p): Rect => {
    const [[x, z], [hx, hz]] = [mid(p.box), mid(houses.find((s) => s.group === p.group && s !== p && s.tag !== 'village-roof')!.box)];
    const { min, max } = p.box;
    return Math.abs(x - hx) > Math.abs(z - hz)
      ? [x < hx ? min.x - 2 : max.x, min.z, x < hx ? min.x : max.x + 2, max.z]
      : [min.x, z < hz ? min.z - 2 : max.z, max.x, z < hz ? min.z : max.z + 2];
  });
  const least = (x: number, z: number, of: readonly Solid[]) => of.reduce((m, s) => Math.min(m, toSolid(x, z, s)), Infinity);
  const toRoad = (x: number, z: number) => road.slice(1).reduce((m, p, k) => Math.min(m, toSegment(x, z, road[k], p)), Infinity);
  const toSights = (x: number, z: number) => sights.reduce((m, p) => Math.min(m, toSegment(x, z, post, p)), Infinity);
  const wet = (x: number, z: number, m: number) => {
    for (let d = 0; d <= m; d += 0.5) for (let a = 0; a < 12; a++) if (ph.waterAt(x + Math.sin((a * Math.PI) / 6) * d, z + Math.cos((a * Math.PI) / 6) * d)) return true;
    return false;
  };
  return { l, ph, close, walls, houses, road, fires, her, post, sights, doors, least, toRoad, toSights, wet };
}
type Measured = ReturnType<typeof measure>;

for (const seed of SEEDS)
  describe(`the village's side wood, seed ${seed}`, () => {
    let off: Measured;
    let on: Measured;
    let own: LateOwn;
    let trunks: { s: Solid; x: number; z: number; r: number; scale: number }[];
    let under: Level['decor'];
    beforeAll(() => {
      off = measure(make(seed, false));
      on = measure(make(seed, true));
      own = lateOwn(on.l, (s) => s.paths.length === 0 && s.decor.some((d) => d.tag === 'summer summer-wood'));
      const plants = on.l.decor.filter((d) => within(d, own.decor));
      const maples = plants.filter((d) => d.kind === 'maple');
      under = plants.filter((d) => d.kind === 'grass');
      trunks = on.l.solids.filter((s) => within(s, own.solids)).map((s, k) => {
        const [x, z] = mid(s.box);
        // (each trunk is built right after its tree: the k-th belongs to the k-th)
        const tree = maples[k];
        return { s, x, z, r: (s.box.max.x - s.box.min.x) / 2, scale: tree && dist(x, z, at(tree)) < EPS ? tree.scale : NaN };
      });
      const count = (tag: string) => under.filter((d) => d.tag === tag).length;
      console.log(`SIDE seed ${seed}: ${plants.length - under.length} trees, ${count('shrub')} bushes, ${count('fern')} ferns, ${trunks.length} solids added; leg 2 now ${on.l.decor.filter((d) => d.leg === 2).length} decor, ${on.l.solids.filter((s) => s.leg === 2).length} solids; over budget ${legBudgetProblems(on.l).join('; ') || 'nothing'} (without it: ${legBudgetProblems(off.l).join('; ') || 'nothing'})`);
    }, T);
    // (two whole levels a seed: let go of these before the next seed's are built)
    afterAll(() => { off = on = undefined as unknown as Measured; });

    it('only adds: with its own pieces taken out, every field is the level without it, ids and all', () => {
      // (what is built after every late structure, the palace and the pond's bridge, counts on from the highest id: `without` moves those back)
      const bare: Level = { ...on.l, solids: without(on.l.solids, own.solids), decor: without(on.l.decor, own.decor) };
      expect(inShort(levelDiff(off.l, bare))).toEqual([]);
      expect(lateFaults(on.l, own)).toEqual([]);
      const S = own.structure;
      expect([S.zones, S.squads, S.paths, S.clear, S.checkpoints, S.sections, S.routes, S.pickups ?? [], S.finds ?? []].map((q) => q.length)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const kinds = new Set(on.l.decor.filter((d) => within(d, own.decor)).map((d) => `${d.kind}, ${d.tag}`));
      expect([...kinds].sort()).toEqual(['grass, fern', 'grass, shrub', 'maple, summer summer-wood']);
      expect(trunks.length).toBe(on.l.decor.filter((d) => within(d, own.decor) && d.kind === 'maple').length);
      expect(trunks.filter((t) => Number.isNaN(t.scale)).map((t) => say(t.x, t.z)), 'a trunk without its tree').toEqual([]);
    }, T);

    it('every trunk sheds him and keeps every distance', () => {
      const bad: string[] = [];
      const old = on.l.decor.filter((d) => isTree(d) && !within(d, own.decor)).map(at);
      const others = on.close.filter((s) => !WALLS.includes(s.tag ?? '') && !HOUSES.includes(s.tag ?? '') && !within(s, own.solids));
      expect([on.walls.length, on.houses.length, on.sights.length, on.fires.length].every((n) => n > 1), 'something to measure against').toBe(true);
      for (const [k, { s, x, z, r, scale }] of trunks.entries()) {
        const no = (rule: string, d: number, least: number) => { if (!(d >= least - EPS)) bad.push(`${say(x, z)} ${rule}: ${d.toFixed(2)} (≥ ${least.toFixed(2)})`); };
        if (s.tag !== 'trunk' || s.shape !== 'cylinder' || s.material !== 'wood' || s.climbable !== false || s.slideTop !== true) bad.push(`${say(x, z)} is no trunk that sheds him`);
        if (!AREAS.some((a) => inside(x, z, a))) bad.push(`${say(x, z)} is in neither area`);
        const y = on.ph.terrainHeight(x, z);
        if (Math.abs(s.box.max.y - y - 1.8) > EPS) bad.push(`${say(x, z)} is ${(s.box.max.y - y).toFixed(2)} m high`);
        const house = on.least(x, z, on.houses);
        const [lo, hi] = house < 9 ? [0.9, 1.05] : [1.25, 1.65];
        if (Math.abs(house - 9) > EPS && (scale < lo - EPS || scale > hi + EPS)) bad.push(`${say(x, z)} scale ${scale}, ${house.toFixed(1)} m from a house`);
        no('the walls', on.least(x, z, on.walls), 6.5 + r);
        no('a house', house, 4.2);
        no('another solid', on.least(x, z, others), 1.6 + r);
        no("the road's middle", on.toRoad(x, z), 4.3 + r);
        for (const [name, a, b, m] of RINGS) no(name, dist(x, z, [a, b]), m);
        no('a fire', nearest(x, z, on.fires), 5);
        no("a line of the archer's", on.toSights(x, z), 1.6);
        no('an old tree', nearest(x, z, old), 2.4);
        for (const q of trunks.slice(k + 1)) no('another of them', dist(x, z, [q.x, q.z]), Math.max(2.4, 1.6 + r + q.r));
        if (inside(x, z, SQUAD, 1.5 - EPS)) bad.push(`${say(x, z)} is in the squad's square`);
        if (on.wet(x, z, 1.5)) bad.push(`${say(x, z)} is by the water`);
        if (on.ph.terrain.slopeDeg(x, z) > 45 + EPS) bad.push(`${say(x, z)} is on a slope`);
        if (x > 40 && y > TOP + EPS) bad.push(`${say(x, z)} stands at ${y.toFixed(1)}`);
      }
      expect(bad).toEqual([]);
      expect(trunks.length).toBeGreaterThan(20);
    }, T);

    /** the undergrowth's rules, one by one; '' where it may grow */
    const forbids = (x: number, z: number): string => {
      if (!inside(x, z, INSIDE, EPS)) return 'outside';
      if (on.toRoad(x, z) < 2.6 - EPS) return 'the road';
      if (inside(x, z, PADDIES, -EPS)) return 'the paddies';
      if (inside(x, z, SQUAD, -EPS)) return "the squad's square";
      const ring = RINGS.find(([, a, b, m]) => dist(x, z, [a, b]) < m - EPS);
      if (ring) return ring[0];
      if (nearest(x, z, on.fires) < 3 - EPS) return 'a fire';
      if (dist(x, z, SHRINE) < 5 - EPS) return 'the shrine';
      if (on.doors.some((d) => inside(x, z, d, -EPS))) return 'a doorway';
      if (on.least(x, z, on.close) < 0.6 - EPS) return 'a solid';
      return on.ph.waterAt(x, z) ? 'the water' : '';
    };

    it('the undergrowth keeps off what it must, thick in the wood, thinner between the houses, and there no bush', () => {
      expect(on.doors.length).toBeGreaterThan(5);
      expect(under.map((d) => [d, forbids(d.pos.x, d.pos.z)] as const).filter(([, why]) => why).map(([d, why]) => `${d.tag} ${say(...at(d))}: ${why}`)).toEqual([]);
      expect(under.filter((d) => d.scale < 0.7 || d.scale > (d.tag === 'shrub' ? 1.25 : 1.1)).length).toBe(0);
      // (plants to a cell of 1.5 m, over the ground where they may grow; the band beside the wood and along the walls belongs to neither count)
      const wood = (x: number, z: number) => AREAS.some((a) => inside(x, z, a));
      const open = (x: number, z: number) => !AREAS.some((a) => inside(x, z, a, 5)) && on.least(x, z, on.walls) > 7;
      const share = (where: (x: number, z: number) => boolean) => {
        let free = 0;
        for (let x = INSIDE[0] + 0.25; x < INSIDE[2]; x += 0.5) for (let z = INSIDE[1] + 0.25; z < INSIDE[3]; z += 0.5) if (where(x, z) && on.ph.terrain.slopeDeg(x, z) <= 45 && !forbids(x, z) && !on.wet(x, z, 0.5)) free += 0.25;
        return under.filter((d) => where(...at(d))).length / (free / 2.25);
      };
      const [thick, thin] = [share(wood), share(open)];
      expect(under.filter((d) => d.tag === 'shrub' && !wood(...at(d)) && on.least(...at(d), on.walls) > 6 + EPS).map((d) => say(...at(d))), 'a bush between the houses').toEqual([]);
      console.log(`SIDE seed ${seed}, undergrowth to a cell: ${thick.toFixed(2)} in the wood, ${thin.toFixed(2)} between the houses`);
      expect(Math.abs(thick - 0.7)).toBeLessThan(0.1);
      expect(Math.abs(thin - 0.35)).toBeLessThan(0.1);
    }, T);

    it('the ground beside the village is bare no more', () => {
      // The free, dry ground: no solid over it, no steeper than 45°, and on the hill no higher than a tree may stand. `open`: the part of it that
      // the rules themselves keep free of trees (the road, the archer's lines to it, the rings, 4.2 m round a house). It counts for the
      // plants; the share without a tree near is asked of the rest, and printed for the whole
      const spots: { x: number; z: number; open: boolean }[] = [];
      for (let x = 14.5; x < 72; x++)
        for (let z = 91.5; z < 151; z++) {
          if (!AREAS.some((a) => inside(x, z, a)) || on.ph.terrain.slopeDeg(x, z) > 45 || (x > 40 && on.ph.terrainHeight(x, z) > TOP)) continue;
          if (off.ph.waterAt(x, z) || off.least(x, z, off.close) <= 0) continue;
          spots.push({ x, z, open: on.toRoad(x, z) < 4.3 || on.toSights(x, z) < 1.6 || on.least(x, z, on.houses) < 4.2 || RINGS.some(([, a, b, m]) => dist(x, z, [a, b]) < m) });
        }
      const rest = spots.filter((p) => !p.open);
      const look = (l: Level) => {
        const near = l.decor.filter((d) => inside(d.pos.x, d.pos.z, INSIDE, 15));
        const [trees, plants] = [near.filter(isTree).map(at), near.filter(isPlant).map(at)];
        const far = (of: typeof spots) => of.filter((p) => nearest(p.x, p.z, trees) > 6).length / of.length;
        return { rest: far(rest), all: far(spots), barren: spots.filter((p) => nearest(p.x, p.z, plants) > 8) };
      };
      const [a, b] = [look(off.l), look(on.l)];
      const pc = (v: number) => `${(v * 100).toFixed(1)} %`;
      console.log(`SIDE seed ${seed}, ${spots.length} m² of free ground, ${spots.length - rest.length} of it kept open by the rules: further than 6 m from every tree, off ${pc(a.rest)} → on ${pc(b.rest)} (with the ground kept open ${pc(a.all)} → ${pc(b.all)}); further than 8 m from every tree and plant, off ${a.barren.length} → on ${b.barren.length} m²`);
      expect(rest.length).toBeGreaterThan(100);
      expect(b.rest).toBeLessThanOrEqual(0.1);
      expect(b.barren.map((p) => say(p.x, p.z))).toEqual([]);
    }, T);

    it('archer 2008 sees every point of the road she saw without it', () => {
      expect(on.her.pos).toEqual(off.her.pos);
      const eye = { ...on.her.pos, y: on.her.pos.y + NINJA.eyeHeight };
      const points = on.l.paths!.find((p) => p.id === TOWN_ROAD_ID)!.points.filter((p) => dist(p.x, p.z, on.post) <= 34);
      const seen = (m: Measured) => points.filter((p) => m.ph.lineOfSight(eye, { ...p, y: p.y + 1.2 }));
      const [a, b] = [seen(off), seen(on)];
      console.log(`SIDE seed ${seed}, archer ${ARCHER} at ${say(...on.post)}: sees ${a.length} of ${points.length} points of the road without it, ${b.length} with it`);
      expect(a.length).toBeGreaterThan(5);
      expect(a.filter((p) => !b.includes(p)).map((p) => say(p.x, p.z)), 'hidden by the wood').toEqual([]);
    }, T);

    it('the real player gets nowhere new by its trunks', () => {
      // 30 trunks, each the furthest from those before it; he starts 2 m beside each, or as near to that as there is room
      const spread = [trunks[0]];
      while (spread.length < Math.min(30, trunks.length)) spread.push(trunks.reduce((m, t) => (nearest(t.x, t.z, spread.map((q): XZ => [q.x, q.z])) > nearest(m.x, m.z, spread.map((q): XZ => [q.x, q.z])) ? t : m)));
      const { radius, height } = BODY_SIZE.player;
      const starts = spread.flatMap((t) => {
        for (const m of [2, 1.6, 2.5, 3]) for (let a = 0; a < 16; a++) {
          const [x, z] = [t.x + Math.sin((a * Math.PI) / 8) * m, t.z + Math.cos((a * Math.PI) / 8) * m];
          const y = on.ph.terrainHeight(x, z);
          if (on.ph.terrain.slopeDeg(x, z) < 40 && !on.ph.waterAt(x, z) && (x <= 40 || y < TOP) && on.ph.isFree(box3(x - radius, y + 0.5, z - radius, x + radius, y + height, z + radius))) return [{ x, y: y + 0.02, z }];
        }
        return [];
      });
      const TICKS = Math.round(10 / FIXED_DT);
      const TRY = 120; // (a run-up, a jump and its flight)
      const mine = new Set(trunks.map((t) => t.s.id));
      const play = (l: Level) => {
        const sim = new Sim(l);
        const { p } = realPlayer(sim);
        const out = { stood: [] as string[], high: -Infinity, where: '', jumps: 0, kicks: 0, offTrunks: 0, roofs: new Set<number>(), byTrunk: 0 };
        let kicked = false; // (off one of ours, in this flight)
        sim.events.on('jump', (e) => {
          if (e.kind !== 'wall') { out.jumps++; return; }
          out.kicks++;
          if (l === on.l && trunks.some((t) => dist(p.pos.x, p.pos.z, [t.x, t.z]) < t.r + 0.6)) { out.offTrunks++; kicked = true; }
        });
        for (const [n, from] of starts.entries()) {
          p.respawn({ ...from }, sim.context(emptyInput(), FIXED_DT));
          let yaw = 0;
          for (let k = 0; k < TICKS; k++) {
            const t = Math.floor(k / TRY);
            // (at the nearest trunk, then the next nearest, as they stand when the run-up begins)
            if (k % TRY === 0) {
              const goal = [...trunks].sort((a, b) => dist(p.pos.x, p.pos.z, [a.x, a.z]) - dist(p.pos.x, p.pos.z, [b.x, b.z]))[t % 3];
              yaw = Math.atan2(goal.x - p.pos.x, goal.z - p.pos.z);
            }
            chainStep(sim, p, yaw, k % TRY, CHAINS[(n + t) % CHAINS.length]);
            if (!p.body.grounded) continue;
            const { x, y, z } = p.pos;
            const g = p.body.groundSolid;
            if (g && mine.has(g.id)) out.stood.push(`on trunk ${g.id} at ${say(x, z)}`);
            // (the old houses' eaves are there to be grabbed from the ground, leg2.ts: their roofs are asked about below)
            const roof = g?.tag === 'village-roof' && g.group !== undefined;
            if (roof) { if (kicked) out.byTrunk++; out.roofs.add(g.group!); }
            kicked = false;
            if (!roof && x > 40 && y > out.high) { out.high = y; out.where = say(x, z); }
          }
        }
        return out;
      };
      /** on the level WITHOUT the wood: how many tries, from the ground round it, until he stands on this house's roof (null: never) */
      const climbs = (group: number): number | null => {
        const roof = off.close.filter((s) => s.tag === 'village-roof' && s.group === group);
        const b = { x0: Math.min(...roof.map((s) => s.box.min.x)), x1: Math.max(...roof.map((s) => s.box.max.x)), z0: Math.min(...roof.map((s) => s.box.min.z)), z1: Math.max(...roof.map((s) => s.box.max.z)) };
        const sim = new Sim(off.l);
        const { p } = realPlayer(sim);
        let tries = 0;
        for (const m of [7, 5, 9]) for (const chain of CHAINS) for (const [x, z, tx, tz] of [[b.x1 + m, (b.z0 + b.z1) / 2, b.x1, (b.z0 + b.z1) / 2], [(b.x0 + b.x1) / 2, b.z1 + m, (b.x0 + b.x1) / 2, b.z1], [(b.x0 + b.x1) / 2, b.z0 - m, (b.x0 + b.x1) / 2, b.z0], [b.x0 - m, (b.z0 + b.z1) / 2, b.x0, (b.z0 + b.z1) / 2]]) {
          const y = off.ph.terrainHeight(x, z);
          if (!off.ph.isFree(box3(x - radius, y + 0.5, z - radius, x + radius, y + height, z + radius))) continue;
          tries++;
          p.respawn({ x, y: y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < TRY + 60; k++) {
            chainStep(sim, p, Math.atan2(tx - x, tz - z), k, chain);
            const g = p.body.grounded ? p.body.groundSolid : null;
            if (g?.tag === 'village-roof' && g.group === group) return tries;
          }
        }
        return null;
      };
      const [was, now] = [play(off.l), play(on.l)];
      const without = [...now.roofs].filter((g) => !was.roofs.has(g)).map((g) => [g, climbs(g)] as const);
      console.log(`SIDE seed ${seed}, roofs he stood on: ${[...now.roofs].join(', ') || 'none'} with the wood, ${[...was.roofs].join(', ') || 'none'} without it; kicks off our trunks ${now.offTrunks}, onto a roof by one ${now.byTrunk}; without the wood he gets up from the ground: ${without.map(([g, n]) => `house ${g} at try ${n ?? 'never'}`).join(', ') || 'not asked'}`);
      console.log(`SIDE seed ${seed}, the real player from ${starts.length} spots: ${now.jumps} jumps, ${now.kicks} wall kicks; highest he stood where x > 40: ${now.high.toFixed(2)} at ${now.where} (the same tries without the wood: ${was.high.toFixed(2)} at ${was.where})`);
      expect(starts.length).toBe(Math.min(30, trunks.length));
      expect(now.jumps).toBeGreaterThan(starts.length * 3);
      expect(now.stood).toEqual([]);
      expect(now.byTrunk, 'onto a roof by a kick off one of our trunks').toBe(0);
      expect(without.filter(([, n]) => n === null).map(([g]) => `house ${g}`), 'a roof he reaches only with the wood').toEqual([]);
      // (the hillside itself carries him to 30 m, wood or no wood: he may get no higher than there, a hand's breadth for another line up the same slope)
      expect(now.high, `at ${now.where}; without the wood ${was.high.toFixed(2)}`).toBeLessThanOrEqual(Math.max(TOP, was.high + 0.1));
    }, T);
  });
