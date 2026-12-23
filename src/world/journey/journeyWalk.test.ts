// THE WHOLE JOURNEY, START TO THE SHOGUN's HALL (the lead, HEAD 3's leg 4 half): on the journey with all four arenas
// (`buildJourney(seed, { arenas })`), the game's own debug start (`resolveDebugStart` + `applyDebugStart`, at=start&skip=4)
// and the real `GateController`, the REAL player (createPlayer) driven from the start through leg 1 and the King's fort,
// leg 2 (the gap), the Empress's court, leg 3 (the slot gorge), the Ronin's court, leg 4 (the temple gorge) to the hall's
// floor: every stage completes, every shrine is passed in route order. And `skip=2` still seals the Ronin's court when he
// engages. What cannot pass yet on this base is a `todo` naming its reason (never skipped silently).
import { describe, expect, it } from 'vitest';
import type { Box3, Vec3 } from '../../core/math';
import type { Action, GameEvents, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { PALACE_SHRINES } from './palace/shrines';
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
import { STRETCH_OF } from '../stretch';
import { STONE_BRIDGE, STONE_BRIDGE_OF } from '../stoneBridge';
import { leap } from '../stoneBridge.testkit';
import { FOREST_DESIGN } from './forestHunt.design';
import { phaseKit } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { ozDeep } from './stretch.testkit';

const T = { timeout: 3_600_000 };
const ARENAS = ['A2', 'A3', 'A4'] as const;
/** The legs' sections reach the level with the world coder's HEAD 1 (a555253: an extension's sections appended): flip when
 *  HEAD 1 is merged into this branch — the two tests it gates then run (until then they say TODO, never skipped silently). */
const SECTIONS_ON_LEVEL = true; // (the world coder's a555253: the assembly appends the legs' sections)
/** A fort's way in: its gate, its first entrance, or — a SEAL-ONLY fort (the world coder's closed arena: no gate, no
 *  entrances, its shut entrance and exit seal in `Fort.seal`) — its shut entrance, `seal[0]`. */
const wayIn = (f: { gate?: Box3; entrances: Box3[]; seal?: Box3[] }): Box3 => f.gate ?? f.entrances[0] ?? f.seal![0];
const mid = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
const xz = (p: { x: number; z: number }) => ({ x: p.x, z: p.z });

/** `buildJourney(1, { arenas })` BUILT ONCE PER ARENA SET for this file (the lead's CI budget); each caller gets its own copy
 *  (a debug start changes the level), registered with the same journey parts. */
const builtCache = new Map<string, Level>();
function journeyLevel(arenas: readonly string[]): Level {
  const k = arenas.join(',');
  let L = builtCache.get(k);
  if (!L) builtCache.set(k, (L = buildJourney(1, { arenas: [...arenas] })));
  const c = structuredClone(L);
  JOURNEY_PARTS.set(c, JOURNEY_PARTS.get(L)!);
  const sr = STRETCH_OF.get(L);
  if (sr) STRETCH_OF.set(c, sr);
  const bb = STONE_BRIDGE_OF.get(L);
  if (bb) STONE_BRIDGE_OF.set(c, bb);
  return c;
}

/** The journey with all four arenas and a debug start applied the game's way (before the player and the gates). */
function journey(params: string, arenas: readonly string[] = ARENAS): { L: Level; sim: Sim; player: Player; gates: GameEvents['gate'][]; shrines: number[]; engaged: GameEvents['bossEngaged'][] } {
  const L = journeyLevel(arenas);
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
  // (with Phase, as every player here has it: the Hollow Ronin's power, and his fort stands before the stone bridge)
  player = createPlayer({ spawn: L.spawns.player, yaw: L.spawns.playerYaw, combat: phaseKit() });
  sim.add(player);
  const gates: GameEvents['gate'][] = [];
  const shrines = reached;
  const engaged: GameEvents['bossEngaged'][] = [];
  sim.events.on('gate', (e) => gates.push(e));
  sim.events.on('bossEngaged', (e) => engaged.push(e));
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { L, sim, player: player!, gates, shrines, engaged };
}

/** THE NEW VALLEY's WAY (the user's: up the cliff, over the stone bridge): from where he stands at the great stair's top, by the lit
 *  trail over the lower bridge and up the climb to the near half; across the gap; from the landing to the trail's end at the
 *  stables' torii, where the old road goes on. Every point is the built level's own path. Returns null on a level without that
 *  valley (the old road then runs all the way). */
function valleyWay(L: Level, sim: Sim, player: Player, go: (name: string, pts: RoutePoint[]) => void): { end: { x: number; z: number } } | null {
  const bridge = STONE_BRIDGE_OF.get(L);
  if (!bridge) return null;
  const near: { x: number; z: number }[] = [];
  const far: { x: number; z: number }[] = [];
  let half = near;
  const W = FOREST_DESIGN.litWay;
  for (let i = 0; i + 1 < W.length; i++) {
    const t = FOREST_DESIGN.trails.find((q) => (q.a === W[i] && q.b === W[i + 1]) || (q.a === W[i + 1] && q.b === W[i]))!;
    const path = L.paths!.find((q) => q.id === `forest-trail-${t.a}-${t.b}`)!;
    if (t.gap) {
      half = far;
      continue;
    }
    half.push(...(t.a === W[i] ? path.points : [...path.points].reverse()).map(xz));
  }
  go('the lit way to the gorge', near);
  // THE TWO JUMPS, west, as `stoneBridge.test.ts` proves them: a sprint, a jump off the end, a second at its top and a Phase step, onto
  // the platform; back to its near end; the same again.
  const { platform: { box }, east, west, top } = bridge;
  const why: string[] = [];
  let over = false;
  for (let n = 0; n < 4 && !over; n++) {
    // (a fall puts him back on the east half: up to his run-up again)
    for (let k = 0; k < 240 && player.pos.x < east.end + 7; k++) sim.step(inp({ yaw: Math.PI / 2, down: ['forward'] as Action[], pressed: [] }), FIXED_DT);
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
    const one = leap(sim, player, null, -1, east.end, box.max.x, box.max.y, { phase: true, stop: true, z: STONE_BRIDGE.z });
    if (!one.ok) {
      why.push(`first gap: ${one.why}`);
      continue;
    }
    for (let k = 0; k < 200 && player.pos.x < box.max.x - 0.7; k++) sim.step(inp({ yaw: Math.PI / 2, down: ['forward', 'sneak'] as Action[], pressed: [] }), FIXED_DT);
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
    const two = leap(sim, player, null, -1, box.min.x, west.end, top, { phase: true, stop: false, z: STONE_BRIDGE.z });
    if (!two.ok) why.push(`second gap: ${two.why}`);
    over = two.ok;
  }
  console.log(`WALK the stone bridge: ${over ? 'across' : 'NOT across'}, at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)})${why.length ? `; before that ${why.join(', ')}` : ''}`);
  expect(over, 'across the stone bridge').toBe(true);
  for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
  go("the landing to the stables' torii", far.filter((q) => q.x < player.pos.x - 1));
  return { end: far[far.length - 1] };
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
    const g2 = mid(wayIn(A2));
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
    // THE SKELETON HEAD (the user's "skeleton first"): the Ronin's court a CLOSED SHELL — no fort record, its gate shut for
    // good — the walk ends 1.5 m before his shut gate; leg 4 is walked from its own debug start in the next test
    if (!L.forts.some((f) => /Ronin/.test(f.name))) {
      const shut = L.solids.find((q) => q.tag === 'gate-shut' && q.box.min.z > LEG3_SLOT.far.lip)!;
      const gs = mid(shut.box);
      stage('leg 3 on to the Ronin\'s SHUT gate (the skeleton head)', [...road3.filter((p) => p.z > LEG3_SLOT.far.lip + 1 && p.z < gs.z - 2).map(xz), { x: gs.x, z: shut.box.min.z - 1.5 }]);
      expect(Math.hypot(player.pos.x - gs.x, player.pos.z - (shut.box.min.z - 1.5))).toBeLessThan(2);
      const want = L.checkpoints.filter((c) => c.shrine && c.pos.z < gs.z).map((c) => c.id);
      console.log(`WALK (skeleton) shrines passed ${J.shrines.map((id) => L.checkpoints.find((c) => c.id === id)!.name).join(' → ')} (of ${want.length} before the shut gate)`);
      expect(J.shrines).toEqual(want);
      return;
    }
    // 5. the far deck, the terrace and its stairs, the Ronin's gate, his court, his exit and the great stair to leg 4
    const A3 = fort(3);
    const g3 = mid(wayIn(A3));
    stage('leg 3 on to the Ronin\'s gate', [...road3.filter((p) => p.z > LEG3_SLOT.far.lip + 1 && p.z < g3.z - 2).map(xz), { x: g3.x, z: g3.z - 1.5 }]);
    const c3m = mid(A3.courtyard);
    // (LEG 4 NOT APPLIED on this base — HEAD 1 applies legs 2 and 3; the world coder's skeleton head applies `journeyLeg4`:
    // the walk ends on the Ronin's floor, every shrine before it in order)
    if (!leg4) {
      stage("into the Ronin's court (leg 4 not applied on this base)", [{ x: g3.x, z: g3.z + 1.5 }, xz(c3m)]);
      const want3 = L.checkpoints.filter((c) => c.shrine && c.pos.z < A3.bounds.max.z).map((c) => c.id);
      console.log(`WALK (no leg 4 on this base) shrines passed ${J.shrines.map((id) => L.checkpoints.find((c) => c.id === id)!.name).join(' → ')} (of ${want3.length} before the Ronin's court)`);
      expect(J.shrines).toEqual(want3);
      return;
    }
    const road4 = leg4.checks.road;
    const stair = P.ctx.layout.paths.find((p) => p.id === 'great-stair');
    stage('the Ronin\'s court and the great stair', [{ x: g3.x, z: g3.z + 1.5 }, xz(c3m), ...(stair ? stair.points.map(([x, , z]) => ({ x, z })) : []), xz(road4[0])], 40);
    // 6. leg 4: the forest, the village, the climb, the forecourt, the gorge stair to the run-up; the chain (three kicks)
    const GJ = ozDeep(LEG4_JOURNEY.gorge, L); // (the layout in OLD coordinates, read on the stretched level)
    const runX = GJ.faces.west.x1;
    const start4 = { x: runX + 3.5, z: GJ.entry.z0 - 5.5 };
    const v4 = valleyWay(L, sim, player, (name, pts) => stage(name, pts, 40));
    stage('leg 4 to the temple gorge', [...road4.slice(1).filter((p) => p.z > (v4 ? v4.end.z + 1 : -Infinity) && p.z < GJ.entry.z0 - 5.5).map(xz), start4], 40);
    const c4 = slotChain(sim, player, { wall: { from: { x: runX, z: GJ.entry.z0 + 0.5 }, to: { x: runX, z: GJ.faces.west.z1 } }, exchanges: 3 });
    console.log(`WALK the temple gorge: ${c4.runs.length} runs, first ground ${c4.firstGround ? `(${c4.firstGround.x.toFixed(1)}, ${c4.firstGround.y.toFixed(2)}, ${c4.firstGround.z.toFixed(1)})` : 'none'}`);
    expect(c4.firstGround && c4.firstGround.z >= GJ.far.z0 - 1.3, 'across the temple gorge').toBe(true);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    // 7. the far deck to the Shogun's doorway and onto his hall's floor
    const A4 = fort(4);
    const hall = mid(A4.courtyard);
    const g4 = mid(wayIn(A4));
    const bx = (b: Box3) => `x ${b.min.x.toFixed(1)}…${b.max.x.toFixed(1)} y ${b.min.y.toFixed(1)}…${b.max.y.toFixed(1)} z ${b.min.z.toFixed(1)}…${b.max.z.toFixed(1)}`;
    console.log(`WALK A4: gate ${A4.gate ? bx(A4.gate) : 'none'}; entrances ${A4.entrances.map(bx).join(' | ')}; court ${bx(A4.courtyard)}; bounds ${bx(A4.bounds)}`);
    // (the hall's doors are in its south wall, under the court: from the annex's doorway west along the court to them)
    // (the road ends at the annex's doorway (26, 820); its opening into the court is the court's east side at x 22,
    // z 817.5…822.5 — straight through it, across the court to the hall's south doors (the fort's gate), onto the floor)
    const door = road4[road4.length - 1];
    stage('the far deck to the Shogun\'s hall', [...road4.filter((p) => p.z >= GJ.far.z0).map(xz), { x: door.x - 8, z: door.z }, { x: g4.x, z: g4.z - 4 }, { x: g4.x, z: g4.z + 1 }, xz(hall)], 40);
    expect(A4.courtyard.min.x <= player.pos.x && player.pos.x <= A4.courtyard.max.x && A4.courtyard.min.z <= player.pos.z && player.pos.z <= A4.courtyard.max.z, "on the hall's floor").toBe(true);
    // every shrine passed, in the level's route order (this walk takes the temple gorge to his door: the palace's TERRACE and
    // FORECOURT shrines stand on the way round by its west wing, walked by `palace/shrines.test.ts`)
    const westWing = new Set(PALACE_SHRINES.filter((s) => s.key === 'TERRACE' || s.key === 'FORECOURT').map((s) => s.name));
    expect(L.checkpoints.filter((c) => c.shrine && westWing.has(c.name ?? '')).length, 'exactly the two west-wing shrines are exempt').toBe(2);
    const want = L.checkpoints.filter((c) => c.shrine && !westWing.has(c.name ?? '')).map((c) => c.id);
    console.log(`WALK shrines passed ${J.shrines.map((id) => L.checkpoints.find((c) => c.id === id)!.name).join(' → ')} (of ${want.length})`);
    expect(J.shrines).toEqual(want);
  });

  it("leg 4's debug starts: leg4-forest, -village, -climb, -forecourt, -gorge, each skipping 3 forts (journeyLeg4's)", T, (ctx) => {
    const L = journeyLevel(ARENAS);
    if (!JOURNEY_PARTS.get(L)!.legs[2]) {
      console.log('WALK leg 4 sections: journeyLeg4 is NOT APPLIED on this base (HEAD 1 applies legs 2 and 3; the world coder\'s skeleton head applies leg 4)');
      return ctx.skip();
    }
    const ids = ['leg4-forest', 'leg4-village', 'leg4-climb', 'leg4-forecourt', 'leg4-gorge'];
    // (leg 4's own sections, as journeyLeg4 hands them to applyLeg: the level keeps them once the world coder's assembly
    // appends the legs' sections — the todo below)
    const got = JOURNEY_PARTS.get(L)!.legs[2].sections.filter((q) => ids.includes(q.id));
    console.log(`WALK leg 4 sections (journeyLeg4): ${got.map((q) => `${q.id}(skip ${q.skip})`).join(', ') || 'none'}; on the level: ${(L.sections ?? []).map((q) => q.id).join(', ')}`);
    expect(got.map((q) => q.id).sort()).toEqual([...ids].sort());
    for (const q of got) expect(q.skip, q.id).toBe(3);
  });

  (SECTIONS_ON_LEVEL ? it : it.todo)("leg 4 from its own debug start (?at=leg4-forest&skip=3): the forest, the village, the climb, the temple gorge, to the Shogun's door (his hall on the full head; its shut gate on the skeleton head)", T, (ctx) => {
    if (!JOURNEY_PARTS.get(journeyLevel(ARENAS))!.legs[2]) {
      console.log('WALK leg 4 from leg4-forest: journeyLeg4 is NOT APPLIED on this base (the skeleton head applies it)');
      return ctx.skip();
    }
    const J = journey('at=leg4-forest&skip=3');
    const { L, sim, player } = J;
    const P = JOURNEY_PARTS.get(L)!;
    const road4 = P.legs[2].checks.road;
    const GJ = ozDeep(LEG4_JOURNEY.gorge, L); // (the layout in OLD coordinates, read on the stretched level)
    const runX = GJ.faces.west.x1;
    valleyWay(L, sim, player, (name, pts) => {
      const r = driveRoute(sim, player, [xz(player.pos), ...pts], { legTimeout: 40 });
      console.log(`WALK (from leg4-forest) ${name}: ${r.legs}/${pts.length} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, failure ${r.failure}`);
      expect(r.failure, name).toBeNull();
    });
    const r1 = driveRoute(sim, player, [xz(player.pos), ...road4.filter((p) => p.z > player.pos.z + 1 && p.z < GJ.entry.z0 - 5.5).map(xz), { x: runX + 3.5, z: GJ.entry.z0 - 5.5 }], { legTimeout: 40 });
    console.log(`WALK leg 4 (from leg4-forest) to the temple gorge: ${r1.legs} legs, failure ${r1.failure}`);
    expect(r1.failure).toBeNull();
    const c4 = slotChain(sim, player, { wall: { from: { x: runX, z: GJ.entry.z0 + 0.5 }, to: { x: runX, z: GJ.faces.west.z1 } }, exchanges: 3 });
    expect(c4.firstGround && c4.firstGround.z >= GJ.far.z0 - 1.3, 'across the temple gorge').toBe(true);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    const A4 = L.forts.find((f) => /Shogun|hall/i.test(f.name)) ?? L.forts[3];
    const door = road4[road4.length - 1];
    if (A4 && A4.bossSpawnId >= 0) {
      const g4 = mid(wayIn(A4));
      const r2 = driveRoute(sim, player, [xz(player.pos), ...road4.filter((p) => p.z >= GJ.far.z0).map(xz), { x: door.x - 8, z: door.z }, { x: g4.x, z: g4.z - 4 }, { x: g4.x, z: g4.z + 1 }, xz(mid(A4.courtyard))], { legTimeout: 40 });
      console.log(`WALK leg 4 on to the hall's floor: ${r2.legs} legs, failure ${r2.failure}`);
      expect(r2.failure).toBeNull();
    } else {
      // the skeleton head: the Shogun's hall is a SEAL-ONLY fort — its shut door is `seal[0]` (the world coder); walk to
      // the door, then try through it: the walk stops there, outside the hall
      expect(A4, "the Shogun's fort").toBeTruthy();
      const shut = A4!.seal![0];
      const s0 = mid(shut);
      const g4 = mid(A4!.courtyard);
      const r2 = driveRoute(sim, player, [xz(player.pos), ...road4.filter((p) => p.z >= GJ.far.z0).map(xz), { x: door.x - 8, z: door.z }, { x: s0.x, z: shut.min.z - 1.5 }], { legTimeout: 40 });
      console.log(`WALK leg 4 on to the Shogun's SHUT door (seal[0], the skeleton head): ${r2.legs} legs, failure ${r2.failure}, at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
      expect(r2.failure).toBeNull();
      const r3 = driveRoute(sim, player, [xz(player.pos), xz(g4)], { legTimeout: 15 });
      console.log(`WALK leg 4 through the shut door: failure ${r3.failure}, at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
      expect(r3.failure, 'stopped at the shut door').not.toBeNull();
      expect(player.pos.z, 'outside the hall').toBeLessThan(shut.max.z + 0.5);
    }
  });

  (SECTIONS_ON_LEVEL ? it : it.todo)("every leg-4 section resolves as the game's debug start (?at=<id>): leg4-forest, -village, -climb, -forecourt, -gorge, skipping min(3, forts) forts", T, (ctx) => {
    const L = journeyLevel(ARENAS);
    if (!JOURNEY_PARTS.get(L)!.legs[2]) {
      console.log('WALK leg 4 sections on the level: journeyLeg4 is NOT APPLIED on this base (the skeleton head applies it)');
      return ctx.skip();
    }
    const probe = new PhysicsWorld(L);
    for (const id of ['leg4-forest', 'leg4-village', 'leg4-climb', 'leg4-forecourt', 'leg4-gorge']) {
      const sec = resolveDebugStart(new URLSearchParams(`at=${id}`), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
      expect(sec, id).not.toBeNull();
      expect(sec!.fortsBefore, id).toBe(Math.min(3, L.forts.length));
    }
  });

  it('NO SKIP (at=start): the walk stops at the first sealed exit — the King\'s fort — while its boss stands', T, () => {
    const J = journey('at=start');
    const { L, sim, player } = J;
    const seal = L.forts[0].seal?.[0];
    expect(seal, "the King's fort has an exit seal").toBeTruthy();
    const end1 = ASCENT_ROUTE.findIndex((q) => q.z >= JOURNEY_CUT - 0.6);
    const r = driveRoute(sim, player, [xz(player.pos), ...ASCENT_ROUTE.slice(1, end1 < 0 ? ASCENT_ROUTE.length : end1)], { legTimeout: 20 });
    console.log(`WALK no skip: ${r.legs} legs, failure ${r.failure}, at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}); the seal ${mid(seal!).x.toFixed(1)}, ${mid(seal!).z.toFixed(1)}`);
    expect(r.failure, 'the walk is stopped').not.toBeNull();
    expect(player.pos.z, 'not past the exit seal').toBeLessThan(seal!.max.z + 0.5);
  });

  it("`skip=2` (raw coordinates before his gate): the walk stops at the Ronin's SHUT entrance when his court is a closed shell (a seal-only fort)", T, (ctx) => {
    // (the journey with only A1 and A2 live: the world coder's assembly seals the first arena not built live — A3)
    // (raw coordinates on the terrace before his gate, skip 2: a seal-only fort has no gate or entrance, so the game's
    // `boss3` / `arena3` starts do not exist for it — src/game/debugStart.ts derives them from gate ?? entrances[0])
    const J = journey('at=41,484&skip=2', ['A2']);
    const { L, sim, player } = J;
    const A3 = L.forts[2];
    if (!A3 || A3.bossSpawnId >= 0) {
      console.log(`WALK skip=2 shut entrance: ${A3 ? "the Ronin's court is LIVE on this head (his boss fights; the gate closes on his engagement — the test above)" : 'no third fort'}: this test is for the skeleton head's SEAL-ONLY Ronin court (the world coder's closed arena)`);
      return ctx.skip();
    }
    const e = wayIn(A3);
    const c = mid(A3.courtyard);
    const r = driveRoute(sim, player, [xz(player.pos), { x: mid(e).x, z: e.min.z - 1.5 }, xz(c)], { legTimeout: 20 });
    console.log(`WALK skip=2: ${r.legs} legs, failure ${r.failure}, at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
    expect(r.failure, 'stopped at the shut entrance').not.toBeNull();
    expect(player.pos.z, 'outside the court').toBeLessThan(e.max.z + 0.5);
  });

  it("the legs' sections skip every sealed court before them: leg 3's skip 2, leg 4's skip 3 — a jump never leaves a sealed court between the player and the section", T, () => {
    const L = journeyLevel(ARENAS);
    const P = JOURNEY_PARTS.get(L)!;
    const want = [1, 2, 3];
    P.legs.forEach((leg, i) => {
      for (const q of leg.sections) {
        expect(q.skip, `${q.id}`).toBe(want[i]);
        // every fort whose court lies before the section along the journey (its far edge south of it) is within the skip
        const before = L.forts.map((f, k) => ({ f, k })).filter(({ f }) => f.bounds.max.z < q.pos.z);
        for (const { f, k } of before) expect(k, `${q.id}: ${f.name} lies before it and must be skipped`).toBeLessThan(q.skip ?? 0);
      }
    });
    console.log(`WALK sections' skips: ${P.legs.map((leg) => leg.sections.map((q) => `${q.id}:${q.skip}`).join(' ')).join(' | ')}`);
  });

  it("the legs' debug starts ON THE LEVEL: every section journeyLeg2/3/4 hands over resolves as the game's debug start (?at=<id>) and skips its forts", T, () => {
    const L = journeyLevel(ARENAS);
    const P = JOURNEY_PARTS.get(L)!;
    const probe = new PhysicsWorld(L);
    const ids = P.legs.flatMap((leg) => leg.sections.map((q) => ({ id: q.id, skip: q.skip ?? 0 })));
    expect(ids.length).toBeGreaterThan(0);
    for (const { id, skip } of ids) {
      expect(L.sections?.some((q) => q.id === id), `${id} on the level`).toBe(true);
      const sec = resolveDebugStart(new URLSearchParams(`at=${id}`), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
      expect(sec, id).not.toBeNull();
      expect(sec!.fortsBefore, id).toBe(Math.min(skip, L.forts.length));
    }
    console.log(`WALK the legs' sections on the level: ${ids.map((q) => `${q.id}:${q.skip}`).join(' ')}`);
  });

  it("`skip=4` drops every skipped fort's WHOLE garrison (#330): no enemy of a fort's groups is spawned, the legs' squads stay", T, () => {
    const L = journeyLevel(ARENAS);
    const before = L.spawns.enemies.length;
    const fortGroups = new Set(L.spawns.enemies.filter((e) => L.forts.some((f) => f.bounds.min.x <= e.pos.x && e.pos.x <= f.bounds.max.x && f.bounds.min.z <= e.pos.z && e.pos.z <= f.bounds.max.z)).map((e) => e.groupId));
    const legsBefore = L.spawns.enemies.filter((e) => e.leg !== undefined && !fortGroups.has(e.groupId)).length;
    const probe = new PhysicsWorld(L);
    applyDebugStart(L, resolveDebugStart(new URLSearchParams('at=start&skip=4'), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) })!);
    const left = L.spawns.enemies.filter((e) => fortGroups.has(e.groupId));
    console.log(`WALK skip=4 garrisons: ${before} enemies → ${L.spawns.enemies.length}; fort groups ${[...fortGroups].join(',')}: ${left.length} left; the legs' squads ${legsBefore} → ${L.spawns.enemies.filter((e) => e.leg !== undefined && !fortGroups.has(e.groupId)).length}`);
    expect(left).toEqual([]);
    expect(L.spawns.enemies.filter((e) => e.leg !== undefined && !fortGroups.has(e.groupId)).length).toBe(legsBefore);
  });

  it.todo("the walk with the legs' squads LIVE (the forest's ambushes, the hamlet, the waystation, the landing): needs a fighting bot — the boss coder's average bot walks them per leg (seeds 1–20), not driveRoute");

  it('`skip=2` still seals the Ronin\'s court when he engages (the real GateController)', T, () => {
    const J = journey('at=boss3&skip=2');
    const { L, sim, player } = J;
    // the enemies the game's way (the registry's spawner): the Ronin and every fort's people not skipped
    components.spawnEnemies(sim, L);
    const A3 = L.forts[2];
    const g3 = mid(wayIn(A3));
    const c = mid(A3.courtyard);
    const r = driveRoute(sim, player, [xz(player.pos), { x: g3.x, z: g3.z - 1.5 }, { x: g3.x, z: g3.z + 2 }, xz(c)], { legTimeout: 30 });
    for (let k = 0; k < 600 && !J.gates.some((g) => g.fortId === A3.id && g.closed); k++) sim.step(emptyInput(), FIXED_DT);
    console.log(`WALK skip=2: into the Ronin's court ${r.legs} legs (failure ${r.failure}); engaged ${J.engaged.map((e) => `${e.name}@${e.fortId}`).join(', ')}; gate events ${J.gates.map((g) => `${g.fortId}:${g.closed ? 'closed' : 'open'}`).join(', ')}`);
    expect(J.engaged.some((e) => e.fortId === A3.id), 'the Ronin engages').toBe(true);
    expect(J.gates.some((g) => g.fortId === A3.id && g.closed), "his court's gate closes").toBe(true);
  });
});
