// THE LAST THREE GROUPS WITHOUT `runSide` (wallRunAudit.test.ts, WALL_RUN_EXCEPTIONS): what the real player reaches if they take wall runs.
// The Mechanics Lead's rule for opening one: from its face, with a wall run, a kick, the double jump, the air dash (and Phase where he can
// have it), his feet stay at least 3.6 m under the top of the barrier beside it. `runSide` is set on a CLONE of the seed-1 journey only.
// Each flight is one fixed script of presses; a few take-offs, kick points and double-jump ticks are tried per face, and `peakY` is the
// highest his feet came in ANY of them. A solid counts as flown only if one try off it made the whole chain (each move read from its own event).
// THE CONTROL is the same run and kick with his upward speed set to LAUNCH: it must carry him over the barrier, so a `peakY` under it is
// the player's limit and not a script that never gets there. Every group prints its FLIGHT line before anything is asserted.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { FALLS_HILL_ON } from '../../world/fallsHill';
import { SUMMER_TOWN_ON } from '../../world/journey/summerTown';
import { RING_GROUND_ON } from '../../world/ringGround';
import { createPlayer } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const T = { timeout: 300_000 };
/** the Lead's bar: feet at least this far under the barrier's top (m) */
const MARGIN = 3.6;
/** the control's upward speed at the kick (m/s): about 56 m of rise */
const LAUNCH = 60;
const { radius: R, height: H } = BODY_SIZE.player;
/** The moves after the kick, in ticks from it: double jump, air dash, Phase steps. The first three double-jump round the kick's apex (tick 20)
 *  and dash at the next one, for height; the last spends everything early, for a kick with a wall close ahead. */
interface Moves { dj: number; dash: number; steps: number[] }
const MOVES: Moves[] = [{ dj: 20, dash: 40, steps: [54, 86] }, { dj: 14, dash: 34, steps: [48, 80] }, { dj: 26, dash: 46, steps: [60, 92] }, { dj: 10, dash: 14, steps: [28, 60] }];

type XZ = { x: number; z: number };
interface Face {
  name: string;
  solid: Solid;
  /** the outward normal of the face he runs on, and the way he runs along it (axis unit vectors) */
  n: XZ;
  u: XZ;
  from: XZ;
  /** where on the face his run-up aims (world x or z, whichever runs along the face) */
  at: number;
  /** m before the contact at which he jumps */
  hops: number[];
  /** a tapped jump (a low roof over the face), not a held one */
  tap?: boolean;
  /** m of the face left when he kicks (below 0: past its edge, his body still on it) */
  lefts: number[];
}
interface Barrier { name: string; top: number; boxes: Box3[]; target: XZ }
/** `moves` null: the control (launched, and nothing pressed after the kick) */
interface Script { hop: number; left: number; phase: boolean; moves: Moves | null }
interface Flight { peak: number; kicked: boolean; whole: boolean; cleared: boolean }

/** Did the step a → b pass over the box's footprint with his feet at or above `top`? */
function passesOver(a: Vec3, b: Vec3, box: Box3, top: number): boolean {
  let t0 = 0, t1 = 1;
  for (const k of ['x', 'z'] as const) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < box.min[k] || a[k] > box.max[k]) return false;
      continue;
    }
    const p = (box.min[k] - a[k]) / d, q = (box.max[k] - a[k]) / d;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  }
  return t0 <= t1 && Math.min(a.y + (b.y - a.y) * t0, a.y + (b.y - a.y) * t1) >= top;
}

/** One flight of the real player: sprint, jump, run along the face, kick, then double jump, air dash and Phase toward the barrier. */
function fly(sim: Sim, f: Face, b: Barrier, s: Script): Flight {
  const box = f.solid.box, dot = (p: XZ, q: XZ) => p.x * q.x + p.z * q.z;
  const plane = Math.max(dot({ x: box.min.x, z: box.min.z }, f.n), dot({ x: box.max.x, z: box.max.z }, f.n));
  const end = Math.max(dot({ x: box.min.x, z: box.min.z }, f.u), dot({ x: box.max.x, z: box.max.z }, f.u));
  const aim = f.n.x !== 0 ? { x: plane * f.n.x, z: f.at } : { x: f.at, z: plane * f.n.z };
  const heading = Math.atan2(aim.x - f.from.x, aim.z - f.from.z);
  const into = -dot({ x: Math.sin(heading), z: Math.cos(heading) }, f.n);
  // (the floor he starts on: the highest one under the face's top)
  const y = sim.physics.groundHeight(f.from.x, f.from.z, box.max.y - 0.5).y;
  sim.actors = [];
  sim.projectiles = [];
  sim.player = null;
  const p = createPlayer({ spawn: { x: f.from.x, y: y + 0.02, z: f.from.z }, yaw: heading, combat: s.phase ? phaseKit() : undefined });
  sim.add(p);
  const did = { wall: false, double: false, dash: false, phase: false };
  const off = [
    sim.events.on('jump', (e) => { if (e.id === p.id && (e.kind === 'wall' || e.kind === 'double')) did[e.kind] = true; }),
    sim.events.on('dodge', (e) => { if (e.id === p.id && e.air) did.dash = true; }),
    sim.events.on('abilityUsed', (e) => { if (e.ownerId === p.id && e.id === 'phase' && e.to) did.phase = true; }),
  ];
  let peak = -Infinity, cleared = false, jumped = -1, kicked = -1, launched = false;
  try {
    for (let i = 0; i < 10; i++) sim.step(inp({ yaw: heading }), FIXED_DT);
    for (let i = 0; i < 480 && !cleared; i++) {
      const was = { ...p.pos }, running = p.motor.mode === 'wallRun';
      const pressed: Action[] = [], down: Action[] = ['forward', 'sprint'];
      let yaw = heading;
      if (kicked >= 0) {
        yaw = Math.atan2(b.target.x - p.pos.x, b.target.z - p.pos.z);
        const t = i - kicked;
        if (s.moves) {
          if (t === s.moves.dj) pressed.push('jump');
          if (t >= s.moves.dj && t < s.moves.dj + 24) down.push('jump');
          if (t === s.moves.dash) { pressed.push('dodge'); down.push('dodge'); }
          if (s.phase && s.moves.steps.includes(t)) pressed.push('ability3');
        }
      } else if (running) {
        yaw = Math.atan2(f.u.x, f.u.z);
        const gap = dot(p.pos, f.n) - plane;
        if (end - dot(p.pos, f.u) <= s.left && gap < R + 0.2) {
          pressed.push('jump');
          down.push('jump');
          kicked = i;
        }
      } else if (jumped < 0) {
        if (p.motor.grounded && (dot(p.pos, f.n) - plane - R) / into <= s.hop) {
          pressed.push('jump');
          down.push('jump');
          jumped = i;
        }
      } else if (!f.tap && p.vel.y > 0) down.push('jump');
      sim.step(inp({ yaw, down, pressed }), FIXED_DT);
      if (kicked === i && !did.wall) break; // (no kick came of it: not a flight)
      // (the control goes up as soon as nothing is over him: under the bridge's deck or the torii's beam it would only bump his head)
      if (kicked >= 0 && !s.moves && !launched && !p.motor.grounded) {
        const q = p.pos;
        if (sim.physics.querySolids(box3(q.x - R, q.y + H, q.z - R, q.x + R, q.y + H + 30, q.z + R)).length === 0) {
          p.vel.y = LAUNCH;
          launched = true;
        }
      }
      peak = Math.max(peak, p.pos.y);
      cleared = b.boxes.some((q) => passesOver(was, p.pos, q, b.top));
      if (p.motor.grounded && (kicked >= 0 ? i > kicked + 3 : jumped >= 0 && i > jumped + 3)) break;
    }
  } finally {
    for (const stop of off) stop();
  }
  return { peak, kicked: did.wall, whole: did.wall && did.double && did.dash && (!s.phase || did.phase), cleared };
}

interface Row { face: string; solid: Solid; barrier: Barrier; peak: number; whole: number; tries: number; over: boolean; control: boolean }
/** Every face at every barrier: the highest his feet came, how many tries made the whole chain, and the control. */
function flights(sim: Sim, faces: Face[], barriers: Barrier[], phase: boolean): Row[] {
  return faces.flatMap((f) => barriers.map((b) => {
    const row: Row = { face: f.name, solid: f.solid, barrier: b, peak: -Infinity, whole: 0, tries: 0, over: false, control: false };
    for (const hop of f.hops) for (const left of f.lefts) {
      for (const moves of MOVES) {
        const r = fly(sim, f, b, { hop, left, phase, moves });
        row.tries++;
        row.peak = Math.max(row.peak, r.peak);
        if (r.whole) row.whole++;
        if (r.cleared) row.over = true;
        if (!r.kicked) break; // (the moves come after the kick: the others would play the same)
      }
      if (!row.control) row.control = fly(sim, f, b, { hop, left, phase, moves: null }).cleared;
    }
    return row;
  }));
}

/** The group's FLIGHT line, then the rule. */
function judge(group: string, rows: Row[], barriers: Barrier[]): void {
  const peak = Math.max(...rows.map((r) => r.peak));
  // (a solid, at one barrier, over all the faces flown on it)
  const pairs = barriers.flatMap((b) => [...new Set(rows.map((r) => r.solid))].map((s) => ({ b, s, of: rows.filter((r) => r.solid === s && r.barrier.name === b.name) })));
  const controlled = pairs.every(({ of }) => of.some((r) => r.control));
  const tops = barriers.map((b) => `${barriers.length > 1 ? `[${b.name}] ` : ''}barrierTop=${b.top.toFixed(2)} margin=${(b.top - peak).toFixed(2)}`).join(' ');
  const detail = rows.map((r) => `${r.face} #${r.solid.id} at ${r.barrier.name}: peak ${r.peak.toFixed(2)}, whole chain ${r.whole}/${r.tries}, control ${r.control}`).join('; ');
  console.log(`FLIGHT: ${group} peakY=${peak.toFixed(2)} ${tops} controlCleared=${controlled} (${detail})`);
  for (const { b, s, of } of pairs) {
    const what = `${s.tag} #${s.id} at ${b.name}`;
    expect(of.reduce((n, r) => n + r.whole, 0), `${what}: tries that made the whole chain`).toBeGreaterThan(0);
    expect(of.some((r) => r.control), `${what}: the control clears it`).toBe(true);
    expect(of.some((r) => r.over), `${what}: he went over it`).toBe(false);
  }
  for (const b of barriers) expect(b.top - peak, `${group}: m left under ${b.name} (${b.top.toFixed(2)})`).toBeGreaterThanOrEqual(MARGIN);
}

/** A clone of the level with nobody in it and `runSide` on the target solids, which it returns. */
const X: XZ = { x: 1, z: 0 }, _X: XZ = { x: -1, z: 0 }, Z: XZ = { x: 0, z: 1 }, _Z: XZ = { x: 0, z: -1 };

let palaceBuilt: Level | null = null;
/** the journey as it ships, built once for both palace groups (each clones it) */
const palace = (): Level => (palaceBuilt ??= buildJourney(1));
/** The palace's inner wall round the last stairwell: every piece of it that ends at 100.9 (its copings lie on top of that). */
function innerWall(level: Level, target: XZ): Barrier {
  const TOP = 100.9;
  const boxes = level.solids
    .filter((s) => (s.tag === 'court-wall' || s.tag === 'gatehouse') && Math.abs(s.box.max.y - TOP) < 0.02 && s.box.min.x > -33.5 && s.box.min.z > 902 && s.box.max.z < 936)
    .map((s) => s.box);
  expect(boxes.length, 'pieces of the inner wall').toBe(5);
  return { name: 'the inner wall', top: Math.min(...boxes.map((b) => b.max.y)), boxes, target };
}

describe('runSide on the last three groups, seed 1: the real player stays 3.6 m under the barrier', () => {
  it('the summer village: the bridge’s west pier, at the river grate (no Phase there)', T, () => {
    const all = [RING_GROUND_ON, FALLS_HILL_ON, SUMMER_TOWN_ON], was = all.map((s) => s.on);
    try {
      RING_GROUND_ON.on = FALLS_HILL_ON.on = SUMMER_TOWN_ON.on = true;
      const built = buildJourney(1);
      const west = Math.min(...built.solids.filter((s) => s.tag === 'town-bridge-pier').map((s) => s.box.min.x));
      const level = structuredClone(built); level.spawns.enemies = []; const solids = level.solids.filter((s) => s.tag === 'town-bridge-pier' && s.box.min.x === west);
      expect(solids.length).toBe(1);
      const grate = level.solids.filter((s) => s.tag === 'town-grate');
      expect(grate.length).toBe(1);
      expect(grate[0].box.max.y).toBeCloseTo(32.7, 2);
      const barrier: Barrier = { name: 'the grate', top: grate[0].box.max.y, boxes: [grate[0].box], target: { x: -44, z: 147 } };
      // (its river side, upstream from the bank: the other side is closed by the abutment. The deck lies on the pier, so he taps the jump)
      const faces: Face[] = [{ name: 'river side', solid: solids[0], n: X, u: Z, from: { x: -47.2, z: 128.5 }, at: 138.2, hops: [0.8, 1.6, 2.4], tap: true, lefts: [0.8, 0.2, -0.1, -0.25] }];
      judge('town-bridge-pier', flights(new Sim(level), faces, [barrier], false), [barrier]);
    } finally {
      all.forEach((s, k) => void (s.on = was[k]));
    }
  });

  it('the last stairwell: its two partitions, at the inner wall (with Phase)', T, () => {
    const level = structuredClone(palace()); level.spawns.enemies = []; const solids = level.solids.filter((s) => s.tag === 'stair-partition');
    expect(solids.length).toBe(2);
    const deep = (s: Solid) => s.box.max.z - s.box.min.z;
    const [long, short] = [...solids].sort((a, b) => deep(b) - deep(a));
    const south = innerWall(level, { x: -25, z: 903.3 }), west: Barrier = { ...south, target: { x: -33, z: 930 } };
    const hops = [0.8, 1.6, 2.4], sim = new Sim(level);
    // (from the top landing, the higher floor, and from the well's floor, where the kick sends him straight at the inner wall)
    const landing: Face[] = [
      { name: 'west partition, landing side', solid: long, n: X, u: _Z, from: { x: -25.9, z: 918.3 }, at: 911, hops, lefts: [2.5, 1.8, 1.2] },
      { name: 'south partition, landing side', solid: short, n: Z, u: _X, from: { x: -19.4, z: 911.5 }, at: -25.6, hops, lefts: [2.2, 1.5, 0.8] },
      { name: 'south partition, well side', solid: short, n: _Z, u: X, from: { x: -31.9, z: 906.4 }, at: -25, hops, lefts: [3, 1.8, 0.6] },
    ];
    const well: Face[] = [{ name: 'west partition, well side', solid: long, n: _X, u: Z, from: { x: -30.6, z: 904.6 }, at: 913, hops, lefts: [9, 6.5, 4] }];
    judge('stair-partition', [...flights(sim, landing, [south], true), ...flights(sim, well, [west], true)], [south]);
  });
});
