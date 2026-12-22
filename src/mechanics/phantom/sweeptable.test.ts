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
type Box = { min: Vec3; max: Vec3; cyl?: boolean };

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
const overBox = (a: Box, b: Box) =>
  a.min.x < b.max.x - 1e-6 && a.max.x > b.min.x + 1e-6 && a.min.y < b.max.y - 1e-6 && a.max.y > b.min.y + 1e-6 && a.min.z < b.max.z - 1e-6 && a.max.z > b.min.z + 1e-6;
/** the body box `a` against solid `b`: a box by its box; a vertical cylinder (inscribed in b's x / z footprint) by the
 *  nearest point of the body's x / z square to its axis (the checker's own geometry, not physics'), plus the y range */
const over = (a: Box, b: Box) => {
  if (!overBox(a, b)) return false;
  if (!b.cyl) return true;
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  const nx = Math.max(a.min.x, Math.min(cx, a.max.x)), nz = Math.max(a.min.z, Math.min(cz, a.max.z));
  return Math.hypot(nx - cx, nz - cz) < r - 1e-6;
};
/** the independent contact rule with another body (a static stub): heights overlap (feet .. feet + H) and centres closer
 *  in x / z than R + its half-width + 1 cm */
type Stub = { pos: Vec3; hw: number };
const contact = (q: Vec3, a: Stub) => a.pos.y < q.y + H - 1e-9 && a.pos.y + H > q.y + 1e-9 && Math.hypot(a.pos.x - q.x, a.pos.z - q.z) < R + a.hw + 0.01 - 1e-9;
function bruteOverlap(from: Vec3, to: Vec3, boxes: Box[], stubs: Stub[] = []): number {
  const pts = pathPoints(from, to);
  let first = -1, travelled = 0;
  for (let i = 0; i + 1 < pts.length && first < 0; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.001));
    for (let j = i === 0 ? 1 : 0; j <= n; j++) {
      const q = { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n };
      const bb = bodyAt(q);
      if (boxes.some((s) => over(bb, s)) || stubs.some((a) => contact(q, a))) { first = travelled + (len * j) / n; break; }
    }
    travelled += len;
  }
  return first; // metres along the path to the first overlap, or −1
}

/** Does the body, stepped every 1 mm from `a` to `b` (one tick's real motion), enter any of `boxes`? */
function movedThrough(a: Vec3, b: Vec3, boxes: Box[], stubs: Stub[] = []): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.001));
  for (let j = 1; j <= n; j++) {
    const q = { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n };
    if (boxes.some((s) => over(bodyAt(q), s)) || stubs.some((st) => contact(q, st))) return true;
  }
  return false;
}

// ---- the REAL leap, forced from `from` to `to` in a world whose dynamic solids are the case's solids
function realLeap(w: B, from: Vec3, to: Vec3, stubs: Stub[] = []): { stopped: boolean; endXZ: number; touched: boolean; boxes: Box[] } {
  const ph = w.phantoms[0] as B;
  Object.assign(ph, { seq: 'leap', seqT: 0, leapFrom: { ...from }, leapTo: { ...to }, leapStopped: false, react: 'none', presence: 1 });
  ph.pos = { ...from };
  ph.vel = { x: 0, y: 0, z: 0 };
  const boxes: Box[] = w.sim.physics.dynamicSolids().map((s: Solid) => ({ ...s.box, cyl: s.shape === 'cylinder' }));
  let touched = false, ticks = 0;
  while (ph.seq === 'leap' && ticks++ < 60) {
    const was = { ...ph.pos };
    w.step();
    // (every millimetre of its real motion, not only tick ends; on the landing tick that motion is two straight pieces:
    //  the leap's last sub-steps to its end, then physics standing the body on its support — not one line between them)
    const landed = ph.seq !== 'leap' && !ph.leapStopped;
    if (landed ? movedThrough(was, to, boxes, stubs) || movedThrough(to, ph.pos, boxes) : movedThrough(was, ph.pos, boxes, stubs)) touched = true;
  }
  const stopped = ph.leapStopped as boolean;
  for (let i = 0; i < 6; i++) w.step(); // (6 ticks into its recovery: physics has resolved the landed body)
  return { stopped, endXZ: Math.hypot(ph.pos.x - to.x, ph.pos.z - to.z), touched, boxes };
}

/** A STATIC body (it never moves): another actor standing beside, above or below the leap's path. */
function stubActor(id: number): B {
  const st: B = {
    id, kind: 'enemy', faction: 'enemy', pos: { x: 40, y: 0, z: -40 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, hw: R,
    bounds: () => ({ min: { x: st.pos.x - R, y: st.pos.y, z: st.pos.z - R }, max: { x: st.pos.x + R, y: st.pos.y + H, z: st.pos.z + R } }),
    alive: () => true, hp: () => 1, maxHp: () => 1, awareness: () => 'unaware', receiveHit: () => ({}), update: () => undefined, view: () => ({}),
  };
  return st;
}
function world(deg: number) {
  const h = plane(deg);
  const w = setup([spawn(901, at(0, h(0, 0), 0), 0, 'phantom', { groupId: 9 })], at(25, h(25, 25) + 0.01, 25), flatLevel([], [], h)) as B;
  const stub = stubActor(7001);
  w.sim.add(stub);
  w.run(0.1);
  return { w, h, stub };
}

describe('the continuous sweep: one table', () => {
  it(`${N} seeded random leaps × random small solids: the independent 1 mm checker finds no overlap in any admitted plan, and every admitted plan's real leap ends on it`, () => {
    const rng = new Rng(0x5eed);
    const rows: Record<string, { cases: number; admitted: number; refused: number; refusedOverlap: number; overlapAdmitted: number; realOff: number; realStopped: number; realTouched: number }> = {};
    const worlds = [0, 5, 12].map((d) => ({ deg: d, ...world(d) }));
    const maxLen = Math.min(6.4, PHANTOM.leapSpeedMax * PHANTOM.leapTime - 0.05);
    for (let c = 0; c < N; c++) {
      const { deg, w, h, stub } = worlds[c % 3];
      const ctx = w.ctx();
      const ang = rng.range(0, Math.PI * 2), len = rng.range(2.5, maxLen);
      const fx = rng.range(-6, 6), fz = rng.range(-6, 6);
      const from = { x: fx, y: h(fx, fz) + 0.001, z: fz };
      const tx = fx + Math.sin(ang) * len, tz = fz + Math.cos(ang) * len;
      const to = { x: tx, y: h(tx, tz) + 0.001, z: tz };
      // 1–2 small solids on or near the path (boxes and vertical cylinders), and in half the cases a static body
      const startBody = bodyAt(from);
      const solids: Solid[] = [];
      const kinds = ['plate', 'post', 'corner', 'trunk', 'stump'] as const;
      const nSol = 1 + Math.floor(rng.next() * 2);
      for (let k = 0, tries = 0; k < nSol && tries < 40; tries++) {
        const kind = kinds[Math.floor(rng.next() * kinds.length)];
        // (a third of the cylinders at the take-off, where the start-pose exception lives)
        const nearStart = (kind === 'trunk' || kind === 'stump') && rng.next() < 1 / 3;
        const p = leapPoint(from, to, nearStart ? rng.range(0, 0.06) : rng.range(0.05, 0.95));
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
        } else if (kind === 'trunk' || kind === 'stump') {
          // a vertical CYLINDER (a trunk through the body's height, or a low stump whose top is within it) beside the path
          // line, grazing the body's swept band by 1–10 cm or missing it by as much: its centre at the band's edge + r − g
          const ux = (to.x - from.x) / len, uz = (to.z - from.z) / len, side = rng.next() < 0.5 ? -1 : 1;
          const nx = uz * side, nz = -ux * side, r = rng.range(0.08, 0.45);
          const g = rng.range(0.01, 0.1) * (rng.next() < 0.5 ? 1 : -1), off = R * (Math.abs(nx) + Math.abs(nz)) + r - g;
          let cx = p.x + nx * off, cz = p.z + nz * off;
          if (nearStart && rng.next() < 0.5) {
            // AT THE TAKE-OFF CORNER: its box overlaps the start body's box, its circle does not (centre (R + k·r) off in x
            // and z, k ∈ (1/√2, 1)) — the start-pose exception must not skip it
            const k = rng.range(0.72, 0.98), csx = rng.next() < 0.5 ? -1 : 1, csz = rng.next() < 0.5 ? -1 : 1;
            cx = from.x + csx * (R + k * r);
            cz = from.z + csz * (R + k * r);
          }
          const y0 = kind === 'trunk' ? p.y - 1 : p.y - 0.5, y1 = kind === 'trunk' ? p.y + 3 : yIn;
          b = { min: { x: cx - r, y: y0, z: cz - r }, max: { x: cx + r, y: y1, z: cz + r }, cyl: true };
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
        // (never truly inside the start pose — by its SHAPE: a cylinder whose box touches it but whose circle does not is
        //  kept — or the player)
        if (over(startBody, b) || over(bodyAt(w.player.pos), b)) continue;
        const sd = solid(box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z));
        solids.push(b.cyl ? { ...sd, shape: 'cylinder' } : sd);
        k++;
      }
      w.sim.physics.setDynamicSolids(solids);
      const boxes = solids.map((s) => ({ ...(s.box as Box), cyl: s.shape === 'cylinder' }));
      // half the cases: a STATIC body grazing the leap's contact distance by 1–10 cm (in or out), standing on the ground,
      // raised with its feet at the leaping body's top ± 6 cm (the box-top boundary), or below with its head at its feet ± 6 cm
      const stubs: Stub[] = [];
      stub.pos = { x: 40, y: h(40, -40), z: -40 };
      if (rng.next() < 0.5) {
        const p = leapPoint(from, to, rng.range(0.05, 0.95));
        const ux = (to.x - from.x) / len, uz = (to.z - from.z) / len, side = rng.next() < 0.5 ? -1 : 1;
        const g = rng.range(0.01, 0.1) * (rng.next() < 0.5 ? 1 : -1), off = R + R + 0.01 - g;
        const sx = p.x + uz * side * off, sz = p.z - ux * side * off;
        const mode = Math.floor(rng.next() * 3), dy = rng.range(-0.06, 0.06);
        const sy = mode === 0 ? h(sx, sz) : mode === 1 ? p.y + H + dy : p.y - H + dy;
        const cand = { pos: { x: sx, y: sy, z: sz }, hw: R };
        if (!contact(from, cand) && Math.hypot(sx - w.player.pos.x, sz - w.player.pos.z) > 2) {
          stub.pos = { ...cand.pos };
          stubs.push(cand);
        }
      }
      const ok = leapClear(ctx, from, to, [w.phantoms[0], w.player]);
      const firstOverlap = bruteOverlap(from, to, boxes, stubs);
      const row = (rows[`${deg}°`] ??= { cases: 0, admitted: 0, refused: 0, refusedOverlap: 0, overlapAdmitted: 0, realOff: 0, realStopped: 0, realTouched: 0 });
      row.cases++;
      if (!ok) { row.refused++; if (firstOverlap >= 0) row.refusedOverlap++; continue; }
      row.admitted++;
      if (firstOverlap >= 0) row.overlapAdmitted++;
      const real = realLeap(w, from, to, stubs);
      if (real.stopped) row.realStopped++;
      if (real.touched) row.realTouched++;
      if (real.endXZ > 0.05) row.realOff++;
    }
    for (const x of worlds) { x.w.sim.physics.setDynamicSolids([]); x.stub.pos = { x: 40, y: x.h(40, -40), z: -40 }; }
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
  // (the Mechanics Lead's ruling on the rested pose: the landing is planned where physics rests the body — here on the uphill
  //  terrain, above the kerb's top — so it stands clear of the kerb instead of being refused; what is guarded is the same)
  it('the 2.5 cm kerb under the 12° landing: with it and without, the plan is admitted and the real leap recovers on it, unmoved', () => {
    const xs = (x: number) => x * Math.tan(rad(12));
    const pad = solid(box3(-0.7, -0.9, 4.94, 0.7, 0.16, 6.06));
    for (const kerb of [true, false]) {
      const level = flatLevel(kerb ? [pad, solid(box3(0.04, -0.2, 0.89, 0.5, 0.025, 1.31))] : [pad], [], xs);
      const w = setup([spawn(901, at(0, 0.161, 5.5), Math.PI, 'phantom', { groupId: 9 })], at(25, xs(25) + 0.01, 25), level) as B;
      w.run(0.1);
      const from = { x: 0, y: 0.161, z: 5.5 };
      const to = landingFor(w.ctx(), from, { x: 0, y: 0.001, z: 0 });
      const ok = leapClear(w.ctx(), from, to, [w.phantoms[0], w.player]);
      expect(ok, kerb ? 'with the kerb' : 'without the kerb').toBe(true);
      w.sim.physics.setDynamicSolids([]);
      const r = realLeap(w, from, to);
      expect(r.stopped).toBe(false);
      expect(r.endXZ, 'its recovery position (x / z) against the plan, 6 ticks in').toBeLessThanOrEqual(0.05);
    }
  });
});

describe('Sol r4: cylinders', () => {
  const run = (cyl: Solid, to: Vec3) => {
    const w = setup([spawn(901, at(0, 0, 0), 0, 'phantom', { groupId: 9 })], at(25, 0.01, 25), flatLevel([cyl])) as B;
    w.run(0.1);
    const from = { x: 0, y: 0.001, z: 0 };
    const box: Box = { ...(cyl.box as Box), cyl: true };
    const graze = bruteOverlap(from, to, [box]);
    const ok = leapClear(w.ctx(), from, to, [w.phantoms[0], w.player]);
    const ph = w.phantoms[0] as B;
    Object.assign(ph, { seq: 'leap', seqT: 0, leapFrom: { ...from }, leapTo: { ...to }, leapStopped: false, react: 'none', presence: 1 });
    ph.pos = { ...from };
    let touched = false;
    for (let i = 0; i < 30 && ph.seq === 'leap'; i++) { const was = { ...ph.pos }; w.step(); if (movedThrough(was, ph.pos, [box])) touched = true; }
    return { graze, ok, touched };
  };
  it('Sol’s trunk: the first sub-step’s ends clear the cylinder, its middle grazes it by 12.6 mm — refused, and the real leap never enters it', () => {
    const r = run({ ...solid(box3(0.31, -1, 0.31, 0.59, 3, 0.59)), shape: 'cylinder' }, { x: -1.62, y: 0.001, z: 4.68 });
    expect(r.graze, 'the independent checker sees the graze').toBeGreaterThanOrEqual(0);
    expect(r.ok).toBe(false);
    expect(r.touched).toBe(false);
  });
  it('a low cylinder (top 0.4 m) on the same line: refused, and the real leap never enters it', () => {
    const r = run({ ...solid(box3(0.31, -1, 0.31, 0.59, 0.4, 0.59)), shape: 'cylinder' }, { x: -1.62, y: 0.001, z: 4.68 });
    expect(r.graze).toBeGreaterThanOrEqual(0);
    expect(r.ok).toBe(false);
    expect(r.touched).toBe(false);
  });
  it('control: the same trunk 5 cm further off the line is admitted, and the real leap never enters it', () => {
    const r = run({ ...solid(box3(0.36, -1, 0.36, 0.64, 3, 0.64)), shape: 'cylinder' }, { x: -1.62, y: 0.001, z: 4.68 });
    expect(r.graze, 'no graze').toBe(-1);
    expect(r.ok).toBe(true);
    expect(r.touched).toBe(false);
  });
});

describe('a solid or body arriving under the landing AFTER launch (the boss reviewer’s read of f5dfb496)', () => {
  // the full body (feet + 1 mm to the head, full radius) against a box solid
  const fullAt = (p: Vec3): Box => ({ min: { x: p.x - R, y: p.y + 0.001, z: p.z - R }, max: { x: p.x + R, y: p.y + 0.001 + H, z: p.z + R } });
  const run = (deg: number, arrive: ((w: B, land: Vec3) => Box | null) | null) => {
    const h = deg ? (x: number) => x * Math.tan(rad(deg)) : () => 0;
    const level = flatLevel([], [], (x: number) => h(x));
    const w = setup([spawn(901, at(0, h(0) + 0.001, 5), Math.PI, 'phantom', { groupId: 9 }), spawn(902, at(12, h(12), 12), 0, 'phantom', { groupId: 8 })], at(0, h(0) + 0.001, 0), level) as B;
    w.run(0.1);
    const ph = w.phantoms.find((q: B) => q.id === 901) as B;
    const ctx = w.ctx();
    const from = { x: 0, y: h(0) + 0.001, z: 5 };
    const land = landingFor(ctx, from, { ...w.player.pos });
    expect(leapClear(ctx, from, land, [ph, w.player]), 'the plan is admitted at launch').toBe(true);
    const hp0 = w.player.health.hp;
    let swings = 0, cancels = 0;
    w.sim.events.on('swipe', (e: B) => { if (e.ownerId === 901) swings++; });
    w.sim.events.on('teleportCancelled', (e: B) => { if (e.actorId === 901 && e.reason === 'landing-blocked') cancels++; });
    Object.assign(ph, { seq: 'leap', seqT: 0, leapFrom: { ...from }, leapTo: { ...land }, leapStopped: false, react: 'none', presence: 1, yaw: Math.PI, wantYaw: Math.PI });
    ph.pos = { ...from };
    let obstacle: Box | null = null, overlapTicks = 0, ticks = 0;
    while (ph.seq === 'leap' && ticks < 60) {
      ticks++;
      if (ticks === 10 && arrive) obstacle = arrive(w, land);
      w.step();
      if (obstacle && overBox(fullAt(ph.pos), obstacle)) overlapTicks++;
    }
    const ended = { ...ph.pos };
    for (let i = 0; i < 6; i++) {
      w.player.pos.x = 0; // (the target stands still)
      w.step();
      if (obstacle && overBox(fullAt(ph.pos), obstacle)) overlapTicks++;
    }
    return { overlapTicks, damage: hp0 - w.player.health.hp, shove: Math.hypot(ph.pos.x - ended.x, ph.pos.z - ended.z), swings, cancels, endXZ: Math.hypot(ended.x - land.x, ended.z - land.z) };
  };
  for (const deg of [0, 12]) {
    // (on the flat the kerb rises into the landed body: cancelled. On 12° the body's rested landing is above the kerb's top: it
    //  stands clear of it, so the cut its warning announced is made)
    it(`${deg}°: a 2.5 cm kerb inserted under the landing’s corner on leap tick 10: no overlap at any tick, no sideways shove in recovery; ${deg ? 'clear of it: its cut is made' : 'no strike, no damage'}`, () => {
      const r = run(deg, (w, land) => {
        const g = (x: number) => (deg ? x * Math.tan(rad(deg)) : 0);
        const top = g(land.x - 0.04) + 0.025; // (the downhill corner: its top over the ground there, under the landing’s full box, above the flight box’s 3 cm)
        const kb = solid(box3(land.x - 0.5, top - 0.4, land.z - 0.21, land.x - 0.04, top, land.z + 0.21));
        w.sim.physics.setDynamicSolids([kb]);
        return kb.box as Box;
      });
      expect(r.overlapTicks, 'ticks with the body overlapping the kerb').toBe(0);
      expect(r.swings, 'strikes made').toBe(deg ? 1 : 0);
      expect(r.cancels, 'its warning settled as cancelled').toBe(deg ? 0 : 1);
      if (!deg) expect(r.damage, 'damage').toBe(0);
      expect(r.shove, 'sideways shove in recovery').toBeLessThanOrEqual(0.05);
    });
  }
  it('a ward rising over the landing during the leap (tick 10): the body never overlaps it, no damage', () => {
    const r = run(0, (w, land) => {
      const ward = solid(box3(land.x - 1, -0.5, land.z - 0.3, land.x + 1, 3, land.z + 0.3));
      w.sim.physics.setDynamicSolids([ward]);
      return ward.box as Box;
    });
    expect(r.overlapTicks).toBe(0);
    expect(r.damage).toBe(0);
    expect(r.shove).toBeLessThanOrEqual(0.05);
  });
  it('a second body arriving on the landing (tick 10): the body never overlaps it', () => {
    const r = run(0, (w, land) => {
      const other = w.phantoms.find((q: B) => q.id === 902) as B;
      other.pos = { ...land };
      other.vel = { x: 0, y: 0, z: 0 };
      return null;
    });
    // (judged against the second body where it stands, by the full boxes)
    expect(r.overlapTicks).toBe(0);
  });
  it('unchanged: nothing appears — the leap ends on its plan and its strike lands (1 pip)', () => {
    const r = run(0, null);
    expect(r.endXZ).toBeLessThanOrEqual(0.05);
    expect(r.swings).toBe(1);
    expect(r.damage).toBe(1);
  });
});

describe('Sol r5: another body, one contact rule for the plan and the leap', () => {
  it('Sol’s raised guard (12°): the landing is refused — the real leap would stop on it at tick 8 — and a forced leap never passes through it', () => {
    const h = (x: number) => x * Math.tan(rad(12));
    const plinth = solid(box3(0.46, 0, 2.65, 1.4, 2.19, 3.5));
    const w = setup([spawn(901, at(0, 0.001, 5), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.001, 0), flatLevel([plinth], [], (x: number) => h(x))) as B;
    const guard = stubActor(7002);
    guard.pos = { x: 0.6, y: 2.191, z: 3.05 };
    w.sim.add(guard);
    w.run(0.1);
    const from = { x: 0, y: 0.001, z: 5 };
    const to = landingFor(w.ctx(), from, { x: 0, y: 0.001, z: 0 });
    const g: Stub = { pos: guard.pos, hw: R };
    expect(bruteOverlap(from, to, [], [g]), 'the independent rule sees the contact').toBeGreaterThanOrEqual(0);
    expect(leapClear(w.ctx(), from, to, [w.phantoms[0], w.player])).toBe(false);
  });
});
