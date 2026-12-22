// THE DOOR-LINE RULE (the captain's `src/core/gates.ts`, the Mechanics Lead's job e9e06bd1): a body on a gate's line or in
// a ward's footprint must not hold a boss fort's seal open for ever. These rows are the captain's tests for that rule. They
// drive the REAL player, `GateController({ swing: true })` and the REAL bosses on the finished journey (`buildJourney`), and
// assert WHAT the rule must guarantee, not how:
//   (a) within N s of the boss engaging a player whose centre is inside the fort's seal box (`sealInside`, else its
//       courtyard), every ward strip and the gate that has no body in it is solid;
//   (b) the fight never runs longer than N s with any side open while the player stands within the fort's footprint;
//   (c) a body is never inside a solid gate / ward, never out of the level, never killed by the geometry;
//   (d) stepping fully in resolves it: the fort is sealed within N s with him inside.
// The rule is the pair: the captain's core half (`rn/gate-nudge`: GateController emits `gateNudge`) + this branch's motor
// half (the Player floors his velocity along `dir` at GATE_NUDGE_SPEED in every state). On main (c1c6126, without the
// pair) the rows marked "main:" in their titles fail with the numbers given there. The player's health is refilled after each hit so a row is never cut
// short by his death (a hit is not part of what is measured).
// Default: seed 1, short holds (≤ ~35 s). JOURNEY_LONG=1: seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Action, Fort, Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { GATE_CLEAR_M, GATE_HOLD_S, GATE_NUDGE_HOLD_S, GATE_NUDGE_SPEED, GATE_SWING_S, GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { jz } from '../../world/stretch'; // the stretch: an OLD z (as pinned here) → the journey's z
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const LONG = env.JOURNEY_LONG === '1';
const SEEDS = LONG ? [1, 2, 3] : [1];
/** The rule's bound (s), the Lead's ruling: every strip and the gate solid within GATE_NUDGE_HOLD_S + 1.5 s of the
 *  condition starting (engaged, his centre inside the seal box). Once a nudge has cleared him the core starts the swing at
 *  once (78781d83), so the body-safety hold GATE_HOLD_S no longer adds to it. */
const N = GATE_NUDGE_HOLD_S + 1.5;
/** With his centre OUTSIDE the seal box there is no nudge: the boss's leash must end the fight (6 s + reaction). */
const LEASH = 7.5;
/** The try-to-stay list: none holds the line past GATE_HOLD_S + 2 s. */
const STAY = GATE_NUDGE_HOLD_S + 2;
const HOLD = LONG ? 20 : Math.max(N, LEASH) + 1.5;
/** Class D's bound (the Lead's ruling): a body alternating across the seal box's edge is sealed in or let go within 12.0 s. */
const D_BOUND = 12.0;
void GATE_SWING_S; void GATE_HOLD_S; void GATE_NUDGE_HOLD_S;

const levels = new Map<number, Level>();
const journeyLevel = (seed: number) => {
  let L = levels.get(seed);
  if (!L) { L = buildJourney(seed); levels.set(seed, L); }
  return structuredClone(L);
};

interface Rig { sim: Sim; gc: GateController; p: Player; f: Fort; boss: { notice: (c: unknown, at: unknown, why: string) => void; pos: { x: number; z: number } }; engaged: boolean; hits: number; nudges: number }

function rig(seed: number, start: string, fortId: number, bossName: RegExp): Rig {
  const L = journeyLevel(seed);
  const probe = new PhysicsWorld(L);
  const sec = resolveDebugStart(new URLSearchParams(start), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
  applyDebugStart(L, sec!);
  const sim = new Sim(L);
  const gc = new GateController(sim, { swing: true });
  const p = createPlayer({ spawn: L.spawns.player, yaw: L.spawns.playerYaw, combat: phaseKit() });
  sim.add(p);
  components.spawnEnemies(sim, L);
  const f = L.forts.find((q) => q.id === fortId)!;
  const cx = (f.courtyard.min.x + f.courtyard.max.x) / 2, cz = (f.courtyard.min.z + f.courtyard.max.z) / 2;
  const boss = sim.actors
    .filter((a) => bossName.test(a.constructor?.name ?? '') && typeof (a as unknown as { notice?: unknown }).notice === 'function')
    .sort((a, b) => Math.hypot(a.pos.x - cx, a.pos.z - cz) - Math.hypot(b.pos.x - cx, b.pos.z - cz))[0] as unknown as Rig['boss'];
  const r: Rig = { sim, gc, p, f, boss, engaged: false, hits: 0, nudges: 0 };
  (sim.events as unknown as { on: (n: string, h: (e: { fortId: number }) => void) => void }).on('gateNudge', (e) => { if (e.fortId === fortId) r.nudges++; });
  sim.events.on('bossEngaged', (e) => { if (e.fortId === fortId) r.engaged = true; });
  sim.events.on('bossDisengaged', (e) => { if (e.fortId === fortId) r.engaged = false; });
  sim.events.on('bossDefeated', (e) => { if (e.fortId === fortId) { r.engaged = false; (r as unknown as { defeated: boolean }).defeated = true; } });
  const step = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const before = p.health.hp;
    const c = step(input, dt);
    gc.step();
    if (p.health.hp < before && p.alive()) { r.hits += before - p.health.hp; p.health.hp = p.health.max; }
    return c;
  };
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  if (!boss) throw new Error(`no boss matching ${bossName} near fort ${fortId}`);
  return r;
}

/** Place the player on the surface the row NAMES: a given top `y`, else the FLOOR — dropped from just above the fort's
 *  floor (its seal box's / courtyard's bottom + 2.5 m), never from high above (the Lead, e50830a0: dropped from y 200 the
 *  Shogun's rows stood him on his hall's ROOF (87.2, his floor is 78.0) and her lip rows on the façade's front crown (46.0,
 *  her floor 30.0)). Asserts he ends within 0.3 m of that surface. */
const place = (r: Rig, x: number, z: number, y?: number) => {
  const floorDrop = (r.f.sealInside ?? r.f.courtyard).min.y + 2.5;
  const surface = y ?? r.sim.physics.groundHeight(x, z, floorDrop).y;
  r.p.respawn({ x, y: surface, z }, r.sim.context(emptyInput(), FIXED_DT));
  for (let k = 0; k < 10; k++) r.sim.step(emptyInput(), FIXED_DT);
  expect(Math.abs(r.p.pos.y - surface), `placed at (${x}, ${z}) on the named surface ${surface.toFixed(2)}: he is at y ${r.p.pos.y.toFixed(2)}`).toBeLessThanOrEqual(0.3);
};
const engage = (r: Rig) => r.boss.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.p.pos }, 'sight');

const overlaps = (a: Box3, b: Box3) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
const centreIn = (r: Rig, c: Box3) => { const b = r.p.bounds(); const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z; };
const bodyIn = (r: Rig, box: Box3) => r.sim.actors.some((a) => a.alive() && overlaps(a.bounds(), box));

interface Watch { measuring: boolean; runIn: number; maxIn: number; runOut: number; maxOut: number; openRun: number; maxOpenRun: number; openIn: boolean; inSince: number; worstSealDelay: number; embedded: string; outOfLevel: boolean; died: boolean; t: number; wasIn: boolean; leftBox: boolean; mustStayIn: boolean; nudges: number }
const newWatch = (): Watch => ({ measuring: true, runIn: 0, maxIn: 0, runOut: 0, maxOut: 0, openRun: 0, maxOpenRun: 0, openIn: false, inSince: -1, worstSealDelay: 0, embedded: '', outOfLevel: false, died: false, t: 0, wasIn: false, leftBox: false, mustStayIn: false, nudges: 0 });

/** One tick of the guarantees. */
function check(r: Rig, w: Watch) {
  const f = r.f;
  const solid = r.sim.physics.dynamicSolids();
  const isSolid = (box: Box3) => solid.some((s) => s.box === box);
  const boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
  const open = boxes.some((box) => !isSolid(box) && !bodyIn(r, box));
  const seal = f.sealInside ?? f.courtyard;
  const within = centreIn(r, f.bounds);
  // (b) the fight never runs with a side open while he stands within the footprint: > N s with his centre inside the seal
  //     box (the nudge's case), > LEASH s with it outside (the leash's case)
  const inside = centreIn(r, seal);
  if (w.measuring && r.engaged && within && open && inside) { w.runIn += FIXED_DT; w.maxIn = Math.max(w.maxIn, w.runIn); } else w.runIn = 0;
  if (w.measuring && r.engaged && within && open && !inside) { w.runOut += FIXED_DT; w.maxOut = Math.max(w.maxOut, w.runOut); } else w.runOut = 0;
  w.maxOpenRun = Math.max(w.maxIn, w.maxOut); w.openIn = w.maxIn > 0;
  if (w.wasIn && !centreIn(r, seal) && w.mustStayIn) w.leftBox = true;
  if (r.engaged && centreIn(r, seal)) w.wasIn = true;
  // (a) engaged with his centre inside the seal box: every empty strip solid within N s
  if (w.measuring && r.engaged && centreIn(r, seal)) {
    if (w.inSince < 0) w.inSince = w.t;
    if (open) w.worstSealDelay = Math.max(w.worstSealDelay, w.t - w.inSince);
  } else w.inSince = -1;
  // (c) never inside a solid gate / ward of this fort, never out of the level, never killed by the geometry
  const pb = r.p.bounds();
  for (const s of solid) if (s.group === f.id && (s.tag === 'gate' || s.tag === 'ward') && overlaps(pb, s.box)) w.embedded ||= `inside ${s.tag} at t ${w.t.toFixed(2)} s`;
  if (r.p.pos.y < -25) w.outOfLevel = true;
  if (!r.p.alive()) w.died = true;
  w.t += FIXED_DT;
}

/** Hold the player at (x, z) (re-steering if pushed more than `tol`), attacking the boss when in reach, for `secs`. */
function hold(r: Rig, w: Watch, x: number, z: number, secs: number, tol = 0.12) {
  for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
    const dx = x - r.p.pos.x, dz = z - r.p.pos.z, d = Math.hypot(r.boss.pos.x - r.p.pos.x, r.boss.pos.z - r.p.pos.z);
    const yawBoss = Math.atan2(r.boss.pos.x - r.p.pos.x, r.boss.pos.z - r.p.pos.z);
    if (Math.hypot(dx, dz) > tol) r.sim.step(inp({ yaw: Math.atan2(dx, dz), down: ['forward'] as Action[] }), FIXED_DT);
    else r.sim.step(inp({ yaw: yawBoss, pressed: d < 3 && k % 20 === 0 ? (['attack'] as Action[]) : [] }), FIXED_DT);
    check(r, w);
  }
}

/** (d) step fully in: walk to a point well inside, then time the seal (gate and every ward solid) with him inside. */
function stepIn(r: Rig, w: Watch, x: number, z: number): number {
  w.measuring = false;
  // (JOURNEY_LONG's 20 s rows: his attacks can DEFEAT the boss — the fort opens for good, so there is no seal to step into)
  if ((r as unknown as { defeated?: boolean }).defeated) { console.log('DOORLINE (the boss was defeated during the row: no step-in seal to measure)'); return 0; }
  for (let k = 0; k < 240 && Math.hypot(x - r.p.pos.x, z - r.p.pos.z) > 0.6; k++) { r.sim.step(inp({ yaw: Math.atan2(x - r.p.pos.x, z - r.p.pos.z), down: ['forward', 'sprint'] as Action[] }), FIXED_DT); check(r, w); }
  if (!r.engaged) engage(r);
  const f = r.f, boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
  if (!r.engaged) { console.log(`DOORLINE (the boss would not re-engage at the step-in: he let go during the row and is resetting)`); return 0; }
  for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
    r.sim.step(emptyInput(), FIXED_DT); check(r, w);
    const solid = r.sim.physics.dynamicSolids();
    if (boxes.every((b) => solid.some((s) => s.box === b))) return k * FIXED_DT;
  }
  return Infinity;
}

function assertRule(r: Rig, w: Watch, sealIn: number, what: string, bound = N) {
  const m = `${what}: longest fight with a side open — centre inside the box ${w.maxIn.toFixed(1)} s, centre outside ${w.maxOut.toFixed(1)} s; worst seal delay with him inside ${w.worstSealDelay.toFixed(1)} s; step-in sealed after ${sealIn.toFixed(1)} s; left the box ${w.leftBox}; ${r.hits} hits taken`;
  console.log(`DOORLINE ${m}`);
  expect(w.embedded, m).toBe('');
  expect(w.outOfLevel, m).toBe(false);
  expect(w.died, m).toBe(false);
  expect(w.leftBox, m).toBe(false);
  expect(w.maxIn, m).toBeLessThanOrEqual(bound);
  expect(w.maxOut, m).toBeLessThanOrEqual(LEASH);
  expect(w.worstSealDelay, m).toBeLessThanOrEqual(bound);
  expect(sealIn, m).toBeLessThanOrEqual(N);
}

type Stay = 'stand' | 'hold back' | 'hop' | 'attack spam' | 'roll outward' | 'jamb kick' | 'phase outward';
/** Try to keep the line: `inward` is the yaw pointing into the fort; the body starts on the line at (x, z). */
function tryStay(r: Rig, w: Watch, how: Stay, x: number, z: number, inward: number, secs: number) {
  const out = inward + Math.PI;
  for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
    const back = Math.hypot(x - r.p.pos.x, z - r.p.pos.z) > 0.15;
    const toLine = Math.atan2(x - r.p.pos.x, z - r.p.pos.z);
    let i = inp({ yaw: inward });
    if (how === 'stand') i = back ? inp({ yaw: toLine, down: ['forward'] as Action[] }) : inp({ yaw: inward });
    if (how === 'hold back') i = inp({ yaw: inward, down: ['back'] as Action[] });
    if (how === 'hop') i = inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 30 === 0 ? (['jump'] as Action[]) : [] });
    if (how === 'attack spam') i = inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 6 === 0 ? (['attack'] as Action[]) : [] });
    if (how === 'roll outward') i = inp({ yaw: out, down: k % 42 < 6 ? (['forward'] as Action[]) : [], pressed: k % 42 === 0 ? (['dodge'] as Action[]) : [] });
    if (how === 'jamb kick') i = inp({ yaw: inward + Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: k % 24 === 0 ? (['jump'] as Action[]) : [] });
    if (how === 'phase outward') i = inp({ yaw: out, down: k % 60 < 10 ? (['forward'] as Action[]) : [], pressed: k % 60 === 0 ? (['ability3'] as Action[]) : [] });
    r.sim.step(i, FIXED_DT); check(r, w);
  }
}

interface Line { name: string; start: string; fort: number; boss: RegExp; x: number; z: number; y?: number; inward: number; inPt: [number, number]; rhythm?: [number, number]; tol?: number }
const RON = { start: 'at=boss3&skip=2', fort: 3, boss: /Ronin/, inPt: [46, 505] as [number, number] };
const EMP = { start: 'at=boss2&skip=1', fort: 2, boss: /Empress/, inPt: [-20, 232] as [number, number] };
/** Her gate's centre x, found from her fort's gate box (the façade moved it: x −30 before rn/world-empress-front, −20 after). */
const EMP_GX = ((): number => { const f = journeyLevel(1).forts.find((q) => q.id === 2)!; return (f.gate!.min.x + f.gate!.max.x) / 2; })();
const SHO = { start: 'at=boss4&skip=3', fort: 4, boss: /Shogun/, inPt: [0, jz(848)] as [number, number] };
// [line, expected on main] — `fails` rows document today's state and flip when the rule lands (their titles carry today's numbers)
/** [line, expected to fail on the pair, numbers]. On the pair every row passes at N; the titles carry main's measured
 *  state (without the pair). */
const LINES: [Line, boolean, string][] = [
  [{ ...RON, name: 'Ronin: on his gate\'s line (centre z 489.8, body over the gate box), fighting', x: 41, z: 489.8, inward: 0 }, false, 'pair: passes (e7e8aca7 alone: 3.7 s, the swing aborted on his return); main: wards never rise'],
  [{ ...RON, name: 'Ronin: in the mouth of the west wall-gap nook (centre x 30.8 inside the box, body in the gap strip)', x: 30.8, z: 501.5, inward: Math.PI / 2, tol: 0.1 }, false, 'pair: sealed at 3.2 s (before 78781d83); main: wards wait'],
  [{ ...RON, name: 'Ronin: deep in the west wall-gap nook (centre x 30.1, outside the box: the leash\'s case)', x: 30.1, z: 501.5, inward: Math.PI / 2, tol: 0.3 }, false, 'main: he resets at ~6.5 s (be1f1b5 leash)'],
  [{ ...RON, name: 'Ronin: on the west wall top before the fight (30.3, 55.0, 495; centre outside the box: the leash\'s case)', x: 30.3, z: 495, y: 55.05, inward: Math.PI / 2, tol: 0.3 }, false, 'main: he resets (leash)'],
  [{ ...RON, name: 'Ronin: the 1 s / 3 s lip rhythm at his door (z 489.22 ↔ 489.75)', x: 41, z: 489.75, inward: 0, rhythm: [489.22, 489.75] }, false, 'pair: passes; be1f1b5 alone sealed at 7.8 s'],
  [{ ...EMP, name: 'Empress: standing still on her door\'s lip (gate centre, 216.2), over the gate box', x: EMP_GX, z: 216.2, inward: 0, tol: 0.08 }, false, 'pair + rn/empress-combined: sealed at 3.7 s (before 78781d83); main: centre outside her courtyard, she never lets go (9.0 s)'],
  [{ ...EMP, name: 'Empress: on the OUTER half of her west wall top (−36.93, 33, 230), over the west ward', x: -36.93, z: 230, y: 33.2, inward: Math.PI / 2, tol: 0.1 }, false, 'pair + rn/empress-combined: sealed at 3.1 s (before 78781d83); main: centre outside, she never lets go (8.9 s)'],
  [{ ...EMP, name: 'Empress: the 1 s / 3 s lip rhythm at her door (z 215.9 ↔ 216.4)', x: EMP_GX, z: 216.4, inward: 0, rhythm: [215.9, 216.4] }, false, 'pair: passes'],
  [{ ...SHO, name: 'Shogun: just inside his door (centre z 836.25 in his courtyard, body over the door box)', x: 0, z: jz(836.25), inward: 0, tol: 0.08 }, false, 'pair: sealed at 0.9 s; main: the door never shuts'],
  [{ ...SHO, name: 'Shogun: standing in his doorway (centre z 835.5, outside his courtyard: the leash\'s case)', x: 0, z: jz(835.5), inward: 0, tol: 0.08 }, false, 'HEAD 3: he lets go at 6.5 s'],
  [{ ...SHO, name: 'Shogun: the 1 s / 3 s lip rhythm at his door (z 835.6 ↔ 836.25)', x: 0, z: jz(836.25), inward: 0, rhythm: [jz(835.6), jz(836.25)] }, false, 'pair: passes; main: the door never shuts'],
];
const STAYS: Stay[] = ['stand', 'hold back', 'hop', 'attack spam', 'roll outward', 'jamb kick', 'phase outward'];
const STAY_AT: Line[] = [LINES[0][0], ...(LONG ? [LINES[5][0], LINES[8][0]] : [])];
void STAYS; void STAY_AT; void hold; void assertRule; void tryStay; // (their rows moved to doorline.battery.test.ts)

for (const seed of SEEDS) {
  // Her rows need her `sealInside` (her fort's footprint, rn/empress-combined): without it her centre is outside her
  // courtyard on the lip and the wall top, there is no nudge, and on main she never lets go (9.0 / 8.9 s) — expected fail.
  const herBox = !!journeyLevel(seed).forts.find((f) => f.id === 2)?.sealInside; void herBox;
  describe(`the door-line rule, journey seed ${seed} (N = ${N} s, STAY = ${STAY} s, LEASH = ${LEASH} s)`, () => {
    // (the per-fort line rows and the TRY-TO-STAY rows that stood here moved to doorline.battery.test.ts, which runs the
    //  same spots and inputs scored by the reviewer's metric — time from engage to every box solid, a box he stands in
    //  being open — with each row's class measured; the movement reviewer's part 2)
    // NO SECOND GRACE (the Lead's ruling; core 78781d83): carried off the line, he steps straight back onto it after P s,
    // again and again — still sealed within N, the line never held longer than N, and a boss that resets keeps no damage
    for (const li of [0, 8]) for (const P of [0.3, 0.6, 1.0]) {
      const L = LINES[li][0], who = L.name.split(':')[0];
      // class A (the Lead's bounds): on the line with his centre inside → every box solid within 4.0 s. Core c5ecc5e3 (the
      // cumulative sole-body hold) closed it; on 88625b1a it stayed open 7.0 / 4.7 s at 0.3 / 0.6 s (no nudge ever fired).
      const pairFails = false;
      (pairFails ? it.fails : it)(`carried off ${who}'s door line, then straight back onto it after ${P} s, repeatedly [class measured: A 4 s / B 6 s / D 12 s from engage to every box solid; main f9310cca (no nudge): ${who === 'Ronin' ? (P === 0.3 ? '5.58' : P === 0.6 ? '3.90' : '4.25') + ' s, class D' : '0.92 s, class B'}]`, { timeout: 120_000 }, () => {
        const r = rig(seed, L.start, L.fort, L.boss); const w = newWatch();
        // the player's rhythm alone: no other enemy near the fort (a phantom from his approach that follows him into the
        // doorway holds the gate by design — an enemy on the line — and is reported as its own case, not this row's)
        { const g = r.f.gate!; const gx = (g.min.x + g.max.x) / 2, gz = (g.min.z + g.max.z) / 2;
          r.sim.actors = r.sim.actors.filter((a) => a === (r.p as unknown) || a === (r.boss as unknown) || Math.hypot(a.pos.x - gx, a.pos.z - gz) > 60); }
        place(r, L.x, L.z); engage(r);
        const boxes: Box3[] = [...(r.f.gate ? [r.f.gate] : []), ...(r.f.wards ?? [])];
        const bossHp = () => { const b = r.boss as unknown as { hp?: unknown }; return typeof b.hp === 'function' ? (b.hp as () => number).call(b) : Number(b.hp); };
        const hp0 = bossHp(); let off = 0, backs = 0, wasEngaged = r.engaged, kept = '', sealedAt = -1, letGoAt = -1;
        // the window is the slowest class's own bound + 0.5 s (the Lead, b94d8530: a row may not fail merely because its
        // window is shorter than its class: on main + rn/boss-slice the Shogun's 0.6 s row is class D and seals at 10.32 s)
        const WIN = Math.max(HOLD, D_BOUND + 0.5);
        // the class is MEASURED (as in the battery): centre crossing the seal box's edge in turns → D (12.0 s); time in the
        // gate's clearance off the line → B (6.0 s); else A (4.0 s)
        const seal = r.f.sealInside ?? r.f.courtyard, g = r.f.gate!;
        let flips = 0, wasIn = centreIn(r, seal), tClear = 0;
        for (let k = 0; k < Math.round(WIN / FIXED_DT) && sealedAt < 0; k++) {
          const onLine = boxes.some((b) => overlaps(r.p.bounds(), b));
          if (onLine) { off = 0; r.sim.step(inp({ yaw: L.inward, pressed: k % 20 === 0 ? (['attack'] as Action[]) : [] }), FIXED_DT); }
          else if ((off += FIXED_DT) < P) r.sim.step(inp({ yaw: L.inward }), FIXED_DT);
          else { if (off - FIXED_DT < P) backs++; r.sim.step(inp({ yaw: Math.atan2(L.x - r.p.pos.x, L.z - r.p.pos.z), down: ['forward', 'sprint'] as Action[] }), FIXED_DT); }
          check(r, w);
          if (wasEngaged && !r.engaged && bossHp() < hp0 - 1e-6) kept ||= `${(hp0 - bossHp()).toFixed(1)} damage kept past a reset at ${w.t.toFixed(1)} s`;
          if (wasEngaged && !r.engaged && letGoAt < 0) letGoAt = (k + 1) * FIXED_DT;
          wasEngaged = r.engaged;
          if (boxes.every((q) => r.sim.physics.dynamicSolids().some((s) => s.box === q))) sealedAt = (k + 1) * FIXED_DT;
          const isIn = centreIn(r, seal), pb = r.p.bounds();
          if (isIn !== wasIn) flips++;
          wasIn = isIn;
          if (isIn && !boxes.some((q) => overlaps(pb, q)) && pb.max.x > g.min.x - GATE_CLEAR_M && pb.min.x < g.max.x + GATE_CLEAR_M && pb.max.z > g.min.z - GATE_CLEAR_M && pb.min.z < g.max.z + GATE_CLEAR_M) tClear += FIXED_DT;
        }
        const cls = flips >= 2 ? 'D' : tClear > 0 ? 'B' : 'A', bound = cls === 'D' ? D_BOUND : cls === 'B' ? 6.0 : 4.0;
        const m = `[${cls}] ${who}: straight back after ${P} s (${backs} returns): ${sealedAt >= 0 ? `every box solid at ${sealedAt.toFixed(2)} s` : `NOT sealed in ${WIN} s`}${letGoAt >= 0 ? `; let go at ${letGoAt.toFixed(2)} s` : ''}; edge crossings ${flips}, clearance ${tClear.toFixed(2)} s; ${r.nudges} nudges`;
        console.log(`DOORLINE ${m}`);
        expect(kept, kept).toBe('');
        expect(w.embedded, m).toBe('');
        expect(w.outOfLevel, m).toBe(false);
        // class D (the Lead's ruling): sealed in OR let go within 12.0 s, nothing kept (checked above); A / B: sealed in time
        if (cls === 'D' && sealedAt < 0) { expect(letGoAt, m).toBeGreaterThanOrEqual(0); expect(letGoAt, m).toBeLessThanOrEqual(D_BOUND); }
        else { expect(sealedAt, m).toBeGreaterThanOrEqual(0); expect(sealedAt, m).toBeLessThanOrEqual(bound); }
      });
    }
    // a clean walk-in and sprint-in never receive a nudge, and the fort seals within N with him inside (passes on main:
    // there is no nudge event there yet)
    for (const [B, from, to, via] of [[RON, [41, 484], [46, 505], [41, 492]], [EMP, [EMP_GX, 210], [-20, 232], [EMP_GX, 220]], [SHO, [0, jz(830)], [0, jz(848)], [0, jz(838)]]] as [typeof RON, [number, number], [number, number], [number, number]][]) {
      for (const sprint of [false, true]) it(`a clean ${sprint ? 'sprint' : 'walk'}-in at fort ${B.fort} is never nudged and seals within N [main: the same]`, { timeout: 120_000 }, () => {
        const r = rig(seed, B.start, B.fort, B.boss); const w = newWatch();
        // (the palace: barred doors open once their squads are dead, so a player who walks in here has nobody left before them;
        //  alive, one of the Shogun's forecourt whites kneels on this very line and stops him 5 m short of the doors)
        const g = r.f.gate!, by = { min: { x: g.min.x - 0.1, y: g.min.y, z: g.min.z - 0.1 }, max: { x: g.max.x + 0.1, y: g.max.y, z: g.max.z + 0.1 } };
        const barred = (r.sim.level.barredGates ?? []).filter((q) => q.bar.some((box) => overlaps(box, by)));
        const beaten = new Set(barred.flatMap((q) => q.groups));
        r.sim.actors = r.sim.actors.filter((a) => !beaten.has((a as unknown as { groupId?: number }).groupId ?? NaN));
        place(r, from[0], from[1]); engage(r);
        for (const pt of [via, to]) for (let k = 0; k < 600 && Math.hypot(pt[0] - r.p.pos.x, pt[1] - r.p.pos.z) > 0.8; k++) { r.sim.step(inp({ yaw: Math.atan2(pt[0] - r.p.pos.x, pt[1] - r.p.pos.z), down: sprint ? (['forward', 'sprint'] as Action[]) : (['forward'] as Action[]) }), FIXED_DT); check(r, w); }
        const sealIn = stepIn(r, w, to[0], to[1]);
        console.log(`DOORLINE clean ${sprint ? 'sprint' : 'walk'}-in fort ${B.fort}: nudges ${r.nudges}, sealed after ${sealIn.toFixed(2)} s`);
        expect(r.nudges, 'nudges on a clean entry').toBe(0);
        expect(sealIn, `sealed after ${sealIn} s`).toBeLessThanOrEqual(N);
        expect(w.embedded).toBe('');
      });
    }
    // THE FOOTPRINT SWEEP (the real motor's half): from every place a body can stand on a gate's or a ward strip's
    // footprint with its centre inside the seal box (0.25 m grid; default 0.5 m), the nudge carries him clear within
    // minClear / GATE_NUDGE_SPEED + 0.5 s, onto floor, into no solid, no deep water, no kill volume, never outside the box.
    // The boss is not needed for this (only the controller and the motor): the engage is the event itself.
    for (const [B, name] of [[RON, 'Ronin'], [EMP, 'Empress'], [SHO, 'Shogun']] as [typeof RON, string][]) {
      it(`FOOTPRINT SWEEP — ${name}: every standing spot on the line with the centre inside is carried clear [main f9310cca: fails — no nudge exists, 0 carried]`, { timeout: 600_000 }, () => {
        const L0 = journeyLevel(seed);
        const probe = new PhysicsWorld(L0);
        const sec = resolveDebugStart(new URLSearchParams(B.start), L0, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
        applyDebugStart(L0, sec!);
        const sim = new Sim(L0); const gc = new GateController(sim, { swing: true });
        const p = createPlayer({ spawn: L0.spawns.player, yaw: L0.spawns.playerYaw, combat: phaseKit() }); sim.add(p); p.bindEvents(sim.events);
        const f = L0.forts.find((q) => q.id === B.fort)!;
        const seal = f.sealInside ?? f.courtyard;
        let nudge: { dir: { x: number; z: number }; minClear: number } | null = null;
        (sim.events as unknown as { on: (n: string, h: (e: { fortId: number; dir: { x: number; z: number }; minClear: number }) => void) => void }).on('gateNudge', (e) => { if (e.fortId === f.id && !nudge) nudge = e; });
        const boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
        const R = 0.35, STEP = LONG ? 0.25 : 0.5;
        let spots = 0, ok = 0, skipped = 0; const bad: string[] = []; const noAxis: string[] = []; let worst = 0;
        for (const box of boxes) for (let x = box.min.x - R + 0.01; x <= box.max.x + R - 0.01; x += STEP) for (let z = box.min.z - R + 0.01; z <= box.max.z + R - 0.01; z += STEP) {
          if (x < seal.min.x || x > seal.max.x || z < seal.min.z || z > seal.max.z) continue;
          const gy = sim.physics.groundHeight(x, z, box.max.y + 1).y;
          if (!(gy > box.min.y - 3 && gy < box.max.y - 1.0)) continue; // not a standing spot on this box's line
          sim.events.emit('bossDisengaged', { fortId: f.id } as never);
          p.respawn({ x, y: gy, z }, sim.context(emptyInput(), FIXED_DT));
          const step = () => { sim.step(emptyInput(), FIXED_DT); gc.step(); };
          for (let k = 0; k < 5; k++) step();
          const pb = p.bounds();
          if (!boxes.some((b) => overlaps(pb, b))) continue; // settled off the line
          // (the Lead's ruling: a sample whose body is not FREE is not a standing place — e.g. her NW corner, where the sample
          //  sits inside her west wall and the pavilion and a dropped body lands on the pavilion roof — skipped and COUNTED)
          const sh = { min: { x: pb.min.x + 0.02, y: pb.min.y + 0.02, z: pb.min.z + 0.02 }, max: { x: pb.max.x - 0.02, y: pb.max.y - 0.02, z: pb.max.z - 0.02 } };
          if (!sim.physics.isFree(sh)) { skipped++; continue; }
          const c0 = { x: (pb.min.x + pb.max.x) / 2, z: (pb.min.z + pb.max.z) / 2 };
          if (c0.x < seal.min.x || c0.x > seal.max.x || c0.z < seal.min.z || c0.z > seal.max.z) continue;
          spots++; nudge = null;
          sim.events.emit('bossEngaged', { enemyId: 999_999, fortId: f.id, name } as never);
          let t = 0, tNudge = -1, tClear = -1, leftBox = false, embedded = false;
          for (; t < 5 && tClear < 0; t += FIXED_DT) {
            step();
            if (nudge && tNudge < 0) tNudge = t;
            const b = p.bounds(), cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
            if (cx < seal.min.x || cx > seal.max.x || cz < seal.min.z || cz > seal.max.z) leftBox = true;
            for (const s of sim.physics.dynamicSolids()) if (s.group === f.id && overlaps(b, s.box)) embedded = true;
            if (tNudge >= 0 && !boxes.some((q) => overlaps(b, q))) tClear = t;
          }
          const where = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
          if (tNudge < 0) { noAxis.push(where); continue; }
          const n = nudge as unknown as { minClear: number };
          const limit = n.minClear / GATE_NUDGE_SPEED + 0.5, took = tClear - tNudge;
          worst = Math.max(worst, took - limit);
          const water = sim.physics.waterAt(p.pos.x, p.pos.z);
          const deep = !!water && (water as { depth?: number }).depth !== undefined && ((water as { depth: number }).depth > 1.2);
          const fine = tClear >= 0 && took <= limit && !leftBox && !embedded && p.motor.grounded && p.alive() && p.pos.y > -25 && !deep;
          if (fine) ok++; else if (bad.length < 6) bad.push(`${where}: clear ${tClear < 0 ? 'never' : took.toFixed(2) + ' s'} (limit ${limit.toFixed(2)}), left box ${leftBox}, embedded ${embedded}, grounded ${p.motor.grounded}, deep water ${deep}`);
        }
        const m = `${name}: ${spots} spots on the line with the centre inside (${skipped} samples skipped: body not free); ${ok} carried clear in time onto floor; ${noAxis.length} with NO nudge (the controller ran out of axes)${noAxis.length ? ': ' + noAxis.join(' ') : ''}; worst over the limit ${worst.toFixed(2)} s${bad.length ? '; ' + bad.join(' | ') : ''}`;
        console.log(`DOORLINE ${m}`);
        // a level change that buries half a line in a solid must not pass by skipping: at most 2 % of the samples (+ 2)
        expect(skipped, `${name}: too many samples skipped (body not free) — ${m}`).toBeLessThanOrEqual(Math.floor(0.02 * (spots + skipped)) + 2);
        // NAMED LIMIT (the Lead's ruling): her NORTH-EAST corner on MAIN's level — her footprint box reaches the hillside behind
        // her wall, so these spots have no inward axis. On the back gate's head (the corner lowered to her floor) there are
        // NONE. So: EXACTLY main's set, or none — never anything else. Drop this when the back gate is on main.
        const NE: Record<string, string[]> = {
          '0.25': ['(-3.34, 246.76)', '(-3.09, 244.76)', '(-3.09, 245.01)', '(-3.09, 245.26)', '(-3.09, 245.51)', '(-3.09, 245.76)', '(-3.09, 246.01)', '(-3.09, 246.26)', '(-3.09, 246.51)', '(-3.09, 246.76)', '(-5.34, 246.91)', '(-5.09, 246.91)', '(-4.84, 246.91)', '(-4.59, 246.91)', '(-4.34, 246.91)', '(-4.09, 246.91)', '(-3.84, 246.91)', '(-3.59, 246.91)', '(-3.34, 246.91)', '(-3.09, 246.66)', '(-3.09, 246.91)'],
          '0.5': ['(-3.34, 246.76)'],
        };
        const want = name === 'Empress' ? NE[String(STEP)] : [];
        const got = [...noAxis].sort();
        expect(got.length === 0 || JSON.stringify(got) === JSON.stringify([...want].sort()), `no-nudge spots are neither none nor exactly the named NE set — ${m}`).toBe(true);
        expect(ok + noAxis.length, m).toBe(spots);
      });
    }
    // THE BANDIT KING (fort 1): no entrance gate, no wards; only his EXIT seal, solid from the level's start until his
    // defeat. Engaging him starts nothing, so nothing can hold anything open there. Passes on main.
    it('King: no gate, no wards — his exit seal is solid from the start, through his engagement, with no body in it [main: the same]', { timeout: 120_000 }, () => {
      const r = rig(seed, 'at=boss1', 1, /King|Bandit/);
      const seals = r.f.seal ?? [];
      expect(r.f.gate).toBeUndefined();
      expect(r.f.wards?.length ?? 0).toBe(0);
      place(r, (r.f.courtyard.min.x + r.f.courtyard.max.x) / 2, (r.f.courtyard.min.z + r.f.courtyard.max.z) / 2); engage(r);
      for (let k = 0; k < 120; k++) {
        r.sim.step(emptyInput(), FIXED_DT);
        const solid = r.sim.physics.dynamicSolids();
        for (const q of seals) { expect(solid.some((d) => d.box === q)).toBe(true); expect(bodyIn(r, q)).toBe(false); }
      }
      expect(r.gc.isClosing(1)).toBe(false);
    });
  });
}

// (the Lead's tops ruling, row 9) THE RONIN's ESCORTS AND A RAISED DECK: he stands on a court deck 4.2 m over his court's
// floor (seed 1, (49.07, 56.20, 501.0) — the top the skilled reference bot climbs) and throws at the nearest escort for 20 s.
// The deck is big enough for an escort to ARRIVE on: they fight him there (it is no shelter), and his throws kill none for
// free. (The journey has no 4.7 m temple-wall surface a player can stand on: the boss reviewer's check; my earlier count
// listed solids inside the seal box's footprint, not standable tops — retracted.)
describe('tops (9): the Ronin\u2019s escorts while he stands on a 4.2 m court deck they can arrive on', () => {
  const run9 = (held: boolean) => {
    const r = rig(1, RON.start, RON.fort, RON.boss);
    const top = { x: 49.07, y: 56.2, z: 501.0 };
    place(r, top.x, top.z, top.y);
    engage(r);
    const esc = r.sim.actors.filter((a) => (a.constructor?.name ?? '') === 'PhantomActor') as unknown as { id: number; pos: { x: number; z: number }; alive: () => boolean; perchOuts?: number }[];
    const ids = new Set(esc.map((e) => e.id));
    let hitsOn = 0, kills = 0, tells = 0, escHits = 0;
    r.sim.events.on('hit', (e) => {
      if (e.attackerId === r.p.id && ids.has(e.targetId) && e.damage > 0) { hitsOn++; if (e.killed) kills++; }
      if (e.targetId === r.p.id && ids.has(e.attackerId) && e.damage > 0) escHits++;
    });
    r.sim.events.on('enemyTelegraph', (e) => { if (ids.has(e.enemyId)) tells++; });
    let lastThrow = -9, onTop = 0;
    const N = Math.round(20 / FIXED_DT);
    for (let k = 0; k < N; k++) {
      const live = esc.filter((e) => e.alive());
      const near = live.sort((a, b) => Math.hypot(a.pos.x - r.p.pos.x, a.pos.z - r.p.pos.z) - Math.hypot(b.pos.x - r.p.pos.x, b.pos.z - r.p.pos.z))[0];
      const yaw = near ? Math.atan2(near.pos.x - r.p.pos.x, near.pos.z - r.p.pos.z) : 0;
      const t = r.sim.time;
      const pressed: Action[] = t - lastThrow > 0.35 ? ['throw'] : [];
      if (pressed.length) lastThrow = t;
      r.sim.step(inp({ yaw, pressed }), FIXED_DT);
      if (held) { Object.assign(r.p.pos, top); Object.assign(r.p.vel, { x: 0, y: 0, z: 0 }); } // (held: a knock does not carry him off)
      if (Math.abs(r.p.pos.y - top.y) < 0.3) onTop++;
    }
    const phaseOuts = esc.reduce((n, e) => n + (e.perchOuts ?? 0), 0);
    console.log(`[tops 9] ${held ? 'HELD on the top' : 'free'}: on the top ${(onTop * FIXED_DT).toFixed(1)} s of 20 · his hits on escorts ${hitsOn}, kills ${kills} · escort tells ${tells}, hits on him ${escHits} · escort phase-outs ${phaseOuts} · all damage to him (the Ronin included) ${r.hits}`);
    return { kills, phaseOuts };
  };
  it('his throws kill no escort, free (the Ronin knocks him off) or HELD on the deck (the escorts arrive and fight him there)', { timeout: 120_000 }, () => {
    expect(run9(false).kills).toBe(0);
    expect(run9(true).kills).toBe(0);
  });
});
