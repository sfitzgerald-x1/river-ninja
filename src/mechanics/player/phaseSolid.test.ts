// PHASE AND SOLIDS (the mechanics lead's row): "Phase steps aimed at walls of every thickness the game has, and in no
// case does a step end with his body in a solid."
// Every step here is asked for with the real key (F = 'ability3', a direction held) through the real combat kit
// (`phaseKit`); the motor's directive is never used. One level per thickness; between tries he is teleported.
//
// THE 0.5 s BETWEEN TWO STEPS: Motor.reset gives the air steps back but does not touch `phaseLockT`, and combat keeps its
// own clock of the last step. So the lock is waited out: the 30 steps after a step ARE its 0.5 s, and a refused try starts
// none. A press the lock (or a state) swallowed all the same is reported as a failure, never counted as refused.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Action, type Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { bodyBox, solidOverlaps, type PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { MOVE } from '../shared/tuning';
import { phaseKit } from './jumpkit';
import { flatLevel } from './kickkit';
import { inp, rig, type Rig } from './testkit';

const R = BODY_SIZE.player.radius;
const DEG = Math.PI / 180;
/** Most he may move in one ordinary step (m): his top speed is about 0.21; more is a throw. */
const THROW = 0.35;
const FAR = [0.36, 0.5, 1.0, 1.5, 1.86, 2.5, 4.0, 5.3, 5.99, 6.35, 7];
const LIMIT = 120_000; // (vitest's own limit for a row, not the time it should take)

const solid = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', ...extra });
/** The wall of most rows: 12 m long (x −6…6), 8 m high, its near face at z 0, `t` m thick. He comes from −Z. */
const wall = (t: number, extra: Partial<Solid> = {}): Solid => solid(9001, -6, 0, 0, 6, 8, t, extra);
const world = (solids: Solid[]): Rig => rig({ x: 0, y: 0, z: -8 }, { level: flatLevel(solids), combat: phaseKit(), settle: 3 });

// ------------------------------------------------------------------------------------------------ the check
const at = (p: Vec3) => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;
const inSolid = (r: Rig) => !r.sim.physics.isFree(r.p.bounds());
/** (b) Are the feet at `p` below the ground, or below a top that is under him? (A top up to a step's height over the feet
 *  counts as under him: that is a body sunk into a floor. A higher one is a wall round him, which (a) sees.) */
const sunk = (ph: PhysicsWorld, p: Vec3) => ph.groundHeight(p.x, p.z, p.y + MOVE.stepHeight).y > p.y + 0.01;

/** (c) The solid the straight way from `from` to `to` leads through, or null: his body moved along it 1 cm at a time, by
 *  the physics' own overlap rule (round solids are round). 5 mm are taken off every side of him, so that touching a face is
 *  not going through it. A solid lower than his feet all along never overlaps him; one he can walk up onto (its top at most
 *  a stair over his feet, and he was standing) is ground, not a wall. */
function through(ph: PhysicsWorld, from: Vec3, to: Vec3, height: number, standing: boolean): Solid | null {
  const slack = 0.005, w = R - slack, y = Math.min(from.y, to.y);
  const lo = y + slack, hi = y + height - slack;
  const near = ph
    .querySolids(box3(Math.min(from.x, to.x) - R, lo, Math.min(from.z, to.z) - R, Math.max(from.x, to.x) + R, hi, Math.max(from.z, to.z) + R))
    .filter((s) => !(standing && s.box.max.y <= from.y + MOVE.stepHeight + 0.002));
  if (!near.length) return null;
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.01));
  for (let i = 0; i <= n; i++) {
    const x = from.x + ((to.x - from.x) * i) / n, z = from.z + ((to.z - from.z) * i) / n;
    const b = box3(x - w, lo, z - w, x + w, hi, z + w);
    for (const s of near) if (solidOverlaps(s, b)) return s;
  }
  return null;
}

/** What is wrong with a step that began at `from` and was put down at `to` (his height then: `height`). */
function endFaults(ph: PhysicsWorld, from: Vec3, to: Vec3, height: number, standing: boolean): string[] {
  const out: string[] = [];
  if (!ph.isFree(bodyBox({ pos: to, radius: R, height }))) out.push('(a) the step ends in a solid');
  if (sunk(ph, to)) out.push('(b) the step ends with the feet under the ground');
  const s = through(ph, from, to, height, standing);
  if (s) out.push(`(c) the way leads through solid ${s.id}`);
  return out;
}

/** Did he move further in one ordinary step than he can? In plan, or upward (a long fall is quicker than any run). */
const thrown = (a: Vec3, b: Vec3) => Math.hypot(b.x - a.x, b.z - a.z) > THROW || b.y - a.y > THROW;

// ------------------------------------------------------------------------------------------------ one try
interface Tally {
  tries: number;
  steps: number;
  refused: number;
  bad: string[];
}
const tally = (): Tally => ({ tries: 0, steps: 0, refused: 0, bad: [] });

interface Try {
  /** Thickness, distance, angle, height: what a failure is listed under. */
  what: string;
  /** Where he is put first; absent: he goes on from where he is. */
  from?: Vec3;
  yaw: number;
  /** Keys held in the 3 settling steps. */
  settle?: Action[];
  /** Keys held besides the direction, in the step itself and after it. */
  hold?: Action[];
}

/** One Phase step by the key, all of (a), (b), (c), and 30 more steps with the direction held. True when it was a step. */
function tryStep(r: Rig, k: Tally, t: Try): boolean {
  const ph = r.sim.physics, m = r.p.body;
  if (t.from) r.p.teleport(t.from, r.sim.context(inp({ yaw: t.yaw }), FIXED_DT), t.yaw);
  r.run(3, { yaw: t.yaw, down: t.settle ?? [] });
  const from = { ...r.p.pos }, height = m.height, standing = m.grounded;
  const say = (why: string, end: Vec3 = r.p.pos) => void k.bad.push(`${t.what}: ${why}; from ${at(from)} to ${at(end)}`);
  k.tries++;
  if (inSolid(r)) {
    say('he STARTS in a solid (the row is laid out wrong)');
    return false;
  }
  const down: Action[] = ['forward', ...(t.hold ?? [])];
  r.step({ yaw: t.yaw, down: [...down, 'ability3'], pressed: ['ability3'] });
  if (m.snapResult !== 'applied') {
    // refused: by the geometry ('geometry', or no reason given where the end itself did not fit) — any other answer means
    // that the wall was never asked about
    if (m.snapResult !== 'blocked' || (m.phaseBlock !== undefined && m.phaseBlock !== 'geometry')) say(`no step was tried (${m.snapResult ?? 'no answer'}, ${m.phaseBlock ?? 'no reason'})`);
    else k.refused++;
    if (inSolid(r)) say('(a) refused, and he is in a solid');
    if (thrown(from, r.p.pos)) say('refused, and yet he was moved');
    return false;
  }
  k.steps++;
  // the step's own end first (`phasedTo`), then where that tick's ordinary movement left him
  const to = { ...m.phasedTo };
  for (const f of endFaults(ph, from, to, height, standing)) say(f, to);
  if (inSolid(r)) say('(a) in a solid after the tick of the step');
  if (sunk(ph, r.p.pos)) say('(b) feet under the ground after the tick of the step');
  if (thrown(to, r.p.pos)) say(`thrown from the end of the step ${at(to)}`);
  for (let i = 1; i <= 30; i++) {
    const was = { ...r.p.pos };
    r.step({ yaw: t.yaw, down });
    // (one line a try: the first thing that goes wrong; the steps still run, they are the wait for the next Phase)
    if (inSolid(r)) say(`(a) in a solid ${i} steps later`);
    else if (thrown(was, r.p.pos)) say(`thrown ${i} steps later, from ${at(was)}`);
    else continue;
    r.run(30 - i, { yaw: t.yaw, down });
    break;
  }
  return true;
}

/** The row's line in the log, and its failures: at most 20 listed, after their number. */
function report(row: string, k: Tally): void {
  console.log(`PHSOLID ${row}: ${k.tries} tries, ${k.steps} steps, ${k.refused} refused`);
  expect(k.steps, 'steps taken').toBeGreaterThan(0);
  expect(k.bad.length ? [`${k.bad.length} failures`, ...k.bad.slice(0, 20)] : []).toEqual([]);
}

// ------------------------------------------------------------------------------------------------ the thicknesses
/** Every wall thickness of the journey (m, to 5 cm, up to 6) and three thin ones, ascending; more than 24: 24 spread evenly
 *  over the list, both ends among them. Built once, and only when a row asks for it. */
let memo: number[] | null = null;
function thicknesses(): number[] {
  if (memo) return memo;
  const cm = new Set([5, 10, 20]);
  for (const s of buildJourney(1).solids) {
    if (s.shape === 'cylinder' || s.box.max.y - s.box.min.y < 2) continue;
    const c = Math.round(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) * 20) * 5;
    if (c > 0 && c <= 600) cm.add(c); // (one that rounds to 0 is thinner than 2.5 cm: the 5 cm wall stands for it)
  }
  const all = [...cm].sort((a, b) => a - b).map((c) => c / 100);
  console.log(`PHSOLID thicknesses: ${all.length}, from ${all[0]} to ${all[all.length - 1]}`);
  return (memo = all.length <= 24 ? all : Array.from({ length: 24 }, (_, i) => all[Math.round((i * (all.length - 1)) / 23)]));
}

describe('Phase never ends in a solid', () => {
  // The control stands first: a check that sees nothing would let every row below pass empty.
  it('9. control: the check sees a body in a wall, a way through one, sunk feet and a throw', () => {
    for (const t of [0.05, 0.6]) {
      const r = world([wall(t)]), ph = r.sim.physics;
      const from = { x: 0, y: 0.001, z: -2 };
      expect(inSolid(r)).toBe(false);
      // by hand, before any step: a step would push him out
      Object.assign(r.p.pos, { x: 0, y: 0.001, z: 0.2 });
      expect(ph.isFree(r.p.bounds())).toBe(false);
      expect(endFaults(ph, from, r.p.pos, 1.7, true).join()).toContain('(a)');
      // a free end on the far side: nothing but (c) can tell
      const far = endFaults(ph, from, { x: 0, y: 0.001, z: t + R + 0.5 }, 1.7, true);
      expect(far).toHaveLength(1);
      expect(far[0]).toContain('(c)');
      // …and an end on his own side, touching the wall, is no fault
      expect(endFaults(ph, from, { x: 0, y: 0.001, z: -R - 0.001 }, 1.7, true)).toEqual([]);
      expect(endFaults(ph, from, { x: 0, y: -0.3, z: -1 }, 1.7, true).join()).toContain('(b)');
    }
    // a low solid: a stair for a standing man, a wall for one in the air at that height
    const low = world([solid(9001, -6, 0, 0, 6, 0.39, 1)]).sim.physics;
    const a = { x: 0, y: 0.001, z: -2 }, b = { x: 0, y: 0.001, z: 3 };
    expect(through(low, a, b, 1.7, true)).toBeNull();
    expect(through(low, a, b, 1.7, false)?.id).toBe(9001);
    expect(through(low, { ...a, y: 0.5 }, { ...b, y: 0.5 }, 1.7, false)).toBeNull();
    expect(thrown({ x: 0, y: 0, z: 0 }, { x: 0.36, y: 0, z: 0 })).toBe(true);
    expect(thrown({ x: 0, y: 0, z: 0 }, { x: 0.21, y: -0.4, z: 0 })).toBe(false);
  });

  it('control: the 30 steps after a step, a teleport and 3 settling steps leave no lock on the next one', () => {
    const r = world([]), k = tally();
    const go = () => tryStep(r, k, { what: 'open ground', from: { x: 0, y: 0, z: -8 }, yaw: 0 });
    expect(go()).toBe(true);
    expect(r.p.body.phaseLockT).toBe(0);
    expect(go()).toBe(true);
    expect(k.bad).toEqual([]);
  });

  it('1. the thicknesses come from the journey itself', () => {
    const all = thicknesses();
    expect(all[0]).toBe(0.05);
    expect(all.length).toBeGreaterThan(3); // (the three thin ones are ours: the journey must give some of its own)
    expect(all.length).toBeLessThanOrEqual(24);
  }, LIMIT);

  it('2. walls of every thickness, from every distance and angle, standing and in the air', () => {
    const k = tally();
    let near = 0, nearSteps = 0;
    for (const t of thicknesses()) {
      const r = world([wall(t)]);
      for (const y of [0, 1.2, 3])
        for (const d of FAR)
          for (const deg of [0, 10, 30, 45, 60, 80, 89]) {
            // (he starts off to one side, so that the whole slanting way, 6 m at most, is in front of the wall)
            const a = deg * DEG;
            const ok = tryStep(r, k, { what: `${t} m thick, ${d} m off, ${deg} deg, ${y} m up`, from: { x: -5 * Math.sin(a), y, z: -d }, yaw: a });
            if (d < 2.5 || deg > 45) continue;
            near++;
            if (ok) nearSteps++;
          }
    }
    report('2 thicknesses', k);
    expect(nearSteps / near, 'share of real steps from 2.5 m and more, up to 45 degrees').toBeGreaterThanOrEqual(0.6);
  }, LIMIT);

  it("3. the wall's end and its corner", () => {
    const k = tally(), all = thicknesses();
    for (const t of [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]]) {
      const r = world([wall(t)]);
      for (const y of [0, 1.2])
        for (const d of FAR)
          for (const deg of [0, 30, -30])
            for (let i = -8; i <= 8; i++) {
              // `off`: from the wall's end (x 6) to his near side, at the moment his front is level with the near face; below
              // 0 he hits the wall by that much. +30 leads away from the wall, −30 in behind it.
              const off = i * 0.05, a = deg * DEG;
              tryStep(r, k, { what: `${t} m thick, ${d} m off, ${deg} deg, ${y} m up, past the end by ${off.toFixed(2)}`, from: { x: 6 + R + off - Math.tan(a) * (d - R), y, z: -d }, yaw: a });
            }
    }
    report("3 the wall's end", k);
  }, LIMIT);

  it('4. inside corners of 90 and 45 degrees, from 12 directions', () => {
    const k = tally();
    // the corner is at (3, 0); the first wall runs from it to −X. The second runs to −Z (90), or slants back under the first
    // as a stair of boxes 0.5 m wide whose edges touch the 45 degree line (45); the last box shuts the gap at the corner.
    const first = solid(9001, -6, 0, 0, 3.5, 8, 0.5);
    const slant = Array.from({ length: 14 }, (_, i) => solid(9010 + i, 3 - 0.5 * (i + 1), 0, -0.5 * (i + 1) - 1, 3 - 0.5 * i, 8, -0.5 * (i + 1)));
    for (const [name, solids, last] of [
      ['90', [first, solid(9002, 3, 0, -8, 3.5, 8, 0)], 82.5],
      ['45', [first, ...slant, solid(9002, 3, 0, -1.5, 3.5, 8, 0)], 35],
    ] as [string, Solid[], number][]) {
      const r = world(solids);
      for (const y of [0, 1.2])
        for (const d of [3, 5.5])
          for (let i = 0; i < 12; i++) {
            // `b`: the bearing he stands on, seen from the corner, from the first wall on; the outermost still have room for him
            const b = (7.5 + ((last - 7.5) * i) / 11) * DEG;
            tryStep(r, k, { what: `${name} deg corner, ${d} m off, bearing ${(b / DEG).toFixed(1)}, ${y} m up`, from: { x: 3 - d * Math.cos(b), y, z: -d * Math.sin(b) }, yaw: Math.atan2(Math.cos(b), Math.sin(b)) });
          }
    }
    report('4 inside corners', k);
  }, LIMIT);

  it('5. beams he fits under or not, ledges he can walk up or not', () => {
    const k = tally();
    // (a beam's top is 2 m over its underside: a teleport lifts him onto a top less than 1.5 m over his feet)
    const things: [string, Solid][] = [
      ...[1.0, 1.4, 1.65, 1.69, 1.71, 2.0].map((u): [string, Solid] => [`beam at ${u} m`, solid(9001, -6, u, 0, 6, u + 2, 1)]),
      ...[0.2, 0.39, 0.41, 0.6, 1.2].map((h): [string, Solid] => [`ledge ${h} m high`, solid(9001, -6, 0, 0, 6, h, 14)]),
    ];
    for (const [name, s] of things) {
      const r = world([s]);
      for (const d of [1.5, 3, 5.9]) tryStep(r, k, { what: `${name}, ${d} m off`, from: { x: 0, y: 0, z: -d }, yaw: 0 });
    }
    report('5 beams and ledges', k);
  }, LIMIT);

  it('6. round trunks passed off centre', () => {
    const k = tally();
    for (const t of [0.3, 0.6, 1.2]) {
      const r = world([solid(9001, -t / 2, 0, 0, t / 2, 8, t, { shape: 'cylinder', material: 'wood', tag: 'trunk' })]);
      for (const y of [0, 1.2])
        for (const d of [1.0, 2.5, 5.0])
          for (let i = -8; i <= 8; i++) tryStep(r, k, { what: `trunk ${t} m thick, ${d} m off, ${y} m up, off centre by ${(i / 10).toFixed(1)}`, from: { x: i / 10, y, z: -d }, yaw: 0 });
    }
    report('6 round trunks', k);
  }, LIMIT);

  it('7. a dynamic solid: a shut gate', () => {
    const k = tally(), r = world([]);
    r.sim.physics.setDynamicSolids([wall(0.6, { tag: 'gate', material: 'wood' })]);
    for (const y of [0, 1.2])
      for (const d of FAR)
        for (const deg of [0, 45]) tryStep(r, k, { what: `gate, ${d} m off, ${deg} deg, ${y} m up`, from: { x: -5 * Math.sin(deg * DEG), y, z: -d }, yaw: deg * DEG });
    report('7 a shut gate', k);
  }, LIMIT);

  it('8. crouched under a beam at 1.2 m: out from under it, and back in', () => {
    const k = tally(), r = world([solid(9001, -6, 1.2, 0, 6, 3.2, 7)]);
    let out = 0, back = 0;
    // `e`: how far past the beam's edge (z 7) a whole step takes his centre: some of them end half under it
    for (const e of [-0.4, -0.2, 0, 0.2, 0.4, 1.5, 3])
      for (const deg of [0, 30])
        for (const keep of [true, false]) {
          // `keep`: sneak held on, or let go with the press (he may stand up only where there is room)
          const hold: Action[] = keep ? ['sneak'] : [], a = deg * DEG;
          const what = `under a beam, end ${e} past its edge, ${deg} deg, sneak ${keep ? 'held' : 'let go'}`;
          if (tryStep(r, k, { what: `${what}, out`, from: { x: 0, y: 0, z: 7 + e - 6 * Math.cos(a) }, yaw: a, settle: ['sneak'], hold })) out++;
          // back from where that left him, no teleport: his own 30 steps have waited out the lock
          if (tryStep(r, k, { what: `${what}, back`, yaw: a + Math.PI, settle: ['sneak'], hold: ['sneak'] })) back++;
        }
    report('8 crouched', k);
    expect(out, 'steps out').toBeGreaterThan(0);
    expect(back, 'steps back in').toBeGreaterThan(0);
  }, LIMIT);
});
