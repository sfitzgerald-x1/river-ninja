// LEG 4's SLOT GORGE ON THE BUILT LEVEL, WITH PHASE IN THE KIT (the lead's real-motor proof; the leg's kit: the Hollow
// Ronin's bell grants Phase). The real player on `composeLeg4(1)` (read only), the REAL combat kit with Phase granted:
// every step is the game's own (F with the stick, the 0.5 s lockout, two air steps per airborne period).
//  (1) the best crossing WITHOUT a chained run — the jump kit + two air steps; one wall + the kit + two steps — from every
//      standable surface on the low side (the stair's top, the entry deck, the bay, the ramp, the forecourt, the garden);
//  (2) UP AND OVER — the highest feet from the low side at the faces' ends, the gap, the garden under the far deck's edge
//      and the court; the faces' tops 86.5, the far deck 78 from the garden (68);
//  (3) from the pit (70) and the bay: the far deck by the kit + steps;
//  (4) THE CHAIN AS A PLAYER MAKES IT: from the face's start, mid-deck and 2 m before the lip, sprint and jump entry, an
//      unforced player who kicks whenever a run is late (0.95 s in) — how many kicks he makes and the share that cross,
//      30 jittered each; and by Phase-step exchanges.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { LEG4_JOURNEY } from '../../world/relief';
import { buildJourney } from '../../world/ascent/journey';
import { composeLeg4 } from '../../world/journey/compose';
import { NORTH_LIFT } from '../../world/northLift';
import { jz } from '../../world/stretch';
import { createCombatKit } from '../combat/kit';
import { createPlayer } from './index';
import type { Player } from './player';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!env.MEASURE;
const DT = FIXED_DT;
const G0 = LEG4_JOURNEY.gorge;
/** The level's z for an OLD z (the build record's, or a number pinned here): the stretch's `jz` on a stretched level
 *  (`buildJourney`), the identity on the composed leg. Every claim below is stated in the OLD coordinates. */
let J = (z: number): number => z;
const shiftZ = <T>(o: T): T => JSON.parse(JSON.stringify(o), (k, v) => (typeof v === 'number' && /^z\d?$/.test(k) ? J(v) : v));
/** THE RAISED NORTH (world/northLift.ts): on the finished level the gorge stands `dy` higher as one piece; the composed leg
 *  is not raised. Every height this file names is the OLD one: `U` over it on the level under test (0 with the lift off). */
let U = 0;
const raise = <T>(o: T): T => JSON.parse(JSON.stringify(o), (k, v) => (typeof v === 'number' && /^(y\d?|yTop|yFoot|top|low)$/.test(k) ? v + U : v));
let G = G0;
const WEST_X = G.faces.west.x1; // 53 (the entry face's running side)
const EAST_X = G.faces.east.x0; // 57
const CX = (WEST_X + EAST_X) / 2;
let LIP = G.entry.z1; // 770 (old)
let FAR_Z = G.far.z0; // 816 (old)
const TOP = G.top; // 86.5 (the searches: the composed leg only)

const C = composeLeg4(1);
const L: Level = C.level;
/** The level the pinned cases run on now (its solids are in ITS coordinates: the finished level's are stretched). */
let ACTIVE: Level = L;
let sim = new Sim(structuredClone(L));
const phasePlayer = (): Player => {
  const kit = createCombatKit();
  kit.combat.ab.grant('phase');
  return createPlayer({ spawn: { x: CX, y: G.entry.y, z: G.entry.z0 + 1 }, yaw: 0, combat: kit.combat });
};
let p: Player = phasePlayer();
sim.add(p);
/** Re-point the module's Sim and player at another level: the pinned cases run on the composed leg AND on the FINISHED
 *  level (`buildJourney`, seeds 1–3 — the lead's and the captain's rule: a traversal proof runs on the finished level). */
function useLevel(level: Level): void {
  J = (z: number) => jz(z, level);
  ACTIVE = level;
  U = level !== L && NORTH_LIFT.on ? NORTH_LIFT.dy : 0;
  derive();
  sim = new Sim(structuredClone(level));
  p = phasePlayer();
  sim.add(p);
}
const PIN_LEVELS: [string, () => Level][] = [['composed leg 4, seed 1', () => L], ...[1, 2, 3].map((s) => [`the finished level, buildJourney(${s})`, () => buildJourney(s)] as [string, () => Level])];
const onFar = (q: Vec3 | null) => !!q && q.z >= FAR_Z - 0.4 && q.y >= G.far.y - 0.15;
const supportTag = (q: Vec3): string => {
  const s = sim.level.solids.find((o: Solid) => q.x >= o.box.min.x - 0.36 && q.x <= o.box.max.x + 0.36 && q.z >= o.box.min.z - 0.36 && q.z <= o.box.max.z + 0.36 && Math.abs(o.box.max.y - q.y) < 0.08);
  return s ? `${s.tag ?? 'solid'} ${s.id}` : `terrain ${q.y.toFixed(2)}`;
};
const toward = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, b.z - a.z);
function place(at: { x: number; y?: number; z: number }, yaw: number) {
  const y = at.y ?? sim.physics.groundHeight(at.x, at.z, 95 + U).y;
  p.respawn({ x: at.x, y, z: at.z }, sim.context(inp({}), DT));
  (p.body as unknown as { yaw: number }).yaw = yaw;
  for (let k = 0; k < 40; k++) sim.step(inp({ yaw }), DT); // (40: the step lockout and any spawn-in are over)
}

// ---------------------------------------------------------------------------------------------------- the jump kit + Phase
interface Script {
  from: { x: number; y?: number; z: number };
  runYaw: number;
  airYaw: number;
  runUp: number;
  dj: number | null;
  dash: number | null;
  steps: number[];
}
interface Flight {
  crossed: boolean;
  farAtTop: number;
  maxY: number;
  wallRuns: number;
  stepsMade: number;
  end: Vec3;
  endOn: string;
}
function fly(s: Script): Flight {
  place(s.from, s.runYaw);
  const x0 = p.pos.x;
  const z0 = p.pos.z;
  let jt = -1;
  let farAtTop = -Infinity;
  let maxY = p.pos.y;
  let wallRuns = 0;
  let wasWall = false;
  let stepsMade = 0;
  for (let k = 0; k < 420; k++) {
    const along = (p.pos.x - x0) * Math.sin(s.runYaw) + (p.pos.z - z0) * Math.cos(s.runYaw);
    const pressed: Action[] = [];
    if (jt < 0 && along >= s.runUp - 1e-6) {
      jt = k;
      pressed.push('jump');
    }
    if (jt >= 0 && s.dj !== null && k === jt + s.dj) pressed.push('jump');
    if (jt >= 0 && s.dash !== null && k === jt + s.dash) pressed.push('dodge');
    if (jt >= 0 && s.steps.includes(k - jt)) pressed.push('ability3');
    const yaw = jt < 0 ? s.runYaw : s.airYaw;
    const held = jt >= 0 && k < jt + 14;
    const down: Action[] = ['forward', 'sprint', ...(held || pressed.includes('jump') ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    const before = { ...p.pos };
    sim.step(inp({ yaw, down, pressed }), DT);
    if (Math.hypot(p.pos.x - before.x, p.pos.z - before.z) > 1.5) stepsMade++;
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    const wall = p.motor.mode === 'wallRun';
    if (wall && !wasWall) wallRuns++;
    wasWall = wall;
    maxY = Math.max(maxY, p.pos.y);
    if (jt >= 0 && p.pos.y >= G.far.y - 0.05) farAtTop = Math.max(farAtTop, p.pos.z);
    if (jt >= 0 && k > jt + 4 && p.motor.grounded && p.motor.mode === 'ground') break;
    if (p.pos.y < 55 + U) break;
  }
  const end = { ...p.pos };
  return { crossed: onFar(end) && p.motor.grounded, farAtTop, maxY, wallRuns, stepsMade, end, endOn: supportTag(end) };
}
const DJ = [null, 20, 30, 40, 50];
const DASH = [null, 8, 16, 24, 32, 40, 60, 80];
const STEPS: number[][] = [[], ...[10, 20, 30, 40, 50].map((a) => [a]), ...[10, 20, 30, 40, 50].flatMap((a) => [31, 40, 50].map((d) => [a, a + d]))];
function search(base: Omit<Script, 'dj' | 'dash' | 'steps'>, tally: { flights: number; crossed: number; wallTouch: number; maxY: number }) {
  const all: { f: Flight; s: Script }[] = [];
  const one = (dj: number | null, dash: number | null, steps: number[]) => {
    const s = { ...base, dj, dash, steps };
    const f = fly(s);
    tally.flights++;
    if (f.crossed) tally.crossed++;
    if (f.wallRuns) tally.wallTouch++;
    tally.maxY = Math.max(tally.maxY, f.maxY);
    all.push({ f, s });
  };
  for (const dj of DJ) for (const dash of DASH) for (const st of STEPS) one(dj, dash, st);
  const top = [...all].sort((a, b) => b.f.farAtTop - a.f.farAtTop).slice(0, 3);
  for (const t of top)
    for (const a of [-2, 0, 2])
      for (const c of [-2, 0, 2])
        for (const e of [-2, 0, 2])
          for (const g of [-2, 0, 2]) {
            const dj = t.s.dj === null ? null : Math.max(1, t.s.dj + a);
            const dash = t.s.dash === null ? null : Math.max(1, t.s.dash + c);
            const steps = t.s.steps.map((q, i) => Math.max(1, q + (i === 0 ? e : g)));
            if (steps.length === 2 && steps[1] - steps[0] < 30) continue;
            one(dj, dash, steps);
          }
  return all.sort((a, b) => b.f.farAtTop - a.f.farAtTop)[0];
}
let FAR_C = { x: CX, z: FAR_Z + 2 };
let LAUNCHES: { name: string; base: Omit<Script, 'dj' | 'dash' | 'steps'> }[] = [];
const launches = (): { name: string; base: Omit<Script, 'dj' | 'dash' | 'steps'> }[] => [
  ...[CX - 1.2, CX, CX + 1.2].flatMap((x) => [2, 6].map((ru) => ({ name: `entry deck x ${x.toFixed(1)}, run-up ${ru} m`, base: { from: { x, z: LIP - ru }, runYaw: 0, airYaw: 0, runUp: ru } }))),
  { name: "the stair's top (78) at z 764, run along the deck", base: { from: { x: CX, z: G.stair.z1 - 3 }, runYaw: 0, airYaw: 0, runUp: 9 } },
  { name: 'the bay (70) toward the far deck', base: { from: { x: 61, z: J(771) }, runYaw: toward({ x: 61, z: J(771) }, FAR_C), airYaw: toward({ x: 61, z: J(771) }, FAR_C), runUp: 3 } },
  { name: "the ramp's top (70) toward the far deck", base: { from: { x: 63, z: J(773) }, runYaw: toward({ x: 63, z: J(773) }, FAR_C), airYaw: toward({ x: 63, z: J(773) }, FAR_C), runUp: 3 } },
  { name: "the garden's east strip (68) under the far deck's edge, north", base: { from: { x: 40, z: J(808) }, runYaw: 0, airYaw: 0, runUp: 4 } },
  { name: 'the forecourt (68) toward the entry deck', base: { from: { x: 50, z: J(740) }, runYaw: toward({ x: 50, z: J(740) }, { x: CX, z: J(766) }), airYaw: toward({ x: 50, z: J(740) }, { x: CX, z: J(766) }), runUp: 6 } },
];

// ---------------------------------------------------------------------------------------------------- chains
/** An UNFORCED player's chain: he sprints at the entry face from `start`, kicks when a run is late (≈ 0.95 s in,
 *  jittered) — as many times as the runs keep coming — or, `phase`, rides each run out and steps across. Counts the
 *  kicks / steps he made; where he first stood; the highest feet. */
function chain(start: { x: number; z: number }, entry: 'sprint' | 'jump', mode: 'kick' | 'phase', rng: Rng | null) {
  const aim = { x: WEST_X, z: Math.max(G.entry.z0 + 2.5, start.z + 3) };
  place(start, toward(start, aim));
  const approachYaw = toward(p.pos, aim) + (rng ? rng.range(-0.1, 0.1) : 0);
  const across = (mode === 'phase' ? (35 * Math.PI) / 180 : Math.PI / 6) + (rng ? rng.range(-0.1, 0.1) : 0);
  const kickAt = () => Math.round(0.95 / DT) + (rng ? Math.round(rng.range(-3, 3)) : 0);
  const stepAt = () => 3 + (rng ? Math.round(rng.range(-2, 2)) : 0);
  let jumped = false;
  let onRun = false;
  let runs = 0;
  let runStart = 0;
  let kickT = kickAt();
  let kicked = false;
  let crossings = 0;
  let stepDue = -1;
  let finishAt = -1;
  let side = 0;
  let first: Vec3 | null = null;
  let maxY = p.pos.y;
  for (let k = 0; k < 1200; k++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && p.pos.x - WEST_X <= 0.35 + 1.2 * 0.5 + 0.2) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      runs++;
      runStart = k;
      side = p.pos.x < CX ? 0 : 1; // 0: on the west face
      kicked = false;
      kickT = kickAt();
      finishAt = -1;
    }
    if (mode === 'kick' && onRun && wall && !kicked && k - runStart >= kickT) {
      pressed.push('jump');
      kicked = true;
      crossings++;
    }
    if (onRun && !wall) {
      onRun = false;
      // the far end in reach: he FINISHES like a player — steers at the far deck, double jumps, (Phase) steps forward
      if (p.pos.z >= FAR_Z - 12) finishAt = k;
      else if (mode === 'phase') stepDue = k + stepAt();
    }
    if (k === stepDue) {
      pressed.push('ability3');
      crossings++;
    }
    if (finishAt >= 0 && k === finishAt + 6) pressed.push('jump');
    if (finishAt >= 0 && mode === 'phase' && k === finishAt + 3) pressed.push('ability3');
    let yaw: number;
    if (runs === 0) yaw = approachYaw;
    else if (finishAt >= 0 && !onRun) yaw = toward(p.pos, { x: CX, z: FAR_Z + 3 });
    else if (onRun && !kicked) yaw = 0;
    else yaw = side === 0 ? across : -across; // toward the other face (east: +x is yaw > 0)
    const rising = !m.grounded && p.vel.y > 0 && !wall && runs === 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    maxY = Math.max(maxY, p.pos.y);
    if (runs > 0 && !onRun && p.motor.grounded && p.motor.mode === 'ground') {
      first = { ...p.pos };
      break;
    }
    if (p.pos.y < 55 + U) break;
  }
  return { runs, crossings, first, on: first ? supportTag(first) : 'none', crossed: onFar(first), maxY };
}

// ---------------------------------------------------------------------------------------------------- (3b) the far wall
// THE FAR WALL FROM THE PIT: the far deck's lip under the stub (a95d9db had a bridge abutment there; 278a3df removed it).
// A run at it from the pit floor: jump at a distance, hold into it, kick off it, double jump, a Phase step, mantle any
// grab — he must never stand on the far side.
// (the far bridge abutment where the level has one — a95d9db; else, since 278a3df, the far deck's lip under the stub,
//  sampled across the slot's width: its middle runs under the stub)
let FAR_ABUT = L.solids.find((s) => s.tag === 'bridge-abutment' && s.box.min.z > FAR_Z - 2)?.box ?? { min: { x: WEST_X, y: G.pit.y, z: FAR_Z }, max: { x: EAST_X, y: G.far.y } };
const FAR_TOP0 = Math.max(G.far.y, ...L.solids.filter((s) => (s.tag === 'bridge-span' || s.tag === 'broken-bridge') && s.box.max.z > FAR_Z - 2).map((s) => s.box.max.y));
let FAR_TOP = FAR_TOP0;
/** Re-derive every z this file uses for the current level (`J`): the gorge record, the lip, the far deck, the launches. */
function derive(): void {
  G = raise(shiftZ(G0));
  FAR_TOP = FAR_TOP0 + U;
  LIP = G.entry.z1;
  FAR_Z = G.far.z0;
  FAR_C = { x: CX, z: FAR_Z + 2 };
  LAUNCHES = launches();
  // the far abutment as the ACTIVE level has it (already in its coordinates), else the far deck's lip (an old z: shifted)
  FAR_ABUT = ACTIVE.solids.find((s) => s.tag === 'bridge-abutment' && s.box.min.z > J(G0.far.z0) - 2)?.box ?? raise(shiftZ({ min: { x: WEST_X, y: G0.pit.y, z: G0.far.z0 }, max: { x: EAST_X, y: G0.far.y } }));
}
derive();
interface WallTry {
  top: boolean;
  maxY: number;
  modes: string[];
  end: Vec3;
  endOn: string;
}
function farWall(x: number, yaw: number, jumpDist: number, kick: number | null, dj: number | null, step: number | null): WallTry {
  place({ x, z: FAR_ABUT.min.z - 6 }, yaw);
  // (what he runs at: the abutment, or the rock that stands in front of it. Measured from the abutment alone he was
  //  stopped by the rock before it was time to jump, and never left the pit's floor)
  const at = { ...p.pos }, dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const ahead = Math.min(...[0.6, 1.1, 1.6].map((h) => {
    const hit = sim.physics.raycast({ x: at.x, y: at.y + h, z: at.z }, { x: at.x + dir.x * 12, y: at.y + h, z: at.z + dir.z * 12 });
    return hit ? Math.hypot(hit.point.x - at.x, hit.point.z - at.z) : 12;
  }));
  const ran = (): number => (p.pos.x - at.x) * dir.x + (p.pos.z - at.z) * dir.z;
  let jt = -1;
  let wallT = -1;
  let maxY = p.pos.y;
  let top = false;
  const modes = new Set<string>();
  for (let k = 0; k < 300; k++) {
    const pressed: Action[] = [];
    if (jt < 0 && ahead - ran() <= jumpDist) {
      jt = k;
      pressed.push('jump');
    }
    if (wallT < 0 && (p.motor.mode === 'wallRun' || p.motor.mode === 'wallSlide' || p.motor.mode === 'climb')) wallT = k;
    if (kick !== null && wallT >= 0 && k === wallT + kick) pressed.push('jump');
    if (dj !== null && jt >= 0 && k === jt + dj && !pressed.includes('jump')) pressed.push('jump');
    if (step !== null && jt >= 0 && k === jt + step) pressed.push('ability3');
    const held = jt >= 0 && k < jt + 14;
    sim.step(inp({ yaw, down: ['forward', 'sprint', ...(held || pressed.includes('jump') ? (['jump'] as Action[]) : [])], pressed }), DT);
    if (p.motor.mode === 'ledgeHang') {
      modes.add('ledgeHang');
      sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    }
    modes.add(p.motor.mode);
    maxY = Math.max(maxY, p.pos.y);
    if (p.motor.grounded && onFar(p.pos)) top = true;
    if (jt >= 0 && k > jt + 30 && p.motor.grounded && p.motor.mode === 'ground') break;
  }
  return { top, maxY, modes: [...modes], end: { ...p.pos }, endOn: supportTag(p.pos) };
}

// ---------------------------------------------------------------------------------------------------- tests
for (const [label, level] of PIN_LEVELS) describe(`LEG 4 SLOT GORGE (with Phase): the pinned cases (default run) — ${label}`, () => {
  beforeAll(() => useLevel(level()), 120_000);
  it('the gorge stands where the measurement assumes; the chain crosses; the jump kit + two steps from the deck does not', () => {
    expect(sim.physics.groundHeight(CX, LIP - 1, 95 + U).y).toBeCloseTo(G.entry.y, 1);
    expect(sim.physics.groundHeight(CX, J(790), 95 + U).y).toBeCloseTo(G.pit.y, 1);
    expect(sim.physics.groundHeight(CX, FAR_Z + 3, 95 + U).y).toBeCloseTo(G.far.y, 1);
    const c = chain({ x: WEST_X + 3.5, z: G.entry.z0 - 5.5 }, 'sprint', 'kick', null);
    expect(c.crossed, JSON.stringify(c)).toBe(true);
    const f = fly({ from: { x: CX, z: LIP - 6 }, runYaw: 0, airYaw: 0, runUp: 6, dj: 40, dash: 79, steps: [32, 78] });
    expect(f.crossed).toBe(false);
  });
  it('(3b) a run up the far wall from the pit (straight on, a kick, a double jump, a step) does not stand on the far side', () => {
    const w = farWall((FAR_ABUT.min.x + FAR_ABUT.max.x) / 2, 0, 1.2, 12, 24, 30);
    expect(w.top, JSON.stringify(w)).toBe(false);
    expect(w.maxY).toBeLessThan(FAR_TOP - 0.3);
    // (he did run up it: a try that never left the pit's floor would pass both)
    expect(w.maxY, JSON.stringify(w)).toBeGreaterThan(G.pit.y + 2);
    console.log(`SL4-3b ${label}: highest feet ${w.maxY.toFixed(2)}, pit ${G.pit.y}, far top ${FAR_TOP.toFixed(2)}, modes ${w.modes.join(',')}, ended (${w.end.x.toFixed(2)}, ${w.end.y.toFixed(2)}, ${w.end.z.toFixed(2)}) on ${w.endOn}`);
  });
});

describe.skipIf(!MEASURE)('LEG 4 SLOT GORGE (with Phase): the searches (MEASURE=1)', () => {
  beforeAll(() => useLevel(L));
  it('(1) the best crossing without a chain: the jump kit + two air steps from every low-side launch', { timeout: 7_200_000 }, () => {
    const tally = { flights: 0, crossed: 0, wallTouch: 0, maxY: 0 };
    let best = -Infinity;
    for (const l of LAUNCHES) {
      const b = search(l.base, tally);
      best = Math.max(best, b.f.farAtTop);
      console.log(`SL4-1 ${l.name}: far-at-top z ${b.f.farAtTop.toFixed(2)} (lip ${FAR_Z}) → margin ${(FAR_Z - b.f.farAtTop).toFixed(2)} m; ended (${b.f.end.x.toFixed(1)}, ${b.f.end.y.toFixed(2)}, ${b.f.end.z.toFixed(1)}) on ${b.f.endOn}; dj ${b.s.dj} dash ${b.s.dash} steps ${JSON.stringify(b.s.steps)} (${b.f.stepsMade} made)`);
    }
    console.log(`SL4-1 TOTAL ${tally.flights} flights, ${tally.crossed} crossed, ${tally.wallTouch} touched a wall run, highest feet ${tally.maxY.toFixed(2)}; best far-at-top ${best.toFixed(2)} → margin ${(FAR_Z - best).toFixed(2)} m`);
    expect(tally.crossed).toBe(0);
  });

  it('(1b) one wall + the kit + two air steps: a run on the west face, a kick at every 6 ticks / riding it out, then the kit', { timeout: 7_200_000 }, () => {
    let flights = 0;
    let crossed = 0;
    let chains = 0;
    let best = -Infinity;
    let desc = '';
    for (const entry of ['sprint', 'jump'] as const)
      for (const kick of [null, ...Array.from({ length: 10 }, (_, i) => 9 + i * 6)])
        for (const dj of [null, 13, 30])
          for (const dash of [null, 37, 60])
            for (const st of [[], [25], [25, 59], [10, 45], [40, 75]]) {
              const r = oneWall(entry, kick, dj, dash, st);
              flights++;
              if (r.runs > 1) {
                chains++;
                continue;
              }
              if (r.crossed) crossed++;
              if (r.farAtTop > best) {
                best = r.farAtTop;
                desc = `${entry} entry, kick ${kick ?? 'none (rides out)'}, dj ${dj}, dash ${dash}, steps ${JSON.stringify(st)}: far-at-top ${r.farAtTop.toFixed(2)}, ended on ${r.endOn}`;
              }
            }
    console.log(`SL4-1B ${flights} flights (${chains} became chains — excluded), ${crossed} crossed on one wall; best: ${desc}; margin ${(FAR_Z - best).toFixed(2)} m`);
    expect(crossed).toBe(0);
  });

  it('(2) up and over: the highest feet from the low side at the faces\u2019 ends, the gap, the garden under the far deck and the court', { timeout: 7_200_000 }, () => {
    let top = 0;
    let where = '';
    const spots = [
      { name: "the west face's south end (z 764) from the stair", at: { x: 52.4, z: J(764) } },
      { name: "the east face's south end (z 776) from the bay", at: { x: 57.6, z: J(776) } },
      { name: 'the gap between the east face and the deck (z 770–776)', at: { x: 57.2, z: J(772) } },
      { name: "the far deck's south edge from the garden strip", at: { x: 40, z: J(816) } },
      { name: "the court's annex from the garden", at: { x: 26, z: J(806) } },
    ];
    for (const s of spots)
      for (let d = 0; d < 8; d++)
        for (const back of [2, 5, 8])
          for (const st of [[], [20, 55]]) {
            const a = (d * Math.PI) / 4;
            const from = { x: s.at.x + Math.sin(a) * back, z: s.at.z + Math.cos(a) * back };
            const g = sim.physics.groundHeight(from.x, from.z, 95).y;
            if (g > 78.2) continue; // (low side only)
            if (!sim.physics.isFree(box3(from.x - 0.35, g + 0.02, from.z - 0.35, from.x + 0.35, g + 1.82, from.z + 0.35))) continue;
            const yaw = toward(from, s.at);
            const f = fly({ from, runYaw: yaw, airYaw: yaw, runUp: Math.max(0, back - 1.2), dj: 18, dash: 30, steps: st });
            const rise = f.maxY - g;
            if (f.maxY > top) {
              top = f.maxY;
              where = `${s.name}: from ${d * 45}° at ${back} m (ground ${g.toFixed(1)}), steps ${JSON.stringify(st)}, ended on ${f.endOn}`;
            }
            expect(f.maxY, `${s.name}`).toBeLessThan(TOP - 2);
            if (g < 72) expect(f.end.y, `${s.name}: ended on ${f.endOn}`).toBeLessThan(G.far.y - 1); // (from the garden / pit: never up at 78)
            expect(rise).toBeLessThan(8);
          }
    // chains of 1–6 kicks from the deck: the highest feet
    for (let n = 1; n <= 6; n++) {
      const c = chain({ x: WEST_X + 3.5, z: G.entry.z0 - 5.5 }, 'sprint', 'kick', null);
      if (c.maxY > top) {
        top = c.maxY;
        where = `the chain from the deck (${c.crossings} kicks)`;
      }
      expect(c.maxY).toBeLessThan(TOP - 2);
      void n;
    }
    console.log(`SL4-2 highest feet ${top.toFixed(2)} (the faces' tops ${TOP}; the far deck 78 from the garden 68): ${where}`);
  });

  it('(3) from the pit (70) and the bay: the far deck by the kit + two air steps — never', { timeout: 7_200_000 }, () => {
    const tally = { flights: 0, crossed: 0, wallTouch: 0, maxY: 0 };
    for (const z of [776, 790, 805, 812].map(J)) {
      const b = search({ from: { x: CX, z }, runYaw: 0, airYaw: 0, runUp: 1.5 }, tally);
      console.log(`SL4-3 pit at z ${z}: far-at-top ${b.f.farAtTop.toFixed(2)}, highest ${b.f.maxY.toFixed(2)}, ended on ${b.f.endOn}`);
    }
    console.log(`SL4-3 TOTAL ${tally.flights} flights, ${tally.crossed} crossed, ${tally.wallTouch} touched a wall run, highest feet ${tally.maxY.toFixed(2)} (the far deck 78)`);
    expect(tally.crossed).toBe(0);
  });

  it('(3b) the far wall from the pit: runs at the far deck\u2019s lip — every heading, jump distance, kick, double jump and step', { timeout: 7_200_000 }, () => {
    let n = 0;
    let tops = 0;
    let best: { maxY: number; desc: string } = { maxY: -Infinity, desc: '' };
    const seen = new Set<string>();
    const xs = [FAR_ABUT.min.x + 0.5, (FAR_ABUT.min.x + FAR_ABUT.max.x) / 2, FAR_ABUT.max.x - 0.5];
    for (const x of xs)
      for (let a = -50; a <= 50; a += 10)
        for (const jd of [0.4, 0.8, 1.2, 2.0, 3.0])
          for (const kick of [null, 6, 14, 26])
            for (const dj of [null, 12, 26])
              for (const step of [null, 8, 22]) {
                const w = farWall(x, (a * Math.PI) / 180, jd, kick, dj, step);
                n++;
                if (w.top) {
                  tops++;
                  console.log(`SL4-3B TOP x ${x.toFixed(2)} heading ${a} jump at ${jd} kick ${kick} dj ${dj} step ${step}: ended (${w.end.x.toFixed(2)}, ${w.end.y.toFixed(2)}, ${w.end.z.toFixed(2)}) on ${w.endOn}; modes ${w.modes.join(',')}`);
                }
                for (const m of w.modes) seen.add(m);
                if (w.maxY > best.maxY) best = { maxY: w.maxY, desc: `x ${x.toFixed(2)} heading ${a} jump at ${jd} kick ${kick} dj ${dj} step ${step}, modes ${w.modes.join(',')}, ended on ${w.endOn}` };
              }
    console.log(`SL4-3B ${n} runs at the far wall (the deck's lip z ${FAR_ABUT.min.z}, top ${FAR_ABUT.max.y.toFixed(2)} under the stub at ${FAR_TOP.toFixed(2)}): ${tops} stood on the far side; highest feet ${best.maxY.toFixed(2)} (${(FAR_TOP - best.maxY).toFixed(2)} m under the far top) — ${best.desc}; modes seen ${[...seen].join(',')}`);
    expect(tops).toBe(0);
  });

  it('(4) the chain as a player makes it: three starts × sprint / jump × kicks / Phase steps, 30 jittered each', { timeout: 7_200_000 }, () => {
    const starts = [
      { name: "the face's start (from the stair)", at: { x: WEST_X + 3.5, z: G.entry.z0 - 5.5 } },
      { name: 'mid-deck', at: { x: WEST_X + 2.5, z: (G.entry.z0 + LIP) / 2 - 1.5 } },
      { name: '2 m before the lip', at: { x: WEST_X + 2.0, z: LIP - 2 } },
    ];
    for (const s of starts)
      for (const entry of ['sprint', 'jump'] as const)
        for (const mode of ['kick', 'phase'] as const) {
          const rng = new Rng(7 + starts.indexOf(s) * 10 + (entry === 'jump' ? 1 : 0) + (mode === 'phase' ? 3 : 0));
          let ok = 0;
          const made: Record<number, number> = {};
          const short: number[] = [];
          for (let t = 0; t < 30; t++) {
            const c = chain(s.at, entry, mode, rng);
            if (c.crossed) ok++;
            else if (c.first) short.push(FAR_Z - c.first.z);
            made[c.crossings] = (made[c.crossings] ?? 0) + 1;
          }
          short.sort((a, b) => a - b);
          console.log(`SL4-4 ${s.name}, ${entry}, ${mode}: ${ok}/30 cross; ${mode === 'kick' ? 'kicks' : 'steps'} made ${JSON.stringify(made)}; short of the far lip by ${short.length ? `${short[0].toFixed(1)}…${short[short.length - 1].toFixed(1)} m (median ${short[Math.floor(short.length / 2)].toFixed(1)})` : '—'}`);
        }
  });
});

/** One wall + the kit + air steps: a run on the west face (sprint / jump entry), a kick `kick` ticks in (null: rides it
 *  out), then the double jump / dash / steps toward the far deck; a second face's run makes it a chain (excluded). */
function oneWall(entry: 'sprint' | 'jump', kick: number | null, dj: number | null, dash: number | null, steps: number[]) {
  const start = { x: WEST_X + 3.5, z: G.entry.z0 - 5.5 };
  const aim = { x: WEST_X, z: G.entry.z0 + 3 };
  place(start, toward(start, aim));
  const approachYaw = toward(p.pos, aim);
  let jumped = false;
  let runs = 0;
  let onRun = false;
  let runStart = 0;
  let kicked = false;
  let left = -1;
  let farAtTop = -Infinity;
  for (let k = 0; k < 600; k++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && p.pos.x - WEST_X <= 1.15) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      runs++;
      runStart = k;
    }
    if (kick !== null && onRun && wall && !kicked && k - runStart >= kick) {
      pressed.push('jump');
      kicked = true;
    }
    if (onRun && !wall) {
      onRun = false;
      if (left < 0) left = k;
    }
    if (left >= 0 && dj !== null && k === left + dj) pressed.push('jump');
    if (left >= 0 && dash !== null && k === left + dash) pressed.push('dodge');
    if (left >= 0 && steps.includes(k - left)) pressed.push('ability3');
    const yaw = runs === 0 ? approachYaw : onRun && !kicked ? 0 : toward(p.pos, FAR_C);
    const rising = !m.grounded && p.vel.y > 0 && !wall && runs === 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    if (runs > 0 && p.pos.y >= G.far.y - 0.05) farAtTop = Math.max(farAtTop, p.pos.z);
    if (runs > 0 && !onRun && left >= 0 && p.motor.grounded && p.motor.mode === 'ground') break;
    if (p.pos.y < 55 + U) break;
  }
  const end = { ...p.pos };
  return { runs, crossed: onFar(end) && p.motor.grounded, farAtTop, end, endOn: supportTag(end) };
}
