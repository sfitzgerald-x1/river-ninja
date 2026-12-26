// THE WOODS ROUND THE WATCH (watchV2Woods.ts, `WATCH_V2_ON`, off by default) on the finished journey, seed 1: maples on both banks, pines at the falls,
// the camp and the tower's meadow open, the archers' lines free, trunks nobody stands on or climbs, ids of their own, the hidden trail from the ford past the
// camp to the meadow, the thinned way to the tower's foot in the archers' sight, every old trunk its own tree's plain column, and nothing of it with the switch off.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Decor, Level, Solid } from '../../core/contract';
import { type Body, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { DECOR_SIZE, TREE } from '../metrics';
import { STRETCH_OF } from '../stretch';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { WATCH_V2, WATCH_V2_TAGS, WATCH_V2_WHEEL, watchV2Flights } from './watchV2';
import { WATCH_V2_FIGHT } from './watchV2Fight';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { WATCH_V2_ON } from './watchV2On';
import { WATCH_V2_WOODS as W, watchV2Approach, watchV2LookoutPosts, watchV2TrailNear, watchV2WoodsArea, watchV2WoodsTallest } from './watchV2Woods';

const LONG = 600_000;
type XZ = { x: number; z: number };

const build = (on: boolean): Level => {
  const [was, ronin, bodies] = [WATCH_V2_ON.on, RONIN_WAY_WOODS_ON.on, LANTERN_BODIES_ON.on]; // (the lanterns' bodies come last of all: lanternBodies.test.ts)
  WATCH_V2_ON.on = on;
  RONIN_WAY_WOODS_ON.on = false;
  LANTERN_BODIES_ON.on = false;
  try { return buildJourney(1); } finally { WATCH_V2_ON.on = was; RONIN_WAY_WOODS_ON.on = ronin; LANTERN_BODIES_ON.on = bodies; }
};
const inRange = ({ id }: { id: number }) => id <= W.firstId && id >= W.lastId;
const tower = ({ id }: Solid) => id <= WATCH_V2.firstId && id >= WATCH_V2.lastId;
/** the camp, the well and their decor (watchV2Fight.ts), built after the woods by the same switch: its own test answers for them */
const fight = ({ id }: { id: number }) => id <= WATCH_V2_FIGHT.firstId && id >= WATCH_V2_FIGHT.lastId;
const middle = ({ box: { min, max } }: Solid): XZ => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
const radius = ({ box: { min, max } }: Solid) => (max.x - min.x) / 2;
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p: XZ) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const toSegment = (p: XZ, a: XZ, b: XZ) => {
  const ex = b.x - a.x, ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return apart(p, { x: a.x + ex * t, z: a.z + ez * t });
};

const inOld = (p: XZ) => p.x >= W.old.x0 && p.x <= W.old.x1 && p.z >= W.old.z0 && p.z <= W.old.z1;

describe('the woods round the watch (seed 1)', () => {
  let off: Level, on: Level, trunks: Solid[], trees: Decor[], under: Decor[], ph: PhysicsWorld;
  const of = (name: string) => trees.filter((d) => watchV2WoodsArea(d.pos.x, d.pos.z)?.name === name);
  beforeAll(() => {
    off = build(false);
    on = build(true);
    ph = new PhysicsWorld(on);
    trunks = on.solids.filter(inRange);
    trees = on.decor.filter(inRange);
    const before = new Set(off.decor.map((d) => d.id));
    under = on.decor.filter((d) => !before.has(d.id) && !inRange(d) && !fight(d));
  }, LONG);

  it('is switched on by default, and switched off nothing of it exists', () => {
    expect(WATCH_V2_ON.on).toBe(true);
    expect(off.solids.filter(inRange)).toEqual([]);
    expect(off.decor.filter(inRange)).toEqual([]);
    expect(under.length).toBeGreaterThan(0);
  });

  it('has ids of its own from -4500 to -4899, each tree the same one as its trunk', () => {
    const kinds = (l: Decor[]) => l.reduce<Record<string, number>>((m, d) => ({ ...m, [`${d.kind}/${d.tag}`]: (m[`${d.kind}/${d.tag}`] ?? 0) + 1 }), {});
    console.log(`THE WATCH WOODS: ${trunks.length} trunks, ids ${W.firstId} to ${Math.min(...trunks.map((s) => s.id))}; ${W.areas.map((a) => `${a.name} ${of(a.name).length} of at most ${a.most} ${JSON.stringify(kinds(of(a.name)))}`).join('; ')}; undergrowth ${under.length} ${JSON.stringify(kinds(under))}, ids ${Math.min(...under.map((d) => d.id))} to ${Math.max(...under.map((d) => d.id))}`);
    expect([W.firstId, W.lastId]).toEqual([-4500, -4899]);
    expect(W.areas.reduce((n, a) => n + a.most, 0)).toBeLessThanOrEqual(W.firstId - W.lastId + 1);
    expect(trunks.map((s) => s.id).sort((a, b) => b - a)).toEqual(trunks.map((_, i) => W.firstId - i));
    expect(trees.map((d) => d.id).sort((a, b) => b - a)).toEqual(trunks.map((_, i) => W.firstId - i));
    for (const list of [on.solids, on.decor]) expect(new Set(list.map((q) => q.id)).size).toBe(list.length);
    const highest = Math.max(...off.decor.map((d) => d.id));
    expect(under.filter((d) => d.id <= highest)).toEqual([]);
  });

  it('nobody climbs or stands on a trunk, and each is the round column of its tree', () => {
    const tree = new Map(trees.map((d) => [d.id, d]));
    for (const s of trunks) {
      const d = tree.get(s.id) as Decor;
      expect([s.tag, s.material, s.shape, s.climbable, s.slideTop], `trunk ${s.id}`).toEqual(['trunk', 'wood', 'cylinder', false, true]);
      expect(d.tag).toBe('gates-wood');
      expect(apart(middle(s), d.pos)).toBeLessThan(2e-3);
      expect(radius(s)).toBeCloseTo(trunkBaseRadius(d.kind, d.scale, d.seed) as number, 3);
      expect(s.box.max.y).toBeCloseTo(ph.terrainHeight(d.pos.x, d.pos.z) + TRUNK_COLUMN_HEIGHT, 2);
    }
  });

  it('stands dense on both banks in red and gold, with pines at the falls', () => {
    const maples = (name: string) => of(name).filter((d) => d.kind === 'maple');
    expect(maples('east').length).toBe(of('east').length);
    expect(maples('west').length).toBe(of('west').length);
    expect(maples('east').length).toBeGreaterThanOrEqual(150);
    expect(maples('west').length).toBeGreaterThanOrEqual(18);
    const pines = trees.filter((d) => d.kind === 'pine');
    // (9 pines with WATCH_CRAGS_ON off & waterfall kept free; 12 with crags on)
    expect(pines.length).toBeGreaterThanOrEqual(8);
    expect(pines.filter((d) => d.pos.z < 505 || d.pos.z > 528)).toEqual([]);
    // from one trunk to the next (any trunk, old ones too)
    const every = on.solids.filter((s) => s.tag === 'trunk').map(middle);
    const next = maples('east').map((d) => Math.min(...every.filter((q) => apart(q, d.pos) > 0.05).map((q) => apart(q, d.pos)))).sort((a, b) => a - b);
    expect(next[Math.floor(next.length / 2)], 'the middle one').toBeLessThanOrEqual(2.6);
    expect(next[0], 'the closest').toBeGreaterThanOrEqual(W.tree.space - 1e-6);
  });

  it('keeps the camp and the 10 m round the foot of the tower clear of every trunk, old ones too', () => {
    expect(W.meadow).toEqual({ x: 108, z: 514, r: WATCH_V2.drums[0].r + 10 });
    for (const c of [W.camp, W.meadow]) {
      expect(on.solids.filter((s) => s.tag === 'trunk' && apart(middle(s), c) < c.r - 0.02).map((s) => `trunk ${s.id} ${at(middle(s))}`)).toEqual([]);
      expect(under.filter((d) => apart(d.pos, c) < c.r).map((d) => `${d.kind} ${at(d.pos)}`)).toEqual([]);
    }
  });

  it('keeps every trunk, old ones too, 1.5 m clear of the place where the water wheel turns', () => {
    const { center: c, r } = WATCH_V2_WHEEL;
    expect(W.wheel).toEqual({ x: c.x, z: c.z, r: r + 1.5 });
    const all = on.solids.filter((s) => s.tag === 'trunk'), gap = (s: Solid) => apart(middle(s), c) - radius(s);
    const next = all.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    console.log(`THE WHEEL at ${at(c)}, ${r} m: the nearest bark is trunk ${next.id}'s at ${at(middle(next))}, ${gap(next).toFixed(2)} m from its middle`);
    expect(all.filter((s) => gap(s) < r + 1.5 - 2e-3).map((s) => `trunk ${s.id} ${at(middle(s))}`)).toEqual([]);
  });

  it("leaves the archers' lines from all six lookouts to the steps and the meadow free of trunks", () => {
    const all = on.solids.filter((s) => s.tag === 'trunk' && apart(middle(s), WATCH_V2) < 40).map((s) => ({ ...middle(s), r: radius(s) }));
    const marks: XZ[] = [...watchV2Flights().flatMap((f) => f.steps), ...Array.from({ length: 72 }, (_, i) => ({ x: WATCH_V2.x + 18.5 * Math.cos((i * Math.PI) / 36), z: WATCH_V2.z + 18.5 * Math.sin((i * Math.PI) / 36) }))];
    WATCH_V2.landings.forEach(({ r1 }, i) => {
      const [ox, oz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][(i + 1) % 4], u = r1 + 1;
      const bay = { x: WATCH_V2.x + ox * u, z: WATCH_V2.z + oz * u };
      expect(marks.flatMap((m) => all.filter((t) => toSegment(t, bay, m) < t.r).map((t) => `lookout ${i + 1} to ${at(m)}: ${at(t)}`))).toEqual([]);
    });
  });

  it('is thinned from z 476 to the tower: a few thick trunks, wide apart, to run between', () => {
    const A = W.approach, band = trunks.filter((s) => middle(s).z >= A.z0 && watchV2WoodsArea(middle(s).x, middle(s).z)?.name === 'east');
    const every = on.solids.filter((s) => s.tag === 'trunk');
    expect(band.length).toBeGreaterThanOrEqual(8);
    expect(band.length).toBeLessThanOrEqual(30);
    for (const s of band) {
      expect(radius(s), `trunk ${s.id} ${at(middle(s))}`).toBeGreaterThanOrEqual(A.r - 1e-3);
      const near = every.filter((o) => o !== s && middle(o).z >= A.z0 && apart(middle(o), middle(s)) < A.space - 1e-3);
      expect(near.map((o) => o.id), `trunk ${s.id} ${at(middle(s))}`).toEqual([]);
    }
  });

  it('the lookouts see him, chest to chest, from the edge of the opening to the foot of the tower: at least two of them, and he is never out of sight for more than 6 m', () => {
    const CHEST = 1.1;
    const way = watchV2Approach(1), posts = watchV2LookoutPosts();
    expect(way[0]).toEqual({ x: 100, z: 476 });
    expect(way[way.length - 1]).toEqual({ x: 108, z: 504 });
    /** THE TOWER'S OWN LIMIT (watchV2.ts, not the woods): each lookout's 0.9 m cover, 0.65 m before the archer's middle, stops nearly every line this steep
     *  from 1.1 m. So his OWN cover is left out here, as if he leant over it; all else counts: trunks, ground, stair, floors, the shaft, the other
     *  lookouts' covers. The log gives the count with his cover in as well (`strict`) */
    const covers = on.solids.filter((s) => s.tag === WATCH_V2_TAGS.cover);
    expect(covers.length).toBe(3 * posts.length);
    const own = posts.map(([p]) => new Set([...covers].sort((a, b) => apart(middle(a), p) + Math.abs(a.box.min.y - p.y) - apart(middle(b), p) - Math.abs(b.box.min.y - p.y)).slice(0, 3)));
    for (const [i, set] of own.entries()) for (const s of set) expect(s.box.min.y, `lookout ${i + 1}'s cover`).toBeCloseTo(WATCH_V2.landings[i].y, 6);
    const look = (strict: boolean) => way.map((p) => {
      const to = { x: p.x, y: ph.groundHeight(p.x, p.z, ph.terrainHeight(p.x, p.z) + 0.5).y + CHEST, z: p.z };
      return posts.flatMap((spots, i) => (spots.some((b) => !ph.raycast({ x: b.x, y: b.y + CHEST, z: b.z }, to, strict ? undefined : (s) => own[i].has(s))) ? [i + 1] : []));
    });
    /** the longest way from one place where he is seen to the next (or from the start, or to the end) */
    const blind = (seen: number[][]) => {
      let [run, worst] = [0, 0];
      way.forEach((p, i) => {
        if (i) run += apart(p, way[i - 1]);
        worst = Math.max(worst, run);
        if (seen[i].length) run = 0;
      });
      return worst;
    };
    const seen = look(false), strict = look(true);
    const say = (l: number[][]) => `lookouts ${[...new Set(l.flat())].sort().join(', ') || 'none'}; ${l.filter((q) => q.length).length} of ${l.length} places; blind for ${blind(l).toFixed(1)} m at most`;
    console.log(`THE WAY TO THE TOWER: over his own cover: ${say(seen)}. STRICT, his own cover in the way: ${say(strict)}`);
    expect(new Set(seen.flat()).size).toBeGreaterThanOrEqual(2);
    expect(blind(seen)).toBeLessThanOrEqual(6);
    // (in the open, before the tower's own floors hide its foot, two at once at every place)
    expect(way.filter((p, i) => p.z <= 495 && seen[i].length < 2).map(at)).toEqual([]);
    // (the west one sees him over its cover as it stands)
    expect(strict.flat()).toContain(1);
  });

  it('every trunk of the basin and the way to it is the plain column of the tree drawn there, old ones too', () => {
    const drawn = on.decor.filter((d) => ['maple', 'pine', 'blossom'].includes(d.kind) && d.tag !== 'shrub' && d.pos.y < 90 && inOld(d.pos));
    const all = on.solids.filter((s) => s.tag === 'trunk' && inOld(middle(s)));
    expect(all.length).toBeGreaterThan(200);
    const bad: string[] = [];
    for (const s of all) {
      const m = middle(s), own = drawn.filter((d) => apart(d.pos, m) <= 0.011), name = `trunk ${s.id} ${at(m)}`;
      if (own.length !== 1) { bad.push(`${name}: ${own.length} trees`); continue; }
      const r = trunkBaseRadius(own[0].kind, own[0].scale, own[0].seed, own[0].tag) as number, h = s.box.max.y - ph.terrainHeight(m.x, m.z);
      if (s.climbable !== false) bad.push(`${name}: climbable ${s.climbable}`);
      if (h > TRUNK_COLUMN_HEIGHT + 0.002) bad.push(`${name}: ${h.toFixed(3)} m tall`);
      if (Math.abs(radius(s) - r) > 0.15) bad.push(`${name}: ${radius(s)} m thick, drawn ${r}`);
    }
    // (and no tree without a trunk, but for the valley side's scenery, `slope`, which has none anywhere: world/validate.ts)
    for (const d of drawn) if (!d.tag?.startsWith('slope') && !on.solids.some((s) => s.tag === 'trunk' && apart(middle(s), d.pos) <= 0.011)) bad.push(`${d.kind} ${d.id} ${at(d.pos)}: no trunk`);
    expect(bad).toEqual([]);
  });

  it('no planted crown stands before the gallery, seen from the river', () => {
    const over = trees.filter((d) => d.pos.y + DECOR_SIZE[d.kind].h * d.scale > watchV2WoodsTallest(d.pos.x, d.pos.z, W.view.crown * d.scale) + 0.01);
    expect(over.map((d) => `${d.kind} ${at(d.pos)}`)).toEqual([]);
  });

  it('stands on dry ground, clear of all that is built and of every post', () => {
    for (const s of trunks) {
      const m = middle(s), { min, max } = s.box;
      expect(ph.waterAt(m.x, m.z), `trunk ${s.id} ${at(m)}`).toBeNull();
      const g = TREE.minGap - 0.01;
      const close = on.solids.filter((o) => o !== s && o.box.min.x < max.x + g && o.box.max.x > min.x - g && o.box.min.z < max.z + g && o.box.max.z > min.z - g);
      expect(close.map((o) => `${o.tag} ${o.id}`), `trunk ${s.id} ${at(m)}`).toEqual([]);
      for (const q of [...on.spawns.enemies, ...on.checkpoints]) expect(apart(q.pos, m), `trunk ${s.id}: post ${q.id}`).toBeGreaterThan(TREE.laneClear + radius(s));
    }
  });

  it('has ferns, red shrubs, bushes and mossy stones between the trunks on both banks', () => {
    for (const name of ['east', 'west']) {
      const have = under.filter((d) => watchV2WoodsArea(d.pos.x, d.pos.z)?.name === name).map((d) => `${d.kind}/${d.tag}`);
      for (const what of ['grass/fern', 'maple/shrub', 'grass/bush', 'rock/moss']) expect(have, `${name} bank`).toContain(what);
    }
    expect(under.filter((d) => ph.waterAt(d.pos.x, d.pos.z)).map((d) => at(d.pos))).toEqual([]);
  });

  /** the hidden trail's line, a point every quarter of a metre */
  const way: XZ[] = W.trail.line.slice(1).flatMap(([x, z], i) => {
    const [ax, az] = W.trail.line[i], n = Math.ceil(Math.hypot(x - ax, z - az) / 0.25);
    return Array.from({ length: n + (i === W.trail.line.length - 2 ? 1 : 0) }, (_, k) => ({ x: ax + ((x - ax) * k) / n, z: az + ((z - az) * k) / n }));
  });
  const inClearing = (p: XZ) => [W.camp, W.meadow].some((c) => apart(p, c) < c.r);

  it('has a hidden trail from the ford past the camp to the meadow: 2.2 m between the trunks, dry, bare of ferns, under the crowns', () => {
    const H = W.trail;
    expect(H.line[0]).toEqual([92, 418]);
    expect(H.line[H.line.length - 1]).toEqual([100, 486]);
    expect(Math.min(...way.map((p) => apart(p, W.camp))), 'past the camp').toBeLessThan(W.camp.r);
    expect(2 * H.half).toBeCloseTo(2.2, 9);
    // every trunk, old ones too
    const all = on.solids.filter((s) => s.tag === 'trunk');
    expect(all.filter((s) => watchV2TrailNear(middle(s).x, middle(s).z).d - radius(s) < H.half - 2e-3).map((s) => `trunk ${s.id} ${at(middle(s))}`)).toEqual([]);
    expect(way.filter((p) => ph.waterAt(p.x, p.z)).map(at), 'in the water').toEqual([]);
    const low = on.decor.filter((d) => (d.kind === 'grass' || d.tag === 'shrub' || d.tag === 'moss') && watchV2TrailNear(d.pos.x, d.pos.z).d < H.half + H.low);
    expect(low.map((d) => `${d.kind}/${d.tag} ${at(d.pos)}`)).toEqual([]);
    // the undergrowth stands close on both sides of it
    const beside = under.filter((d) => watchV2TrailNear(d.pos.x, d.pos.z).d < H.edge);
    const crowns = on.decor.filter((d) => ['maple', 'pine'].includes(d.kind) && d.tag !== 'shrub');
    const wood = way.filter((p) => !inClearing(p));
    const shaded = wood.filter((p) => crowns.some((d) => apart(d.pos, p) < W.view.crown * d.scale)).length / wood.length;
    console.log(`THE HIDDEN TRAIL: ${beside.length} plants within ${H.edge} m; under a crown ${(100 * shaded).toFixed(0)}% of the way outside the clearings`);
    expect(beside.length).toBeGreaterThan(40);
    expect(shaded).toBeGreaterThanOrEqual(0.9);
  });

  it('he walks the hidden trail from end to end, on his feet, and touches no trunk', () => {
    const [[x0, z0], ...turns] = W.trail.line;
    const b: Body = { pos: { x: x0, y: ph.groundHeight(x0, z0).y, z: z0 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    let grounded = true, air = 0;
    const hit: string[] = [];
    for (const [x, z] of turns) {
      let steps = 0;
      for (; Math.hypot(x - b.pos.x, z - b.pos.z) > 0.15 && steps < 600; steps++) {
        const d = Math.hypot(x - b.pos.x, z - b.pos.z);
        b.vel.x = (5 * (x - b.pos.x)) / d;
        b.vel.z = (5 * (z - b.pos.z)) / d;
        b.vel.y = grounded ? -1 : b.vel.y - 25 / 60;
        const c = ph.moveAndCollide(b, 1 / 60, { wasGrounded: grounded });
        for (const w of c.walls) hit.push(`${w.solid ? `${w.solid.tag ?? w.solid.material} ${w.solid.id}` : 'steep ground'} at ${at(b.pos)}`);
        grounded = c.grounded;
        air = grounded ? 0 : air + 1;
        expect(air, `off the ground at ${at(b.pos)}`).toBeLessThan(20);
      }
      expect(steps, `stuck at ${at(b.pos)} on the way to ${at({ x, z })}: ${[...new Set(hit)].slice(-3).join('; ')}`).toBeLessThan(600);
    }
    expect([...new Set(hit)]).toEqual([]);
  });

  it('has old dead lanterns beside the turns: the way in, before the camp, after it, and in the wood', () => {
    const lamps = under.filter((d) => d.kind === 'stoneLantern');
    expect(lamps.map(({ pos: { x, z } }) => ({ x, z }))).toEqual(W.trail.lanterns.map(({ x, z }) => ({ x, z })));
    expect(lamps.length).toBeGreaterThanOrEqual(3);
    expect(lamps.length).toBeLessThanOrEqual(4);
    expect(Math.abs(lamps[0].pos.z - 421)).toBeLessThan(1);
    expect(lamps[1].pos.z).toBeLessThan(W.camp.z - W.camp.r);
    expect(lamps[2].pos.z).toBeGreaterThan(W.camp.z + W.camp.r);
    for (const d of lamps) {
      const off = watchV2TrailNear(d.pos.x, d.pos.z).d;
      expect(d.tag).toBe(W.trail.lantern.tag);
      expect(off, `lantern ${at(d.pos)}`).toBeGreaterThan(W.trail.half + 0.4 * d.scale);
      expect(off, `lantern ${at(d.pos)}`).toBeLessThan(2.5);
      expect(inClearing(d.pos)).toBe(false);
      expect(ph.waterAt(d.pos.x, d.pos.z)).toBeNull();
      expect(ph.terrain.slopeDeg(d.pos.x, d.pos.z), `lantern ${at(d.pos)}`).toBeLessThanOrEqual(30);
      expect(on.solids.filter((s) => s.tag === 'trunk' && apart(middle(s), d.pos) - radius(s) < 0.5).map((s) => s.id)).toEqual([]);
      expect(under.some((q) => q.kind === 'maple' && q.tag === 'shrub' && apart(q.pos, d.pos) < 1), 'half hidden').toBe(true);
    }
  });

  it('paints no path for it', () => {
    expect(on.paths).toEqual(off.paths);
  });

  it('changes nothing else: only trees and plants on the open ground, in the wheel and on the hidden trail go', () => {
    const H = W.trail;
    /** on the trail or against one of its lanterns, the thing `r` m wide to each side */
    const trail = (p: XZ, r: number, extra = 0) => watchV2TrailNear(p.x, p.z).d < H.half + extra + r + 2e-3 || H.lanterns.some((l) => apart(p, l) < H.lantern.old + r + 2e-3);
    const open = (p: XZ) => [W.camp, W.meadow, W.reveal].some((c) => apart(p, c) < c.r + 0.02) || (Math.abs(p.x - WATCH_V2.x) <= 15.5 && Math.abs(p.z - WATCH_V2.z) <= 15.5);
    const wheel = (p: XZ, r: number) => apart(p, W.wheel) < W.wheel.r + r + 2e-3;
    /** the low plants the camp took away after the woods, on the stretch's record */
    const camp = new Set((STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.by === WATCH_V2_FIGHT.by && q.kind === 'decor' && q.removed).map((q) => q.id));
    const [solids, plants] = [new Set(on.solids.map((s) => s.id)), new Set(on.decor.map((d) => d.id))];
    expect(off.solids.filter((s) => !solids.has(s.id) && !(s.tag === 'trunk' && (open(middle(s)) || wheel(middle(s), radius(s)) || trail(middle(s), radius(s))))).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    const felled = off.solids.filter((s) => s.tag === 'trunk' && !solids.has(s.id)).map(middle);
    const mayGo = (d: Decor) => camp.has(d.id) || open(d.pos) || felled.some((m) => apart(m, d.pos) <= 0.011) || ((d.kind === 'grass' || d.tag === 'shrub' || d.tag === 'moss') && trail(d.pos, 0, H.low));
    expect(off.decor.filter((d) => !plants.has(d.id) && !mayGo(d)).map((d) => `${d.kind} ${d.id}`)).toEqual([]);
    // (the old trunks set right, on the stretch's record: only their column and its two flags are new)
    const right = new Set((STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.by === 'the watch woods' && q.kind === 'solid' && !q.added && !q.removed).map((q) => q.id));
    const plain = (s: Solid) => (right.has(s.id) ? { id: s.id, tag: s.tag, material: s.material, leg: s.leg, group: s.group, foot: s.box.min.y } : s);
    expect(off.solids.filter((s) => right.has(s.id) && !(s.tag === 'trunk' && inOld(middle(s)))).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    expect(on.solids.filter((s) => !inRange(s) && !tower(s) && !fight(s)).map(plain)).toEqual(off.solids.filter((s) => solids.has(s.id)).map(plain));
    const mine = new Set([...trees, ...under]);
    expect(on.decor.filter((d) => !mine.has(d) && !fight(d))).toEqual(off.decor.filter((d) => plants.has(d.id)));
    expect(on.solids[on.solids.length - 1].id).toBe(off.solids[off.solids.length - 1].id);
  });
});
