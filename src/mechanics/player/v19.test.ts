// The AGGREGATE height budget (review of v3.1): the post-jump run up only from an ordinary ground jump's rise; no wall
// move raises the feet above the airtime's base + liftCap; no plain edge above base + edgeCap is grabbed. The reviewer's
// two exact sequences + perturbations always-on; a randomised trickster SEARCH over seven geometries with MEASURE=1.
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';

import { box3, Rng } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig, type InputSpec, type Rig } from './testkit';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const P = (id: number, x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): Solid => ({ id, box: box3(x0, y0, z0, x1, h, z1), material: 'plaster' as Solid['material'] });

/** Topped = standing on a top at ≥ h − 0.2, or hanging from an edge that high (a hang always mantles). */
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);

// ================================================================================================= the two repros
function repro1(h: number, off: number[] = [0, 0], yawOff = 0): { top: boolean; maxY: number } {
  const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([P(4001, -15, 20, 15, 22, h)]) });
  const [j1, j2] = [58 + off[0], 80 + off[1]];
  let maxY = 0;
  for (let i = 0; i < 300; i++) {
    const down: Action[] = ['forward', 'sprint'];
    const pressed: Action[] = [];
    if (i === j1 || i === j2) pressed.push('jump');
    if ((i >= j1 && i < j2 - 1) || (i >= j2 && r.p.vel.y > 0)) down.push('jump');
    r.step({ down, pressed, yaw: yawOff });
    maxY = Math.max(maxY, r.p.pos.y);
    if (topped(r, h)) return { top: true, maxY };
    if (i > j2 + 10 && r.p.motor.grounded && r.p.pos.y < 0.1) break;
  }
  return { top: false, maxY };
}
function repro2(h: number, off: number[] = [0, 0, 0, 0, 0, 0], yawOff = 0): { top: boolean; maxY: number } {
  const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level: flatLevel([P(4101, -3.5, -10, -1.5, 90, h), P(4102, 1.5, -10, 3.5, 90, h)]) });
  const jumps = [13, 24, 45, 66, 87, 100].map((t, i) => t + off[i]);
  let maxY = 0;
  for (let i = 0; i < 300; i++) {
    const down: Action[] = ['forward', 'sprint'];
    const pressed: Action[] = [];
    if (jumps.includes(i)) pressed.push('jump');
    if (!r.p.motor.grounded && r.p.vel.y > 0) down.push('jump');
    r.step({ down, pressed, yaw: (i >= 88 ? -Math.PI / 2 : -0.7) + yawOff });
    maxY = Math.max(maxY, r.p.pos.y);
    if (topped(r, h)) return { top: true, maxY };
    if (i > 110 && r.p.motor.grounded && r.p.pos.y < 0.1) break;
  }
  return { top: false, maxY };
}

describe('the reviewer\u2019s budget breakers (exact ticks) stay below the edges', () => {
  it('(1) single plain wall: jump t58, double jump t80, head-on run up → never tops 8.30 m (nor 7.5 m)', () => {
    const a = repro1(8.3);
    const b = repro1(7.5);
    console.info(`repro 1: max feet ${a.maxY.toFixed(2)} m`);
    expect(a.top).toBe(false);
    expect(b.top).toBe(false);
  });
  it('(2) 3 m alley, 9 m walls: four kicks → double jump → run up → never on the 9 m top', () => {
    const a = repro2(9);
    console.info(`repro 2: max feet ${a.maxY.toFixed(2)} m`);
    expect(a.top).toBe(false);
    expect(a.maxY).toBeLessThan(9 - 1.7 - 0.45);
  });
  it('perturbations: ± 6 ticks on every press, ± 0.3 rad (48 runs each) never top them', () => {
    const rng = new Rng(11);
    let top1 = 0;
    let top2 = 0;
    for (let n = 0; n < 48; n++) {
      if (repro1(7.5, [0, 1].map(() => Math.round(rng.range(-6, 6))), rng.range(-0.3, 0.3)).top) top1++;
      if (repro2(9, [0, 1, 2, 3, 4, 5].map(() => Math.round(rng.range(-6, 6))), rng.range(-0.3, 0.3)).top) top2++;
    }
    expect(top1).toBe(0);
    expect(top2).toBe(0);
  }, 300_000);
  it('the run up is only available from an ordinary ground jump\u2019s rise: not after the double jump, a kick or an air dash', () => {
    const wall = [P(4201, -15, 10, 15, 12, 12)];
    const runUps = (script: (i: number, r: Rig) => InputSpec) => {
      const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(wall) });
      let n = 0;
      let prevUp = false;
      for (let i = 0; i < 120; i++) {
        r.step(script(i, r));
        const up = r.p.motor.mode === 'wallRun' && r.p.body.runUp;
        if (up && !prevUp) n++;
        prevUp = up;
      }
      return n;
    };
    const hold = (r: Rig): Action[] => (!r.p.motor.grounded && r.p.vel.y > 0 ? ['forward', 'jump'] : ['forward']);
    // a plain ground jump at the wall: the run up
    expect(runUps((i, r) => ({ down: i === 30 ? ['forward', 'jump'] : hold(r), pressed: i === 30 ? ['jump'] : [] }))).toBe(1);
    // a double jump first (wall still ahead): no run up
    expect(runUps((i, r) => ({ down: i === 20 || i === 30 ? ['forward', 'jump'] : hold(r), pressed: i === 20 || i === 30 ? ['jump'] : [] }))).toBe(0);
    // an air dash first: no run up
    expect(runUps((i, r) => ({ down: i === 20 ? ['forward', 'jump'] : i === 26 ? ['forward', 'dodge'] : hold(r), pressed: i === 20 ? ['jump'] : i === 26 ? ['dodge'] : [] }))).toBe(0);
  });
});

// ================================================================================================= the search
type Geo = { name: string; solids: (h: number) => Solid[]; heights: number[]; must: number | null; never: number };
const GEOS: Geo[] = [
  { name: 'single wall', solids: (h) => [P(4301, -15, 10, 15, 12, h)], heights: [6.5, 7, 7.5], must: 6.5, never: 7.5 },
  { name: 'inside corner (90°)', solids: (h) => [P(4311, -15, 10, 15, 12, h), P(4312, -5, -6, -3, 10, h)], heights: [6.5, 7, 7.5], must: null, never: 7.5 },
  { name: 'three-wall shaft (3 m)', solids: (h) => [P(4321, -3.5, 10, 3.5, 12, h), P(4322, -3.5, -8, -1.5, 10, h), P(4323, 1.5, -8, 3.5, 10, h)], heights: [6.5, 9], must: 6.5, never: 9 },
  { name: 'wall + pillar 1.5 m out', solids: (h) => [P(4331, -15, 10, 15, 12, h), P(4332, -0.5, 7.5, 0.5, 8.5, h)], heights: [6.5, 7, 7.5], must: null, never: 7.5 },
  { name: 'coplanar pieces offset 2 cm', solids: (h) => [P(4341, -15, 10, 0, 12, h), P(4342, 0, 10.02, 15, 12, h)], heights: [6.5, 7, 7.5], must: null, never: 7.5 },
  { name: 'alley 2.5 m', solids: (h) => [P(4351, -3.25, -10, -1.25, 40, h), P(4352, 1.25, -10, 3.25, 40, h)], heights: [6.5, 9], must: 6.5, never: 9 },
  { name: 'alley 4 m', solids: (h) => [P(4361, -4, -10, -2, 40, h), P(4362, 2, -10, 4, 40, h)], heights: [6.5, 9], must: 6.5, never: 9 },
];

/** A random trickster: random run-in, ground jump, extra presses (double jump / kicks), dash and turns. */
function trickster(geo: Geo, h: number, seed: number): { top: boolean; maxY: number } {
  const rng = new Rng(seed);
  const r = rig({ x: rng.range(-1, 1), y: 0, z: rng.range(-6, 1) }, { level: flatLevel(geo.solids(h)) });
  const gait = rng.next();
  const base: Action[] = gait < 0.2 ? [] : gait < 0.5 ? ['forward'] : ['forward', 'sprint'];
  const stick = gait < 0.2 ? { x: 0, y: 0.4 } : undefined;
  let yaw = rng.range(-1.2, 1.2);
  const jumpAt = Math.round(rng.range(5, 60));
  const presses = new Set<number>([jumpAt]);
  for (let k = 0; k < 6; k++) if (rng.next() < 0.8) presses.add(jumpAt + Math.round(rng.range(3, 120)));
  const dashAt = rng.next() < 0.5 ? jumpAt + Math.round(rng.range(5, 80)) : -1;
  const kickP = rng.range(0, 1);
  const turns = Array.from({ length: 4 }, () => ({ at: jumpAt + Math.round(rng.range(0, 120)), yaw: rng.range(-Math.PI, Math.PI) }));
  let maxY = 0;
  let pendingKick = -1;
  for (let i = 0; i < 360; i++) {
    for (const t of turns) if (t.at === i) yaw = t.yaw;
    const m = r.p.motor;
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    if (onWall && pendingKick < 0 && rng.next() < kickP * 0.3) pendingKick = i + Math.round(rng.range(0, 15));
    const press = presses.has(i) || pendingKick === i || (m.mode === 'ledgeHang' && rng.next() < 0.5);
    if (pendingKick === i) pendingKick = -1;
    const down: Action[] = [...base];
    const pressed: Action[] = [];
    if (press) pressed.push('jump');
    if (press || (!m.grounded && r.p.vel.y > 0 && rng.next() < 0.9)) down.push('jump');
    if (i === dashAt) {
      pressed.push('dodge');
      down.push('dodge');
    }
    r.step({ down, pressed, yaw, ...(stick ? { move: stick } : {}) });
    maxY = Math.max(maxY, r.p.pos.y);
    if (topped(r, h)) return { top: true, maxY };
    if (i > jumpAt + 150 && r.p.motor.grounded && r.p.pos.y < 0.1) break;
  }
  return { top: false, maxY };
}

describe('budget search: the randomised trickster', () => {
  it('always-on subset: 25 seeds per geometry at its "never" height', () => {
    for (const g of GEOS)
      for (let seed = 1; seed <= 25; seed++) expect(trickster(g, g.never, seed * 7919 + g.name.length).top, `${g.name} seed ${seed}`).toBe(false);
  }, 300_000);
  it.skipIf(!MEASURE)('MEASURE: 1,500 seeds per geometry and height — max feet and tallest edge topped', () => {
    const rows: string[] = [];
    for (const g of GEOS) {
      let tallest = 0;
      let maxY = 0;
      for (const h of g.heights) {
        let tops = 0;
        for (let seed = 1; seed <= 1500; seed++) {
          const t = trickster(g, h, seed * 104729 + Math.round(h * 10));
          if (t.top) tops++;
          if (h === g.never) maxY = Math.max(maxY, t.maxY);
        }
        if (tops > 0) tallest = Math.max(tallest, h);
        if (h === g.never) expect(tops, `${g.name} topped ${h} m`).toBe(0);
      }
      rows.push(`${g.name}: tallest edge topped ${tallest ? `${tallest} m` : 'none of ' + g.heights.join(' / ')} · max feet ${maxY.toFixed(2)} m (at ${g.never} m walls)`);
    }
    console.info(`budget search (1,500 random tricksters per geometry × height):\n  ${rows.join('\n  ')}`);
  }, 3_600_000);
});
