// THE LEAP's CONTINUOUS SOLIDS SWEEP (the Mechanics Lead's ruling on the boss reviewer's read of 24a19f08): solids are
// swept continuously along every straight sub-step of the leap (appear.ts sweptSolidsFree, shared by the planner and the
// real leap), so no solid feature can lie between two samples unseen. ONE TABLE: seeded random leaps on flat ground and
// on 5° / 12° planes, with random small solids on or near the path; an INDEPENDENT brute-force checker steps the body at
// 1 mm along the same path; every admitted plan must be overlap-free, and the real leap run for it must end on its plan.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import type { Solid } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { H, landingFor, leapClear, leapPoint, R } from './appear';
import { PHANTOM } from '../shared/tuning';
import { at, flatLevel, setup, solid, spawn } from './testkit';
type B = any;
type Box = { min: Vec3; max: Vec3 };

const rad = (d: number) => (d * Math.PI) / 180;
const plane = (deg: number) => (x: number, z: number) => (x * 0.6 + z * 0.8) * Math.tan(rad(deg));
const env = (globalThis as B).process?.env ?? {};
const N = Number(env.SWEEP_N ?? 10_000);

// ---- the INDEPENDENT checker: the leap's path (from, then the arc point at each fixed tick, straight between them),
//      the body box stepped every 1 mm along it, against each solid directly (no physics query, no shared predicate)
function pathPoints(from: Vec3, to: Vec3): Vec3[] {
  const pts = [from];
  for (let k = 1; k < 10_000; k++) {
    const t = k * FIXED_DT;
    pts.push(leapPoint(from, to, Math.min(1, t / PHANTOM.leapTime)));
    if (t >= PHANTOM.leapTime - 1e-9) break;
  }
  return pts;
}
const bodyAt = (p: Vec3): Box => ({ min: { x: p.x - R, y: p.y + 0.03, z: p.z - R }, max: { x: p.x + R, y: p.y + 0.03 + (H - 0.05), z: p.z + R } });
const over = (a: Box, b: Box) =>
  a.min.x < b.max.x - 1e-6 && a.max.x > b.min.x + 1e-6 && a.min.y < b.max.y - 1e-6 && a.max.y > b.min.y + 1e-6 && a.min.z < b.max.z - 1e-6 && a.max.z > b.min.z + 1e-6;
function bruteOverlap(from: Vec3, to: Vec3, boxes: Box[]): number {
  const pts = pathPoints(from, to);
  let first = -1, travelled = 0;
  for (let i = 0; i + 1 < pts.length && first < 0; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.001));
    for (let j = i === 0 ? 1 : 0; j <= n; j++) {
      const q = { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n };
      const bb = bodyAt(q);
      if (boxes.some((s) => over(bb, s))) { first = travelled + (len * j) / n; break; }
    }
    travelled += len;
  }
  return first; // metres along the path to the first overlap, or −1
}

/** Does the body, stepped every 1 mm from `a` to `b` (one tick's real motion), enter any of `boxes`? */
function movedThrough(a: Vec3, b: Vec3, boxes: Box[]): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.001));
  for (let j = 1; j <= n; j++) {
    const q = { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n };
    if (boxes.some((s) => over(bodyAt(q), s))) return true;
  }
  return false;
}

// ---- the REAL leap, forced from `from` to `to` in a world whose dynamic solids are the case's solids
function realLeap(w: B, from: Vec3, to: Vec3): { stopped: boolean; endXZ: number; touched: boolean; boxes: Box[] } {
  const ph = w.phantoms[0] as B;
  Object.assign(ph, { seq: 'leap', seqT: 0, leapFrom: { ...from }, leapTo: { ...to }, leapStopped: false, react: 'none', presence: 1 });
  ph.pos = { ...from };
  ph.vel = { x: 0, y: 0, z: 0 };
  const boxes: Box[] = w.sim.physics.dynamicSolids().map((s: Solid) => s.box);
  let touched = false, ticks = 0;
  while (ph.seq === 'leap' && ticks++ < 60) {
    const was = { ...ph.pos };
    w.step();
    if (movedThrough(was, ph.pos, boxes)) touched = true; // (every millimetre of its real motion, not only tick ends)
  }
  const stopped = ph.leapStopped as boolean;
  for (let i = 0; i < 6; i++) w.step(); // (6 ticks into its recovery: physics has resolved the landed body)
  return { stopped, endXZ: Math.hypot(ph.pos.x - to.x, ph.pos.z - to.z), touched, boxes };
}

function world(deg: number) {
  const h = plane(deg);
  const w = setup([spawn(901, at(0, h(0, 0), 0), 0, 'phantom', { groupId: 9 })], at(25, h(25, 25) + 0.01, 25), flatLevel([], [], h)) as B;
  w.run(0.1);
  return { w, h };
}

describe('the continuous sweep: one table', () => {
  it(`${N} seeded random leaps × random small solids: the independent 1 mm checker finds no overlap in any admitted plan, and every admitted plan's real leap ends on it`, () => {
    const rng = new Rng(0x5eed);
    const rows: Record<string, { cases: number; admitted: number; refused: number; refusedOverlap: number; overlapAdmitted: number; realOff: number; realStopped: number; realTouched: number }> = {};
    const worlds = [0, 5, 12].map((d) => ({ deg: d, ...world(d) }));
    const maxLen = Math.min(6.4, PHANTOM.leapSpeedMax * PHANTOM.leapTime - 0.05);
    for (let c = 0; c < N; c++) {
      const { deg, w, h } = worlds[c % 3];
      const ctx = w.ctx();
      const ang = rng.range(0, Math.PI * 2), len = rng.range(2.5, maxLen);
      const fx = rng.range(-6, 6), fz = rng.range(-6, 6);
      const from = { x: fx, y: h(fx, fz) + 0.001, z: fz };
      const tx = fx + Math.sin(ang) * len, tz = fz + Math.cos(ang) * len;
      const to = { x: tx, y: h(tx, tz) + 0.001, z: tz };
      // 1–2 small solids on or near the path
      const startBody = bodyAt(from);
      const solids: Solid[] = [];
      const kinds = ['plate', 'post', 'corner'] as const;
      const nSol = 1 + Math.floor(rng.next() * 2);
      for (let k = 0, tries = 0; k < nSol && tries < 40; tries++) {
        const p = leapPoint(from, to, rng.range(0.05, 0.95));
        const kind = kinds[Math.floor(rng.next() * 3)];
        let b: Box;
        const yIn = rng.range(p.y + 0.03, p.y + H - 0.02); // a height within the body there
        if (kind === 'plate') {
          const ax = Math.floor(rng.next() * 3); // the 2 cm-thin axis
          const e = [rng.range(0.2, 1.2), rng.range(0.2, 1.2), rng.range(0.2, 1.2)];
          e[ax] = 0.02;
          const cx = p.x + rng.range(-(R + 0.8), R + 0.8), cz = p.z + rng.range(-(R + 0.8), R + 0.8);
          b = { min: { x: cx - e[0] / 2, y: yIn - e[1] / 2, z: cz - e[2] / 2 }, max: { x: cx + e[0] / 2, y: yIn + e[1] / 2, z: cz + e[2] / 2 } };
        } else if (kind === 'post') {
          const cx = p.x + rng.range(-(R + 0.6), R + 0.6), cz = p.z + rng.range(-(R + 0.6), R + 0.6), hh = rng.range(0.3, 2.5);
          const y0 = rng.range(p.y - 0.5, yIn);
          b = { min: { x: cx - 0.025, y: y0, z: cz - 0.025 }, max: { x: cx + 0.025, y: y0 + hh, z: cz + 0.025 } };
        } else {
          // a box beside the path line whose nearest corner grazes the body's swept band by 1–10 cm (or misses it by as
          // much, half the time): n is the path's sideways direction; the band's half-width along n is R(|n.x| + |n.z|)
          const ux = (to.x - from.x) / len, uz = (to.z - from.z) / len, side = rng.next() < 0.5 ? -1 : 1;
          const nx = uz * side, nz = -ux * side, sx = nx >= 0 ? 1 : -1, sz = nz >= 0 ? 1 : -1;
          const g = rng.range(0.01, 0.1) * (rng.next() < 0.5 ? 1 : -1), reach = R * (Math.abs(nx) + Math.abs(nz)) - g;
          const kx = p.x + nx * reach, kz = p.z + nz * reach, y0 = rng.range(p.y - 0.5, yIn), sxz = rng.range(0.4, 1.2);
          const x0 = Math.min(kx, kx + sx * sxz), x1 = Math.max(kx, kx + sx * sxz), z0 = Math.min(kz, kz + sz * sxz), z1 = Math.max(kz, kz + sz * sxz);
          b = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y0 + rng.range(0.3, 1.5), z: z1 } };
        }
        if (over(b, startBody) || over(b, bodyAt(w.player.pos))) continue; // (never inside the start pose or the player)
        solids.push(solid(box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z)));
        k++;
      }
      w.sim.physics.setDynamicSolids(solids);
      const boxes = solids.map((s) => s.box as Box);
      const ok = leapClear(ctx, from, to, [w.phantoms[0], w.player]);
      const firstOverlap = bruteOverlap(from, to, boxes);
      const row = (rows[`${deg}°`] ??= { cases: 0, admitted: 0, refused: 0, refusedOverlap: 0, overlapAdmitted: 0, realOff: 0, realStopped: 0, realTouched: 0 });
      row.cases++;
      if (!ok) { row.refused++; if (firstOverlap >= 0) row.refusedOverlap++; continue; }
      row.admitted++;
      if (firstOverlap >= 0) row.overlapAdmitted++;
      const real = realLeap(w, from, to);
      if (real.stopped) row.realStopped++;
      if (real.touched) row.realTouched++;
      if (real.endXZ > 0.05) row.realOff++;
    }
    for (const x of worlds) x.w.sim.physics.setDynamicSolids([]);
    const lines = Object.entries(rows).map(([k, r]) => `  ${k.padEnd(4)} cases ${r.cases} · admitted ${r.admitted} · refused ${r.refused} (with a real overlap ${r.refusedOverlap}) · ADMITTED WITH AN OVERLAP ${r.overlapAdmitted} · real leap stopped ${r.realStopped}, touched a solid ${r.realTouched}, ended off its plan ${r.realOff}`);
    console.log(`[sweep table]\n${lines.join('\n')}`);
    for (const r of Object.values(rows)) {
      expect(r.admitted, 'some plans admitted').toBeGreaterThan(r.cases * 0.2);
      expect(r.refusedOverlap, 'some plans refused for a real overlap').toBeGreaterThan(0);
      expect(r.overlapAdmitted, 'admitted plans with an overlap found by the 1 mm checker').toBe(0);
      expect(r.realStopped, 'admitted plans whose real leap stopped').toBe(0);
      expect(r.realTouched, 'admitted plans whose real leap touched a solid').toBe(0);
      expect(r.realOff, 'admitted plans whose real leap ended off its plan (x / z > 5 cm, 6 ticks in)').toBe(0);
    }
  });
});

describe('the boss reviewer’s corner case (24a19f08) and its mirror images', () => {
  // flat room: portal feet (0, .001, 0), landing (3, .001, 3); a pillar whose corner the body grazes for ~6.8 cm of travel
  const base = { lo: { x: 1.03188235294, y: -1, z: -0.32011764706 }, hi: { x: 1.73188235294, y: 3, z: 0.37988235294 } };
  const variants: [string, (v: Vec3) => Vec3][] = [
    ['as found', (v) => v],
    ['mirrored in x', (v) => ({ x: -v.x, y: v.y, z: v.z })],
    ['mirrored in z', (v) => ({ x: v.x, y: v.y, z: -v.z })],
    ['mirrored in x and z', (v) => ({ x: -v.x, y: v.y, z: -v.z })],
    ['x ↔ z', (v) => ({ x: v.z, y: v.y, z: v.x })],
    ['x ↔ z, mirrored in x', (v) => ({ x: -v.z, y: v.y, z: v.x })],
    ['x ↔ z, mirrored in z', (v) => ({ x: v.z, y: v.y, z: -v.x })],
    ['x ↔ z, mirrored in both', (v) => ({ x: -v.z, y: v.y, z: -v.x })],
  ];
  for (const [name, f] of variants) {
    it(`${name}: refused by the planner, and the real leap stops at the corner without entering it`, () => {
      const a = f(base.lo), b = f(base.hi);
      const pillar = solid(box3(Math.min(a.x, b.x), -1, Math.min(a.z, b.z), Math.max(a.x, b.x), 3, Math.max(a.z, b.z)));
      const w = setup([spawn(901, at(0, 0, 0), 0, 'phantom', { groupId: 9 })], at(25, 0.01, 25), flatLevel([pillar])) as B;
      w.run(0.1);
      const from = { x: 0, y: 0.001, z: 0 }, to = f({ x: 3, y: 0.001, z: 3 });
      expect(bruteOverlap(from, to, [pillar.box as Box]), 'the independent checker sees the graze').toBeGreaterThanOrEqual(0);
      expect(leapClear(w.ctx(), from, to, [w.phantoms[0], w.player])).toBe(false);
      const ph = w.phantoms[0] as B;
      Object.assign(ph, { seq: 'leap', seqT: 0, leapFrom: { ...from }, leapTo: { ...to }, leapStopped: false, react: 'none', presence: 1 });
      ph.pos = { ...from };
      let touched = false;
      for (let i = 0; i < 30 && ph.seq === 'leap'; i++) { const was = { ...ph.pos }; w.step(); if (movedThrough(was, ph.pos, [pillar.box as Box])) touched = true; }
      expect(ph.leapStopped, 'the real leap stops').toBe(true);
      expect(touched, 'its body never enters the pillar').toBe(false);
    });
  }
});

describe('Sol’s kerb (r3) through the same harness', () => {
  it('the 2.5 cm kerb under the 12° landing is refused; without it the plan is admitted and the real leap recovers on it', () => {
    const xs = (x: number) => x * Math.tan(rad(12));
    const pad = solid(box3(-0.7, -0.9, 4.94, 0.7, 0.16, 6.06));
    for (const kerb of [true, false]) {
      const level = flatLevel(kerb ? [pad, solid(box3(0.04, -0.2, 0.89, 0.5, 0.025, 1.31))] : [pad], [], xs);
      const w = setup([spawn(901, at(0, 0.161, 5.5), Math.PI, 'phantom', { groupId: 9 })], at(25, xs(25) + 0.01, 25), level) as B;
      w.run(0.1);
      const from = { x: 0, y: 0.161, z: 5.5 };
      const to = landingFor(w.ctx(), from, { x: 0, y: 0.001, z: 0 });
      const ok = leapClear(w.ctx(), from, to, [w.phantoms[0], w.player]);
      if (kerb) { expect(ok, 'with the kerb').toBe(false); continue; }
      expect(ok, 'without the kerb').toBe(true);
      w.sim.physics.setDynamicSolids([]);
      const r = realLeap(w, from, to);
      expect(r.stopped).toBe(false);
      expect(r.endXZ, 'its recovery position (x / z) against the plan, 6 ticks in').toBeLessThanOrEqual(0.05);
    }
  });
});
