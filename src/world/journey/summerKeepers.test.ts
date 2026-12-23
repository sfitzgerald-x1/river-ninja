// THE GATE KEEPERS (summerFights.ts `SUMMER_KEEPERS`; the user, 2026-12-23): the lieutenant in the second wood camp and the blue knight on the
// find's trail hold the village's main gate; the find's deeper clearing with the sorcerer's PLACE; the shrine behind the bar; the ink cache.
// Here the built level, seeds 1 and 8, the switch on. Who wins, and what a save does: summerKeepers.played.test.ts. Every printed row starts
// with `KEEPERS`.
import { afterEach, describe, expect, it } from 'vitest';
import { BODY_SIZE, CROUCH_HEIGHT, MAX_WALK_SLOPE_DEG, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { barredGateProblems } from '../../core/barredGates';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { WalkAreas } from '../../core/walkAreas';
import { retiredTo } from '../../game/resume';
import { shrineBarrierProblems } from '../../game/shrineBarriers';
import { denseDepth } from '../../mechanics/shared/growth';
import { HEAVY, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { SUMMER_KEEPERS as K, TOWN_FIGHTS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { SUMMER_WOOD, summerSwitches } from './summerWood';
import { journeyProblems } from './validate';

type XZ = readonly [number, number];
const keep = K as { on: boolean; cache: boolean };
const quiet = SUMMER_WOOD.quiet as { on: boolean };
const were = { on: keep.on, cache: keep.cache, quiet: quiet.on };
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); keep.on = were.on; keep.cache = were.cache; quiet.on = were.quiet; });
interface How { on?: boolean; cache?: boolean; four?: boolean }
function build(seed: number, { on = true, cache = true, four = false }: How = {}): Level {
  undo.push(summerSwitches(true));
  keep.on = on;
  keep.cache = cache;
  quiet.on = four;
  return buildJourney(seed);
}
const levels = new Map<string, Level>();
/** built once, whoever asks first; nobody writes to it */
const level = (seed: number, how: How = {}): Level => {
  const key = JSON.stringify([seed, how]);
  if (!levels.has(key)) levels.set(key, build(seed, how));
  return levels.get(key)!;
};
const T = 600_000;
const SEEDS = [1, 8];
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const xz = (p: XZ) => ({ x: p[0], z: p[1] });
const say = (p: { x: number; z: number }) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const him = (l: Level, id: number): EnemySpawn => {
  const all = l.spawns.enemies.filter((e) => e.id === id);
  if (all.length !== 1) throw new Error(`${all.length} enemies ${id}`);
  return all[0];
};
const eyeOf = (e: EnemySpawn) => (e.class === 'heavy' ? HEAVY.height - 0.15 : NINJA.eyeHeight);
/** everywhere he may be of himself: his post, and his round with the ways between its points (it is closed) */
const places = (e: EnemySpawn): Vec3[] => {
  const r = e.patrol?.length ? [...e.patrol, e.patrol[0]] : [];
  return [e.pos, ...r.slice(1).flatMap((b, k) => Array.from({ length: 13 }, (_, i): Vec3 => ({ x: r[k].x + ((b.x - r[k].x) * i) / 12, y: r[k].y + ((b.y - r[k].y) * i) / 12, z: r[k].z + ((b.z - r[k].z) * i) / 12 })))];
};
/** what of a player standing and of one kneeling at `p` can be seen: head and chest */
const body = (p: Vec3) => [BODY_SIZE.player.height - 0.1, 1.1, CROUCH_HEIGHT - 0.1, 0.5].map((h) => ({ x: p.x, y: p.y + h, z: p.z }));
const sees = (ph: PhysicsWorld, eye: Vec3, p: Vec3) => body(p).some((q) => ph.lineOfSight(eye, q));
/** who of the level has a clear line to a player at `p`, no farther off than `reach` says */
const watchers = (l: Level, ph: PhysicsWorld, p: Vec3, reach: (e: EnemySpawn) => number): string[] =>
  l.spawns.enemies.flatMap((e) => {
    const from = places(e).filter((q) => far(q, p) <= reach(e) && sees(ph, { x: q.x, y: q.y + eyeOf(e), z: q.z }, p));
    const d = Math.min(...from.map((q) => far(q, p)));
    return from.length ? [`${e.id} (${e.class ?? e.kind}) from ${d.toFixed(1)} m`] : [];
  });
const ground = (ph: PhysicsWorld, x: number, z: number): Vec3 => ({ x, y: ph.terrainHeight(x, z), z });
const FLAT = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** ground he can stand on: no steeper than he walks, room for his body, no water over his knees */
const standable = (ph: PhysicsWorld, p: Vec3): boolean => {
  const r = BODY_SIZE.player.radius;
  const w = ph.waterAt(p.x, p.z);
  return ph.terrain.normal(p.x, p.z).y >= FLAT && !(w && w.surfaceY - p.y > 0.5) && ph.isFree(box3(p.x - r, p.y + 0.45, p.z - r, p.x + r, p.y + BODY_SIZE.player.height, p.z + r));
};
const around = (c: XZ, reach: number, step = 1): XZ[] => {
  const out: XZ[] = [];
  const n = Math.floor(reach / step);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (Math.hypot(i, j) * step <= reach) out.push([c[0] + i * step, c[1] + j * step]);
  return out;
};
const inOval = (x: number, z: number, less = 0) => K.oval.some(([a, b, r]) => Math.hypot(x - a, z - b) < r - less);
const middle = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
const bars = (l: Level): Solid[] => l.barredGates!.filter((g) => g.id === SUMMER_TOWN.gates.main).flatMap((g) => g.bar.map((box, i): Solid => ({ id: 990_000 + i, box, material: 'wood', tag: 'gate-bar', slideTop: true })));
/** the level as one short number, to hold two builds side by side */
const print = (l: Level): string => {
  let h = 0x811c9dc5;
  const s = JSON.stringify(l);
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193) >>> 0;
  return `${h.toString(16)}, ${s.length} characters`;
};
const problems = (l: Level): string[] => {
  const P = JOURNEY_PARTS.get(l)!;
  return [...journeyProblems(l, P.legs.find((q) => q.leg === 2)!, P.ctx), ...barredGateProblems(l), ...shrineBarrierProblems(l)];
};

/** the three reds before the gate */
const REDS: readonly number[] = SUMMER_WOOD.camps.find((c) => c.key === K.reds.camp)!.who.map(([id]) => id);

describe('the switch', () => {
  for (const seed of SEEDS) it(`seed ${seed}, off: the level without the change, whole, whatever was built before it; the cache switch alone does nothing`, () => {
    const before = structuredClone(build(seed, { on: false }));
    build(seed);
    const after = build(seed, { on: false });
    expect(after).toEqual(before);
    expect(build(seed, { on: false, cache: false })).toEqual(before);
    // (printed: another checkout that prints the same built the same level, to the byte)
    console.log(`KEEPERS off, seed ${seed}: the level's print ${print(before)}`);
    const l = before;
    expect(l.spawns.enemies.filter((e) => [K.lieutenant.id, K.knight.id, K.sorcerer.id].includes(e.id as never))).toEqual([]);
    expect(him(l, K.lieutenant.takesThePlaceOf).class).toBe('bandit');
    expect((l.barredGates ?? []).some((g) => g.id === SUMMER_TOWN.gates.main)).toBe(false);
    expect((l.pickups ?? []).some((p) => p.id === K.cacheAt.id)).toBe(false);
    const s = l.checkpoints.find((c) => c.name === TOWN_FIGHTS.shrines.outside.name)!;
    expect((l.retiredShrines ?? []).some((r) => r.id === s.id), 'the shrine outside is retired').toBe(false); // (another leg may have retired one of its own)
    expect([s.pos.x, s.pos.z]).toEqual([...TOWN_FIGHTS.shrines.outside.at]);
  }, T);

  it("the cache's own switch takes the cache away and nothing else", () => {
    const { pickups: a, ...rest } = level(1);
    const { pickups: b, ...less } = level(1, { cache: false });
    expect(less).toEqual(rest);
    expect(a!.filter((p) => p.id !== K.cacheAt.id)).toEqual(b);
    expect(a!.length).toBe(b!.length + 1);
  }, T);

  it("nobody's group moves when the left path's four come in", () => {
    const groups = (l: Level) => [K.lieutenant.id, K.knight.id, 2046].map((id) => him(l, id).groupId);
    expect(groups(level(1, { four: true }))).toEqual(groups(level(1)));
  }, T);
});

for (const seed of SEEDS)
  describe(`the gate keepers, seed ${seed}`, () => {
    const name = `KEEPERS seed ${seed}`;

    it('the lieutenant leads the second camp, the knight stands alone; 2041 is gone, no id is used twice', () => {
      const l = level(seed);
      const [L, N] = [him(l, K.lieutenant.id), him(l, K.knight.id)];
      const group = (g: number) => l.spawns.enemies.filter((e) => e.groupId === g).map((e) => e.id).sort((a, b) => a - b);
      expect([L.class, L.pos.x, L.pos.z, L.groupId]).toEqual(['lieutenant', ...K.lieutenant.at, 211]);
      expect(group(L.groupId)).toEqual([2040, 2042, K.lieutenant.id]);
      expect([N.class, N.pos.x, N.pos.z, N.groupId]).toEqual(['heavy', ...K.knight.at, 217]);
      expect(group(N.groupId)).toEqual([K.knight.id]);
      expect([N.guardBox, N.ambush]).toEqual([undefined, undefined]);
      expect(N.yaw).toBeCloseTo(Math.atan2(K.knight.faces[0] - N.pos.x, K.knight.faces[1] - N.pos.z), 6);
      const was = level(seed, { on: false });
      // (his men are the men they were, and go home with him: his border is theirs; and the first camp's three have the same)
      for (const id of [2040, 2042, 2043, 2044, 2045]) expect(him(l, id)).toEqual({ ...him(was, id), letGo: { ...K.lieutenant.letGo } });
      expect(L.letGo).toEqual({ ...K.lieutenant.letGo });
      expect(l.spawns.enemies.some((e) => e.id === K.lieutenant.takesThePlaceOf)).toBe(false);
      expect(l.spawns.enemies.some((e) => e.id === K.sorcerer.id || e.groupId === K.sorcerer.group), 'the sorcerer is not built yet').toBe(false);
      for (const [what, ids] of Object.entries({
        enemies: l.spawns.enemies.map((e) => e.id), checkpoints: l.checkpoints.map((c) => c.id), solids: l.solids.map((s) => s.id), zones: l.zones.map((z) => z.id),
        decor: l.decor.map((d) => d.id), pickups: l.pickups!.map((p) => p.id), finds: l.finds!.map((f) => f.id), gates: l.barredGates!.map((g) => g.id),
      })) expect(new Set(ids).size, what).toBe(ids.length);
      // (whoever was there before and is no part of this stands where he stood)
      const rest = (q: Level) => q.spawns.enemies.filter((e) => ![2040, 2041, 2042, 2043, 2044, 2045, 2054, 2055, K.archer.id, ...REDS].includes(e.id)); // (the camps' men: compared above)
      expect(rest(l)).toEqual(rest(was));
      // (the three reds before the gate: the same men at the same posts, each now with the ground he keeps to; its edge and a blade's reach stay out of the shrine's 15 m)
      expect(REDS.length).toBe(3);
      for (const id of REDS) {
        const { guardBox: b, ...man } = him(l, id);
        const then = him(was, id);
        const to = K.reds.posts[id];
        expect([man.id, man.class, man.groupId, man.kind]).toEqual([then.id, then.class, then.groupId, then.kind]);
        expect([man.pos.x, man.pos.z]).toEqual(to ? [...to] : [then.pos.x, then.pos.z]);
        expect(Math.hypot(man.pos.x - then.pos.x, man.pos.z - then.pos.z), `${id}: moved by 4.2 m at most, 2046 by 5.5 (the user had the camp laid out anew)`).toBeLessThan(id === 2046 ? 5.5 : 4.2);
        expect([b!.min.x, b!.min.z, b!.max.x, b!.max.z]).toEqual([...K.reds.box]);
        expect(man.pos.x > b!.min.x + 0.5 && man.pos.x < b!.max.x - 0.5 && man.pos.z > b!.min.z + 0.5 && man.pos.z < b!.max.z - 0.5, `${id} inside his ground`).toBe(true);
        const [sx, sz] = K.shrine.at;
        expect(Math.hypot(Math.max(b!.min.x - sx, sx - b!.max.x, 0), Math.max(b!.min.z - sz, sz - b!.max.z, 0))).toBeGreaterThan(15 + 3);
      }
      // (but the rice camp's archer: a few metres back, out of reach of the shrine, on her stand as before, with her camp's fire in sight)
      const [now, then] = [him(l, K.archer.id), him(was, K.archer.id)];
      expect([now.pos.x, now.pos.z, now.groupId, now.class]).toEqual([...K.archer.at, then.groupId, then.class]);
      const fire = TOWN_FIGHTS.camp.fire;
      const ph = new PhysicsWorld(l);
      expect(ph.lineOfSight({ ...now.pos, y: now.pos.y + NINJA.eyeHeight }, { ...ground(ph, fire[0], fire[1]), y: ph.terrainHeight(fire[0], fire[1]) + 1.2 }), 'her camp in sight').toBe(true);
    }, T);

    // THE CAMP OUTSIDE THE GATE (the user, 2026-12-23: "smooth out this area and make it a proper camp outside the gate, and make the path more smooth, carve into the
    // valley side so its not ramping up"): a level floor from the road to the rock, and the road level beside it as far as the bridge's foot
    it('the camp outside the gate and the road beside it are level, the fire has room, two men by it', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const [x0, z0, x1, z1] = K.reds.box;
      const hs: number[] = [];
      for (let x = x0 + 0.5; x <= x1 - 4; x += 0.5) for (let z = z0 + 0.5; z <= z1; z += 0.5) hs.push(ph.terrainHeight(x, z));
      const way = l.paths!.find((p) => p.id === 'town-road')!.points.filter((p) => p.x < -57.5 && p.z > z0 && p.z < 137.5).map((p) => ph.terrainHeight(p.x, p.z));
      const fire = l.decor.find((d) => d.kind === 'campfire' && d.tag === 'camp-ninja')!.pos;
      const off = (b: Box3) => Math.hypot(Math.max(b.min.x - fire.x, fire.x - b.max.x, 0), Math.max(b.min.z - fire.z, fire.z - b.max.z, 0));
      const near = Math.min(...l.solids.filter((s) => s.box.max.y > fire.y + 0.3 && s.box.min.y < fire.y + 2).map((s) => off(s.box)));
      const men = REDS.map((id) => him(l, id).pos).map((p) => Math.hypot(p.x - fire.x, p.z - fire.z));
      const say = (a: number[]) => `${Math.min(...a).toFixed(2)} to ${Math.max(...a).toFixed(2)}`;
      console.log(`KEEPERS seed ${seed}, the camp outside the gate: the floor ${say(hs)}, the road beside it ${say(way)}; the nearest solid ${near.toFixed(1)} m from the fire; men ${men.map((d) => d.toFixed(1)).join(' ')} m from it`);
      expect(Math.max(...hs) - Math.min(...hs), 'the floor').toBeLessThan(0.35);
      expect(Math.max(...way) - Math.min(...way), 'the road').toBeLessThan(0.35);
      expect(near).toBeGreaterThan(3);
      expect(men.filter((d) => d < 3.2).length).toBe(2);
    }, T);

    it("from inside the gate nobody sees any of the three reds' ground, on the built level", () => {
      const l = structuredClone(level(seed));
      const M = SUMMER_TOWN.main;
      const bar = l.barredGates!.find((g) => g.id === SUMMER_TOWN.gates.main)!.bar;
      const mid = (a: number, b: number) => (a + b) / 2;
      l.solids = l.solids.filter(({ box: b }) => !bar.some((q) => mid(b.min.x, b.max.x) > q.min.x && mid(b.min.x, b.max.x) < q.max.x && mid(b.min.y, b.max.y) > q.min.y && mid(b.min.y, b.max.y) < q.max.y && mid(b.min.z, b.max.z) > q.min.z && mid(b.min.z, b.max.z) < q.max.z));
      const ph = new PhysicsWorld(l); // (the gate stands open)
      const [x0, z0, x1, z1] = K.reds.box;
      const own: { x: number; y: number; z: number }[] = REDS.map((id) => ({ ...him(l, id).pos }));
      for (let x = x0 + 0.5; x < K.reds.stacks.x[0] - 0.3; x += 1.5) for (let z = z0 + 0.5; z < z1; z += 1.5) own.push(ground(ph, x, z));
      for (let z = z0 + 0.3; z < z1; z += 0.75) own.push(ground(ph, Math.min(x1, K.reds.stacks.x[0]) - 0.35, z));
      const [sees, shed]: string[][] = [[], []];
      let places = 0;
      for (let x = M.x + 1; x <= -10; x += 0.5) for (let z = 127; z <= 156; z += 0.5) {
        // (every floor he can stand on there, the houses' and the bridge's too)
        for (const [top, sheds] of new Map([24, 30, 40].map((from) => { const g = ph.groundHeight(x, z, from); return [g.y, g.solid?.slideTop === true] as const; }))) {
          if (top > M.head) continue; // (the tops of the town wall and its towers: nobody gets up there, Movement Audit 2026-12-22)
          if (!ph.isFree(box3(x - 0.35, top + 0.1, z - 0.35, x + 0.35, top + 1.7, z + 0.35))) continue;
          places++;
          const hand = { x, y: top + 1.1, z };
          const what = own.find((q) => ph.lineOfSight(hand, { ...q, y: q.y + 1 }));
          // (a top that sheds him is no place to stand; what he can do while he slides or hops on it is played: summerKeepers.played, THE ROOFS. The Mechanics Lead, 2026-12-23)
          if (what) (sheds ? shed : sees).push(`(${x}, ${z}) at ${top.toFixed(1)}: (${what.x.toFixed(1)}, ${what.z.toFixed(1)})`);
        }
      }
      console.log(`KEEPERS seed ${seed}, the three reds' ground, ${own.length} spots of it: seen from ${sees.length} of ${places} places inside the gate${sees.length ? `: ${sees.slice(0, 12).join('; ')}` : ''}; and from ${shed.length} on tops that shed him${shed.length ? `: ${shed.slice(0, 6).join('; ')}` : ''}`);
      expect(places).toBeGreaterThan(1000);
      expect(sees).toEqual([]);
    }, T);

    it('the gate: one bar that closes the gateway, held by exactly these two', () => {
      const l = level(seed);
      const mine = l.barredGates!.filter((g) => g.id === SUMMER_TOWN.gates.main);
      expect(mine.length).toBe(1);
      const g = mine[0];
      expect([g.bar.length, g.keepers, g.only, g.groups, g.shutsBehind]).toEqual([1, true, [K.lieutenant.id, K.knight.id], [211, 217], undefined]);
      for (const id of g.only!) {
        const p = him(l, id).pos;
        expect(p.x > g.court.min.x && p.x < g.court.max.x && p.y > g.court.min.y && p.y < g.court.max.y && p.z > g.court.min.z && p.z < g.court.max.z, `${id}'s post in the court`).toBe(true);
      }
      // every line through the gateway, 0.1 m apart, 0.3 m past the bar on all four sides
      const M = SUMMER_TOWN.main;
      const holes = (solids: Solid[]) => {
        const ph = new PhysicsWorld({ ...l, solids });
        const out: string[] = [];
        for (let z = M.z0 - 0.3; z <= M.z1 + 0.3 + 1e-9; z += 0.1) for (let y = SUMMER_TOWN.bridge.top - 0.3; y <= M.head + 0.3 + 1e-9; y += 0.1) if (ph.lineOfSight({ x: M.x - 0.6, y, z }, { x: M.x + 0.6, y, z })) out.push(`z ${z.toFixed(1)} y ${y.toFixed(1)}`);
        return out;
      };
      const [open, shut] = [holes(l.solids), holes([...l.solids, ...bars(l)])];
      console.log(`${name}, the gate: ${open.length} lines through the open gateway, ${shut.length} through the shut one`);
      expect(open.length).toBeGreaterThan(100);
      expect(shut).toEqual([]);
    }, T);

    it("the level's own validators report nothing new", () => {
      const was = new Set(problems(level(seed, { on: false })));
      const fresh = problems(level(seed)).filter((p) => !was.has(p));
      console.log([`${name}, the validators: ${fresh.length} new`, ...fresh.map((p) => `KEEPERS   ${p}`)].join('\n'));
      expect(fresh).toEqual([]);
    }, T);

    it('the clearing, a dead end in the wood (the user): 14.5 m from the knight; trees all round the find but for its trail; no slow growth in it or round him, unbroken behind it', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const edge = Math.min(...K.oval.map(([x, z, r]) => far(xz(K.knight.at), { x, z }) - r));
      const trunks = l.solids.filter((s) => s.tag === 'trunk').map((s) => ({ ...middle(s), r: (s.box.max.x - s.box.min.x) / 2 }));
      // the trail and the find itself are clear of every trunk's bark
      const off = (q: { x: number; z: number }) => Math.min(...K.find.slice(1).map(([bx, bz], k) => {
        const [ax, az] = K.find[k];
        const u = Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        return Math.hypot(q.x - ax - (bx - ax) * u, q.z - az - (bz - az) * u);
      }));
      const find = xz(K.find[K.find.length - 1]);
      // (the wood's own rule for every tree, 1.8 m from the trail's middle to a trunk's; a rounded box may shift that by a hair)
      expect(trunks.filter((t) => off(t) < 1.75).map(say), 'trunks on the trail').toEqual([]);
      expect(trunks.filter((t) => far(t, find) < 3 + t.r).map(say), 'trunks at the find').toEqual([]);
      // the horseshoe: seen from the find, the trail is the only opening
      const [px, pz] = K.find[K.find.length - 2];
      const turn = (x: number, z: number) => ((((Math.atan2(z - find.z, x - find.x) - Math.atan2(pz - find.z, px - find.x)) * 180) / Math.PI) + 360) % 360;
      const near = trunks.filter((t) => far(t, find) < 10).map((t) => turn(t.x, t.z)).sort((a, b) => a - b);
      const wide = Math.max(...near.slice(1).map((a, k) => a - near[k]));
      const mouth = near[0] + 360 - near[near.length - 1];
      console.log(`${name}, the dead end: ${near.length} trunks within 10 m of the find; the widest gap beside the trail's ${wide.toFixed(0)} deg, the trail's own ${mouth.toFixed(0)} deg`);
      expect(near.length).toBeGreaterThanOrEqual(8);
      expect(wide, 'a second opening').toBeLessThanOrEqual(45);
      // none helps him up: away from the village's wall, and all of them shed him
      const [bx0, bz0, bx1, bz1] = K.deadEnd.box;
      // (the old clearing kept every trunk's middle 0.5 m outside its rings, so whatever stands within that is one of these)
      const mine = l.solids.filter((s) => s.tag === 'trunk' && inOval(middle(s).x, middle(s).z, -0.45) && middle(s).x > bx0 && middle(s).x < bx1 && middle(s).z > bz0 && middle(s).z < bz1);
      const walls = l.solids.filter((s) => s.tag === 'town-wall');
      const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(b.box.min.x - a.box.max.x, a.box.min.x - b.box.max.x, 0), Math.max(b.box.min.z - a.box.max.z, a.box.min.z - b.box.max.z, 0));
      expect(walls.length).toBeGreaterThan(0);
      expect(mine.length).toBeGreaterThanOrEqual(8);
      expect(mine.filter((s) => walls.some((w) => gap(s, w) < 5)).map((s) => say(middle(s))), 'trunks at the wall').toEqual([]);
      expect(mine.filter((s) => s.climbable !== false || !s.slideTop).map((s) => say(middle(s))), 'trunks that hold him').toEqual([]);
      expect(trunks.filter((t) => far(t, xz(K.knight.at)) < K.knight.clear + t.r).map(say), 'trunks round the knight').toEqual([]);
      const deep = (x: number, z: number) => denseDepth({ level: l, physics: ph }, ground(ph, x, z)) > 0;
      const slow = [...around(K.knight.at, K.knight.clear - 0.05, 0.5), ...around([43, 73], 11, 0.5).filter(([x, z]) => inOval(x, z) && z < 79.4)].filter(([x, z]) => deep(x, z));
      expect(slow.map((p) => say(xz(p))), 'growth in the open').toEqual([]);
      const gaps: string[] = [];
      for (let x = 34.5; x <= 52.5; x += 0.5) for (let z = 79.75; z <= 82.75; z += 0.5) if (!deep(x, z)) gaps.push(say({ x, z }));
      expect(gaps, 'gaps in the growth under the wall').toEqual([]);
      const heights = around(K.find[K.find.length - 1], 7).map(([x, z]) => ph.terrainHeight(x, z));
      console.log(`${name}, the clearing: its edge ${edge.toFixed(1)} m from the knight; the ground within 7 m of the find from ${Math.min(...heights).toFixed(2)} to ${Math.max(...heights).toFixed(2)}`);
      expect(edge).toBeGreaterThanOrEqual(14.5);
    }, T);

    it("the sorcerer's place is hidden from everywhere within 14 m of the knight", () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const eye = ground(ph, ...K.sorcerer.at);
      eye.y += NINJA.eyeHeight;
      const at = around(K.knight.at, 14).map(([x, z]) => ground(ph, x, z)).filter((p) => standable(ph, p));
      const seen = at.filter((p) => sees(ph, eye, p));
      const fork = ground(ph, ...K.find[0]);
      const find = l.finds!.find((f) => f.id === SUMMER_WOOD.findId)!.pos;
      console.log(`${name}, the sorcerer's place: in sight from ${seen.length} of ${at.length} places within 14 m of the knight: ${seen.map(say).join(' ') || 'none'}; the find's glint ${ph.lineOfSight({ ...fork, y: fork.y + 1.55 }, { ...find, y: find.y + 0.6 }) ? 'seen' : 'hidden'} from the fork`);
      expect(seen.map(say)).toEqual([]);
    }, T);

    it("the knight's ground: far from the second sentry's round, no deep water, nothing to stand on over either keeper", () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const Q = SUMMER_WOOD.quiet.second.round;
      const round = Q.slice(1).flatMap((b, k) => Array.from({ length: 21 }, (_, i) => ({ x: Q[k][0] + ((b[0] - Q[k][0]) * i) / 20, z: Q[k][1] + ((b[1] - Q[k][1]) * i) / 20 })));
      const near = Math.min(...round.map((p) => far(p, xz(K.knight.at))));
      const wet = around(K.knight.at, 14, 0.5).filter(([x, z]) => { const w = ph.waterAt(x, z); return !!w && w.surfaceY - ph.terrainHeight(x, z) > 0.9; });
      const high: string[] = [];
      for (const id of [K.lieutenant.id, K.knight.id]) {
        const p = him(l, id).pos;
        for (const s of l.solids) {
          const d = Math.hypot(Math.max(s.box.min.x - p.x, p.x - s.box.max.x, 0), Math.max(s.box.min.z - p.z, p.z - s.box.max.z, 0));
          if (s.slideTop || d > 26 || s.box.max.y <= p.y + 1.6) continue;
          // (from its top he must have a line to him: the village's roofs stand behind its wall)
          const m = middle(s);
          const tops = [0.05, 0.5, 0.95].flatMap((u) => [0.05, 0.5, 0.95].map((v) => ({ x: s.box.min.x + (s.box.max.x - s.box.min.x) * u, y: s.box.max.y + 1.5, z: s.box.min.z + (s.box.max.z - s.box.min.z) * v })));
          if (tops.some((q) => ph.lineOfSight(q, { x: p.x, y: p.y + 1.1, z: p.z }))) high.push(`${s.tag ?? s.material} ${s.id} at ${say(m)}, ${(s.box.max.y - p.y).toFixed(1)} m over ${id}`);
        }
        // (the hills themselves are printed: they are nothing anybody put there)
        const hill = around([p.x, p.z], 26).map(([x, z]) => ground(ph, x, z)).filter((q) => q.y > p.y + 1.6 && standable(ph, q));
        const top = hill.reduce((m, q) => Math.max(m, q.y - p.y), 0);
        console.log(`${name}, over ${id}: ${hill.length} square metres of standing ground more than 1.6 m higher within 26 m${hill.length ? `, up to ${top.toFixed(1)} m` : ''}`);
      }
      console.log(`${name}, the knight: ${near.toFixed(1)} m from the second sentry's round`);
      expect(near).toBeGreaterThanOrEqual(14);
      expect(wet.map((p) => say(xz(p))), 'water over 0.9 m').toEqual([]);
      expect(high).toEqual([]);
    }, T);

    it('the shrine: a new id, nine as before, the old one retired to a shrine before the gate; behind the bar, out of reach', () => {
      const l = level(seed);
      const was = level(seed, { on: false });
      const old = was.checkpoints.find((c) => c.name === TOWN_FIGHTS.shrines.outside.name)!;
      const c = l.checkpoints.find((q) => q.id === K.shrine.id)!;
      expect([c.name, c.pos.x, c.pos.z, c.shrine, c.leg]).toEqual([K.shrine.name, ...K.shrine.at, true, 2]);
      expect(was.checkpoints.some((q) => q.id === K.shrine.id)).toBe(false);
      expect(l.checkpoints.some((q) => q.id === old.id)).toBe(false);
      const shrines = (q: Level) => q.checkpoints.filter((p) => p.shrine).length;
      expect(shrines(l)).toBe(shrines(was));
      expect(l.checkpoints.indexOf(c), 'its place in the order').toBe(was.checkpoints.indexOf(old));
      const to = retiredTo(l, old.id);
      const before = l.checkpoints.find((q) => q.id === to);
      expect([before?.shrine, l.checkpoints.indexOf(before!) < l.checkpoints.indexOf(c), before!.pos.z < SUMMER_TOWN.main.z0]).toEqual([true, true, true]);
      console.log(`${name}, the shrine: ${shrines(l)} shrines; ${old.id} is retired to ${to} '${before!.name}' at ${say(before!.pos)}; '${c.name}' is the name of ${l.checkpoints.filter((q) => q.name === c.name).map((q) => q.id).join(' and ')}`);

      // on foot from the red gate: every place he can walk to and back, with the bar and without it
      const from = SUMMER_WOOD.sight.from;
      const zone = c.activateZones![0];
      const goals: Vec3[] = [c.pos, { x: (zone.min.x + zone.max.x) / 2, y: SUMMER_TOWN.bridge.top, z: (zone.min.z + zone.max.z) / 2 }];
      const reach = (solids: Solid[]) => {
        const ph = new PhysicsWorld({ ...l, solids });
        const w = new WalkAreas(ph, [box3(-95, 5, -14, 62, 60, 146.5)]);
        const start = new Set(w.at(ground(ph, ...from)));
        expect(start.size, 'the red gate stands on searched ground').toBeGreaterThan(0);
        return goals.map((p) => w.at(p).some((a) => start.has(a)));
      };
      expect(reach(l.solids), 'the gate open: the shrine and its zone').toEqual([true, true]);
      expect(reach([...l.solids, ...bars(l)]), 'the gate shut').toEqual([false, false]);
      const M = SUMMER_TOWN.main;
      expect(zone.min.x, 'the zone wholly behind the bar').toBeGreaterThan(M.x + K.gate.bar + BODY_SIZE.player.radius);
    }, T);

    it('the shrine: who has a clear line to it', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const c = l.checkpoints.find((q) => q.id === K.shrine.id)!;
      const reach = (e: EnemySpawn) => (e.class === 'archer' ? 44 : (e.class as string) === 'sorcerer' ? 60 : 30);
      const at = watchers(l, ph, c.pos, reach);
      const round = around(K.shrine.at, 3, 0.5).map(([x, z]) => ({ x, y: ph.groundHeight(x, z, c.pos.y + 1).y, z }));
      const archers = l.spawns.enemies.filter((e) => e.class === 'archer');
      const near = archers.flatMap((e) => { const p = round.filter((q) => places(e).some((v) => far(v, q) <= 44 && sees(ph, { x: v.x, y: v.y + eyeOf(e), z: v.z }, q))); return p.length ? [`${e.id}: ${p.length} of ${round.length} places, ${say(p[0])} first`] : []; });
      // (nobody stands on the village's bridge house: the sorcerer's PLACE there is asked, and printed)
      const S = TOWN_FIGHTS.sorcerer;
      const roof = l.solids.filter((s) => s.box.min.x < S.at[0] && s.box.max.x > S.at[0] && s.box.min.z < S.at[1] && s.box.max.z > S.at[1]).reduce((m, s) => Math.max(m, s.box.max.y), ph.terrainHeight(...S.at));
      const his = { x: S.at[0], y: roof + S.over + NINJA.eyeHeight, z: S.at[1] };
      console.log(`${name}, a clear line to the shrine: ${at.join(', ') || 'nobody'}; to within 3 m of it, archers: ${near.join('; ') || 'none'}; the place of the sorcerer on the bridge house, ${far(his, c.pos).toFixed(1)} m off: ${sees(ph, his, c.pos) ? 'A CLEAR LINE' : 'none'}`);
      expect(at).toEqual([]);
      expect(near).toEqual([]);
    }, T);

    it('the ink cache lies in the open, on the ground, beside the road; nobody near sees him at it; the stepping stones are out of every bow', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const p = l.pickups!.find((q) => q.id === K.cacheAt.id)!;
      expect([p.kind, p.pos.x, p.pos.z]).toEqual(['pip', ...K.cacheAt.at]);
      expect(Math.abs(ph.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.3).y - p.pos.y)).toBeLessThan(0.05);
      expect(standable(ph, p.pos)).toBe(true);
      expect(denseDepth({ level: l, physics: ph }, p.pos)).toBe(0);
      const by = watchers(l, ph, p.pos, () => 15);
      const stones = l.solids.filter((s) => s.tag === 'stepping-stone' && s.box.min.z > SUMMER_WOOD.stones.z0 - 1 && s.box.max.z < 101 && s.box.max.x < -20);
      expect(stones.length).toBeGreaterThan(5);
      const shot = stones.flatMap((s) => watchers(l, ph, { ...middle(s), y: s.box.max.y }, (e) => (e.class === 'archer' ? 44 : 0)).map((w) => `${w} at ${say(middle(s))}`));
      console.log(`${name}, the cache: ${by.join(', ') || 'nobody'} within 15 m sees it; the ${stones.length} stones: ${shot.join(', ') || 'no archer'}`);
      expect(by).toEqual([]);
      expect(shot).toEqual([]);
    }, T);

    it('printed only: from where on the far bank a man standing has a clear line to the lieutenant, within 40 m', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const e = him(l, K.lieutenant.id);
      const chest = { x: e.pos.x, y: e.pos.y + 1.1, z: e.pos.z };
      const over = (p: Vec3) => { for (let t = 0.02; t < 1; t += 0.02) if (ph.waterAt(p.x + (chest.x - p.x) * t, p.z + (chest.z - p.z) * t)) return true; return false; };
      const from = around(K.lieutenant.at, 40).filter(([x]) => x > e.pos.x).map(([x, z]) => ground(ph, Math.round(x), Math.round(z)))
        .filter((p) => far(p, e.pos) <= 40 && standable(ph, p) && !ph.waterAt(p.x, p.z) && over(p) && ph.lineOfSight({ x: p.x, y: p.y + 1.5, z: p.z }, chest));
      console.log(`${name}, a clear line to the lieutenant from the far bank: ${from.length} places: ${from.map((p) => `${say(p)} ${far(p, e.pos).toFixed(0)} m`).join(', ') || 'none'}`);
    }, T);
  });
