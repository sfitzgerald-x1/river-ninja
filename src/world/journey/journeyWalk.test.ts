// THE WHOLE JOURNEY, START TO THE SHOGUN's HALL (the lead, HEAD 3's leg 4 half): on the journey with all four arenas
// (`buildJourney(seed, { arenas })`), the game's own debug start (`resolveDebugStart` + `applyDebugStart`, at=start&skip=4)
// and the real `GateController`, the REAL player (createPlayer) driven from the start through leg 1 and the King's fort,
// leg 2 (the gap), the Empress's court, leg 3 (the slot gorge), the Ronin's court, leg 4 (the temple gorge) to the hall's
// floor: every stage completes, every shrine is passed in route order. And `skip=2` still seals the Ronin's court when he
// engages. What cannot pass yet on this base is a `todo` naming its reason (never skipped silently).
import { describe, expect, it } from 'vitest';
import type { Box3, Vec3 } from '../../core/math';
import type { GameEvents, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { ShrineTracker, shrinesOf } from '../../game/resume';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump, slotChain } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import type { RoutePoint } from '../riverValley';
import { components } from '../../game/registry';
import { buildJourney, JOURNEY_CUT, JOURNEY_PARTS } from '../ascent/journey';
import { ASCENT_ROUTE } from '../ascent/route';
import { LEG3_SLOT, LEG4_JOURNEY } from '../relief';
import { LEG3_GORGE } from './leg3';

const T = { timeout: 3_600_000 };
const ARENAS = ['A2', 'A3', 'A4'] as const;
const mid = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
const xz = (p: { x: number; z: number }) => ({ x: p.x, z: p.z });

/** The journey with all four arenas and a debug start applied the game's way (before the player and the gates). */
function journey(params: string): { L: Level; sim: Sim; player: Player; gates: GameEvents['gate'][]; shrines: number[]; engaged: GameEvents['bossEngaged'][] } {
  const L = buildJourney(1, { arenas: [...ARENAS] });
  const probe = new PhysicsWorld(L);
  const sec = resolveDebugStart(new URLSearchParams(params), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
  expect(sec, params).not.toBeNull();
  applyDebugStart(L, sec!);
  const sim = new Sim(L);
  // the game steps its GateController after every simulation step (main.ts): so does every step here (the drivers too)
  const gc = new GateController(sim);
  const step = sim.step.bind(sim);
  // and its ShrineTracker (the game's own reach rule: 4 m or a shrine's activate zones, grounded, alive; no boss fight —
  // every fort before the walk is skipped)
  const tracker = new ShrineTracker(shrinesOf(L));
  const reached: number[] = [];
  let player: Player | null = null;
  sim.step = (input, dt) => {
    const c = step(input, dt);
    gc.step();
    if (player) {
      const cp = tracker.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false);
      if (cp) reached.push(cp.id);
    }
    return c;
  };
  player = createPlayer({ spawn: L.spawns.player, yaw: L.spawns.playerYaw });
  sim.add(player);
  const gates: GameEvents['gate'][] = [];
  const shrines = reached;
  const engaged: GameEvents['bossEngaged'][] = [];
  sim.events.on('gate', (e) => gates.push(e));
  sim.events.on('bossEngaged', (e) => engaged.push(e));
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { L, sim, player: player!, gates, shrines, engaged };
}

describe('the whole journey: start → the Shogun\'s hall (all four arenas, at=start&skip=4, the real GateController)', () => {
  it('the real player walks every leg and crosses every gap and gorge to the hall\'s floor; every shrine in route order', T, () => {
    const J = journey('at=start&skip=4');
    const { L, sim, player } = J;
    // (#330 — a skipped fort loses its whole garrison — is on main, not on this base: until the world coder's merge of main,
    // this is a traversal walk with nobody on the road — the Sim spawns no enemies unless added — and the walk with the
    // garrisons skipped by #330 is the todo below)
    L.spawns.enemies = [];
    const P = JOURNEY_PARTS.get(L)!;
    const [leg2, leg3, leg4] = P.legs;
    const log: string[] = [];
    const stage = (name: string, pts: RoutePoint[], timeout = 30) => {
      const route = [xz(player.pos), ...pts];
      const r = driveRoute(sim, player, route, { legTimeout: timeout });
      log.push(`${name}: ${r.legs}/${route.length - 1} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, failure ${r.failure}, at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)})`);
      console.log(`WALK ${log[log.length - 1]}`);
      expect(r.failure, `${name}: ${r.failure}`).toBeNull();
    };
    const fort = (n: number) => L.forts[n - 1];
    // 1. leg 1 and the King's fort (the world coder's route, to the pond crossing's end)
    const end1 = ASCENT_ROUTE.findIndex((q) => q.z >= JOURNEY_CUT - 0.6);
    // (the route's own points: their moves — the pond's bridge and stone hops — kept)
    stage('leg 1 and the King\'s fort', ASCENT_ROUTE.slice(1, end1 < 0 ? ASCENT_ROUTE.length : end1));
    // 2. leg 2 to the gap, the gap (long jump), on to the Empress's gate
    const G = leg2.checks.gap!;
    const road2 = leg2.checks.road;
    const cx = (G.south.min.x + G.south.max.x) / 2;
    stage('leg 2 to the gap', [{ x: -29.5, z: -10 }, ...road2.filter((p) => p.z > -10 && p.z < G.south.min.z - 1).map(xz), { x: cx, z: G.south.min.z + 0.5 }, { x: cx, z: G.south.max.z - 4 }]);
    const j = longJump(sim, player, { target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, rise: 0, onto: 'solid' });
    console.log(`WALK the gap: standing ${j.standing} at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)})`);
    expect(player.pos.z, 'over the gap').toBeGreaterThan(G.north.min.z - 0.1);
    const A2 = fort(2);
    const g2 = mid(A2.gate ?? A2.entrances[0]);
    stage('leg 2 on to the Empress\'s gate', [...road2.filter((p) => p.z > G.north.max.z && p.z < g2.z - 3).map(xz), { x: g2.x, z: g2.z - 2 }]);
    // 3. through the Empress's court to leg 3's road (its door at the court's far side)
    const road3 = leg3.checks.road;
    const c2 = mid(A2.courtyard);
    stage('the Empress\'s court', [{ x: g2.x, z: g2.z + 1.5 }, xz(c2), xz(road3[0])]);
    // 4. leg 3 to the slot gorge's run-up; the chain (two kicks)
    const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box;
    const lip3 = LEG3_SLOT.deck.lip;
    const start3 = { x: E.min.x - 3.5, z: lip3 - 6.5 };
    stage('leg 3 to the slot gorge', [...road3.slice(1).filter((p) => p.z < LEG3_SLOT.deck.z0).map(xz), start3], 40);
    const c3 = slotChain(sim, player, { wall: { from: { x: E.min.x, z: lip3 - 2 }, to: { x: E.min.x, z: E.max.z } }, exchanges: 2 });
    console.log(`WALK the slot gorge: ${c3.runs.length} runs, first ground ${c3.firstGround ? `(${c3.firstGround.x.toFixed(1)}, ${c3.firstGround.y.toFixed(2)}, ${c3.firstGround.z.toFixed(1)})` : 'none'}`);
    expect(c3.firstGround && c3.firstGround.z >= LEG3_SLOT.far.lip - 1.3, 'across the slot gorge').toBe(true);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    // 5. the far deck, the terrace and its stairs, the Ronin's gate, his court, his exit and the great stair to leg 4
    const A3 = fort(3);
    const g3 = mid(A3.gate ?? A3.entrances[0]);
    stage('leg 3 on to the Ronin\'s gate', [...road3.filter((p) => p.z > LEG3_SLOT.far.lip + 1 && p.z < g3.z - 2).map(xz), { x: g3.x, z: g3.z - 1.5 }]);
    const road4 = leg4.checks.road;
    const stair = P.ctx.layout.paths.find((p) => p.id === 'great-stair');
    const c3m = mid(A3.courtyard);
    stage('the Ronin\'s court and the great stair', [{ x: g3.x, z: g3.z + 1.5 }, xz(c3m), ...(stair ? stair.points.map(([x, , z]) => ({ x, z })) : []), xz(road4[0])], 40);
    // 6. leg 4: the forest, the village, the climb, the forecourt, the gorge stair to the run-up; the chain (three kicks)
    const GJ = LEG4_JOURNEY.gorge;
    const runX = GJ.faces.west.x1;
    const start4 = { x: runX + 3.5, z: GJ.entry.z0 - 5.5 };
    stage('leg 4 to the temple gorge', [...road4.slice(1).filter((p) => p.z < GJ.entry.z0 - 5.5).map(xz), start4], 40);
    const c4 = slotChain(sim, player, { wall: { from: { x: runX, z: GJ.entry.z0 + 0.5 }, to: { x: runX, z: GJ.faces.west.z1 } }, exchanges: 3 });
    console.log(`WALK the temple gorge: ${c4.runs.length} runs, first ground ${c4.firstGround ? `(${c4.firstGround.x.toFixed(1)}, ${c4.firstGround.y.toFixed(2)}, ${c4.firstGround.z.toFixed(1)})` : 'none'}`);
    expect(c4.firstGround && c4.firstGround.z >= GJ.far.z0 - 1.3, 'across the temple gorge').toBe(true);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    // 7. the far deck to the Shogun's doorway and onto his hall's floor
    const A4 = fort(4);
    const hall = mid(A4.courtyard);
    const g4 = mid(A4.gate ?? A4.entrances[0]);
    const bx = (b: Box3) => `x ${b.min.x.toFixed(1)}…${b.max.x.toFixed(1)} y ${b.min.y.toFixed(1)}…${b.max.y.toFixed(1)} z ${b.min.z.toFixed(1)}…${b.max.z.toFixed(1)}`;
    console.log(`WALK A4: gate ${A4.gate ? bx(A4.gate) : 'none'}; entrances ${A4.entrances.map(bx).join(' | ')}; court ${bx(A4.courtyard)}; bounds ${bx(A4.bounds)}`);
    // (the hall's doors are in its south wall, under the court: from the annex's doorway west along the court to them)
    // (the road ends at the annex's doorway (26, 820); its opening into the court is the court's east side at x 22,
    // z 817.5…822.5 — straight through it, across the court to the hall's south doors (the fort's gate), onto the floor)
    const door = road4[road4.length - 1];
    stage('the far deck to the Shogun\'s hall', [...road4.filter((p) => p.z >= GJ.far.z0).map(xz), { x: door.x - 8, z: door.z }, { x: g4.x, z: g4.z - 4 }, { x: g4.x, z: g4.z + 1 }, xz(hall)], 40);
    expect(A4.courtyard.min.x <= player.pos.x && player.pos.x <= A4.courtyard.max.x && A4.courtyard.min.z <= player.pos.z && player.pos.z <= A4.courtyard.max.z, "on the hall's floor").toBe(true);
    // every shrine passed, in the level's route order
    const want = L.checkpoints.filter((c) => c.shrine).map((c) => c.id);
    console.log(`WALK shrines passed ${J.shrines.map((id) => L.checkpoints.find((c) => c.id === id)!.name).join(' → ')} (of ${want.length})`);
    expect(J.shrines).toEqual(want);
  });

  it("leg 4's debug starts: leg4-forest, -village, -climb, -forecourt, -gorge, each skipping 3 forts (journeyLeg4's)", T, () => {
    const L = buildJourney(1, { arenas: [...ARENAS] });
    const ids = ['leg4-forest', 'leg4-village', 'leg4-climb', 'leg4-forecourt', 'leg4-gorge'];
    // (leg 4's own sections, as journeyLeg4 hands them to applyLeg: the level keeps them once the world coder's assembly
    // appends the legs' sections — the todo below)
    const got = JOURNEY_PARTS.get(L)!.legs[2].sections.filter((q) => ids.includes(q.id));
    console.log(`WALK leg 4 sections (journeyLeg4): ${got.map((q) => `${q.id}(skip ${q.skip})`).join(', ') || 'none'}; on the level: ${(L.sections ?? []).map((q) => q.id).join(', ')}`);
    expect(got.map((q) => q.id).sort()).toEqual([...ids].sort());
    for (const q of got) expect(q.skip, q.id).toBe(3);
  });

  it.todo("the legs' debug starts ON THE LEVEL (?at=leg4-climb …): the assembly replaces `level.sections` after the legs (src/world/ascent/build.ts ascentSections) — the world coder's fix (append the legs' sections) is queued");

  it.todo('the same walk WITH the garrisons, `skip=4` dropping each skipped fort\'s whole garrison (#330 — on main, not on this base: needs the world coder\'s merge of main into the head)');

  it('`skip=2` still seals the Ronin\'s court when he engages (the real GateController)', T, () => {
    const J = journey('at=boss3&skip=2');
    const { L, sim, player } = J;
    // the enemies the game's way (the registry's spawner): the Ronin and every fort's people not skipped
    components.spawnEnemies(sim, L);
    const A3 = L.forts[2];
    const g3 = mid(A3.gate ?? A3.entrances[0]);
    const c = mid(A3.courtyard);
    const r = driveRoute(sim, player, [xz(player.pos), { x: g3.x, z: g3.z - 1.5 }, { x: g3.x, z: g3.z + 2 }, xz(c)], { legTimeout: 30 });
    for (let k = 0; k < 600 && !J.gates.some((g) => g.fortId === A3.id && g.closed); k++) sim.step(emptyInput(), FIXED_DT);
    console.log(`WALK skip=2: into the Ronin's court ${r.legs} legs (failure ${r.failure}); engaged ${J.engaged.map((e) => `${e.name}@${e.fortId}`).join(', ')}; gate events ${J.gates.map((g) => `${g.fortId}:${g.closed ? 'closed' : 'open'}`).join(', ')}`);
    expect(J.engaged.some((e) => e.fortId === A3.id), 'the Ronin engages').toBe(true);
    expect(J.gates.some((g) => g.fortId === A3.id && g.closed), "his court's gate closes").toBe(true);
  });
});
