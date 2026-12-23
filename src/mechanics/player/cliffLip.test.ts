// CLIFF LIP: `behindEdge` in core/standing.ts, as the motor uses it. The journey's ground has a 2 m grid, so the terrain normal looks 1 m to each side and, just behind a cliff's
// top edge, averages the drop into gentle ground. Where that ground rises toward the edge he hung there in the air, motionless, for seconds.
// Rows 1 to 3: he stands there, walks off there and never hangs there. Rows 4 to 7: nothing else became ground (the foot of a bank, a ledge in a
// face, the top of a bank he could not reach, a slope that really is too steep).
// STEPS (60 a second; at most, whole file about 105,000): row 1 27,200; row 2 6,000; row 3 55,000; rows 4 and 5 one per level (they only ask the
// motor's own question at many places); row 6 15,000; row 7 2,000.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { behindEdge } from '../../core/standing';
import { terrainFromFn, type Heightfield } from '../../core/terrain';
import { rig, type InputSpec, type Rig } from './testkit';

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
const WALK_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** The motor's limit for a body that was grounded already (its steepGroundHyst). */
const HELD_NY = WALK_NY - 0.01;
const FOOT = BODY_SIZE.player.radius * 0.9; // how far out the four corner supports are

/** The private question of the motor these rows are about, and nothing else of it. */
interface Ground {
  steepTerrain(x: number, z: number, n: Vec3, lim?: number): boolean;
}
const ground = (r: Rig): Ground => r.p.body as unknown as Ground;

/** FROZEN: the motor's rule as it was WITHOUT `behindEdge` (its three conditions). Not to be changed along with core/standing.ts. */
function steepWithoutEdge(t: Heightfield, x: number, z: number, n: Vec3, lim: number = WALK_NY): boolean {
  if (n.y >= lim) return false;
  const h = Math.hypot(n.x, n.z);
  if (h < 1e-9) return true;
  const ux = x - (n.x / h) * BODY_SIZE.player.radius;
  const uz = z - (n.z / h) * BODY_SIZE.player.radius;
  if (t.normal(ux, uz).y < lim) return true;
  const support = Math.max(t.height(x, z), t.height(x - FOOT, z - FOOT), t.height(x - FOOT, z + FOOT), t.height(x + FOOT, z - FOOT), t.height(x + FOOT, z + FOOT));
  return Math.abs(t.height(ux, uz) - support) > 0.1;
}
/** Switches `behindEdge` off for this player: from here on his motor asks the frozen rule. */
function edgeRuleOff(r: Rig): void {
  const t = r.sim.physics.terrain;
  ground(r).steepTerrain = (x, z, n, lim) => steepWithoutEdge(t, x, z, n, lim);
}

/** Bare ground 60 × 60 m about the origin, with a vertex ON the origin, and nothing else in the level. */
const bare =
  (cell: number, fn: (x: number, z: number) => number) =>
  (l: Level): void => {
    const n = Math.round(60 / cell) + 1;
    l.terrain = terrainFromFn(-30, -30, cell, n, n, fn);
    l.rivers = [];
    l.zones = [];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };

// THE CLIFF: ground rising at `deg` toward the edge at s = 0 (s metres along `d`, the way to the drop), then 12 m down over one 2 m cell (80.5°).
// At 45 degrees he is always on the line through the vertex at the origin: a 2 m grid cannot hold a straight diagonal edge, between two
// vertices of it the ground is dented a metre or two deep, and "0.35 m behind the edge" is only true where the edge has a vertex.
const EDGES = [
  { name: 'edge along x', d: { x: 0, z: 1 } },
  { name: 'edge along z', d: { x: 1, z: 0 } },
  { name: 'edge at 45°', d: { x: Math.SQRT1_2, z: Math.SQRT1_2 } },
];
type Edge = (typeof EDGES)[number];
const RISES = [0, 5, 10, 21, 30, 40];
const cliff = (deg: number, e: Edge) =>
  bare(2, (x, z) => {
    const s = x * e.d.x + z * e.d.z;
    return s <= 0 ? tan(deg) * s : Math.max(-12, -6 * s);
  });
/** The player `back` m behind the edge, his feet `over` m above what will hold him up, facing the drop; `rule` false: without `behindEdge`. */
function atEdge(deg: number, e: Edge, back: number, over: number, rule: boolean): Rig {
  const x = -back * e.d.x;
  const z = -back * e.d.z;
  const r = rig({ x, y: 0, z }, { yaw: Math.atan2(e.d.x, e.d.z), level: cliff(deg, e), settle: 0 });
  const t = r.sim.physics.terrain;
  r.p.pos.y = over + Math.max(t.height(x, z), t.height(x - FOOT, z - FOOT), t.height(x - FOOT, z + FOOT), t.height(x + FOOT, z - FOOT), t.height(x + FOOT, z + FOOT));
  if (!rule) edgeRuleOff(r);
  return r;
}
const past = (r: Rig, e: Edge) => r.p.pos.x * e.d.x + r.p.pos.z * e.d.z;
/** Steps once; the number of steps in a row he has now hung: off his feet and moved less than a millimetre (his velocity may say otherwise). */
function hung(r: Rig, s: InputSpec, before: number): number {
  const a = { ...r.p.pos };
  r.step(s);
  return !r.p.motor.grounded && Math.hypot(r.p.pos.x - a.x, r.p.pos.y - a.y, r.p.pos.z - a.z) < 0.001 ? before + 1 : 0;
}

describe('CLIFF LIP: the ground just behind a cliff edge is ground', () => {
  // 180 drops of 30 + 120 steps = 27,000, the control 150
  it('1. behind the edge he stands: dropped from 0.5 m he is on his feet within 0.5 s and does not move for 2 s', () => {
    const fault = (deg: number, e: Edge, back: number, rule: boolean): string | null => {
      const r = atEdge(deg, e, back, 0.5, rule);
      const at = `${deg}° ${e.name}, ${back.toFixed(2)} m behind`;
      if (r.until(() => r.p.motor.grounded, {}, 30) < 0) return `${at}: not on his feet after 0.5 s`;
      const a = { ...r.p.pos };
      for (let k = 0; k < 120; k++) {
        r.step();
        if (!r.p.motor.grounded) return `${at}: off his feet again at step ${k}`;
        const m = Math.hypot(r.p.pos.x - a.x, r.p.pos.y - a.y, r.p.pos.z - a.z);
        if (m > 0.001) return `${at}: moved ${m.toFixed(3)} m by step ${k}`;
      }
      return null;
    };
    // CONTROL, 10°, edge along x, 0.45 m behind: the average is too steep, and 0.35 m further back the ground is 0.12 m below his highest
    // support, so the older lip exception (0.1 m) does not take him either: he hangs.
    expect(fault(10, EDGES[0], 0.45, false)).not.toBeNull();
    const faults: string[] = [];
    for (const e of EDGES) for (const deg of RISES) for (const back of [0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1.05, 1.15, 1.2]) {
      // (0.35 m behind a slanted edge a corner of his feet is over the drop, 0.10 m past it: there he may slide off, but never hang)
      if (e.d.x && e.d.z && back < Math.SQRT2 * 0.315) {
        const r = atEdge(deg, e, back, 0.5, true);
        let still = 0, most = 0;
        for (let k = 0; k < 150; k++) {
          const a = { ...r.p.pos };
          r.step();
          still = !r.p.motor.grounded && Math.hypot(r.p.pos.x - a.x, r.p.pos.y - a.y, r.p.pos.z - a.z) < 0.004 ? still + 1 : 0;
          most = Math.max(most, still);
        }
        if (most > 6) faults.push(`${deg}° ${e.name}, ${back.toFixed(2)} m behind: hung for ${most} steps`);
      } else faults.push(fault(deg, e, back, true) ?? '');
    }
    expect(faults.filter(Boolean)).toEqual([]);
  });

  // 54 walks of 10 steps to settle and about 100 to the edge (240 at most, only if he fails) = 6,000, the control 250
  it('2. he walks to the edge and off it: half stick, full stick, sprint; never motionless in the air', () => {
    const GAITS: [string, InputSpec][] = [
      ['half stick', { move: { x: 0, y: 0.5 } }],
      ['full stick', { down: ['forward'] }],
      ['sprint', { down: ['forward', 'sprint'] }],
    ];
    const fault = (deg: number, e: Edge, [name, keys]: [string, InputSpec], rule: boolean): string | null => {
      const r = atEdge(deg, e, 4, 0, rule);
      r.run(10);
      const s = { ...keys, yaw: Math.atan2(e.d.x, e.d.z) };
      let still = 0;
      for (let k = 0; k < 240; k++) {
        still = hung(r, s, still);
        if (still > 6) return `${deg}° ${e.name}, ${name}: hangs ${(-past(r, e)).toFixed(2)} m behind the edge`;
        if (past(r, e) > 0 && r.p.pos.y < -1) return null; // (over the drop and below the edge: he has left it)
      }
      return `${deg}° ${e.name}, ${name}: still up there after 4 s, ${(-past(r, e)).toFixed(2)} m behind the edge`;
    };
    // CONTROL, 10°, edge along x, half stick: 0.07 m a step cannot pass over the strip 0.35 to 0.56 m behind the edge, where he lost his feet
    // and core then held him, being in the air, against the ground still rising in front of him.
    expect(fault(10, EDGES[0], GAITS[0], false)).not.toBeNull();
    const faults: string[] = [];
    for (const e of EDGES) for (const deg of RISES) for (const g of GAITS) faults.push(fault(deg, e, g, true) ?? '');
    expect(faults.filter(Boolean)).toEqual([]);
  });

  // 216 running jumps of about 155 steps and 216 short hops of about 95 = 54,000, the control 2,300
  it('3. he never hangs: a jump off the last metre, all keys released in the air, 24 starts 0.05 m apart', () => {
    // A RUNNING jump (5 m of sprint, taken in the last metre) carries him far over the edge: its landings are the face and the bottom. Only a
    // SHORT hop (two steps of sprint, then the jump) comes down again behind the edge, where the fault was. So both, 24 starts each.
    const worst = (deg: number, e: Edge, running: boolean, i: number, rule: boolean): number => {
      const r = atEdge(deg, e, (running ? 5 : 0.35) + i * 0.05, 0, rule);
      r.run(10);
      const yaw = Math.atan2(e.d.x, e.d.z);
      if (running) r.until(() => past(r, e) >= -1, { yaw, down: ['forward', 'sprint'] }, 120);
      else r.run(2, { yaw, down: ['forward', 'sprint'] });
      r.step({ yaw, down: ['forward', 'sprint'], pressed: ['jump'] });
      // (he touches ground when he is on his feet or his feet rest on ground called too steep)
      if (r.until(() => r.p.motor.grounded || r.p.body.steepContact, { yaw }, 180) < 0) return Infinity;
      let still = 0;
      let most = 0;
      for (let k = 0; k < 60; k++) {
        still = hung(r, { yaw }, still);
        most = Math.max(most, still);
      }
      return most;
    };
    // CONTROL, 10°, edge along x, the short hops: about 0.7 m long, so those from about 1.05 to 1.25 m come down in the strip of row 2 and hang.
    // (The running jumps never land there: they would not fail without the cure.)
    let held = 0;
    for (let i = 0; i < 24; i++) held = Math.max(held, worst(10, EDGES[0], false, i, false));
    expect(held).toBeGreaterThan(6);
    const faults: string[] = [];
    for (const e of EDGES)
      for (const deg of [10, 21, 40])
        for (const running of [true, false])
          for (let i = 0; i < 24; i++) {
            const n = worst(deg, e, running, i, true);
            if (n > 6) faults.push(`${deg}° ${e.name}, ${running ? 'running jump' : 'short hop'}, start ${i}: ${n === Infinity ? 'never came down' : `${n} steps motionless in the air`}`);
          }
    expect(faults).toEqual([]);
  });
});

describe('CLIFF LIP: nothing else became ground', () => {
  // 12 levels, one step each: the motor has its world only after a step
  it('4. the foot of a bank is as it was', () => {
    // On a 2 m grid a bank 6 m high cannot be steeper than 71.6° (6 m in one cell), so "80°, 6 m" comes out as that. A bank that really is 80°
    // there is a whole cell high, 11.3 m: it is asked as well.
    const BANKS = [
      { deg: 55, high: 6 },
      { deg: 65, high: 6 },
      { deg: 80, high: 6 },
      { deg: 80, high: 2 * tan(80) },
    ];
    const changed: string[] = [];
    for (const b of BANKS) {
      let steep = 0;
      for (const g of [0, 20, 40]) {
        const r = rig({ x: 0, y: tan(g) * -6 + 0.5, z: -6 }, { settle: 1, level: bare(2, (_x, z) => (z <= 0 ? tan(g) * z : Math.min(b.high, tan(b.deg) * z))) });
        const t = r.sim.physics.terrain;
        const m = ground(r);
        const brink = 2 * Math.ceil(b.high / tan(b.deg) / 2 - 1e-9); // the first vertex at full height
        for (let i = -30; i <= brink * 20; i++) {
          const z = i * 0.05;
          const n = t.normal(0, z);
          for (const lim of [WALK_NY, HELD_NY]) {
            const before = steepWithoutEdge(t, 0, z, n, lim);
            const now = m.steepTerrain(0, z, n, lim);
            if (before) steep++;
            if (now !== before) changed.push(`${g}° ground, ${b.deg}° bank ${b.high.toFixed(1)} m high, z ${z.toFixed(2)}, limit ${lim.toFixed(3)}: too steep was ${before}, is ${now}`);
          }
        }
      }
      expect(steep, `CONTROL: ${b.deg}°, ${b.high.toFixed(1)} m: the scan does meet ground that is too steep`).toBeGreaterThan(0);
    }
    expect(changed).toEqual([]);
  });

  // 5 levels, one step each
  it('5. no foothold in a face', () => {
    const T = tan(65);
    const footholds: string[] = [];
    const scan = (what: string, cell: number, top: number, face: (z: number) => number): ((z: number) => boolean) => {
      const r = rig({ x: 0, y: 0.5, z: -6 }, { settle: 1, level: bare(cell, (_x, z) => (z <= 0 ? 0 : face(Math.min(z, top)))) });
      const t = r.sim.physics.terrain;
      const yes = (z: number) => [WALK_NY, HELD_NY].some((lim) => behindEdge(t, 0, z, t.normal(0, z), lim));
      for (let i = 0; i * 0.05 <= top + 1e-9; i++) if (yes(i * 0.05)) footholds.push(`${what}: z ${(i * 0.05).toFixed(2)}`);
      return yes;
    };
    // The ledge begins on a vertex, 1.5 m in and 3.2 m up; as much face again above it. On this grid the average looks only 0.125 m to each side, so
    // the first line of the rule already says no: these four hold that line in place.
    for (const w of [0.3, 0.4, 0.5, 0.6]) scan(`ledge ${w} m deep`, 0.25, 3 + w, (z) => T * (z < 1.5 ? z : z < 1.5 + w ? 1.5 : z - w));
    // … and the 2 m grid, where the rest of the rule has to say it: 65°, one cell of 55°, 65°
    const yes = scan('a step one cell wide at 55°', 2, 6, (z) => (z < 2 ? T * z : z < 4 ? T * 2 + tan(55) * (z - 2) : T * (z - 2) + tan(55) * 2));
    expect(footholds).toEqual([]);
    // CONTROL: the same question does get a yes on the flat top, half a metre behind that face's brink
    expect(yes(6.5)).toBe(true);
  });

  // 9 series of 12 tries of at most 140 steps = 15,000
  it('6. no new height: he gets up a bank in exactly the tries in which he did before', () => {
    const tops = (high: number, cell: number, rule: boolean): number[] => {
      const up: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = rig({ x: 0, y: 0, z: -1.5 - i * 0.5 }, { settle: 0, level: bare(cell, (_x, z) => (z <= 0 ? 0 : Math.min(high, tan(65) * z))) });
        if (!rule) edgeRuleOff(r);
        for (let k = 0; k < 140; k++) {
          // run; jump after 15 steps, again at the top of it, and once more for the wall kick; each held through its rise, let go one step before the next
          const jump = k === 15 || k === 34 || k === 56;
          r.step({ down: k >= 15 && k !== 33 && k !== 55 && k < 80 ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: jump ? ['jump'] : [] });
          if (r.p.motor.grounded && r.p.pos.y > high - 0.1) {
            up.push(i);
            break;
          }
        }
      }
      return up;
    };
    for (const high of [5.05, 5.5]) for (const cell of [0.5, 2]) expect(tops(high, cell, true), `${high} m, ${cell} m grid`).toEqual(tops(high, cell, false));
    // CONTROL: the keys are good for something: the same tries do get him up a bank of 3 m (his two jumps rise about 3.8 m)
    expect(tops(3, 0.5, true).length).toBeGreaterThan(0);
  });

  // 12 runs of 150 steps = 1,800, the control 60
  it('7. no fresh jump: on a slope of 55 degrees he never becomes grounded', () => {
    // (the slope rises along +z from y 0 at the end of the terrain, clear of the level's lower bound; he starts 50 m up it and slides about 10 m)
    const onSlope = (deg: number, cell: number, rule: boolean): Rig => {
      const r = rig({ x: 0, y: tan(deg) * (50 + FOOT) + 0.1, z: 20 }, { settle: 0, level: bare(cell, (_x, z) => tan(deg) * (z + 30)) });
      if (!rule) edgeRuleOff(r);
      return r;
    };
    for (const cell of [0.5, 2])
      for (const rule of [true, false])
        for (const keys of ['none', 'uphill', 'uphill and jump']) {
          const r = onSlope(55, cell, rule);
          let feet = 0;
          let rested = 0;
          for (let k = 0; k < 150; k++) {
            r.step({ down: keys === 'none' ? [] : ['forward'], pressed: keys === 'uphill and jump' && k % 40 === 30 ? ['jump'] : [] });
            if (r.p.motor.grounded) feet++;
            if (r.p.body.steepContact) rested++;
          }
          const what = `${cell} m grid, keys: ${keys}, behindEdge ${rule ? 'as it is' : 'off'}`;
          expect(rested, `${what}: he does rest on the slope`).toBeGreaterThan(30);
          expect(feet, what).toBe(0);
          expect(r.events('jump').filter((j) => j.kind === 'ground'), what).toEqual([]); // (the one double jump he brought along is his to use)
        }
    // CONTROL: the same start on 45° does put him on his feet
    const r = onSlope(45, 2, true);
    expect(r.until(() => r.p.motor.grounded, {}, 60)).toBeGreaterThanOrEqual(0);
  });
});
