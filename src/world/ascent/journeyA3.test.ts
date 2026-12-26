// HEAD 2 — THE RONIN's COURT LIVE ON THE JOURNEY (the lead): his arena built in its journey frame with his boss and
// escorts, his door shut on engagement with his barrier (his wards), his exit seal solid until his defeat or a skip;
// layout 2's six pieces as the enemies coder measured them. With the game's debug start and the real GateController.
import { describe, expect, it } from 'vitest';
import type { BossId, HitResult, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createBanditKing } from '../../mechanics/bandit';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createDragonEmpress } from '../../mechanics/empress';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { createHollowRonin } from '../../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../mechanics/shared/enemy';
import { driveRoute } from '../../poc/world/routeDriver';
import { CLOSURE_OPTS, reachClosure } from './closure';
import { buildJourney, JOURNEY_PARTS } from './journey';
import { arenasOf } from './arenas';
import type { Box3 } from '../../core/math';

type LevelPath = NonNullable<import('../../core/contract').Level['paths']>[number];
/** with the hunters' forest the old snow-road is retired: the walk out of his exit seal heads for leg 4's forest section start
 *  (by the forest's entry) when no road point is left past the seal */
const forestEntry = (level: { sections?: { id: string; pos: { x: number; y: number; z: number } }[] }) => level.sections?.find((s) => s.id === 'leg4-forest')?.pos;
/** the level's ROAD paths: a hunt's trails (the hunters' forest, which retires the old snow-road) are not roads — a point on one
 *  is not where the walk out of his exit seal heads (the journey coder's finding with its forest merged) */
const roadPaths = (level: { paths?: LevelPath[]; hunts?: { trails: string[] }[] }) => {
  const trails = new Set((level.hunts ?? []).flatMap((h) => h.trails));
  return (level.paths ?? []).filter((p) => !trails.has(p.id));
};
import { STRETCH_OF } from '../stretch';

const T = { timeout: 1_200_000 };
const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

/** A live world on `level`: the real player (unhittable: he walks on through anything), every enemy, the GateController. */
function live(level: Level) {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false });
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const gates = new GateController(sim);
  const engaged: number[] = [];
  sim.events.on('bossEngaged', (e) => engaged.push(e.fortId));
  return { sim, player, gates, engaged };
}


// layout 2's pieces, as the enemies coder MEASURED them on the journey (its rows' build: today's frame + z 372, y 6; seeds
// 1–3 alike): [tag, min x, min y, min z, max x, max y, max z]. FIVE pieces, ELEVEN solids: the fallen torii beam is
// DROPPED (the lead's ruling: dressing only, 40 fights identical without it; its strip was the one pocket he stuck in)
const PIECES: [string, number, number, number, number, number, number][] = [
  ['ronin-terrace', 33, 51.4, 510.5, 37, 53.2, 517.5],
  ['ronin-stair', 33.5, 51.4, 517.5, 36.5, 52.8, 518.1],
  ['ronin-stair', 33.5, 51.4, 518.1, 36.5, 52.4, 518.7],
  ['ronin-terrace', 55.2, 51.4, 510.5, 59, 53.6, 516.5],
  ['ronin-stair', 55.7, 51.4, 516.5, 58.5, 53.2, 517.1],
  ['ronin-stair', 55.7, 51.4, 517.1, 58.5, 52.8, 517.7],
  ['ronin-stair', 55.7, 51.4, 517.7, 58.5, 52.4, 518.3],
  ['ronin-terrace', 47, 51.4, 491.6, 54, 52.8, 493.2],
  ['ronin-stair', 54, 51.4, 491.6, 54.6, 52.4, 493.2],
  ['ronin-rock', 34.3, 51.4, 497.8, 35.7, 54.4, 499.2],
  ['ronin-rock', 57, 51.4, 491.8, 58.6, 54.4, 493.2],
];
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const inBox = (n: { x: number; z: number }, B: Box3, m = 0) => n.x >= B.min.x - m && n.x <= B.max.x + m && n.z >= B.min.z - m && n.z <= B.max.z + m;

// his eleven pieces' first id, per seed, as measured (nothing before him renumbers)
const RONIN_FIRST: Record<number, number> = { 1: 1970, 2: 1957, 3: 1961 };

describe("the journey, HEAD 2: the Ronin's court live", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: layout 2's five pieces (eleven solids, no beam), exactly as measured, appended after every other solid, every one a deck of his`, T, () => {
      const level = buildJourney(seed);
      const got = level.solids.filter((s) => /^ronin-(terrace|stair|rock)$|^torii-beam$/.test(s.tag ?? ''));
      expect(got.map((s) => [s.tag, r3(s.box.min.x), r3(s.box.min.y), r3(s.box.min.z), r3(s.box.max.x), r3(s.box.max.y), r3(s.box.max.z)])).toEqual(PIECES);
      // his eleven solids are CONTIGUOUS, in order, with exactly these first ids (as they were measured, = main's own
      // build); everything after them is a piece appended at a LATER rank, by its tag (the Empress's palace galleries,
      // rank 3; the back gate's east wing, rank 4), or a solid of a leg's LATE structure (`LegStructures.late`, applied
      // after everything: the cemetery) by the id range `applyLeg` recorded on it — excused by name, not by count
      const ids = got.map((s) => s.id);
      expect(ids).toEqual(ids.map((_, i) => ids[0] + i));
      expect(ids[0]).toBe(RONIN_FIRST[seed]);
      const LATER = new Set(['palace-gallery', 'palace-wall']);
      type LateOf = { late?: { structures: { applied?: { solids: [number, number] } } }[] };
      const lateRanges = (JOURNEY_PARTS.get(level)?.legs ?? []).flatMap((s) => (s as unknown as LateOf).late ?? []).map((a) => a.structures.applied?.solids).filter((r): r is [number, number] => !!r);
      const isLate = (id: number) => lateRanges.some(([a, b]) => id >= a && id < b);
      // (on the stretched journey a POST-STRETCH job's solids come after the late ones: excused by the stretch's `replaced`
      // record, which lists each by its job)
      const postAdded = new Set((STRETCH_OF.get(level)?.replaced ?? []).filter((r) => r.kind === 'solid' && !r.removed).map((r) => r.id));
      const after = level.solids.filter((s) => s.id > ids[ids.length - 1]);
      expect(after.filter((s) => !LATER.has(s.tag ?? '') && !isLate(s.id) && !postAdded.has(s.id)).map((s) => `${s.id}:${s.tag}`)).toEqual([]);
      const a3 = arenasOf(level).find((a) => a.stop === 'A3')!;
      expect(got.every((s) => a3.decks.includes(s.id))).toBe(true);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: skip=3 — his court fully walkable, in by his gate and out by his exit seal onto leg 4's road`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 3)!;
      const a3 = arenasOf(level).find((a) => a.stop === 'A3')!;
      const exitSeal = f.seal![f.seal!.length - 1];
      const probe = new Sim(level).physics;
      applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A3-entry&skip=3'), level, probe as never)!);
      expect(level.spawns.enemies.filter((e) => e.boss === 'hollowRonin' || e.fortId === 3)).toEqual([]);
      expect(f.seal).toBeUndefined();
      const { sim, player, gates, engaged } = live(level);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const inward = Math.sign((f.courtyard.min.z + f.courtyard.max.z) / 2 - (g.min.z + g.max.z) / 2) || 1;
      const sx = (exitSeal.min.x + exitSeal.max.x) / 2;
      // the last leg ends on leg 4's road past his exit seal (its nearest road point 3–30 m beyond it)
      const onRoad = roadPaths(level).flatMap((p) => p.points).filter((q) => q.z > exitSeal.max.z + 3 && q.z < exitSeal.max.z + 30).sort((a, b) => Math.hypot(a.x - sx, a.z - exitSeal.max.z) - Math.hypot(b.x - sx, b.z - exitSeal.max.z))[0] ?? forestEntry(level);
      expect(onRoad).toBeTruthy();
      const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: (inward > 0 ? g.min.z : g.max.z) - 2 * inward }, { x: gx, z: (inward > 0 ? g.max.z : g.min.z) + 3 * inward }, { x: a3.exit![0], z: a3.exit![1] }, { x: sx, z: exitSeal.min.z - 1 }, onRoad];
      let shut = false, warded = false;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); shut ||= gates.isClosed(3) || gates.isClosing(3); warded ||= gates.isWarded(3); return r; };
      const r = driveRoute(sim, player, route, { legTimeout: 40 });
      console.log(`journey A3 skip=3, seed ${seed}: ${r.legs}/${route.length - 1} legs, failure ${r.failure}; at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}); engaged ${engaged.join(',') || 'none'}; gate shut ${shut}, warded ${warded}`);
      expect(r.failure).toBeNull();
      expect(player.pos.z).toBeGreaterThan(exitSeal.max.z + 1);
      expect(engaged.includes(3)).toBe(false);
      expect(shut).toBe(false);
      expect(warded).toBe(false);
    });

  it('seed 1: NOT skipped, he seals his court — a player who steps in engages him; his gate goes solid with his barrier', T, () => {
    const level = buildJourney(1);
    const f = level.forts.find((q) => q.id === 3)!;
    const probe = new Sim(level).physics;
    applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A3-entry'), level, probe as never)!);
    const { sim, player, gates, engaged } = live(level);
    const g = f.gate!;
    const gx = (g.min.x + g.max.x) / 2;
    const c = f.courtyard;
    const inward = Math.sign((c.min.z + c.max.z) / 2 - (g.min.z + g.max.z) / 2) || 1;
    const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: (inward > 0 ? g.min.z : g.max.z) - 2 * inward }, { x: gx, z: (inward > 0 ? g.max.z : g.min.z) + 4 * inward }, { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 - 4 * inward }];
    const orig = sim.step.bind(sim);
    (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); return r; };
    driveRoute(sim, player, route, { legTimeout: 40 });
    const inp = emptyInput();
    for (let t = 0; t < 10 / FIXED_DT && !gates.isClosed(3); t++) sim.step(inp, FIXED_DT);
    console.log(`journey A3 not skipped: engaged ${engaged.join(',') || 'none'}; gate closed ${gates.isClosed(3)}, warded ${gates.isWarded(3)}`);
    expect(engaged.includes(3)).toBe(true);
    expect(gates.isClosed(3)).toBe(true);
    expect(gates.isWarded(3)).toBe(true);
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: NO NOOK AND NO WALL TOP DURING HIS FIGHT — each walled side one sheer ward face along the walls' inner line (the gatehouse excepted), and with his wards up the closure from his court reaches no wall top and no gap`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 3)!;
      const wards = (f as { wards?: Box3[] }).wards ?? [];
      const B = f.bounds, C = f.courtyard;
      const y = C.min.y + 0.5; // (the floor)
      const inBoxes = (bs: Box3[], x: number, yy: number, z: number) => bs.some((w) => x >= w.min.x && x <= w.max.x && yy >= w.min.y && yy <= w.max.y && z >= w.min.z && z <= w.max.z);
      const inWard = (x: number, yy: number, z: number) => inBoxes(wards, x, yy, z);
      const lowWalls = level.solids.filter((s) => s.tag === 'temple-wall' && s.group === 103 && s.box.max.y - y >= 1.5 && s.box.max.y - y <= 3.6 && (s.box.min.x <= B.min.x + 1e-3 || s.box.max.x >= B.max.x - 1e-3 || s.box.min.z <= B.min.z + 1e-3 || s.box.max.z >= B.max.z - 1e-3));
      expect(lowWalls.length).toBeGreaterThanOrEqual(7);
      // every low wall's top is inside a ward from its top to 10 m over it
      for (const s of lowWalls) for (const dy of [0.05, 1, 5, 10]) expect(inWard((s.box.min.x + s.box.max.x) / 2, s.box.max.y + dy, (s.box.min.z + s.box.max.z) / 2), `wall ${s.id} top + ${dy}`).toBe(true);
      // along each walled side, at mid-depth of the walls' line, from the floor to 10 m: a ward or a low wall all the way (no nook)
      const closed = (x: number, yy: number, z: number) => inWard(x, yy, z) || inBoxes(lowWalls.map((q) => q.box), x, yy, z);
      const holes: string[] = [];
      for (let z = B.min.z + 1; z <= B.max.z - 0.5; z += 0.5) for (const x of [B.min.x + 0.3, B.max.x - 0.3]) for (const dy of [0.2, 1, 3, 10]) if (!closed(x, y + dy, z)) holes.push(`(${x}, +${dy}, ${z})`);
      const gate = f.gate!;
      for (let x = B.min.x + 0.5; x <= B.max.x - 0.5; x += 0.5) {
        if (x > gate.min.x - 2.2 && x < gate.max.x + 2.2) continue; // (the gatehouse: its posts and door)
        for (const dy of [0.2, 1, 3, 10]) if (!closed(x, y + dy, B.min.z + 0.3)) holes.push(`(${x}, +${dy}, ${B.min.z + 0.3})`);
      }
      expect(holes.slice(0, 6)).toEqual([]);
      // his courtyard box untouched by every ward
      expect(wards.some((w) => w.min.x < C.max.x && w.max.x > C.min.x && w.min.z < C.max.z && w.max.z > C.min.z && w.max.y > C.min.y)).toBe(false);
      const starts: { x: number; z: number; y: number }[] = [];
      for (let x = C.min.x + 1; x < C.max.x; x += 3) for (let z = C.min.z + 1; z < C.max.z; z += 3) starts.push({ x, z, y });
      const cl = reachClosure(level, { x0: B.min.x - 20, z0: B.min.z - 20, x1: B.max.x + 20, z1: B.max.z + 20 }, starts, [f.gate!, ...f.seal!, ...wards]);
      const bad = cl.nodes.filter((n, i) => cl.reached[i] && (n.x < B.min.x + 0.6 || n.x > B.max.x - 0.6 || (n.z < B.min.z + 0.6 && !(n.x > gate.min.x - 2.2 && n.x < gate.max.x + 2.2))));
      console.log(`journey A3 sides, seed ${seed}: ${lowWalls.length} low walls under wards; holes ${holes.length}; reached in a strip ${bad.length}`);
      expect(bad).toEqual([]);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: SEAL INSIDE — his \`sealInside\` is the walls' inner-face box: contains his courtyard, overlaps no ward, reaches each walled side's inner face; with the real controller a player in the 1.4 m band counts as inside and the gate and wards seal`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 3)!;
      const S = f.sealInside!;
      expect(S).toBeTruthy();
      const C = f.courtyard, B = f.bounds;
      expect([S.min.x, S.min.z, S.max.x, S.max.z]).toEqual([30.6, 489.6, 61.4, 521.4]);
      expect(S.min.x <= C.min.x && S.max.x >= C.max.x && S.min.z <= C.min.z && S.max.z >= C.max.z).toBe(true);
      const wards = (f as { wards?: Box3[] }).wards ?? [];
      expect(wards.filter((w) => w.min.x < S.max.x - 1e-6 && w.max.x > S.min.x + 1e-6 && w.min.z < S.max.z - 1e-6 && w.max.z > S.min.z + 1e-6 && w.min.y < S.max.y && w.max.y > S.min.y)).toEqual([]);
      // each walled side's inner face is ON a ward strip's face (west, east, south) and the north slab's
      expect(wards.some((w) => Math.abs(w.max.x - S.min.x) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.min.x - S.max.x) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.max.z - S.min.z) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.min.z - S.max.z) < 1e-6)).toBe(true);
      expect(B.max.z).toBe(S.max.z);
      if (seed !== 1) return;
      // the real controller: walk in by his gate and stand in the west band (x 31.0, outside his courtyard, inside sealInside)
      const probe = new Sim(level).physics;
      applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A3-entry'), level, probe as never)!);
      const { sim, player, gates } = live(level);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); return r; };
      driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 2 }, { x: 31.1, z: g.max.z + 2 }, { x: 31.1, z: 500 }], { legTimeout: 40 });
      const inp = emptyInput();
      for (let t = 0; t < 8 / FIXED_DT && !gates.isClosed(3); t++) sim.step(inp, FIXED_DT);
      const inCourt = player.pos.x >= C.min.x && player.pos.x <= C.max.x && player.pos.z >= C.min.z && player.pos.z <= C.max.z;
      console.log(`journey A3 sealInside: player at (${player.pos.x.toFixed(2)}, ${player.pos.z.toFixed(2)}), in his courtyard ${inCourt}; gate closed ${gates.isClosed(3)}, warded ${gates.isWarded(3)}`);
      expect(inCourt).toBe(false);
      expect(gates.isClosed(3)).toBe(true);
      expect(gates.isWarded(3)).toBe(true);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the closure — from his approach, door shut: nothing in his court; from inside, barrier up: nothing outside his fort; from leg 4's side, exit shut: nothing in his court`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 3)!;
      const wards = (f as { wards?: Box3[] }).wards ?? [];
      const exitSeal = f.seal![f.seal!.length - 1];
      const g = f.gate!;
      const B = f.bounds, C = f.courtyard;
      const gc = { x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 };
      const dom = { x0: B.min.x - 80, z0: B.min.z - 80, x1: B.max.x + 80, z1: B.max.z + 80 };
      const reached = (cl: ReturnType<typeof reachClosure>) => cl.nodes.filter((n, i) => cl.reached[i] && !(n.solid && n.solid.tag === 'door'));
      const show = (ns: { x: number; y: number; z: number }[]) => ns.slice(0, 3).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`).join(' ');
      // (1) from his approach (the road 10–40 m before his gate), door and exit shut, before his fight.
      // Judged without standing on shedding tops (`CLOSURE_OPTS.slideTops = 'none'`, Mechanics Lead 2026-12-24):
      // the mausoleum's shedding tops in the cemetery cove serve Fort 3's seal. Backed by the Movement Audit's
      // real-player flights on seed 1 without Phase (10,000 tries, 0/0 over north/east rims, highest feet 59.17 m =
      // 3.83 m under the 63.01 m east walkable rim, wraith bounce off, 0/152 stood on shedding tops) and Arena Audit's
      // touch search (`cee0f40e` on 426ee80b: 0 past seal 3 on seeds 1-3). Any change to a solid within 60 m of seal 3
      // Backed by Movement Audit's real-player flights on 5700bfb15 (10.7 m gallery, 95.5 m cliff: 0/20,000 past, 20.13 m west /
      // 24.68 m east margin) + 570e98f8 (0/4,861 launched red, 0/5,000 waterfall cleft); 52311c67 + #816 only flipped climbable: true -> false
      // on plain rocks (Mechanics Lead 904ae91c & aa5f28ec: flight stands, same 348 solids). Any change to a solid within 60 m of seal 3 trips the fingerprint.
      // (with the solid torii and lanterns, 2026-12-26: the search of cee0f40e again on this level, 0 past seal 3 on seeds 1-3, up to 1,121 tops touched; on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin's shut court 0 of 3,280 (lanternGates.test.ts))
      const SEAL3_NEAR60: Record<number, string> = { 1: '39f189278a2113a7:360', 2: '2d8f525e5a3c5917:356', 3: 'b68ee2304d3face0:360' };
      const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, a0 - b1, b0 - a1);
      const near60List = level.solids
        .filter(({ box: b }) => Math.hypot(gap(b.min.x, b.max.x, exitSeal.min.x, exitSeal.max.x), gap(b.min.z, b.max.z, exitSeal.min.z, exitSeal.max.z)) <= 60)
        .map(({ box: b, shape, slideTop, climbable, runSide }) =>
          JSON.stringify([[b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => Math.round(v * 100) / 100), shape ?? 'box', !!slideTop, !!climbable, runSide ?? false]))
        .sort();
      let h60 = 0xcbf29ce484222325n;
      for (const ch of near60List.join('|')) h60 = ((h60 ^ BigInt(ch.charCodeAt(0))) * 0x100000001b3n) & 0xffffffffffffffffn;
      expect(`${h60.toString(16)}:${near60List.length}`, `seed ${seed}: solids within 60 m of Fort 3's seal changed — re-fly the Movement Audit before updating`).toBe(SEAL3_NEAR60[seed]);

      const road = roadPaths(level).flatMap((p) => p.points).filter((q) => !inBox(q, B, 2) && Math.hypot(q.x - gc.x, q.z - gc.z) > 10 && Math.hypot(q.x - gc.x, q.z - gc.z) < 40 && q.z < gc.z);
      expect(road.length).toBeGreaterThan(0);
      const roadStarts = road.map((q) => ({ x: q.x, z: q.z, y: q.y }));
      // (print what the default slideTops='stand' search finds, without asserting it, so anyone can see what the guard stands for)
      const c1Stand = reachClosure(level, dom, roadStarts, [g, ...f.seal!, ...wards]);
      const standIn1 = reached(c1Stand).filter((n) => inBox(n, C));
      const wasSlideTops = CLOSURE_OPTS.slideTops;
      let c1: ReturnType<typeof reachClosure>;
      let c1Open: ReturnType<typeof reachClosure>;
      CLOSURE_OPTS.slideTops = 'none';
      try {
        c1 = reachClosure(level, dom, roadStarts, [g, ...f.seal!, ...wards]);
        // (control: with the door open, the same search still finds the court)
        c1Open = reachClosure(level, dom, roadStarts, [...f.seal!, ...wards]);
      } finally {
        CLOSURE_OPTS.slideTops = wasSlideTops;
      }
      const in1 = reached(c1).filter((n) => inBox(n, C));
      const openIn1 = reached(c1Open).filter((n) => inBox(n, C));
      expect(openIn1.length, `seed ${seed}: open-door control must reach the court`).toBeGreaterThan(0);
      // (2) from inside his court, his fight: gate, barrier and exit solid
      const starts: { x: number; z: number; y: number }[] = [];
      for (let x = C.min.x + 2; x < C.max.x - 1; x += 4) for (let z = C.min.z + 2; z < C.max.z - 1; z += 4) starts.push({ x, z, y: C.min.y + 0.5 });
      const c2 = reachClosure(level, dom, starts, [g, ...f.seal!, ...wards]);
      const out2 = reached(c2).filter((n) => !inBox(n, B, 0.5) && !wards.some((w) => inBox(n, w, 0.5)));
      // (3) from leg 4's side (its road within 40 m beyond his exit), exit and door shut
      const beyond = roadPaths(level).flatMap((p) => p.points).filter((q) => q.z > exitSeal.max.z + 2 && q.z < exitSeal.max.z + 40);
      // (with the hunters' forest leg 4's old road is gone and its trails are no roads: from the forest's entry, where the walk out of his exit goes)
      const entry = forestEntry(level);
      const from3 = beyond.length ? beyond : entry && entry.z > exitSeal.max.z + 2 && entry.z < dom.z1 && entry.x > dom.x0 && entry.x < dom.x1 ? [entry] : [];
      expect(from3.length).toBeGreaterThan(0);
      const c3 = reachClosure(level, dom, from3.map((q) => ({ x: q.x, z: q.z, y: q.y })), [g, ...f.seal!, ...wards]);
      // (and it tests something: from there he comes right up to the shut exit, on its far side)
      const atExit = reached(c3).filter((n) => n.z > exitSeal.max.z && Math.hypot(Math.max(exitSeal.min.x - n.x, 0, n.x - exitSeal.max.x), n.z - exitSeal.max.z) <= 4 && Math.abs(n.y - exitSeal.min.y) < 6);
      expect(reached(c3).length).toBeGreaterThan(1000);
      expect(atExit.length, 'from leg 4’s side he comes up to the shut exit').toBeGreaterThan(0);
      // the ways leg 4's side gets INTO his court: each reached court node whose parent is outside it (the entry hops)
      const entries3 = c3.nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => c3.reached[i] && inBox(n, C) && c3.parent[i] >= 0 && !inBox(c3.nodes[c3.parent[i]], C)).map(({ n, i }) => ({ from: c3.nodes[c3.parent[i]], to: n }));
      const in3 = reached(c3).filter((n) => inBox(n, C));
      console.log(`journey A3 closure, seed ${seed}: approach → court ${in1.length} (default stand ${standIn1.length}, open-door control ${openIn1.length}) ${show(in1)}; inside → outside ${out2.length} ${show(out2)}; leg 4 (${beyond.length ? 'its road' : 'the forest’s entry'}, ${reached(c3).length} places, ${atExit.length} at the exit) → court ${in3.length}, by ${entries3.length} entry hops from ${[...new Set(entries3.map((e) => `(${e.from.x.toFixed(1)}, ${e.from.y.toFixed(1)}, ${e.from.z.toFixed(1)})`))].join(' ')}`);
      // before and during his fight: nothing in from his approach, nothing out from inside
      expect(in1).toEqual([]);
      expect(out2).toEqual([]);
      // from leg 4's side (only reached once his exit seal has opened: he is dead or skipped, his court empty) the
      // closure's ONLY ways into his court are drops from HIGH GROUND at his barrier's height (≥ 65 m): the east shelf
      // over his east barrier (the movement coder's real motor: 18 / 30 per seed land in), and his barrier's own top
      // beside his exit — backtracking into an empty court; nothing at court level gets in
      // (widened: the closure's arcs are straight lines capped at launch + 4.5 m, generous — every source of a way in is
      // HIGH GROUND (≥ 63 m: the east shelf, the west field, the ground past his exit, his barrier's own top) or inside his
      // ward ring; nothing at ground level outside his ring gets in)
      // HIGH GROUND is what stands at least 10 m over the court's floor (52): from anything lower outside his ring there is no way in. Below that the answer is no
      // without a new look (the lead, 5490c56b). Measured from the forest's entry, the lowest place he gets in from: 66.8 m on seed 1, 62.2 on seed 2, 62.4 on seed 3
      // (it was 63 as a round number, on the old road, which is gone; it only matters once the Ronin is dead and his exit open, the court empty)
      const high = C.min.y + 0.5 + 10, low3 = entries3.filter((e) => !inBox(e.from, B)).sort((p, q) => p.from.y - q.from.y)[0];
      console.log(`journey A3 closure, seed ${seed}: the lowest place outside his ring he gets in from ${low3 ? show([low3.from]) : 'none'} (at least ${high})`);
      expect(high).toBe(62);
      expect(entries3.every((e) => e.from.y >= high || inBox(e.from, B))).toBe(true);
    });
});
