// THE GARRISON's POSTS on the built journey (seed 1, the seed the game ships), as the Garden of the Four Seasons left it (the garden's own people:
// `courtKeepers.test.ts`, `gardenGroups.test.ts`): the 25 are all there and nothing else moved; every
// post stands on the floor of its own space with its body clear; the gates' floor groups are inside the courts that count them and
// the archers are not; the white assassins' groups agree on their arming and leash; the shrines' 16 m and the Shogun's hall are kept.
import { beforeAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createCombatKit } from '../../../mechanics/combat';
import type { ProjectileLike } from '../../../core/contract';
import { ABILITY, COMBAT, HEAVY } from '../../../mechanics/shared/tuning';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildAscent } from '../../ascent/build';
import { buildJourney } from '../../ascent/journey';
import { GATEKEEPERS } from '../gatekeepers';
import { STRETCH_OF } from '../../stretch';
import { GARRISON, placeGarrison, REPOSTED, RETIRED, RISERS, WAITERS } from './garrison';
import { FORECOURT } from './forecourt';
import { COURT_POSTS } from './courtKeepers';
import { GARDEN_PLAN } from './gardenPlan';
import { fortGraph, palaceLift, type FortSpace } from './graph';
import { asBuilt } from './lift.testkit';
import { HALL_FIRST, hallIsFirst } from './hallIsFirst';
import { PALACE_STAGES } from './palace';
import { shrinesOf } from './shrines';
import { courtStands } from './templeCourt';

const T = { timeout: 1_800_000 };
/** the ground kept clear of posts round each of the palace's resume shrines (the lead's limit; no post is excepted any more: the Forecourt shrine stands at the great stair's head now) */
const SHRINE_CLEAR = 16;
/** the garrison's groups, and the one group of the garden's eight, whom `placeGarrison` posts as well */
const inGarrison = (e: EnemySpawn) => e.groupId >= 500 && e.groupId <= 522, GARDEN_EIGHT = COURT_POSTS[0].group, inGarden = (e: EnemySpawn) => e.groupId === GARDEN_EIGHT;

const POSTS = [REPOSTED, ...GARRISON];
const inXZ = (p: { x: number; z: number }, b: Box3) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
const inBox = (p: { x: number; y: number; z: number }, b: Box3) => inXZ(p, b) && p.y >= b.min.y && p.y <= b.max.y;
const inSpace = (p: { x: number; y: number; z: number }, s: FortSpace) => (s.parts ?? [s.box]).some((b) => inBox(p, b));
const at = (e: EnemySpawn) => `${e.id} ${e.class} (${e.pos.x}, ${e.pos.y.toFixed(2)}, ${e.pos.z})`;
/** the journey with the build's own call of `placeGarrison` off */
const withoutGarrison = (): Level => {
  PALACE_STAGES.garrison = false;
  try { return buildJourney(1); } finally { PALACE_STAGES.garrison = true; }
};
/** a copy with every height in it (each number called y) put up by `dy`, as the valley's lift does it */
const raised = <V,>(v: V, dy: number): V => {
  const go = (q: unknown, k = ''): unknown => (typeof q === 'number' ? (k === 'y' ? q + dy : q) : Array.isArray(q) ? q.map((e) => go(e)) : q && typeof q === 'object' ? Object.fromEntries(Object.entries(q).map(([a, b]) => [a, go(b, a)])) : q);
  return go(v) as V;
};

describe("the palace fortress's garrison (seed 1)", () => {
  /** `up`: the valley's lift; `bare`: the same level without its garrison */
  let L: Level, up: number, bare: Level, before: EnemySpawn[], ours: EnemySpawn[], ph: PhysicsWorld, space: Map<string, FortSpace>;
  beforeAll(() => {
    // (the garrison is the build's own: `placeGarrison` works at the heights the palace is built at, so on the finished level it comes too
    // late. The first row posts it by hand before the lift, and compares)
    L = buildJourney(1);
    up = palaceLift(L);
    bare = withoutGarrison();
    before = structuredClone(bare.spawns.enemies);
    expect(courtStands(L), 'the garden is built').toBe(true);
    ours = L.spawns.enemies.filter(inGarrison);
    ph = new PhysicsWorld(L);
    space = new Map(fortGraph(L).spaces.map((s) => [s.id, s]));
  }, T.timeout);

  it('25 spawns by class; ids unique; 2210 and 2211 gone; every other spawn untouched; a second call changes nothing', T, () => {
    const count: Record<string, number> = {};
    for (const e of ours) count[e.class ?? 'blade'] = (count[e.class ?? 'blade'] ?? 0) + 1;
    expect(before.some((e) => inGarrison(e) || inGarden(e))).toBe(false);
    for (const id of [2212, ...RETIRED]) expect(before.some((e) => e.id === id)).toBe(true);
    // (posted by hand on the level at its own heights, then put up by the lift; everything else in the list, and its order, from the lifted one)
    const low = asBuilt(withoutGarrison);
    placeGarrison(low);
    placeGarrison(bare);
    const byHand = new Map(low.spawns.enemies.filter((e) => inGarrison(e) || inGarden(e)).map((e) => [e.id, raised(e, up)]));
    // (the four gatekeepers at the stables join a level last, after the lift: in the build behind the palace's, on the level posted by hand before them. So they are
    // compared by themselves, and everybody else in the list's own order. So do the maple den's three keepers and its two scouts, groups 271 to 273,
    // the campfire's three, group 345, the graveyard's mourners, group 7701, and the Watch's eighteen, group 245)
    const LATE = new Set([GATEKEEPERS.group, 271, 272, 273, 345, 7701, 245]), four = (es: EnemySpawn[]) => es.filter((e) => LATE.has(e.groupId)), rest = (es: EnemySpawn[]) => es.filter((e) => !LATE.has(e.groupId));
    expect(rest(L.spawns.enemies), 'the build posts the same garrison').toEqual(rest(bare.spawns.enemies).map((e) => byHand.get(e.id) ?? e));
    expect(four(L.spawns.enemies), 'the four gatekeepers, the den\'s five, the campfire\'s three and the Watch\'s eighteen are the same').toEqual(four(bare.spawns.enemies));
    expect(ours.length).toBe(25);
    expect(count).toEqual({ blade: 16, heavy: 2, archer: 2, phantom: 5 });
    expect(ours.every((e) => e.kind === 'ninja' && e.leg === 4)).toBe(true);
    const ids = L.spawns.enemies.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...RETIRED, 3003, 3022, 3039]) expect(ids).not.toContain(id);
    expect(ours.map((e) => e.id).sort((a, b) => a - b)).toEqual([2212, 3000, 3001, 3002, 3004, 3005, 3006, 3007, 3008, 3009, 3010, 3011, 3012, 3013, 3020, 3021, 3033, 3034, 3035, 3036, 3037, 3044, 3045, 3048, 3049]);
    // (whoever stood in what the garden took is posted nowhere: the old garden's, the stair's, the alleys', the last stairwell's, the upper ward's and the yard's)
    for (const g of [505, 506, 507, 509, 510, 511, 512, 516, 517, 519, 522]) expect(L.spawns.enemies.filter((e) => e.groupId === g).map((e) => e.id), `group ${g}`).toEqual([]);
    const mine = new Set([...ours, ...L.spawns.enemies.filter(inGarden)].map((e) => e.id));
    const others = (es: EnemySpawn[]) => es.filter((e) => !mine.has(e.id) && !RETIRED.includes(e.id));
    // (the Shogun's first stage has a tenth more health — he alone, and nothing else of his changed)
    const boss = L.forts.find((f) => f.id === 4)!.bossSpawnId;
    expect(L.spawns.enemies.filter((e) => e.stage1HpMul !== undefined).map((e) => [e.id, e.stage1HpMul])).toEqual([[boss, 1.1]]);
    expect(others(L.spawns.enemies)).toEqual(others(before).map((e) => (e.id === boss ? { ...e, stage1HpMul: 1.1 } : e)));
    expect(ours.find((e) => e.id === 2212)!.patrol).toBeUndefined();
    // (the stretch's record lists every one of them, so its own test can count them)
    const recs = (STRETCH_OF.get(L)!.replaced ?? []).filter((r) => r.kind === 'enemy' && r.by === 'the palace');
    expect([recs.filter((r) => r.added).length, recs.filter((r) => r.removed).map((r) => r.id), recs.filter((r) => !r.added && !r.removed).map((r) => r.id)]).toEqual([24 + COURT_POSTS.length, [2210, 2211], [2212, boss]]);
    const once = structuredClone(L.spawns.enemies);
    placeGarrison(L);
    expect(L.spawns.enemies).toEqual(once);
  });

  it('every post stands on its floor, clear of solids, on no slide-off top, inside its own space', T, () => {
    const bad: string[] = [];
    for (const e of ours) {
      const heavy = e.class === 'heavy', r = heavy ? HEAVY.radius : 0.35, h = heavy ? HEAVY.height : 1.7, { x, y, z } = e.pos;
      const under = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * 0.9 * r, z + j * 0.9 * r, y + 0.1));
      const top = Math.max(...under.map((g) => g.y));
      if (Math.abs(top - y) > 0.02) bad.push(`${at(e)}: its floor is at ${top.toFixed(3)}`);
      if (under.some((g) => isUnstandableTop(g.solid))) bad.push(`${at(e)}: on a slide-off top`);
      if (!ph.isFree({ min: { x: x - r, y: y + 0.001, z: z - r }, max: { x: x + r, y: y + 0.001 + h, z: z + r } })) bad.push(`${at(e)}: its body is in a solid`);
      const p = POSTS.find((q) => q.id === e.id)!, s = space.get(p.space)!;
      if (!inSpace(e.pos, s)) bad.push(`${at(e)}: outside ${s.id}`);
    }
    expect(bad).toEqual([]);
  });

  it("the gates' floor groups stand inside the court that counts them; the gallery's archers in none", T, () => {
    const courts: Record<string, number[]> = { K0: [500], KD: [501, 502], K3: [503], HALL: [508, 521], K8: [513, 514] };
    const bad: string[] = [];
    for (const [id, groups] of Object.entries(courts)) for (const e of ours) if (groups.includes(e.groupId) && !inBox(e.pos, space.get(id)!.box)) bad.push(`${at(e)}: outside ${id}'s court box`);
    // (and the level's own gate records, for whichever of these groups they count)
    for (const g of L.barredGates ?? []) for (const e of ours) if (g.groups.includes(e.groupId) && !inBox(e.pos, g.court)) bad.push(`${at(e)}: outside gate ${g.id}'s court`);
    for (const e of ours) if (e.groupId === 504) {
      for (const id of Object.keys(courts)) if (inBox(e.pos, space.get(id)!.box)) bad.push(`${at(e)}: a walk post inside ${id}'s court box`);
      for (const g of L.barredGates ?? []) if (inBox(e.pos, g.court) || g.groups.includes(e.groupId)) bad.push(`${at(e)}: a walk post counted by gate ${g.id}`);
    }
    // (no hidden red in a court with a barred gate: one never found would hold the gate shut. Held for the whole fortress; the
    // waiting heavy stands in plain sight and rises at his gate's call)
    for (const e of ours) if (e.class !== 'phantom' && e.ambush && !(e.class === 'heavy' && WAITERS[e.id])) bad.push(`${at(e)}: hidden in a barred court`);
    expect(bad).toEqual([]);
  });

  it('the waiting heavy: 3020 after the hall\'s red; at his post, in his own space, no red\'s post within 6 m of him', T, () => {
    const by = (id: number) => ours.find((e) => e.id === id)!;
    expect(ours.filter((e) => e.class === 'heavy' && e.ambush).map((e) => e.id)).toEqual([3020]);
    for (const id of [3020]) {
      const e = by(id), a = e.ambush!, w = WAITERS[id];
      expect(a.unseen ?? false).toBe(false); // (seen from the start: a sequence, not a trap)
      // (with the hall before the lane 3020's ground ends at the wall across it)
      const own = id === HALL_FIRST.heavy.id && hallIsFirst(L) ? { ...w.leash, max: { ...w.leash.max, z: HALL_FIRST.heavy.to } } : w.leash;
      expect(a.leash).toEqual(raised(own, up));
      expect(inXZ(e.pos, a.leash!), at(e)).toBe(true);
      expect(Math.abs(e.pos.y - a.at.y)).toBeLessThanOrEqual(3);
    }
    expect(by(3020).ambush!.armAfter).toEqual([508]);
    expect(ours.filter((e) => e.groupId === 521).map((e) => e.id)).toEqual([3020]); // (his own group: his reds' shout never raises him)
    expect(ours.filter((e) => e.groupId === 508).map((e) => e.id)).toEqual([3021]);
    // (his circle covers the hall's whole floor: once the reds are dead he comes, wherever the player stands in it)
    const a = by(3020).ambush!, l = a.leash!;
    for (const x of [l.min.x, l.max.x]) for (const z of [l.min.z, l.max.z]) expect(Math.hypot(x - a.at.x, z - a.at.z)).toBeLessThanOrEqual(a.radius);
    for (const r of [3021]) expect(Math.hypot(by(r).pos.x - by(3020).pos.x, by(r).pos.z - by(3020).pos.z), `red ${r}`).toBeGreaterThan(6);
    // (a red's shout and the gate's alarm carry the same reason: only his own group keeps the reds' first shout from raising him)
    for (const id of [3020]) expect(L.spawns.enemies.filter((e) => e.groupId === by(id).groupId && !e.ambush).map((e) => e.id), `not waiting, in ${id}'s group`).toEqual([]);
  });

  it('no court white’s post stands where a moving solid of the palace ever is (gate bars, the doors, their wards), seeds 1 to 3', T, () => {
    // A withdrawn white has no body and its position is its post. A solid over that point would make the gate take it for stuck and stop
    // counting it (the boss reviewer's staged case: a gate open with its enemy alive). Every solid that comes or goes is tried at every
    // point of its travel: a bar or a leaf from its place up to twice its height, or aside by its own width, with half a metre round it
    for (const seed of [1, 2, 3]) {
      const L = buildJourney(seed), bad: string[] = [];
      const moving: [string, Box3][] = [
        ...(L.barredGates ?? []).flatMap((g) => g.bar.map((b): [string, Box3] => [`gate ${g.id}'s bar`, b])),
        ...L.forts.flatMap((f): [string, Box3][] => [...(f.gate ? [[`fort ${f.id}'s doors`, f.gate] as [string, Box3]] : []), ...(f.wards ?? []).map((b): [string, Box3] => [`fort ${f.id}'s ward`, b])]),
      ];
      expect(moving.length).toBeGreaterThan(10);
      const whites = L.spawns.enemies.filter((e) => e.class === 'phantom' && e.ambush?.leash);
      expect(whites.map((e) => e.id)).toEqual([3007, 3008, 3035, 3036, 3037]);
      for (const e of whites) for (const [name, b] of moving) {
        const w = b.max.x - b.min.x, d = b.max.z - b.min.z, h = b.max.y - b.min.y, m = 0.5 + 0.35, across = w > d;
        const swept = box3(b.min.x - m - (across ? w : 0), b.min.y - m, b.min.z - m - (across ? 0 : d), b.max.x + m + (across ? w : 0), b.max.y + h + m, b.max.z + m + (across ? 0 : d));
        if (inXZ(e.pos, swept) && e.pos.y + 1.7 >= swept.min.y && e.pos.y <= swept.max.y) bad.push(`seed ${seed}: ${at(e)} in the way of ${name}`);
      }
      expect(bad).toEqual([]);
    }
  });

  it('no other heavy lies in wait: seeds 1 to 3, with the palace and without it, and on the ascent (the field was ignored by heavies before)', T, () => {
    const waiting = (L: Level) => L.spawns.enemies.filter((e) => e.class === 'heavy' && e.ambush).map((e) => e.id);
    for (const seed of [1, 2, 3]) {
      expect(waiting(buildJourney(seed)), `journey ${seed}`).toEqual([3020]);
      expect(waiting(buildAscent(seed)), `ascent ${seed}`).toEqual([]);
      const was = PALACE_STAGES.drillYard;
      PALACE_STAGES.drillYard = false;
      try { expect(waiting(buildJourney(seed)), `journey ${seed} without the palace`).toEqual([]); } finally { PALACE_STAGES.drillYard = was; }
    }
  });

  it("the white assassins' groups: 502 and 514 only; every member the same; armed by groups that exist; each leash within its court and clear of the forts; every member inside its leash", T, () => {
    const court: Record<number, string> = { 502: 'KD', 514: 'K8' };
    expect([...new Set(ours.filter((e) => e.ambush && !WAITERS[e.id]).map((e) => e.groupId))].sort()).toEqual([502, 514]);
    // (not there until they rise: every member of the drill yard's group; his doors' three, and everyone else on the level, are)
    expect(L.spawns.enemies.filter((e) => e.ambush?.unseen && e.groupId !== 345).map((e) => e.id)).toEqual(ours.filter((e) => e.groupId === 502).map((e) => e.id)); // (345: the campfire's two whites wait unseen as well)
    const bad: string[] = [];
    for (const [g, id] of Object.entries(court)) {
      const es = ours.filter((e) => e.groupId === +g), a = es[0].ambush!, r = RISERS[+g];
      for (const e of es) {
        expect(e.class).toBe('phantom');
        expect(e.ambush).toEqual(a);
        if (!inXZ(e.pos, a.leash!)) bad.push(`${at(e)}: outside its leash`);
      }
      expect(a.armAfter).toEqual(r.armAfter);
      for (const k of a.armAfter!) expect(ours.some((e) => e.groupId === k), `group ${g} is armed by ${k}`).toBe(true);
      // (its gate's court where that gate is built; else the space's box)
      const own = space.get(id)!.box, l = a.leash!, m = 1e-6;
      const c = L.barredGates?.find((q) => q.groups.includes(+g))?.court ?? own;
      if (l.min.x < c.min.x - m || l.max.x > c.max.x + m || l.min.z < c.min.z - m || l.max.z > c.max.z + m) bad.push(`group ${g}: leash x ${l.min.x}…${l.max.x} z ${l.min.z}…${l.max.z} over its court x ${c.min.x}…${c.max.x} z ${c.min.z}…${c.max.z}`);
      // (its trigger reaches every corner of the box: a last red killed from any edge of it raises them. The forecourt's walls stand on
      // its box's edges, so 514's is judged at the corners his body can reach, 0.35 m in)
      const e = +g === 514 ? 0.35 : 0;
      for (const x of [l.min.x + e, l.max.x - e]) for (const z of [l.min.z + e, l.max.z - e]) {
        const d = Math.hypot(x - a.at.x, z - a.at.z);
        if (d > a.radius) bad.push(`group ${g}: its leash's corner (${x}, ${z}) is ${d.toFixed(1)} m from its trigger's centre, outside its ${a.radius} m`);
      }
      for (const f of L.forts) { const q = f.sealInside ?? f.courtyard; if (l.min.x <= q.max.x && l.max.x >= q.min.x && l.min.z <= q.max.z && l.max.z >= q.min.z) bad.push(`group ${g}: leash touches fort ${f.id}`); }
    }
    expect(bad).toEqual([]);
  });

  it(`no post within ${SHRINE_CLEAR} m of a shrine; nobody in the Shogun's hall`, T, () => {
    const bad: string[] = [];
    const shrines = shrinesOf(L);
    expect(shrines.map((s) => s.key)).toEqual(['SANMON', 'GARDEN GATE', 'FORECOURT']);
    for (const e of ours) for (const { key: name, x, z } of shrines) {
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < SHRINE_CLEAR) bad.push(`${at(e)}: ${d.toFixed(2)} m from ${name}`);
    }
    const hall = space.get('BOSS')!.box, fort = L.forts.find((f) => f.id === 4)!;
    for (const e of ours) if (inXZ(e.pos, hall) || inXZ(e.pos, fort.sealInside ?? fort.courtyard)) bad.push(`${at(e)}: in the Shogun's hall`);
    expect(bad).toEqual([]);
  });

  /** the balcony of the garden's pagoda, as wide as anybody can stand on it (`ARCHERS_KEEP_TO`), its top the floor its archers are posted on */
  const balcony = (): Box3 => {
    const [x, z] = GARDEN_PLAN.pagoda, y = L.spawns.enemies.find((e) => e.id === 3085)!.pos.y;
    return box3(x - 9, y - 0.3, z - 7.6, x + 9, y, z + 7.6);
  };

  it("the forecourt's five stand exactly where `FORECOURT.posts` puts them, the two reds 10 m back toward his doors; whites only in courts", T, () => {
    const five = ours.filter((e) => e.groupId === 513 || e.groupId === 514).map((e) => [e.pos.x, e.pos.z, e.groupId, e.class]);
    // (the great stair comes up where the reds stood: `garrisonOf`)
    expect(five).toEqual(FORECOURT.posts.map(([x, z, g, cls]) => [x, g === 513 ? z + 10 : z, g, cls]));
    for (const p of POSTS) if (p.class === 'phantom' && ours.some((e) => e.id === p.id)) expect(space.get(p.space)!.kind, `${p.id}`).toBe('court');
  });

  it("the pagoda's balcony is no perch over the gallery's archers: the garden's wall stands between, and no line passes either way", T, () => {
    // (anywhere on the gallery's deck, wherever its archers walk, and anywhere on the balcony of the garden's pagoda)
    const ring = balcony();
    const deck = space.get('W3')!.box, stands: { x: number; y: number; z: number }[] = [], bad: string[] = [];
    const free = (x: number, y: number, z: number) => ph.isFree({ min: { x: x - 0.35, y: y + 0.001, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } });
    for (let x = ring.min.x; x <= ring.max.x; x += 0.5) for (let z = ring.min.z; z <= ring.max.z; z += 0.5) if (Math.abs(ph.groundHeight(x, z, ring.max.y + 0.3).y - ring.max.y) < 0.05 && free(x, ring.max.y, z)) stands.push({ x, y: ring.max.y, z });
    expect(stands.length).toBeGreaterThan(200);
    let lines = 0, posts = 0;
    for (let x = deck.min.x + 0.4; x <= deck.max.x; x += 2) for (const z of [deck.min.z + 0.4, (deck.min.z + deck.max.z) / 2, deck.max.z - 0.4]) {
      const y = ph.groundHeight(x, z, deck.max.y).y;
      if (Math.abs(y - 70.5 - up) > 0.05 || !free(x, y, z)) continue;
      posts++;
      for (const p of stands) for (const h of [0.35, 1.1, 1.6]) for (const eye of [1.35, 1.6]) {
        lines += 2;
        if (ph.lineOfSight({ x, y: y + eye, z }, { x: p.x, y: p.y + h, z: p.z })) bad.push(`the gallery at (${x}, ${z}) sees the ring at (${p.x}, ${p.z})`);
        if (ph.lineOfSight({ x: p.x, y: p.y + eye, z: p.z }, { x, y: y + h, z })) bad.push(`the ring at (${p.x}, ${p.z}) sees the gallery at (${x}, ${z})`);
      }
    }
    expect(posts).toBeGreaterThan(40);
    // (it is the wall that does it: without it and the parapet between them, the same lines are open)
    const wall = L.solids.filter((s) => (s.tag === 'court-wall' || s.tag === 'merlon') && s.box.min.z >= 830 && s.box.max.z <= 834);
    expect(wall.length).toBeGreaterThan(0);
    const open = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => !wall.includes(s)) }), a = ours.find((e) => e.id === 3013)!.pos;
    expect(stands.some((p) => open.lineOfSight({ x: a.x, y: a.y + 1.35, z: a.z }, { x: p.x, y: p.y + 1.1, z: p.z }))).toBe(true);
    expect(lines).toBeGreaterThan(10_000);
    expect([...new Set(bad)].slice(0, 10)).toEqual([]);
  });

  it("the garden's south wall screens the gallery from the pagoda's balcony: no shuriken and no Ink Fire bolt thrown from either reaches the other, over the wall or at it", T, () => {
    // (the game's own projectiles, thrown at every pitch from flat to nearly straight up; a bolt also bursts in the air at its range,
    // up to its level-3 radius)
    const ring = balcony(), deck = space.get('W3')!.box, F = ABILITY.fire;
    const burst = Math.max(...F.levels.map((l) => l.burstRadius)), top = ring.max.y;
    // where a body on the ring, and one on the gallery, can be: feet to head, and half a body round
    const ringBody = box3(ring.min.x - 0.35, top, ring.min.z - 0.35, ring.max.x + 0.35, top + 1.7, ring.max.z + 0.35), deckBody = box3(deck.min.x - 0.35, 70.5 + up, deck.min.z - 0.35, deck.max.x + 0.35, 72.2 + up, deck.max.z);
    const ringAt = [ring.min.x + 0.5, (ring.min.x + ring.max.x) / 2, ring.max.x - 0.5].flatMap((x) => [{ x, y: top, z: ring.min.z + 0.5 }, { x, y: top, z: ring.max.z - 0.5 }]);
    const deckAt = [-26, -17, -12, -5, 2, 12, 23.1].flatMap((x) => [{ x, y: 70.5 + up, z: deck.min.z + 0.5 }, { x, y: 70.5 + up, z: deck.max.z - 0.5 }]);
    const gap = (p: { x: number; y: number; z: number }, b: Box3) => Math.hypot(Math.max(0, b.min.x - p.x, p.x - b.max.x), Math.max(0, b.min.y - p.y, p.y - b.max.y), Math.max(0, b.min.z - p.z, p.z - b.max.z));
    const bad = new Set<string>();
    let thrown = 0;
    for (const [from, to, body, name] of [[ringAt, deckAt, deckBody, 'ring → gallery'], [deckAt, ringAt, ringBody, 'gallery → ring']] as const) for (const bolt of [false, true]) {
      const sim = new Sim({ ...structuredClone(L), spawns: { ...L.spawns, enemies: [] } }), kit = createCombatKit(), ctx = sim.context(emptyInput(), FIXED_DT);
      const speed = bolt ? F.boltSpeed : COMBAT.shurikenSpeed, r = bolt ? F.boltRadius : COMBAT.shurikenRadius;
      const flying: ProjectileLike[] = [];
      for (const a of from) for (const b of to) for (let deg = -10; deg <= 88; deg += 2) {
        const h = Math.hypot(b.x - a.x, b.z - a.z), c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
        flying.push(kit.shuriken(ctx, { ownerId: 1, faction: 'player', pos: { x: a.x, y: a.y + 0.85, z: a.z }, vel: { x: ((b.x - a.x) / h) * c * speed, y: s * speed, z: ((b.z - a.z) / h) * c * speed }, damage: 1, hitKind: 'shuriken', radius: r, ...(bolt ? { gravity: 0, life: F.range / F.boltSpeed } : {}) }));
        thrown++;
      }
      for (let i = 0; i < 110; i++) for (const p of flying) {
        if (!p.alive()) continue;
        p.update(ctx);
        // (a bolt may burst anywhere along its way: its blast needs a clear line)
        const at = p.view().pos, d = gap(at, body);
        if (d <= r) bad.add(`${name}: a ${bolt ? 'bolt' : 'shuriken'} at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)})`);
        else if (bolt && d <= burst) for (const h of [0.35, 0.85, 1.6]) {
          const q = { x: Math.min(body.max.x - 0.35, Math.max(body.min.x + 0.35, at.x)), y: body.min.y + h, z: Math.min(body.max.z - 0.4, Math.max(body.min.z + 0.4, at.z)) };
          if (ph.lineOfSight(at, q)) bad.add(`${name}: a bolt's burst at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}), ${d.toFixed(1)} m off`);
        }
      }
    }
    expect(thrown).toBeGreaterThan(10_000);
    expect([...bad].slice(0, 10)).toEqual([]);
  });

  // (the upper ward and its squad 516, the only ones who fought with a reserve, went with the old garden)
  it('nobody on the level is held in reserve', T, () => {
    expect(L.spawns.enemies.filter((e) => e.reserve).map((e) => e.id)).toEqual([]);
  });

  it('a level with no palace is left alone', T, () => {
    const A = buildAscent(1), was = structuredClone(A.spawns.enemies);
    placeGarrison(A);
    expect(A.spawns.enemies).toEqual(was);
  });
});
