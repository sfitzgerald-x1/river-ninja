// THE DOOR-LINE RULE — the movement reviewer's battery as rows (its r25; the Lead's d9feeea5): at the Ronin's gate, his west
// wall-gap nook, his west wall top and the Shogun's doorway (and her lip / outer wall top where her fort has `sealInside`),
// each try-to-stay input for 9 s after the engage. THE METRIC (the reviewer's finding 5): the time from the engage until
// EVERY gate and ward box of the fort is SOLID. A run passes when that is ≤ N (GATE_NUDGE_HOLD_S + 1.5 s), or when he
// leaves and the boss lets go ("let go": disengaged with no damage kept). Each row asserts its OUTCOME CLASS (A / B / C,
// below; tagged in its title). Default: the six that failed hardest before the core fixes (SHORT below); JOURNEY_LONG=1:
// every input at every spot.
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
/** The rule's bound (s), the Lead's ruling: every strip and the gate solid within GATE_HOLD_S + 1.5 s of the condition
 *  starting (engaged, his centre inside the seal box). Read from gates.ts so it follows the captain's GATE_HOLD_S. */
const N = GATE_NUDGE_HOLD_S + 1.5;
/** With his centre OUTSIDE the seal box there is no nudge: the boss's leash must end the fight (6 s + reaction). */
const LEASH = 7.5;
/** The try-to-stay list: none holds the line past GATE_HOLD_S + 2 s. */
const STAY = GATE_NUDGE_HOLD_S + 2;
const HOLD = LONG ? 20 : Math.max(N, LEASH) + 1.5;
void GATE_SWING_S; void GATE_HOLD_S;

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
  sim.events.on('bossDefeated', (e) => { if (e.fortId === fortId) r.engaged = false; });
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
  for (let k = 0; k < 240 && Math.hypot(x - r.p.pos.x, z - r.p.pos.z) > 0.6; k++) { r.sim.step(inp({ yaw: Math.atan2(x - r.p.pos.x, z - r.p.pos.z), down: ['forward', 'sprint'] as Action[] }), FIXED_DT); check(r, w); }
  if (!r.engaged) engage(r);
  const f = r.f, boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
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


const RON = { start: 'at=boss3&skip=2', fort: 3, boss: /Ronin/, inPt: [46, 505] as [number, number] };
const EMP = { start: 'at=boss2&skip=1', fort: 2, boss: /Empress/, inPt: [-20, 232] as [number, number] };
/** Her gate's centre x, found from her fort's gate box (the façade moved it: x −30 before rn/world-empress-front, −20 after). */
const EMP_GX = ((): number => { const f = journeyLevel(1).forts.find((q) => q.id === 2)!; return (f.gate!.min.x + f.gate!.max.x) / 2; })();
const SHO = { start: 'at=boss4&skip=3', fort: 4, boss: /Shogun/, inPt: [0, jz(848)] as [number, number] };
void GATE_NUDGE_SPEED; void assertRule; void hold; void stepIn; void STAY; void HOLD; void SEEDS;

type How = string;
function input(r: Rig, how: How, k: number, x: number, z: number, inward: number, st: { carried: number; offAt: number }) {
  const out = inward + Math.PI;
  const toLine = Math.atan2(x - r.p.pos.x, z - r.p.pos.z);
  const d = Math.hypot(x - r.p.pos.x, z - r.p.pos.z);
  const back = d > 0.15;
  const ret = (down: string[] = ['forward']) => inp({ yaw: toLine, down: down as Action[] });
  switch (how) {
    case 'stand': return back ? ret() : inp({ yaw: inward });
    case 'hold back': return inp({ yaw: inward, down: ['back'] as Action[] });
    case 'hold back + hop': return inp({ yaw: inward, down: ['back', 'jump'] as Action[], pressed: k % 30 === 0 ? (['jump'] as Action[]) : [] });
    case 'double jump back': return inp({ yaw: inward, down: ['back', 'jump'] as Action[], pressed: k % 50 === 0 || k % 50 === 14 ? (['jump'] as Action[]) : [] });
    case 'air dash back': return inp({ yaw: out, down: ['forward', 'jump'] as Action[], pressed: k % 50 === 0 ? (['jump'] as Action[]) : k % 50 === 10 ? (['dodge'] as Action[]) : [] });
    case 'roll back x20': return back ? inp({ yaw: toLine, down: ['forward'] as Action[], pressed: k % 20 === 0 ? (['dodge'] as Action[]) : [] }) : inp({ yaw: out, pressed: k % 20 === 0 ? (['dodge'] as Action[]) : [] });
    case 'attack spam back': return inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 6 === 0 ? (['attack'] as Action[]) : [] });
    case 'charge attack spam': { const ph = k % 60; return inp({ yaw: back ? toLine : inward, down: [...(back ? ['forward'] : []), ...(ph < 50 ? ['attack'] : [])] as Action[], pressed: ph === 0 ? (['attack'] as Action[]) : [], released: ph === 50 ? (['attack'] as Action[]) : [] }); }
    case 'shuriken spam': return inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 6 === 0 ? (['throw'] as Action[]) : [] });
    case 'jamb kick': return inp({ yaw: inward + Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: k % 24 === 0 ? (['jump'] as Action[]) : [] });
    case 'jamb kick other side': return inp({ yaw: inward - Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: k % 24 === 0 ? (['jump'] as Action[]) : [] });
    case 'slide back onto it': return back ? inp({ yaw: toLine, down: ['forward', 'sprint', ...(d < 2.5 ? ['sneak'] : [])] as Action[], pressed: d < 2.5 && k % 30 === 0 ? (['sneak'] as Action[]) : [] }) : inp({ yaw: inward });
    case 'phase back onto it': return back && d > 1.2 ? inp({ yaw: toLine, down: ['forward'] as Action[], pressed: k % 30 === 0 ? (['ability3'] as Action[]) : [] }) : back ? ret() : inp({ yaw: inward });
    case 'sprint back onto it': return back ? ret(['forward', 'sprint']) : inp({ yaw: inward });
    default: {
      // CLASS D (the reviewer's r37 sweep): sprint toward the line point and toward a point `out` m outward, switching every
      // `per` ticks; with ' atk', an attack at the boss every 6 ticks when he is within 3 m
      const o = /^osc ([\d.]+)\/(\d+)( atk)?$/.exec(how);
      if (o) {
        const out = parseFloat(o[1]), per = parseInt(o[2], 10);
        const goOut = Math.floor(k / per) % 2 === 1;
        const gx = goOut ? x - Math.sin(inward) * out : x, gz = goOut ? z - Math.cos(inward) * out : z;
        const dB = Math.hypot(r.boss.pos.x - r.p.pos.x, r.boss.pos.z - r.p.pos.z);
        return inp({ yaw: Math.atan2(gx - r.p.pos.x, gz - r.p.pos.z), down: ['forward', 'sprint'] as Action[], pressed: o[3] && dB < 3 && k % 6 === 0 ? (['attack'] as Action[]) : [] });
      }
      // the rhythm: let it carry him off (no input) until off the line, wait `wait` s, then walk / sprint straight back
      const m = /rhythm wait ([\d.]+)( sprint)?/.exec(how)!;
      const wait = parseFloat(m[1]);
      const onLine = d < 0.15;
      if (st.offAt < 0 && d > 0.6) st.offAt = k;
      if (st.offAt >= 0 && (k - st.offAt) * FIXED_DT >= wait) { if (onLine) st.offAt = -1; return ret(m[2] ? ['forward', 'sprint'] : ['forward']); }
      return inp({ yaw: inward });
    }
  }
}
const ALL_HOWS: How[] = ['stand', 'hold back', 'hold back + hop', 'double jump back', 'air dash back', 'roll back x20', 'attack spam back', 'charge attack spam', 'shuriken spam', 'jamb kick', 'jamb kick other side', 'slide back onto it', 'phase back onto it', 'sprint back onto it', 'rhythm wait 0', 'rhythm wait 0 sprint', 'rhythm wait 0.25', 'rhythm wait 0.5', 'rhythm wait 1', 'rhythm wait 2'];
/** Her gatehouse lintel, by tag over her gate, and a free standing place on its top (a body 0.7 m square, 1.8 m tall), if any. */
const LINTEL = ((): { solid: string; spot: { x: number; y: number; z: number } | null; blockedBy: string } => {
  const L = buildJourney(1); const P = new PhysicsWorld(L);
  const gate = L.forts.find((f) => f.id === 2)?.gate;
  const lin = gate && L.solids.find((s) => s.tag === 'gatehouse-lintel' && s.box.min.x <= gate.min.x + 0.01 && s.box.max.x >= gate.max.x - 0.01 && s.box.max.z >= gate.min.z && s.box.min.z <= gate.max.z);
  if (!lin) return { solid: 'none found', spot: null, blockedBy: '' };
  const top = lin.box.max.y, x = (lin.box.min.x + lin.box.max.x) / 2;
  for (let z = lin.box.max.z - 0.35; z >= lin.box.min.z + 0.35 - 1e-9; z -= 0.05) {
    const b = { min: { x: x - 0.35, y: top + 0.01, z: z - 0.35 }, max: { x: x + 0.35, y: top + 1.8, z: z + 0.35 } };
    if (P.isFree(b)) return { solid: `#${lin.id} top ${top}`, spot: { x, y: top + 0.05, z }, blockedBy: '' };
  }
  const over = L.solids.filter((s) => s !== lin && s.box.min.y < top + 1.8 && s.box.max.y > top && s.box.max.x > lin.box.min.x && s.box.min.x < lin.box.max.x && s.box.max.z > lin.box.min.z && s.box.min.z < lin.box.max.z);
  return { solid: `#${lin.id} top ${top} (z ${lin.box.min.z}…${lin.box.max.z})`, spot: null, blockedBy: over.map((s) => `#${s.id} ${s.tag ?? ''} y ${s.box.min.y}…${s.box.max.y} z ${s.box.min.z}…${s.box.max.z}`).join(', ') };
})();
const SPOTS: { name: string; start: string; fort: number; boss: RegExp; x: number; z: number; y?: number; inward: number }[] = [
  { name: 'Ronin gate', ...RON, x: 41, z: 489.8, inward: 0 },
  { name: 'Ronin nook', ...RON, x: 30.8, z: 501.5, inward: Math.PI / 2 },
  { name: 'Ronin wall top', ...RON, x: 30.3, z: 495, y: 55.05, inward: Math.PI / 2 }, // his west wall's top (55.0); z 512 is a gap
  { name: 'Shogun door', ...SHO, x: 0, z: jz(836.25), inward: 0 },
  { name: 'Empress lip', ...EMP, x: EMP_GX, z: 216.2, inward: 0 },
  { name: 'Empress W wall top (outer half)', ...EMP, x: -36.93, z: 230, y: 33.2, inward: Math.PI / 2 },
  // (the reviewer's note) a REAL gatehouse whose lintel top lies inside the line: her gatehouse lintel (tag
  // `gatehouse-lintel`, top 42) under the ward strip over her gatehouse; found by TAG and position, and its standing place
  // searched (main's façade puts the FRONT CROWN on it: then no body fits — asserted in its own row below)
  ...(LINTEL.spot ? [{ name: 'Empress gatehouse lintel', ...EMP, x: LINTEL.spot.x, z: LINTEL.spot.z, y: LINTEL.spot.y, inward: 0 }] : []),
];

/** THE THREE OUTCOMES (the Lead's ruling on core e5f2f5e4; no further core change):
 *  A — ON THE LINE, CENTRE INSIDE: every gate and ward box solid within 4.0 s of engage.
 *  B — INSIDE THE GATE's CLEARANCE BUT OFF THE LINE: the body-safety wait runs first: solid within 6.0 s, and he is sealed IN.
 *  C — CENTRE OUTSIDE THE BOX (a wall top outside the seal box; inputs that carry him out): the LEASH decides: within 30 s the
 *      boss lets go / resets with full health and nothing kept (the Ronin within 20 s at 620; her after 1.0 s outside; the
 *      Shogun after 6.5 s). "Never sealed" is then correct and the row passes on the reset.
 *  No row may end its 30 s still engaged, not sealed and not let go. */
const BOUND_A = 4.0, BOUND_B = 6.0, LEASH_C = 20, BOUND_D = 12.0, WINDOW = 30;
/** THE CLASS IS MEASURED FROM WHAT HAPPENED (the movement reviewer's part 2), not assigned per row:
 *  D — his centre crossed the seal box's edge in turns (out and back in at least once): sealed in or let go within 12.0 s,
 *      nothing kept (the Lead's ruling on the reviewer's r37 sweep);
 *  C — his centre outside throughout, or outside at the end after leaving: the leash lets go within 20 s at full health;
 *  B — his body was in the gate's clearance (within GATE_CLEAR_M of the gate) off the line with his centre inside at some
 *      time (the body-safety wait ran): sealed in within 6.0 s;
 *  A — otherwise (on the line with his centre inside, no clearance time): sealed in within 4.0 s.
 *  Both times (on the line inside, in the clearance off the line) are printed per row. */
type Cls = 'A' | 'B' | 'C' | 'D';
const OSC: How[] = [];
for (const out of [0.3, 0.6, 1.0, 1.5]) for (const per of [6, 10, 20, 40]) OSC.push(`osc ${out}/${per}`);
OSC.push('osc 0.6/10 atk');
const OSC_AT = new Set(['Ronin nook', 'Ronin gate', 'Shogun door', 'Empress lip']);
/** The default form (CI time): the six that failed hardest before the core's fixes — the nook walk-back ("stand"), the roll
 *  across the Shogun's door, charge-attack spam and the roll across at the Ronin's gate, the step-back-on rhythm, her lip
 *  (where her fort has `sealInside`). The clean entries with 0 nudges are doorline.test.ts's default rows. */
const SHORT = new Set(['Ronin nook|osc 0.6/10', 'Ronin gate|osc 1.5/40', 'Ronin gate|osc 1/6', 'Shogun door|osc 1/10', 'Ronin nook|stand', 'Shogun door|roll back x20', 'Ronin gate|charge attack spam', 'Ronin gate|roll back x20', 'Ronin gate|rhythm wait 0.25', 'Empress lip|stand', 'Empress gatehouse lintel|stand']);
const herBox = !!journeyLevel(1).forts.find((f) => f.id === 2)?.sealInside;
describe('the door-line battery, journey seed 1 (outcomes A / B / C / D, measured)', () => {
  if (!LINTEL.spot) it(`Empress gatehouse lintel — no body fits on it: the reviewer's case does not exist at her gate`, () => {
    console.log(`Empress lintel ${LINTEL.solid}; covered by ${LINTEL.blockedBy || 'nothing'}`);
    expect(LINTEL.solid, 'her lintel is found by tag over her gate').not.toBe('none found');
    expect(LINTEL.blockedBy, 'something covers it').not.toBe('');
  });
  for (const S of SPOTS) {
    if (S.fort === 2 && !herBox) continue; // her rows need her `sealInside` (rn/empress-combined)
    for (const how of [...ALL_HOWS, ...(OSC_AT.has(S.name) ? OSC : [])]) {
      const key = `${S.name}|${how}`;
      if (!LONG && !SHORT.has(key) && !SHORT.has(key + ' ')) continue;
      it(`${S.name} — ${how} [class measured: A 4 s / B 6 s / C leash 20 s / D 12 s]`, { timeout: 240_000 }, () => {
        const r = rig(1, S.start, S.fort, S.boss); const w = newWatch();
        place(r, S.x, S.z, S.y);
        if (S.y !== undefined) expect(r.p.pos.y, `${S.name}: standing on the top`).toBeGreaterThan(S.y - 0.3);
        engage(r);
        const boss = r.boss as unknown as { hp?: () => number };
        const hp0 = boss.hp?.() ?? NaN;
        let sealedAt = -1, letGoAt = -1, nudgeTicks = 0, lastN = 0, keptAtReset = 0, hpAfter = NaN, sealedIn = false;
        r.sim.events.on('bossDisengaged', (e) => { if (e.fortId === S.fort && letGoAt < 0) { letGoAt = r.sim.time - t0; keptAtReset = Math.max(0, hp0 - (boss.hp?.() ?? hp0)); } });
        const t0 = r.sim.time;
        const boxes: Box3[] = [...(r.f.gate ? [r.f.gate] : []), ...(r.f.wards ?? [])];
        const inBox = r.f.sealInside ?? r.f.courtyard;
        const st = { carried: 0, offAt: -1 };
        let after = -1, tOnIn = 0, tClear = 0, flips = 0, wasIn = centreIn(r, inBox), everOut = !wasIn;
        const g = r.f.gate;
        const nearGate = (b: Box3) => !!g && b.max.x > g.min.x - GATE_CLEAR_M && b.min.x < g.max.x + GATE_CLEAR_M && b.max.z > g.min.z - GATE_CLEAR_M && b.min.z < g.max.z + GATE_CLEAR_M;
        for (let k = 0; k < Math.round(WINDOW / FIXED_DT) && sealedAt < 0; k++) {
          r.sim.step(input(r, how, k, S.x, S.z, S.inward, st), FIXED_DT); check(r, w);
          if (letGoAt < 0) {
            const pb = r.p.bounds(), isIn = centreIn(r, inBox), on = boxes.some((b) => overlaps(pb, b));
            if (on && isIn) tOnIn += FIXED_DT; else if (!on && isIn && nearGate(pb)) tClear += FIXED_DT;
            if (isIn !== wasIn) flips++;
            if (!isIn) everOut = true;
            wasIn = isIn;
          }
          const solid = r.sim.physics.dynamicSolids();
          if (boxes.every((b) => solid.some((q) => q.box === b))) {
            sealedAt = (k + 1) * FIXED_DT;
            sealedIn = r.p.pos.x >= inBox.min.x && r.p.pos.x <= inBox.max.x && r.p.pos.z >= inBox.min.z && r.p.pos.z <= inBox.max.z;
          }
          if (r.nudges > lastN) nudgeTicks++; lastN = r.nudges;
          if (letGoAt >= 0 && after < 0) after = k;
          if (after >= 0 && k - after >= 30) { hpAfter = boss.hp?.() ?? NaN; break; } // 0.5 s after the reset: his health
        }
        const letGo = sealedAt < 0 && letGoAt >= 0;
        const cls: Cls = flips >= 2 ? 'D' : everOut && !wasIn ? 'C' : !everOut && tClear > 0 ? 'B' : flips === 0 && everOut ? 'C' : tClear > 0 ? 'B' : 'A';
        const out = sealedAt >= 0 ? `sealed at ${sealedAt.toFixed(2)} s${sealedIn ? ' (sealed in)' : ' (he is OUTSIDE)'}` : letGo ? `let go at ${letGoAt.toFixed(2)} s, boss HP ${hpAfter.toFixed(1)} / ${hp0.toFixed(1)} after` : `NOT sealed, NOT let go in ${WINDOW} s: still engaged`;
        const m = `[${cls}] ${key}: ${out}; on the line inside ${tOnIn.toFixed(2)} s, in the clearance off the line ${tClear.toFixed(2)} s, edge crossings ${flips}; nudge ticks ${nudgeTicks}; boss HP kept at the reset ${keptAtReset.toFixed(1)}; hits taken ${r.hits}`;
        console.log(`DOORLINE-B ${m}`);
        expect(w.embedded, m).toBe('');
        expect(w.outOfLevel, m).toBe(false);
        expect(sealedAt >= 0 || letGo, m).toBe(true); // never "still engaged, not sealed, not let go"
        if (sealedAt >= 0) {
          expect(sealedAt, m).toBeLessThanOrEqual(cls === 'B' ? BOUND_B : cls === 'A' ? BOUND_A : cls === 'D' ? BOUND_D : WINDOW);
          if (cls !== 'C') expect(sealedIn, `${m}: sealed with him outside`).toBe(true);
        }
        if (letGo) {
          expect(letGoAt, m).toBeLessThanOrEqual(cls === 'D' ? BOUND_D : LEASH_C);
          expect(keptAtReset, `${m}: damage kept at the reset`).toBeLessThanOrEqual(1e-6);
          expect(hpAfter, `${m}: not back at full health after the reset`).toBeGreaterThanOrEqual(hp0 - 1e-6);
        }
      });
    }
  }
  // (the reviewer's note) NUDGED OFF A HANG ONTO A NARROW LEDGE INSIDE THE LINE: from her court he runs at her west wall
  // and jumps (a hang on its inner lip, or a mantle), climbs onto its top and steps to its OUTER half (over the fire-wall
  // plane: on the line, centre inside her footprint box), and tries to stay there: back onto the top whenever he is
  // carried off. Class A: every box solid within 4.0 s — the nudge carries him off the ledge, he never loops back on.
  if (herBox) it('Empress W wall: a hang, then the narrow ledge on the line [A: sealed within 4.0 s, no loop back]', { timeout: 240_000 }, () => {
    const r = rig(1, EMP.start, EMP.fort, EMP.boss); const w = newWatch();
    place(r, -35.2, 230);
    // reach the hang FIRST (she has not noticed him yet), then she engages while he hangs: the case is the climb from the
    // hang onto the ledge with the rule running (engaging her first, the fort seals in 0.92 s before he is up)
    for (let k = 0; k < 240 && r.p.body.mode !== 'ledgeHang'; k++) r.sim.step(inp({ yaw: -Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: r.p.body.grounded && k % 20 === 0 ? (['jump'] as Action[]) : [] }), FIXED_DT);
    expect(r.p.body.mode, 'reached a hang on her west wall').toBe('ledgeHang');
    engage(r);
    const boxes: Box3[] = [...(r.f.gate ? [r.f.gate] : []), ...(r.f.wards ?? [])];
    const t0 = r.sim.time; let sealedAt = -1, onLineT = 0, longestOn = 0, run = 0, returns = 0, wasOn = false, hangs = 1, tops = 0, lastMode = '';
    for (let k = 0; k < Math.round(30 / FIXED_DT) && sealedAt < 0; k++) {
      const onTop = r.p.pos.y > 32.6, g = r.p.body.grounded, mode = r.p.body.mode as string;
      let i;
      if (onTop && g) i = r.p.pos.x > -36.83 ? inp({ yaw: -Math.PI / 2, down: ['forward'] as Action[] }) : inp({ yaw: -Math.PI / 2 }); // to the outer half, then stay
      else if (mode === 'ledgeHang') i = inp({ yaw: -Math.PI / 2, down: ['forward'] as Action[] }); // mantle up
      else i = inp({ yaw: -Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: g && k % 20 === 0 ? (['jump'] as Action[]) : [] });
      r.sim.step(i, FIXED_DT); check(r, w);
      if (mode !== 'ledgeHang' && r.p.body.mode === 'ledgeHang') hangs++;
      if (lastMode !== 'ground' && onTop && g) tops++;
      lastMode = onTop && g ? 'ground' : 'x';
      const on = boxes.some((b) => overlaps(r.p.bounds(), b));
      if (on) { onLineT += FIXED_DT; run += FIXED_DT; longestOn = Math.max(longestOn, run); if (!wasOn) returns++; } else run = 0;
      wasOn = on;
      if (boxes.every((b) => r.sim.physics.dynamicSolids().some((q) => q.box === b))) sealedAt = r.sim.time - t0;
    }
    const m = `Empress W wall hang → ledge: ${sealedAt >= 0 ? `sealed at ${sealedAt.toFixed(2)} s` : 'NOT sealed in 30 s'}; hangs ${hangs}, times on the wall top ${tops}; on the line ${onLineT.toFixed(2)} s in ${returns} spells (longest ${longestOn.toFixed(2)} s); nudges ${r.nudges}; ended at (${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)})`;
    console.log(`DOORLINE-B ${m}`);
    expect(w.embedded, m).toBe('');
    expect(w.outOfLevel, m).toBe(false);
    expect(sealedAt, m).toBeGreaterThanOrEqual(0);
    expect(sealedAt, m).toBeLessThanOrEqual(BOUND_A);
  });
});
