// EDITION 4, THE BAMBOO VALLEY, for a run saved on edition 3 (the captain, 2026-12-23): gate 20 and its four gatekeepers are new on the way to
// the palace. Whoever was in the palace already stays there: he wakes at his own shrine, the gate shut behind him and the four alive, and
// the way on to the Shogun needs neither. Whoever was before the gate still has all four to beat.
// (That he can fight his way on, court by court: world/journey/palace/fullWalk.test.ts.)
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { BarredGates, memberIds } from '../core/barredGates';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import type { Box3, Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import type { Player } from '../mechanics/player';
import { driveRoute } from '../poc/world/routeDriver';
import { buildJourney } from '../world';
import { JOURNEY_PARTS } from '../world/ascent/journey';
import { PALACE_GATES } from '../world/journey/palace/gates';
import { fortGraph } from '../world/journey/palace/graph';
import { WEST_WAY, mainWay } from '../world/journey/palace/palace';
import { worldRewind } from '../world/journey/palace/rewind.testkit';
import { PALACE_SHRINES } from '../world/journey/palace/shrines';
import { components } from './registry';
import { MAP_EDITIONS, carryOver, unseenEditions } from './mapEdition';
import third from './mapRosters/edition3.json';
import places from './mapRosters/shrines.json';
import type { Row } from './mapRosters.testkit';
import { ShrineTracker, previousShrinePos, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, routeFacts, shrinesOf, validReturnPose } from './resume';
import { applySaveToLevel, type RunSave } from './runSave';

const T = { timeout: 600_000 };
const GATE = 20, KEEPERS = 270;
/** the shrines before the gate, in the order he reached them */
const BEFORE = [1, 3, 8, 10, 13, 15, 18];
/** The palace's shrines: the space of its plan each stands in, and the gates he had opened on the way there. 21 lies on the gorge way, which passes none. */
const PALACE: Record<number, { space: string; reached: number[]; opened: number[] }> = {
  21: { space: 'K9', reached: [21], opened: [] },
  22: { space: 'KD', reached: [22], opened: [1] },
  23: { space: 'K5', reached: [22, 23], opened: [1, 2, 3] },
  24: { space: 'TERRACE', reached: [22, 23, 24], opened: [1, 2, 3, 4, 5] },
  25: { space: 'K8', reached: [22, 23, 24, 25], opened: [1, 2, 3, 4, 5, 6] },
};
const inPalace = (group: number): boolean => group >= 500 && group <= 522;
const bosses = [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] as RunSave['beaten'];

const journeys = new Map<number, Level>();
const built = (seed: number): Level => {
  if (!journeys.has(seed)) journeys.set(seed, buildJourney(seed));
  return journeys.get(seed)!;
};
const gateOf = (l: Level, id: number) => l.barredGates!.find((g) => g.id === id)!;

/** A run of edition 3 at this shrine: everybody before it on that map is dead, of the palace those who held the gates he opened. */
function savedOn3(l: Level, shrine: number, seed: number): RunSave {
  const { reached, opened } = PALACE[shrine] ?? { reached: [], opened: [] };
  const z = (places as unknown as [number, string, number, number, number][]).find((q) => q[0] === shrine)![4];
  const held = new Set(opened.flatMap((id) => [...memberIds(l, gateOf(l, id))]));
  const killed = (third as unknown as Row[]).filter((r) => (inPalace(r[2]) ? held.has(r[0]) : r[5] < z)).map((r) => r[0]);
  return { v: 1, level: 'journey', seed, edition: 3, shrine, shrines: [...BEFORE, ...reached], pose: null, time: 1500, kills: killed.length, deaths: 3, bosses: 3, beaten: bosses, rung: [], abilities: ['berserk', 'fire', 'phase'], killed, counted: killed, spent: [], opened, savedAt: 0 } as unknown as RunSave;
}

/** "Continue", as the page does it: the save carried over and put into the level, he at his shrine, everybody in, the gates as saved. */
function goesOn(seed: number, shrine: number) {
  const L = structuredClone(built(seed)), sim = new Sim(L, { activation: true }), s0 = savedOn3(L, shrine, seed);
  const barred = new BarredGates(sim, { opened: s0.opened ?? [], warn: () => {}, error: () => {} }); // (the bars are solid before he is placed)
  const start = { pos: { ...L.spawns.player }, yaw: 0 };
  // (as on the page of edition 4: a later one names its own people)
  const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS.filter((e) => e.edition <= 4)), L, routeFacts(L, sim.physics));
  applySaveToLevel(L, s);
  const shrines = new ShrineTracker(resumePointsOf(L), sim.physics);
  shrines.restore(s.shrine, s.shrines, s.beaten);
  const pt = resumePoint(L, shrines.last, start), pose = resolveResumePose(sim.physics, pt, null, start.pos, previousShrinePos(L, pt.shrineId));
  L.spawns.player = { ...pose.pos };
  const player = components.createPlayer(sim, L) as Player;
  components.spawnEnemies(sim, L);
  barred.restore();
  const world = worldRewind({ sim, level: L, player, gates: barred, spawns: L.spawns.enemies, runSpawn: start, killed: s.killed });
  const run = (seconds: number, whole: boolean) => {
    for (let k = 0; k < seconds / FIXED_DT; k++) {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      if (whole) player.restore?.(ctx);
      barred.step();
    }
  };
  return {
    L, s0, s, sim, barred, player, pose: pose.pos, run,
    /** He falls, and the world goes back as in the game; where he wakes. */
    dies: (): Vec3 => {
      for (let k = 0; k < 300 && player.alive(); k++) {
        player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
        run(FIXED_DT, false);
      }
      expect(player.alive(), 'he falls').toBe(false);
      run(2.2, false);
      return world.rewind(shrines.last).pose.pos;
    },
  };
}
type Run = ReturnType<typeof goesOn>;

/** Beside this shrine, on firm ground, with room for his body. */
function standsAt(r: Run, shrine: number, p: Vec3, when: string) {
  const at = shrinesOf(r.L).find((c) => c.id === shrine)!.pos;
  expect(Math.hypot(p.x - at.x, p.z - at.z), `${when}: beside shrine ${shrine}`).toBeLessThan(4);
  expect(Math.abs(p.y - at.y), `${when}: at its height`).toBeLessThan(1);
  expect(validReturnPose(r.sim.physics, p), `${when}: a safe place to stand`).not.toBeNull();
}
/** Gate 20 is shut, and it waits for all four of its keepers, alive. */
function gateHolds(r: Run, when: string) {
  const four = r.L.spawns.enemies.filter((e) => e.groupId === KEEPERS).map((e) => e.id).sort((a, b) => a - b);
  expect(four, 'the gatekeepers on the map').toHaveLength(4);
  const f = r.barred.facts().find((g) => g.def.id === GATE)!;
  expect([r.barred.isOpen(GATE), f.shut], `${when}: gate ${GATE} open, shut`).toEqual([false, true]);
  expect(f.holders!.filter((a) => a.hp() > 0).map((a) => a.id).sort((a, b) => a - b), `${when}: whom it waits for`).toEqual(four);
}

/** The palace's spaces he can get to from this one without the gate box, which is the way back to gate 20: along its plan's plain ways, through a
 *  shut gate only where the squad that lifts it stands in a space he can get to. */
function waysOn(r: Run, from: string): Set<string> {
  const name = (gate: string) => PALACE_GATES.find((g) => g.gate === gate)?.id ?? (gate === 'G8' ? 8 : -1);
  const links = fortGraph(r.L).links.filter((l) => l.kind !== 'climb' && l.a !== 'K0' && l.b !== 'K0');
  const got = new Set([from]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of links) {
      if (got.has(l.a) === got.has(l.b)) continue;
      if (l.barred && !r.barred.isOpen(name(l.barred.gate)) && !got.has(l.barred.opensWith)) continue;
      got.add(l.a).add(l.b);
      grew = true;
    }
  }
  return got;
}
const middle = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
/** From a shrine of the palace to before the Shogun's door: to the point it faces, then along the palace's main way. (21, on the gorge way: Sol's route.) */
function onFrom(seed: number, shrine: number): { x: number; z: number }[] {
  const first: Record<number, [number, number]> = { 22: [-16, 799.5], 23: [14, 874], 24: [-54, 878.5], 25: [-8, 911] };
  if (!first[shrine]) {
    const road = (JOURNEY_PARTS.get(built(seed))!.legs[2].checks as { road: { x: number; z: number }[] }).road, end = road[road.length - 1];
    return [{ x: end.x - 8, z: end.z }];
  }
  const way = [...mainWay(built(seed)), ...WEST_WAY], n = way.findIndex(([x, z]) => x === first[shrine][0] && z === first[shrine][1]);
  expect(n, 'on the main way').toBeGreaterThanOrEqual(0);
  return [PALACE_SHRINES.find((q) => q.id === shrine)!.toward, ...way.slice(n)].map(([x, z]) => ({ x, z }));
}
const covers = (b: Box3, p: Vec3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;

describe.each([1, 2, 3])('seed %i: a run of edition 3 goes on in the bamboo valley', (seed) => {
  it.each(Object.keys(PALACE).map(Number))('saved in the palace, at shrine %i: he stays there, past gate 20 and its four, with the way to the Shogun open', T, (shrine) => {
    const r = goesOn(seed, shrine), { space, opened } = PALACE[shrine];
    const past = Math.max(...gateOf(r.L, GATE).bar.map((b) => b.max.z));
    expect([r.s.edition, r.s.shrine]).toEqual([4, shrine]);
    standsAt(r, shrine, r.pose, 'at the load');
    expect(r.pose.z, 'on the palace’s side').toBeGreaterThan(past);

    // none of the four counts as dead, whatever his save says; his dead in the palace and its open gates are as they were
    const four = new Set(r.L.spawns.enemies.filter((e) => e.groupId === KEEPERS).map((e) => e.id));
    expect(r.s.killed.filter((id) => four.has(id))).toEqual([]);
    const held = opened.flatMap((id) => [...memberIds(r.L, gateOf(r.L, id))]).filter((id) => r.s0.killed.includes(id));
    expect(held.filter((id) => !r.s.killed.includes(id)), 'dead of the palace who came back').toEqual([]);
    r.run(3, true);
    gateHolds(r, 'after 3 s');
    expect(opened.filter((id) => !r.barred.isOpen(id)), 'his open gates that shut').toEqual([]);

    // the way on: no gate of the palace waits for one of the four, and the plan leads from his shrine to the Shogun's hall
    const waits = r.L.barredGates!.filter((g) => g.id !== GATE && [...memberIds(r.L, g)].some((id) => four.has(id))).map((g) => g.id);
    expect(waits, 'gates that wait for a gatekeeper').toEqual([]);
    const own = fortGraph(r.L).spaces.find((q) => q.id === space)!, at = shrinesOf(r.L).find((c) => c.id === shrine)!.pos;
    expect((own.parts ?? [own.box]).some((b) => covers(b, at)), `the shrine stands in ${space}`).toBe(true);
    expect([...waysOn(r, space)], 'where he can get to').toContain('BOSS');

    const woke = r.dies();
    standsAt(r, shrine, woke, 'after a death');
    expect(woke.z, 'after a death, on the palace’s side').toBeGreaterThan(past);
    r.run(0.5, true);
    gateHolds(r, 'after a death');
    expect(opened.filter((id) => !r.barred.isOpen(id)), 'his open gates that shut with his death').toEqual([]);
  });

  it('saved before the gate, at shrine 18: he wakes at the stables, and it still waits for all four', T, () => {
    const r = goesOn(seed, 18);
    const before = Math.min(...gateOf(r.L, GATE).bar.map((b) => b.min.z));
    expect([r.s.edition, r.s.shrine]).toEqual([4, 18]);
    standsAt(r, 18, r.pose, 'at the load');
    expect(r.pose.z, 'before the gate').toBeLessThan(before);
    r.run(3, true);
    gateHolds(r, 'after 3 s');
    const woke = r.dies();
    standsAt(r, 18, woke, 'after a death');
    r.run(0.5, true);
    gateHolds(r, 'after a death');
  });

  it.each(Object.keys(PALACE).map(Number))('the real player walks from shrine %i to the Shogun’s hall, every gate of the palace open and gate 20 shut', T, (shrine) => {
    const L = structuredClone(built(seed)), sim = new Sim(L, { activation: true });
    const opened = L.barredGates!.filter((g) => g.id !== GATE).map((g) => g.id);
    const barred = new BarredGates(sim, { opened, warn: () => {}, error: () => {} }), forts = new GateController(sim, { extraSolids: () => barred.solids() });
    barred.composeWith(() => forts.refresh());
    const start = { pos: { ...L.spawns.player }, yaw: 0 };
    const pose = resolveResumePose(sim.physics, resumePoint(L, shrine, start), null, start.pos, previousShrinePos(L, shrine));
    L.spawns.player = { ...pose.pos };
    const player = components.createPlayer(sim, L) as Player;
    components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.groupId === KEEPERS)); // (nobody but the four: the way, not the fights)
    barred.restore();
    for (const f of L.forts.filter((q) => q.id < 4)) sim.events.emit('bossDefeated', { fortId: f.id, enemyId: f.bossSpawnId } as never);
    resumePlayer(player, pose.pos, sim.context(emptyInput(), FIXED_DT));
    const hall = L.forts.find((q) => q.id === 4)!, door = middle(hall.gate ?? hall.entrances[0]), inside = middle(hall.courtyard);
    const r = driveRoute(sim, player, [{ x: pose.pos.x, z: pose.pos.z }, ...onFrom(seed, shrine), { x: door.x, z: door.z - 4 }, { x: door.x, z: door.z + 1 }, inside], { legTimeout: 25, onStep: () => { barred.step(); forts.step(); } });
    expect(r.failure).toBeNull();
    expect(Math.hypot(player.pos.x - inside.x, player.pos.z - inside.z), 'in the hall').toBeLessThan(1.4);
    expect(barred.isOpen(GATE), 'gate 20').toBe(false);
  });
});

it('the control: a shut gate whose squad he cannot get to stops him on the plan', T, () => {
  const r = goesOn(1, 22);
  expect([2, 3].map((id) => r.barred.isOpen(id)), 'gates 2 and 3').toEqual([false, false]);
  expect(waysOn(r, 'K3').has('KD'), 'from the lane back into the drill yard, whose own squad lifts gate 2').toBe(false);
  expect(waysOn(r, 'KD').has('K3'), 'and out of it').toBe(true);
});
