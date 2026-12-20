// LEG 3's SLOT LINE ON THE BUILT LEVEL (the lead's real-motor proof of the journey's one required wall-run): the real
// player on `composeLeg3(1)` (read only). MEASURE=1 runs the searches; the default run pins one fast case each way.
//  (1) the best crossing WITHOUT a chained run — the jump kit at every tick, and one wall + the kit — from the entry
//      deck's lip lanes, the broken bridge's post tops, and the lesson faces' tops;
//  (2) UP AND OVER — the highest the feet get from the low side (face ends, the gap, the slot, chains);
//  (3) from the pit's 46 floor, its 43.5 deep end and the bay: the far deck by the kit (no chain);
//  (4) the chain on the built faces: 30 jittered two-kick chains from a sprint and from a jump; each kick's window;
//      where an early / late kick lands him.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { composeLeg3 } from '../../world/journey/compose';
import { LEG3_GORGE } from '../../world/journey/leg3';
import { createPlayer } from './index';
import type { Player } from './player';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!env.MEASURE;
const DT = FIXED_DT;

// --- the built level (seed 1) and its gorge (relief LEG3_SLOT, journey LEG3_GORGE; the far stub checked below)
const C = composeLeg3(1);
const L: Level = C.level;
// (heights read from the level, not literals: the entry deck's plank span sits 1 cm over the deck since a95d9db)
const FAR_STUB = L.solids.find((s) => s.tag === 'broken-bridge' && s.box.max.z > 470)!.box;
const DECK_Y = LEG3_GORGE.entryDeck.y; // 51 (the span's top 51.01)
const FAR_Y = FAR_STUB.max.y; // the broken bridge's far stub (and the far strips beside it): the far deck 51.5 + 0.03
const FACE_TOP = 63;
const EAST = { x0: 15.6, x1: 16.8, z0: 428, z1: 471 };
const WEST = { x0: 11.2, x1: 12.4, z0: 442, z1: 471 };
/** The far side's lip at x: the broken bridge's stub (x 13.0…14.3) reaches back to z 468.8, else the deck's lip 470. */
const farLip = (x: number) => (x >= 13.0 && x <= 14.3 ? 468.8 : 470);
const onFar = (q: Vec3 | null) => !!q && q.y >= FAR_Y - 0.12 && q.z >= farLip(q.x) - 0.05 && q.z <= 483;

// --- one Sim, one player, respawned per flight
let sim = new Sim(structuredClone(L));
let p: Player = createPlayer({ spawn: { x: 14, y: DECK_Y, z: 426 }, yaw: 0 });
sim.add(p);
/** Re-point the module's Sim and player at another level: the pinned cases run on the composed leg AND on the FINISHED
 *  level (`buildJourney`, seeds 1–3 — the lead's and the captain's rule: a traversal proof runs on the finished level). */
function useLevel(level: Level): void {
  sim = new Sim(structuredClone(level));
  p = createPlayer({ spawn: { x: 14, y: DECK_Y, z: 426 }, yaw: 0 });
  sim.add(p);
}
const PIN_LEVELS: [string, () => Level][] = [['composed leg 3, seed 1', () => L], ...[1, 2, 3].map((s) => [`the finished level, buildJourney(${s})`, () => buildJourney(s)] as [string, () => Level])];
const supportTag = (q: Vec3): string => {
  const s = sim.level.solids.find((o: Solid) => q.x >= o.box.min.x - 0.36 && q.x <= o.box.max.x + 0.36 && q.z >= o.box.min.z - 0.36 && q.z <= o.box.max.z + 0.36 && Math.abs(o.box.max.y - q.y) < 0.08);
  return s ? `${s.tag ?? 'solid'} ${s.id}` : `terrain ${q.y.toFixed(2)}`;
};
function place(at: { x: number; y?: number; z: number }, yaw: number) {
  const y = at.y ?? sim.physics.groundHeight(at.x, at.z, 70).y;
  p.respawn({ x: at.x, y, z: at.z }, sim.context(inp({}), DT));
  (p.body as unknown as { yaw: number }).yaw = yaw;
  for (let k = 0; k < 6; k++) sim.step(inp({ yaw }), DT);
}

interface Flight {
  /** Landed / standing on the far side. */
  crossed: boolean;
  /** The farthest z at which the feet were at or over the far side's top (a landing height) — the margin's measure. */
  farAtTop: number;
  maxY: number;
  wallRuns: number;
  end: Vec3;
  endOn: string;
}
interface Script {
  from: { x: number; y?: number; z: number };
  /** Run (sprint) heading, then the heading in the air (toward the far side). */
  runYaw: number;
  airYaw: number;
  /** Take off when the feet have gone this far along runYaw (0: a standing jump at once). */
  runUp: number;
  dj: number | null;
  dash: number | null;
}
/** One jump-kit flight (no deliberate wall run; any that starts is counted). Ledge grabs are mantled. */
function fly(s: Script): Flight {
  place(s.from, s.runYaw);
  const x0 = p.pos.x;
  const z0 = p.pos.z;
  let jt = -1;
  let farAtTop = -Infinity;
  let maxY = p.pos.y;
  let wallRuns = 0;
  let wasWall = false;
  for (let k = 0; k < 420; k++) {
    const along = (p.pos.x - x0) * Math.sin(s.runYaw) + (p.pos.z - z0) * Math.cos(s.runYaw);
    const pressed: Action[] = [];
    if (jt < 0 && along >= s.runUp - 1e-6) {
      jt = k;
      pressed.push('jump');
    }
    if (jt >= 0 && s.dj !== null && k === jt + s.dj) pressed.push('jump');
    if (jt >= 0 && s.dash !== null && k === jt + s.dash) pressed.push('dodge');
    const yaw = jt < 0 ? s.runYaw : s.airYaw;
    const held = jt >= 0 && k < jt + 14;
    const down: Action[] = ['forward', 'sprint', ...(held || pressed.includes('jump') ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    const wall = p.motor.mode === 'wallRun';
    if (wall && !wasWall) wallRuns++;
    wasWall = wall;
    maxY = Math.max(maxY, p.pos.y);
    if (jt >= 0 && p.pos.y >= FAR_Y - 0.05) farAtTop = Math.max(farAtTop, p.pos.z);
    if (jt >= 0 && k > jt + 4 && p.motor.grounded && p.motor.mode === 'ground') break;
    if (p.pos.y < 38) break;
  }
  const end = { ...p.pos };
  return { crossed: onFar(end) && p.motor.grounded, farAtTop, maxY, wallRuns, end, endOn: supportTag(end) };
}

// ---------------------------------------------------------------------------------------------------- (3b) the far wall
// THE FAR WALL FROM THE PIT: the far deck's lip under the stub (a95d9db had a bridge abutment there; 278a3df removed it
// with the far strips). A run at it from the pit floor: jump at a distance, hold forward into it (a wall
// run up, a slide), kick off it, double jump, mantle any grab — he must never stand on the far side.
// (the far bridge abutment where the level has one — a95d9db; else, since 278a3df, the far deck's lip under the stub,
//  sampled across the slot's width: its middle runs under the stub)
const FAR_ABUT = L.solids.find((s) => s.tag === 'bridge-abutment' && s.box.min.z > 460)?.box ?? { min: { x: 12.4, y: 43, z: LEG3_GORGE.farDeck.z0 }, max: { x: 15.6, y: LEG3_GORGE.farDeck.y } };
interface WallTry {
  top: boolean;
  maxY: number;
  modes: string[];
  end: Vec3;
  endOn: string;
}
function farWall(x: number, yaw: number, jumpDist: number, kick: number | null, dj: number | null): WallTry {
  place({ x, z: FAR_ABUT.min.z - 6 }, yaw);
  let jt = -1;
  let wallT = -1;
  let maxY = p.pos.y;
  let top = false;
  const modes = new Set<string>();
  for (let k = 0; k < 300; k++) {
    const pressed: Action[] = [];
    if (jt < 0 && FAR_ABUT.min.z - p.pos.z <= jumpDist) {
      jt = k;
      pressed.push('jump');
    }
    if (wallT < 0 && (p.motor.mode === 'wallRun' || p.motor.mode === 'wallSlide' || p.motor.mode === 'climb')) wallT = k;
    if (kick !== null && wallT >= 0 && k === wallT + kick) pressed.push('jump');
    if (dj !== null && jt >= 0 && k === jt + dj && !pressed.includes('jump')) pressed.push('jump');
    const held = jt >= 0 && k < jt + 14;
    sim.step(inp({ yaw, down: ['forward', 'sprint', ...(held || pressed.includes('jump') ? (['jump'] as Action[]) : [])], pressed }), DT);
    if (p.motor.mode === 'ledgeHang') {
      modes.add('ledgeHang');
      sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    }
    modes.add(p.motor.mode);
    maxY = Math.max(maxY, p.pos.y);
    if (p.motor.grounded && p.pos.y >= FAR_Y - 0.15 && p.pos.z >= farLip(p.pos.x) - 0.4) top = true;
    if (jt >= 0 && k > jt + 30 && p.motor.grounded && p.motor.mode === 'ground') break;
  }
  return { top, maxY, modes: [...modes], end: { ...p.pos }, endOn: supportTag(p.pos) };
}

// ---------------------------------------------------------------------------------------------------- the searches
const DJ_COARSE = [null, ...Array.from({ length: 13 }, (_, i) => 6 + i * 4)];
const DASH_COARSE = [null, ...Array.from({ length: 17 }, (_, i) => 6 + i * 6)];
interface Best {
  flight: Flight;
  script: Script;
}
/** Coarse grid over (dj, dash), then every tick ± 3 around the five best by farAtTop. */
function search(base: Omit<Script, 'dj' | 'dash'>, tally: { flights: number; crossed: number; wallTouch: number; maxY: number }): Best {
  const all: Best[] = [];
  const one = (dj: number | null, dash: number | null) => {
    const script = { ...base, dj, dash };
    const flight = fly(script);
    tally.flights++;
    if (flight.crossed) tally.crossed++;
    if (flight.wallRuns) tally.wallTouch++;
    tally.maxY = Math.max(tally.maxY, flight.maxY);
    all.push({ flight, script });
    return flight;
  };
  for (const dj of DJ_COARSE) for (const dash of DASH_COARSE) one(dj, dash);
  const top = [...all].sort((a, b) => b.flight.farAtTop - a.flight.farAtTop).slice(0, 5);
  for (const t of top)
    for (let a = -3; a <= 3; a++)
      for (let c = -3; c <= 3; c++) {
        const dj = t.script.dj === null ? null : Math.max(1, t.script.dj + a);
        const dash = t.script.dash === null ? null : Math.max(1, t.script.dash + c);
        one(dj, dash);
      }
  return all.sort((a, b) => b.flight.farAtTop - a.flight.farAtTop)[0];
}

// The low side's launches (every standable surface within reach of the line)
const toward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
const STUB = { x: 13.65, z: 470 };
const LAUNCHES: { name: string; base: Omit<Script, 'dj' | 'dash'> }[] = [
  // the entry deck's lip: the lane between the bridge posts (over the near stub to z 435.2) and the clear lane east of them
  ...[2, 6, 10].flatMap((ru) => [
    { name: `deck lane x 13.35 (between the posts, over the near stub), run-up ${ru} m`, base: { from: { x: 13.35, z: 435.2 - ru }, runYaw: 0, airYaw: 0, runUp: ru } },
    { name: `deck lane x 15.0, run-up ${ru} m`, base: { from: { x: 15.0, z: 434 - ru }, runYaw: 0, airYaw: toward({ x: 15, z: 434 }, STUB), runUp: ru } },
  ]),
  // the bridge's post tops (52.15): a standing jump from each
  { name: 'post top x 12.65 (52.15), standing', base: { from: { x: 12.65, y: 52.15, z: 433.6 }, runYaw: 0, airYaw: toward({ x: 12.65, z: 433.6 }, STUB), runUp: 0 } },
  { name: 'post top x 14.05 (52.15), standing', base: { from: { x: 14.05, y: 52.15, z: 433.6 }, runYaw: 0, airYaw: toward({ x: 14.05, z: 433.6 }, STUB), runUp: 0 } },
  // the lesson faces' tops (54.9, 1.2 m wide, x 21…32): along the north top westward off its end, and standing at its end
  { name: 'lesson north top (54.9), 8 m west along it, off its west end', base: { from: { x: 29, y: 54.9, z: 435.5 }, runYaw: -Math.PI / 2, airYaw: toward({ x: 21, z: 435.5 }, STUB), runUp: 8 } },
  { name: 'lesson north top (54.9), standing at its west end', base: { from: { x: 21.4, y: 54.9, z: 435.5 }, runYaw: toward({ x: 21.4, z: 435.5 }, STUB), airYaw: toward({ x: 21.4, z: 435.5 }, STUB), runUp: 0 } },
  // the ramp's top / the way back's head (51, x 4…10 at z 426)
  { name: 'ramp top (51) x 8, toward the far stub', base: { from: { x: 8, z: 424 }, runYaw: toward({ x: 8, z: 424 }, STUB), airYaw: toward({ x: 8, z: 424 }, STUB), runUp: 6 } },
];
const PIT_LAUNCHES: { name: string; base: Omit<Script, 'dj' | 'dash'> }[] = [
  ...[436, 442, 447].map((z) => ({ name: `pit floor 46 at z ${z}, run north`, base: { from: { x: 14, z }, runYaw: 0, airYaw: toward({ x: 14, z: z + 1 }, STUB), runUp: 1.5 } })),
  ...[456, 462, 466].map((z) => ({ name: `deep end 43.5 at z ${z}, run north`, base: { from: { x: 14, z }, runYaw: 0, airYaw: toward({ x: 14, z: z + 1 }, STUB), runUp: 1 } })),
  { name: 'the bay (46) x 8 z 439, toward the far stub', base: { from: { x: 8, z: 439 }, runYaw: toward({ x: 8, z: 439 }, STUB), airYaw: toward({ x: 8, z: 439 }, STUB), runUp: 3 } },
];

// ---------------------------------------------------------------------------------------------------- walls
/** A chain driver with an explicit kick tick per run (ticks into each run), on the built faces. Returns the runs, where
 *  he first stood after the last run, its support, the highest feet. */
function chain(entry: 'sprint' | 'jump', kicks: number[], jit: Rng | null): { runs: number; extra: boolean; first: Vec3 | null; on: string; maxY: number; end: Vec3; mode: string; modes: string[] } {
  const start = { x: EAST.x0 - 3.5, z: 434 - 6.5 };
  const aim = { x: EAST.x0, z: 434 - 2 + 2.5 };
  place(start, toward(start, aim));
  const approachYaw = toward(p.pos, aim) + (jit ? jit.range(-0.1, 0.1) : 0);
  const across = Math.PI / 6 + (jit ? jit.range(-0.1, 0.1) : 0);
  let jumped = false;
  let idx = -1;
  let onRun = false;
  let runStart = 0;
  let kicked = false;
  let side = 0;
  let extra = false;
  let first: Vec3 | null = null;
  let maxY = p.pos.y;
  const modes: string[] = [];
  const jumpAt = jit ? jit.range(-0.15, 0.15) : 0;
  for (let k = 0; k < 900; k++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && EAST.x0 - p.pos.x <= 0.35 + 1.2 * 0.5 + 0.2 + jumpAt) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      idx++;
      if (idx > kicks.length) extra = true;
      runStart = k;
      side = p.pos.x > 14 ? 0 : 1;
      kicked = false;
    }
    if (onRun && wall && !kicked && idx < kicks.length && k - runStart >= kicks[idx]) {
      pressed.push('jump');
      kicked = true;
    }
    if (onRun && !wall) onRun = false;
    let yaw: number;
    if (idx < 0) yaw = approachYaw;
    else if (onRun && !kicked) yaw = 0;
    else if (idx < kicks.length) yaw = side === 0 ? -across : across;
    else yaw = 0;
    const rising = !m.grounded && p.vel.y > 0 && !wall && idx < 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    maxY = Math.max(maxY, p.pos.y);
    if (modes[modes.length - 1]?.split(' ')[0] !== p.motor.mode) modes.push(`${p.motor.mode} t${k} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    if (idx >= 0 && !onRun && p.motor.grounded && p.motor.mode === 'ground') {
      first = { ...p.pos };
      break;
    }
    if (p.pos.y < 38) break;
  }
  return { runs: idx + 1, extra, first, on: first ? supportTag(first) : 'none', maxY, end: { ...p.pos }, mode: p.motor.mode, modes };
}
const KICK = Math.round(0.95 / DT); // (57 ticks: the measured best, slotChain's default)

// ---------------------------------------------------------------------------------------------------- tests
const fmt = (b: Best) => `far-at-top z ${b.flight.farAtTop.toFixed(2)} (lip ${farLip(b.flight.end.x).toFixed(1)}), ended (${b.flight.end.x.toFixed(1)}, ${b.flight.end.y.toFixed(2)}, ${b.flight.end.z.toFixed(1)}) on ${b.flight.endOn}; dj ${b.script.dj} dash ${b.script.dash}`;

for (const [label, level] of PIN_LEVELS) describe(`LEG 3 SLOT LINE: the pinned cases (default run) — ${label}`, () => {
  beforeAll(() => useLevel(level()), 120_000);
  it('the far stub and the decks are where the measurement assumes', () => {
    expect(FAR_STUB.min.z).toBeCloseTo(468.8, 1);
    expect(Math.abs(FAR_STUB.max.y - LEG3_GORGE.farDeck.y)).toBeLessThan(0.06);
    expect(Math.abs(sim.physics.groundHeight(14, 431, 70).y - DECK_Y)).toBeLessThan(0.05);
    expect(Math.abs(sim.physics.groundHeight(14, 476, 70).y - LEG3_GORGE.farDeck.y)).toBeLessThan(0.05);
  });
  it('a two-kick chain from a sprint crosses onto the far side; the best measured jump-kit script from the deck does not', () => {
    const c = chain('sprint', [KICK, KICK], null);
    expect(c.runs).toBe(3);
    expect(c.extra).toBe(false);
    expect(onFar(c.first)).toBe(true);
    const f = fly({ from: { x: 13.35, z: 435.2 - 10 }, runYaw: 0, airYaw: 0, runUp: 10, dj: 40, dash: 80 });
    expect(f.crossed).toBe(false);
    expect(f.farAtTop).toBeLessThan(468.8 - 5);
  });
  it('(3b) a run up the far wall from the pit (straight on, a kick, a double jump) does not stand on the far side', () => {
    const w = farWall((FAR_ABUT.min.x + FAR_ABUT.max.x) / 2, 0, 1.2, 12, 24);
    expect(w.top, JSON.stringify(w)).toBe(false);
    expect(w.maxY).toBeLessThan(FAR_Y - 0.3);
  });
});

describe.skipIf(!MEASURE)('LEG 3 SLOT LINE: the searches (MEASURE=1)', () => {
  beforeAll(() => useLevel(L));
  it('(1) the best crossing without a chained run: the jump kit at every tick from every low-side launch', { timeout: 7_200_000 }, () => {
    const tally = { flights: 0, crossed: 0, wallTouch: 0, maxY: 0 };
    let best: (Best & { name: string }) | null = null;
    for (const l of LAUNCHES) {
      const b = search(l.base, tally);
      const margin = farLip(b.flight.end.x) - b.flight.farAtTop;
      console.log(`SLOT1 ${l.name}: ${fmt(b)}; margin ${margin.toFixed(2)} m`);
      if (!best || b.flight.farAtTop > best.flight.farAtTop) best = { ...b, name: l.name };
    }
    console.log(`SLOT1 TOTAL ${tally.flights} flights, ${tally.crossed} crossed, ${tally.wallTouch} touched a wall run, highest feet ${tally.maxY.toFixed(2)}; best: ${best!.name}: ${fmt(best!)}`);
    expect(tally.crossed).toBe(0);
  });

  it('(1b) one wall + the kit: a run on either face (sprint / jump entry), a kick at every 3 ticks, the double jump and dash after', { timeout: 7_200_000 }, () => {
    let flights = 0;
    let crossed = 0;
    let chains = 0;
    let bestZ = -Infinity;
    let bestDesc = '';
    let maxY = 0;
    for (const face of ['east', 'west'] as const)
      for (const entry of ['sprint', 'jump'] as const)
        for (let kick = 9; kick <= 66; kick += 3)
          for (const dj of [null, 6, 14, 22, 30, 38])
            for (const dash of [null, 10, 22, 34, 46, 58, 70]) {
              const r = oneWall(face, entry, kick, dj, dash);
              flights++;
              maxY = Math.max(maxY, r.maxY);
              if (r.runs > 1) {
                chains++;
                continue; // (a second face: a chain, not this search)
              }
              if (r.crossed) crossed++;
              if (r.farAtTop > bestZ) {
                bestZ = r.farAtTop;
                bestDesc = `${face} face, ${entry} entry, kick at ${kick} ticks, dj ${dj}, dash ${dash}: far-at-top z ${r.farAtTop.toFixed(2)}, ended (${r.end.x.toFixed(1)}, ${r.end.y.toFixed(2)}, ${r.end.z.toFixed(1)}) on ${r.endOn}`;
              }
            }
    console.log(`SLOT1B ${flights} flights (${chains} became chains — excluded), ${crossed} crossed on one wall; best: ${bestDesc}; margin ${(468.8 - bestZ).toFixed(2)} m to the stub's lip; highest feet ${maxY.toFixed(2)}`);
    expect(crossed).toBe(0);
  });

  it('(2) up and over: the highest feet from the low side — the face ends, the gap, chains of 1–6 kicks — against the tops (63)', { timeout: 7_200_000 }, () => {
    let top = 0;
    let where = '';
    const note = (y: number, w: string) => {
      if (y > top) {
        top = y;
        where = w;
      }
    };
    // chains of 1–6 kicks (sprint and jump entry), and kicks at every 6 ticks
    for (const entry of ['sprint', 'jump'] as const)
      for (let n = 1; n <= 6; n++)
        for (let kick = 12; kick <= 63; kick += 6) {
          const c = chain(entry, Array.from({ length: n }, () => kick), null);
          note(c.maxY, `${n}-kick chain (${entry}, kick ${kick}): ${c.runs} runs, ended on ${c.on}`);
          expect(c.first === null || c.first.y < FACE_TOP - 1).toBe(true);
        }
    // jumps (and double jumps, dashes) at the face ends and the gap, from 8 directions, 3 run-ups
    const ends = [
      { name: "the east face's south end (z 428) from the deck", at: { x: 16.2, z: 428 } },
      { name: "the west face's south end (z 442) from the bay / pit", at: { x: 11.8, z: 442 } },
      { name: 'the gap in the second face (z 436–442) from the bay', at: { x: 12.2, z: 439 } },
      { name: "the east face's slot side at the deck (z 431)", at: { x: 15.6, z: 431 } },
    ];
    for (const e of ends)
      for (let d = 0; d < 8; d++)
        for (const back of [2, 5, 8])
          for (const dj of [null, 18, 30]) {
            const a = (d * Math.PI) / 4;
            const from = { x: e.at.x + Math.sin(a) * back, z: e.at.z + Math.cos(a) * back };
            const g = sim.physics.groundHeight(from.x, from.z, 70).y;
            // (starts on the LOW side only: a point on a face's own top — e.g. 2 m north of the east face's south end,
            //  inside its plan — is not a place he can be; the lesson tops (54.9) and lower stay in)
            if (g > 55) continue;
            if (!sim.physics.isFree(box3(from.x - 0.35, g + 0.02, from.z - 0.35, from.x + 0.35, g + 1.82, from.z + 0.35))) continue;
            const yaw = toward(from, e.at);
            const f = fly({ from, runYaw: yaw, airYaw: yaw, runUp: Math.max(0, back - 1.2), dj, dash: dj === null ? null : dj + 10 });
            note(f.maxY, `${e.name}: from ${(d * 45).toFixed(0)}° at ${back} m, dj ${dj}: ended on ${f.endOn}`);
            expect(f.maxY, e.name).toBeLessThan(FACE_TOP - 2);
          }
    console.log(`SLOT2 highest feet ${top.toFixed(2)} (the face tops 63, the rim 63 / 65.5): ${where}`);
  });

  it('(3) from the pit (46 floor, 43.5 deep end) and the bay: the far side by the kit at every tick — never', { timeout: 7_200_000 }, () => {
    const tally = { flights: 0, crossed: 0, wallTouch: 0, maxY: 0 };
    for (const l of PIT_LAUNCHES) {
      const b = search(l.base, tally);
      console.log(`SLOT3 ${l.name}: ${fmt(b)}; short of the lip by ${(farLip(b.flight.end.x) - b.flight.farAtTop).toFixed(2)} m (or never at its height)`);
    }
    console.log(`SLOT3 TOTAL ${tally.flights} flights, ${tally.crossed} crossed, ${tally.wallTouch} touched a wall run, highest feet ${tally.maxY.toFixed(2)}`);
    expect(tally.crossed).toBe(0);
  });

  it('(3b) the far wall from the pit: runs at the far deck\u2019s lip — every heading, jump distance, kick and double jump', { timeout: 7_200_000 }, () => {
    let n = 0;
    let tops = 0;
    let best: { maxY: number; desc: string } = { maxY: -Infinity, desc: '' };
    const seen = new Set<string>();
    const xs = [FAR_ABUT.min.x + 0.5, (FAR_ABUT.min.x + FAR_ABUT.max.x) / 2, FAR_ABUT.max.x - 0.5];
    for (const x of xs)
      for (let a = -50; a <= 50; a += 10)
        for (const jd of [0.4, 0.8, 1.2, 1.8, 2.5, 3.5])
          for (const kick of [null, 6, 12, 20, 30])
            for (const dj of [null, 10, 20, 30]) {
              const w = farWall(x, (a * Math.PI) / 180, jd, kick, dj);
              n++;
              if (w.top) {
                tops++;
                console.log(`SLOT3B TOP x ${x.toFixed(2)} heading ${a} jump at ${jd} kick ${kick} dj ${dj}: ended (${w.end.x.toFixed(2)}, ${w.end.y.toFixed(2)}, ${w.end.z.toFixed(2)}) on ${w.endOn}; modes ${w.modes.join(',')}`);
              }
              for (const m of w.modes) seen.add(m);
              if (w.maxY > best.maxY) best = { maxY: w.maxY, desc: `x ${x.toFixed(2)} heading ${a} jump at ${jd} kick ${kick} dj ${dj}, modes ${w.modes.join(',')}, ended on ${w.endOn}` };
            }
    console.log(`SLOT3B ${n} runs at the far wall (the deck's lip z ${FAR_ABUT.min.z}, top ${FAR_ABUT.max.y.toFixed(2)} under the stub at ${FAR_Y.toFixed(2)}): ${tops} stood on the far side; highest feet ${best.maxY.toFixed(2)} (${(FAR_Y - best.maxY).toFixed(2)} m under the far top) — ${best.desc}; modes seen ${[...seen].join(',')}`);
    expect(tops).toBe(0);
  });

  it('(4) the chain on the built faces: 30 jittered two-kick chains each from a sprint and a jump; each kick\u2019s window; where a wrong kick lands', { timeout: 7_200_000 }, () => {
    for (const entry of ['sprint', 'jump'] as const) {
      const rng = new Rng(entry === 'sprint' ? 11 : 12);
      let ok = 0;
      const where: Record<string, number> = {};
      for (let t = 0; t < 30; t++) {
        const k = [KICK + Math.round(rng.range(-3, 3)), KICK + Math.round(rng.range(-3, 3))];
        const c = chain(entry, k, rng);
        if (onFar(c.first) && !c.extra && c.runs === 3) ok++;
        if (!c.first) console.log(`SLOT4 ${entry} #${t} NO GROUND in 15 s: ${c.runs} runs, kicks ${k.join('/')}, ended (${c.end.x.toFixed(2)}, ${c.end.y.toFixed(2)}, ${c.end.z.toFixed(2)}) ${c.mode}; modes: ${c.modes.join(' → ')}`);
        where[c.on.split(' ')[0]] = (where[c.on.split(' ')[0]] ?? 0) + 1;
      }
      console.log(`SLOT4 ${entry}: ${ok}/30 jittered two-kick chains cross; ended on ${JSON.stringify(where)}`);
      // each kick's window (the other at the best), and where a kick outside it lands
      for (const which of [0, 1]) {
        const okTicks: number[] = [];
        const landings: string[] = [];
        for (let off = -40; off <= 9; off++) {
          const k = [KICK, KICK];
          k[which] = KICK + off;
          const c = chain(entry, k, null);
          const crossed = onFar(c.first) && !c.extra && c.runs === 3;
          if (crossed) okTicks.push(off);
          else landings.push(`${off >= 0 ? '+' : ''}${off}: ${c.runs} runs → ${c.on}${c.first ? ` (${c.first.y.toFixed(1)})` : ''}`);
          expect(c.first === null || c.first.y < FACE_TOP - 1, `kick ${which + 1} at ${off}`).toBe(true);
        }
        const lo = Math.min(...okTicks);
        const hi = Math.max(...okTicks);
        console.log(`SLOT4 ${entry} kick ${which + 1}: crosses for offsets ${okTicks.length ? `${lo}…${hi} ticks around ${KICK} (${okTicks.length} of ${hi - lo + 1} in the span)` : 'none'}; misses: ${landings.slice(0, 14).join('; ')}${landings.length > 14 ? ' …' : ''}`);
      }
      expect(ok).toBeGreaterThanOrEqual(24);
    }
  });
});

/** One wall + the kit: a run on `face`, a kick `kick` ticks in toward the far side, the double jump and dash after
 *  leaving the wall; a run on a second face makes it a chain (reported, excluded). */
function oneWall(face: 'east' | 'west', entry: 'sprint' | 'jump', kick: number, dj: number | null, dash: number | null) {
  const runX = face === 'east' ? EAST.x0 : WEST.x1;
  const z0 = face === 'east' ? 432 : 442;
  const start = face === 'east' ? { x: runX - 3.5, z: 427.5 } : { x: 13.35, z: 428 };
  const aim = { x: runX, z: z0 + 2.5 };
  place(start, toward(start, aim));
  const approachYaw = toward(p.pos, aim);
  const away = face === 'east' ? -1 : 1;
  let jumped = false;
  let runs = 0;
  let onRun = false;
  let runStart = 0;
  let kicked = false;
  let left = -1;
  let farAtTop = -Infinity;
  let maxY = p.pos.y;
  for (let k = 0; k < 600; k++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && Math.abs(runX - p.pos.x) <= 1.15 && p.pos.z > z0 - 4) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      runs++;
      runStart = k;
    }
    if (onRun && wall && !kicked && k - runStart >= kick) {
      pressed.push('jump');
      kicked = true;
    }
    if (onRun && !wall) {
      onRun = false;
      left = k;
    }
    if (left >= 0 && dj !== null && k === left + dj) pressed.push('jump');
    if (left >= 0 && dash !== null && k === left + dash) pressed.push('dodge');
    // after the kick: steer at the far stub (never back at a face on purpose)
    const yaw = runs === 0 ? approachYaw : onRun && !kicked ? 0 : Math.atan2(STUB.x - p.pos.x + away * 0, STUB.z - p.pos.z);
    const rising = !m.grounded && p.vel.y > 0 && !wall && runs === 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    maxY = Math.max(maxY, p.pos.y);
    if (runs > 0 && p.pos.y >= FAR_Y - 0.05) farAtTop = Math.max(farAtTop, p.pos.z);
    if (runs > 0 && !onRun && left >= 0 && p.motor.grounded && p.motor.mode === 'ground') break;
    if (p.pos.y < 38) break;
  }
  const end = { ...p.pos };
  return { runs, crossed: onFar(end) && p.motor.grounded, farAtTop, maxY, end, endOn: supportTag(end) };
}
