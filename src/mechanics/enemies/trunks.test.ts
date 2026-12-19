// "Drop tree climbing: trees are scenery you collide with at the base" (user ruling): a 'trunk' solid is never jumped
// and never stood on by blade steering — always walked around, whatever its height (a 1.8 m column is under the
// obstacle-jump clearance, ≈ 1.82 m, and would otherwise be leapt onto).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { at, flatLevel, setup, solid, spawn, zone } from './testkit';

const column = (x: number, z: number, h = 1.8, r = 0.25, trunk = true): Solid => {
  const s = solid(box3(x - r, 0, z - r, x + r, h, z + r), 'wood');
  return trunk ? { ...s, tag: 'trunk' } : s;
};
/** Two staggered rows of columns across the blade's line (x = 0), one of them right on it. */
const stand = (trunk: boolean): Solid[] => [
  ...[-3.6, -1.8, 0, 1.8, 3.6].map((x) => column(x, 4, 1.8, 0.25, trunk)),
  ...[-2.7, -0.9, 0.9, 2.7].map((x) => column(x, 7.5, 1.8, 0.25, trunk)),
];

describe('trunks are scenery: walked around, never jumped, never stood on', () => {
  for (const mode of ['walking (patrol)', 'chasing (alert)'] as const)
    it(`1.8 m 'trunk' columns in a blade's path, ${mode}: it gets through, never a jump, feet never above a step`, () => {
      const route = [at(0, 0, -2), at(0, 0, 14)];
      const w = setup([spawn(990, route[0], 0, mode === 'walking (patrol)' ? { patrol: route } : {})], mode === 'chasing (alert)' ? at(0, 0, 12) : at(60, 0, 60), flatLevel(stand(true)));
      const n = w.ninjas[0];
      if (mode === 'chasing (alert)') n.notice(w.ctx(), w.player.pos, 'group');
      let maxFeet = 0;
      let reached = false;
      w.run(20, emptyInput(), () => {
        w.player.health.invuln = 5;
        maxFeet = Math.max(maxFeet, n.pos.y);
        if (n.pos.z > 9) reached = true;
      });
      const jumps = w.events('jump', (p) => (p as { id: number }).id === 990).length;
      expect(jumps, 'jumps').toBe(0);
      expect(maxFeet).toBeLessThanOrEqual(MOVE.stepHeight + 0.01);
      expect(reached, `${mode}: through the stand (z ${n.pos.z.toFixed(2)})`).toBe(true);
    });
  it('control: the same 1.8 m columns WITHOUT the trunk tag are jumped (the check above can see a jump)', () => {
    const route = [at(0, 0, -2), at(0, 0, 14)];
    const solids = [column(0, 3, 1.8, 0.6, false), ...[-1.2, 1.2].map((x) => solid(box3(x - 0.6, 0, 2.4, x + 0.6, 1.8, 3.6), 'wood'))];
    const w = setup([spawn(991, route[0], 0, { patrol: route })], at(60, 0, 60), flatLevel(solids));
    w.run(10, emptyInput());
    expect(w.events('jump', (p) => (p as { id: number }).id === 991).length).toBeGreaterThan(0);
    void distXZ;
  });
});

// ------------------------------------------------------------------------------------------------ NOTREE review
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { thawLevel } from '../shared/testing/frozenLevel';
import { LAUNCH } from '../shared/tuning';
import { HERON_GATE } from './fixtures/heronGate';
import { TERRACES } from './fixtures/terraces';
import { VILLAGE_ROOFS } from './fixtures/villageRoofs';
import { navFor } from './nav';
import { groundTop } from './steer';
import { BODY_SIZE } from '../../core/contract';
import { bodyBox } from '../../core/physics';

const LOGT = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.TRUNK_LOG === '1';
/** A round stem (cylinder), tagged a tree trunk or not (untagged: the old behaviour — it was jumped). */
const stem = (x: number, z: number, r: number, tagged: boolean, h = 1.8): Solid => ({ ...solid(box3(x - r, -1, z - r, x + r, h, z + r), 'wood'), shape: 'cylinder', ...(tagged ? { tag: 'trunk' } : {}) }) as Solid;
/** Chase a player 12–14 m away through `solids`: ticks to melee range (−1: never), the longest stall once it moved, jumps. */
function chase(solids: Solid[], player: Vec3 = at(0, 0, 14), height?: (x: number, z: number) => number) {
  const w = setup([spawn(101, at(0, height?.(0, 0) ?? 0, 0), 0)], player, flatLevel(solids, [], height));
  const n = w.ninjas[0];
  w.step(emptyInput());
  n.notice(w.ctx(), w.player.pos, 'group');
  let reach = -1;
  let stall = 0;
  let worst = 0;
  let moved = false;
  for (let i = 0; i < 720 && reach < 0; i++) {
    const last = { ...n.pos };
    w.player.health.invuln = 30;
    w.step(emptyInput());
    const d = distXZ(n.pos, w.player.pos);
    if (d < 2.75 && Math.abs(n.pos.y - w.player.pos.y) < 0.55) reach = i;
    if (distXZ(last, n.pos) >= 0.004) {
      moved = true;
      stall = 0;
    } else if (moved) worst = Math.max(worst, ++stall);
  }
  return { reach, stall: worst / 60, jumps: w.events('jump', (p) => (p as { id: number }).id === 101).length };
}

describe('NOTREE review: through the gap, the veto only on what it stands on, a trunk top is no support', () => {
  it("1: the reviewer's staggered rows of 1.8 m cylinders (1.2 / 1.4 / 1.6 / 2 m clear gaps, three phases): melee ≤ the jumping baseline + 1.5 s, no stall > 1 s, 0 jumps", () => {
    for (const gap of [1.2, 1.4, 1.6, 2])
      for (const phase of [0, 0.2, 0.4]) {
        const layout = (tagged: boolean) => {
          const cols: Solid[] = [];
          const spacing = gap + 0.6;
          for (let k = 0; k < 5; k++) for (let j = -2; j <= 2; j++) cols.push(stem((j + (k % 2) * 0.5 + phase) * spacing, 3 + k * spacing, 0.3, tagged));
          return cols;
        };
        const base = chase(layout(false));
        const r = chase(layout(true));
        if (LOGT) console.log(`[trunk] gap ${gap} phase ${phase}: ${r.reach} vs ${base.reach} ticks, stall ${r.stall.toFixed(2)} s, jumps ${r.jumps}`);
        expect(r.reach, `gap ${gap} phase ${phase}`).toBeGreaterThan(0);
        expect(r.reach).toBeLessThanOrEqual(base.reach + 90);
        expect(r.stall).toBeLessThanOrEqual(1);
        expect(r.jumps).toBe(0);
      }
  });
  it('1: a randomised grove sweep (50 groves; clear gaps 1.0–2.5 m, trunk radius 0.18–0.30 m): melee ≤ the jumping baseline + 1.5 s, no stall > 1 s, 0 jumps', () => {
    const rng = new Rng(4242);
    let worstLate = -Infinity;
    let worstStall = 0;
    for (let g = 0; g < 50; g++) {
      const r = 0.18 + rng.next() * 0.12;
      const gap = 1 + rng.next() * 1.5;
      const spacing = gap + 2 * r;
      const ox = rng.next() * spacing;
      const rows = 2 + Math.floor(rng.next() * 4);
      const layout = (tagged: boolean) => {
        const cols: Solid[] = [];
        for (let k = 0; k < rows; k++) for (let j = -3; j <= 3; j++) cols.push(stem(ox + (j + (k % 2) * 0.5) * spacing, 3 + k * spacing, r, tagged));
        return cols;
      };
      const base = chase(layout(false), at(0, 0, 6 + rows * spacing));
      const t = chase(layout(true), at(0, 0, 6 + rows * spacing));
      worstLate = Math.max(worstLate, (t.reach - base.reach) / 60);
      worstStall = Math.max(worstStall, t.stall);
      expect(t.reach, `grove ${g}: gap ${gap.toFixed(2)} r ${r.toFixed(2)} rows ${rows}`).toBeGreaterThan(0);
      expect(t.reach - base.reach, `grove ${g}`).toBeLessThanOrEqual(90);
      expect(t.stall, `grove ${g}`).toBeLessThanOrEqual(1);
      expect(t.jumps, `grove ${g}`).toBe(0);
    }
    if (LOGT) console.log(`[trunk] sweep: worst lateness vs the jumping baseline ${worstLate.toFixed(2)} s, worst stall ${worstStall.toFixed(2)} s`);
  });
  it('2: a trunk almost flush with an uphill slope in a narrow passage, and one beside a ledge: the routes the jumping baseline took still work', () => {
    const wall = (x0: number, x1: number, z0: number, z1: number, top = 5) => solid(box3(x0, -1, z0, x1, top, z1));
    const slope = (_x: number, z: number) => Math.min(3, Math.max(0, z * 0.3));
    for (const tagged of [false, true]) {
      const low = stem(0, 2, 0.29, tagged, 0.86);
      const a = chase([wall(-2, -0.79, -4, 6), wall(0.79, 2, -4, 6), low], at(0, 2.7, 9), slope);
      expect(a.reach, `low stub, tagged ${tagged}`).toBeGreaterThan(0);
      expect(a.reach).toBeLessThanOrEqual(132 + 90);
      const ledge = wall(-0.88, 0.88, 2, 7, 1.25);
      const b = chase([ledge, stem(0.49, 1.79, 0.22, tagged, 1.39), wall(-2, -0.9, -4, 7), wall(0.9, 2, -4, 7)], at(0, 1.25, 6));
      expect(b.reach, `beside a ledge, tagged ${tagged}`).toBeGreaterThan(0);
      expect(b.reach).toBeLessThanOrEqual(120 + 90);
    }
  });
  it('2: nav and steering agree on the frozen fixtures — no link starts or lands on a trunk top, every end is a body steering accepts', () => {
    for (const lvl of [thawLevel(VILLAGE_ROOFS), thawLevel(HERON_GATE), thawLevel(TERRACES)]) {
      const phys = new PhysicsWorld(lvl);
      const nav = navFor(phys);
      for (const l of nav.links)
        for (const p of [l.start, l.end]) {
          const g = groundTop(phys, p.x, p.z, p.y + 0.3);
          expect(g.trunk && Math.abs(g.y - p.y) < 0.05, `link ${l.id} (${l.kind}) ends on a trunk top`).toBe(false);
        }
    }
    // and a 1.8 m grove: the nav graph never links a trunk top, steering never stands on one
    const grove: Solid[] = [];
    for (let k = 0; k < 4; k++) for (let j = -3; j <= 3; j++) grove.push(stem(j * 1.8 + (k % 2) * 0.9, 3 + k * 1.8, 0.25, true));
    const phys = new PhysicsWorld(flatLevel(grove));
    expect(navFor(phys).links.filter((l) => grove.some((t) => Math.abs(l.end.y - 1.8) < 0.05 && distXZ(l.end, { x: (t.box.min.x + t.box.max.x) / 2, y: 0, z: (t.box.min.z + t.box.max.z) / 2 }) < 0.6)).length).toBe(0);
  });
  it('3: launched from a 1.35 m ledge onto a 1.8 m trunk beside it: never grounded on the trunk top — off it within 0.5 s, on safe footing, then the ordinary get-up', () => {
    const trunk = stem(0, 0.675, 0.25, true);
    const w = setup([spawn(101, at(0, 1.351, 0), 0)], at(0, 1.35, -2), flatLevel([trunk, solid(box3(-2, 0, -4, 2, 1.35, 0.03))]));
    w.run(0.5);
    const n = w.ninjas[0];
    expect(n.launchable()).toBe(true);
    deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 2, heavy: true }), launch: LAUNCH.vy } as ReturnType<typeof makeHit>);
    expect(n.debug().action).toBe('launched');
    w.player.pos = at(50, 0, 50);
    const onTop = () => Math.abs(n.pos.y - 1.8) < 0.06 && distXZ(n.pos, at(0, 0, 0.675)) < 0.25 + BODY_SIZE.ninja.radius;
    let groundedOnTrunk = 0;
    let longestOnTop = 0;
    let run = 0;
    const actions = new Set<string>();
    for (let i = 0; i < 600; i++) {
      w.step(emptyInput());
      actions.add(n.debug().action);
      if (onTop()) longestOnTop = Math.max(longestOnTop, ++run);
      else run = 0;
      if (n.view().grounded && onTop()) groundedOnTrunk++;
    }
    if (LOGT) console.log(`[trunk] launcher by a trunk: on its top for ${longestOnTop} ticks, grounded there ${groundedOnTrunk}; final ${JSON.stringify(n.pos)} ${n.debug().action}`);
    expect(groundedOnTrunk).toBe(0);
    expect(longestOnTop).toBeLessThanOrEqual(30);
    expect(n.view().grounded).toBe(true);
    expect(n.debug().action).toBe('none');
    expect(actions.has('getUp')).toBe(true);
    expect(w.sim.physics.isFree(bodyBox({ pos: { ...n.pos, y: n.pos.y + 0.02 }, radius: BODY_SIZE.ninja.radius * 0.9, height: BODY_SIZE.ninja.height - 0.05 }))).toBe(true);
  });
  it('3: a blade dropped onto a trunk top slides off it within 0.5 s and stands on the ground', () => {
    const w = setup([spawn(201, at(0, 2.2, 0), 0)], at(50, 0, 50), flatLevel([stem(0, 0, 0.25, true)]));
    const n = w.ninjas[0];
    let onTop = 0;
    let longest = 0;
    for (let i = 0; i < 120; i++) {
      w.step(emptyInput());
      if (Math.abs(n.pos.y - 1.8) < 0.06) longest = Math.max(longest, ++onTop);
      else onTop = 0;
    }
    expect(longest).toBeLessThanOrEqual(30);
    expect(n.pos.y).toBeLessThan(0.05);
    expect(n.view().grounded).toBe(true);
  });
});

describe('NOTREE review 2: a row with NO passable gap is gone round, exactly like a tall one', () => {
  const sealed = (h: number) => {
    const cols: Solid[] = [];
    for (let z = 3, r = 0; z < 10; z += 1.2, ++r) for (let x = -3; x <= 3; x += 1.2) cols.push(stem(x + (r % 2) * 0.6, z, 0.3, true, h));
    return cols;
  };
  it("the reviewer's 0.6 m-gap grove (impassable for a 0.7 m body): round its end within the tall (9 m) control's time + 0.5 s, 0 jumps", () => {
    const tall = chase(sealed(9), at(0, 0, 12));
    const low = chase(sealed(1.8), at(0, 0, 12));
    if (LOGT) console.log(`[trunk] sealed grove: low ${low.reach} vs tall ${tall.reach} ticks; stall ${low.stall.toFixed(2)} s`);
    expect(tall.reach).toBeGreaterThan(0);
    expect(low.reach).toBeGreaterThan(0);
    expect(low.reach).toBeLessThanOrEqual(tall.reach + 30);
    expect(low.jumps).toBe(0);
  });
  it('10 groves with a SEALED row (gaps 0.4–0.65 m) and an open end: every one is reached, 0 jumps', () => {
    const rng = new Rng(777);
    for (let g = 0; g < 10; g++) {
      const r = 0.18 + rng.next() * 0.12;
      const gap = 0.4 + rng.next() * 0.25;
      const spacing = gap + 2 * r;
      const n = 5 + Math.floor(rng.next() * 4); // the sealed row: n stems, open beyond both ends
      const ox = (rng.next() - 0.5) * spacing;
      const cols: Solid[] = [];
      for (let j = 0; j < n; j++) cols.push(stem(ox + (j - (n - 1) / 2) * spacing, 4, r, true));
      // a second, passable row behind it (1.4 m clear)
      for (let j = -3; j <= 3; j++) cols.push(stem(j * (1.4 + 2 * r) + 0.7, 7, r, true));
      const t = chase(cols, at(0, 0, 11));
      if (LOGT) console.log(`[trunk] sealed row ${g}: ${n} stems, gap ${gap.toFixed(2)} m → reach ${t.reach} ticks, stall ${t.stall.toFixed(2)} s`);
      expect(t.reach, `sealed grove ${g}`).toBeGreaterThan(0);
      expect(t.jumps).toBe(0);
    }
  });
});

describe("NOTREE review 2: a trunk top's exit is CLEAR with SAFE footing (the shared offTrunkTop)", () => {
  const isZone = (b: ReturnType<typeof box3>, w: ReturnType<typeof setup>) => w.sim.physics.inZone(b, 'killVolume') || w.sim.physics.inZone(b, 'deepWater');
  /** A blade dropped onto a trunk top (dead centre, facing +Z); 6 s. */
  function off(level: ReturnType<typeof flatLevel>, top = 1.8) {
    const w = setup([spawn(201, at(0, top + 0.4, 0), 0)], at(50, 0, 50), level);
    const n = w.ninjas[0];
    let onTop = 0;
    let longest = 0;
    let inHazard = 0;
    for (let i = 0; i < 360; i++) {
      w.step(emptyInput());
      if (Math.abs(n.pos.y - top) < 0.06) longest = Math.max(longest, ++onTop);
      else onTop = 0;
      if (isZone(n.bounds(), w)) inHazard++;
    }
    return { n, longest, inHazard };
  }
  const wall = (x0: number, z0: number, x1: number, z1: number) => solid(box3(x0, -2, z0, x1, 4, z1));
  it("the reviewer's WALL 0.62 m AHEAD: off within 0.5 s, sideways, on the ground", () => {
    const r = off(flatLevel([stem(0, 0, 0.25, true), wall(-2, 0.62, 2, 0.82)]));
    if (LOGT) console.log(`[trunk] wall ahead: ${r.longest} ticks on the top, final ${JSON.stringify(r.n.pos)}`);
    expect(r.longest).toBeLessThanOrEqual(30);
    expect(r.n.pos.y).toBeLessThan(0.05);
    expect(r.n.view().grounded).toBe(true);
    expect(Math.abs(r.n.pos.x)).toBeGreaterThan(0.5);
  });
  for (const kind of ['killVolume', 'deepWater'] as const)
    it(`${kind} AHEAD (north of the trunk): it never exits into it — off within 0.5 s on the dry side, alive`, () => {
      const r = off(flatLevel([stem(0, 0, 0.25, true)], [zone(kind, box3(-2, -1, 0.43, 2, 1.25, 5))]));
      expect(r.inHazard).toBe(0);
      expect(r.longest).toBeLessThanOrEqual(30);
      expect(r.n.alive()).toBe(true);
      expect(r.n.pos.y).toBeLessThan(0.05);
    });
  for (const kind of ['killVolume', 'deepWater'] as const)
    it(`the reviewer's 0.12 m ${kind} STRIP between the top and the exit's end point: off sideways within 16 ticks, never inside`, () => {
      const r = off(flatLevel([stem(0, 0, 0.25, true)], [zone(kind, box3(-2, 1.35, 0.43, 2, 2.2, 0.55))]));
      if (LOGT) console.log(`[trunk] ${kind} strip: ${r.longest} ticks on the top, ${r.inHazard} inside, final ${JSON.stringify(r.n.pos)}`);
      expect(r.inHazard).toBe(0);
      expect(r.longest).toBeLessThanOrEqual(16);
      expect(r.n.alive()).toBe(true);
      expect(Math.abs(r.n.pos.x)).toBeGreaterThan(0.5);
      expect(r.n.pos.y).toBeLessThan(0.05);
    });
  for (const kind of ['killVolume', 'deepWater'] as const) {
    it(`the reviewer's ${kind} POCKET under the trunk's own footprint: the blade's footing guard does not veto the helper's judged exit — off within 16 ticks, never inside`, () => {
      const r = off(flatLevel([stem(0, 0, 0.25, true)], [zone(kind, box3(-0.02, 0.4, -0.02, 0.02, 1.1, 0.02))]));
      if (LOGT) console.log(`[trunk] ${kind} pocket: ${r.longest} ticks on the top, ${r.inHazard} inside, final ${JSON.stringify(r.n.pos)}`);
      expect(r.inHazard).toBe(0);
      expect(r.longest).toBeLessThanOrEqual(16);
      expect(r.n.alive()).toBe(true);
      expect(r.n.pos.y).toBeLessThan(0.05);
    });
    it(`the reviewer's diagonal ${kind} graze near the exit's start (facing 45°): off within 16 ticks, never inside`, () => {
      const w = setup([spawn(201, at(0, 2.2, 0), Math.PI / 4)], at(50, 0, 50), flatLevel([stem(0, 0, 0.25, true)], [zone(kind, box3(0.361, 1.35, -0.315, 0.386, 2.2, -0.295))]));
      const n = w.ninjas[0];
      let onTop = 0;
      let longest = 0;
      let inside = 0;
      for (let i = 0; i < 360; i++) {
        w.step(emptyInput());
        if (Math.abs(n.pos.y - 1.8) < 0.06) longest = Math.max(longest, ++onTop);
        else onTop = 0;
        if (w.sim.physics.inZone(n.bounds(), kind)) inside++;
      }
      expect(inside).toBe(0);
      expect(longest).toBeLessThanOrEqual(16);
      expect(n.alive()).toBe(true);
    });
  }
  it('a STEEP DROP ahead (a trunk on a 10 m plateau edge): it stays on the plateau', () => {
    const cliff = flatLevel([stem(0, 0, 0.25, true, 11.8)], [], (_x: number, z: number) => (z <= 0 ? 10 : Math.max(0, 10 * (1 - z))));
    const r = off(cliff, 11.8);
    expect(r.longest).toBeLessThanOrEqual(30);
    expect(r.n.pos.y).toBeGreaterThan(9.9);
    expect(r.n.alive()).toBe(true);
  });
});
