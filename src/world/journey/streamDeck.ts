// THE STREAM BRIDGE of the thousand gates (leg 3), turned to its road (the user: "I would rather the bridge keep with the path,
// rather than straightening the path to meet the bridge"): one deck along the road's own heading where it crosses the side
// stream, level, 2.8 m between its railings. World Art draws it (red lacquered railings, stone sills) from the
// `stream-bridge` boards path; what is here is its shape and its collision, all axis-aligned pieces, as every solid is:
//  - THE DECK: slices `slice` m deep along z, each the largest box INSIDE the turned deck over its band (their union never leaves
//    the drawn deck), all at one height. The middle one is
//    built with leg 3, where the old straight deck was; the rest are appended at the end of the build: no id anywhere moves.
//  - THE RAILINGS (the user's pick: red lacquered timber), solid, outside the 2.8 m walk, open at both ends: a row of slim
//    ROUND posts, each touching the next, along World Art's rail line. Boxes cannot be turned to the road: a boxed rail is a
//    staircase, and held him in 3 of 16 tries. `slideTop` (contract #470): a rail 0.93 m high is one he would VAULT at a run
//    whenever he brushed it, into the stream (about a quarter of the tries); with it he slides along, and may still jump over.
import type { Level } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Parts } from './kit';
import { crossingDeck } from './leg2';
import type { JourneyCtx, LegStructures } from './types';

export const STREAM_DECK = { width: 2.8, overhang: 1.75, bearing: 1.5, slice: 0.25, depth: 0.32, flush: 0.02 };
/** World Art's approved drawing (rn/world-art-gate-bridge): the rail's centre line `v` from the deck's, its ends ± `u`, its top over
 *  the deck; `r` and `every`: the collision's round posts (their inner side at 1.46: just inside the drawn posts' faces, 1.4765) */
export const STREAM_RAIL = { v: 1.61, u: 4.138, top: 0.933, r: 0.15, every: 0.3 };
/** THE STONE SILLS: off each end of the level deck, its whole width, easing down `drop` m over `run` m along the BRIDGE, as World Art
 *  draws them. The banks fall away sideways, so a corner of the deck stood 13 cm over the ground 1.2 m off the middle of the way;
 *  where the ground stands higher there is no sill. It begins `under` m inside the deck's end, level with it: the deck's own slices, cut
 *  square to the map inside a turned deck, leave a small triangle open at each end's corner. The slope is laid in cells, `slice` m
 *  along z by at most `cell` m along x, each at the slope's height at its own middle: within 3 cm of the drawn stone everywhere
 *  (Sol on #528: strips across the whole width were up to 10 cm off it, the slope being turned to the map). Outside the railings */
export const STREAM_SILL = { under: 0.6, run: 1, drop: 0.17, slice: 0.12, cell: 0.3, tag: 'bridge-sill' };
export const STREAM_DECK_ON = { on: true, rails: true };
export function streamDeck(route: Vec3[], phys: PhysicsWorld, hf: { height(x: number, z: number): number }) {
  const D = STREAM_DECK;
  const smp: { x: number; z: number; s: number; k: number; wet: boolean }[] = [];
  let acc = 0;
  for (let k = 0; k + 1 < route.length; k++) {
    const a = route[k];
    const b = route[k + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < L; t += 0.25) {
      const x = a.x + ((b.x - a.x) * t) / L;
      const z = a.z + ((b.z - a.z) * t) / L;
      smp.push({ x, z, s: acc + t, k, wet: !!phys.waterAt(x, z) });
    }
    acc += L;
  }
  const i0 = smp.findIndex((q) => q.wet);
  if (i0 < 0) return null;
  let i1 = i0;
  while (i1 + 1 < smp.length && smp.slice(i1 + 1, i1 + 9).some((q) => q.wet)) i1++;
  // (the heading: the route's segment under the wet stretch's middle; the deck's axis is that segment's line)
  const mid = smp[Math.round((i0 + i1) / 2)];
  const a = route[mid.k];
  const b = route[mid.k + 1];
  const Lk = Math.hypot(b.x - a.x, b.z - a.z);
  const f = { x: (b.x - a.x) / Lk, z: (b.z - a.z) / Lk };
  const r = { x: f.z, z: -f.x };
  const segStart = smp.find((q) => q.k === mid.k)!.s;
  const at = (s: number) => ({ x: a.x + f.x * (s - segStart), z: a.z + f.z * (s - segStart) });
  // (each end overhangs the wet stretch until its first `bearing` m is dry ACROSS THE WHOLE WIDTH — the banks run skew to
  // the deck, so its corners meet the water before its centreline does; the validator's dry bearing)
  const rr = { x: f.z, z: -f.x };
  const dryFrom = (s: number, dir: number) => {
    for (let k = 0; k * 0.25 <= D.bearing + 1e-9; k++)
      for (const v of [-D.width / 2 + 0.2, 0, D.width / 2 - 0.2]) {
        const p = at(s + dir * k * 0.25);
        if (phys.waterAt(p.x + rr.x * v, p.z + rr.z * v)) return false;
      }
    return true;
  };
  let s0 = smp[i0].s - D.overhang;
  let s1 = smp[i1].s + D.overhang;
  while (!dryFrom(s0, 1) && smp[i0].s - s0 < 6) s0 -= 0.25;
  while (!dryFrom(s1, -1) && s1 - smp[i1].s < 6) s1 += 0.25;
  const c = at((s0 + s1) / 2);
  const length = s1 - s0;
  const ends = [at(s0), at(s1)];
  // (LEVEL, at its lower bank's height plus `STREAM_DECK.flush` — the bank sampled 0.1 m in from the end, on the axis, as the
  // validator does. It rose from bank to bank for a day, a centimetre a slice; run along a railing he was stopped dead at a slice's
  // edge, down to 0.07 of his speed, and neither a core rule nor a higher deck cured it. Level, there is no edge to meet. At the
  // higher bank the GROUND comes up through the last boards, a slope he walks (at most 29°), never a step: World Art's sill lies there)
  const bank = [at(s0 + 0.1), at(s1 - 0.1)].map((q) => hf.height(q.x, q.z));
  const level = Math.round((Math.min(bank[0], bank[1]) + D.flush) * 1000) / 1000;
  const tops: [number, number] = [level, level];
  const topAtU = (u: number) => tops[0] + ((tops[1] - tops[0]) * Math.max(0, Math.min(1, (u + (s1 - s0) / 2) / (s1 - s0))));
  const top = Math.max(tops[0], tops[1]);
  const hl = length / 2;
  const hw = D.width / 2;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: c.x + f.x * u * hl + r.x * v * hw, z: c.z + f.z * u * hl + r.z * v * hw }));
  // the deck's x-range at a given z (its cross-section: the polygon's edges crossing the line)
  const xsAt = (z: number): [number, number] | null => {
    const xs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const p = corners[i];
      const q = corners[(i + 1) % 4];
      if ((p.z - z) * (q.z - z) <= 0 && Math.abs(q.z - p.z) > 1e-9) xs.push(p.x + ((z - p.z) * (q.x - p.x)) / (q.z - p.z));
    }
    return xs.length >= 2 ? [Math.min(...xs), Math.max(...xs)] : null;
  };
  const zMin = Math.min(...corners.map((q) => q.z));
  const zMax = Math.max(...corners.map((q) => q.z));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const bands: Box3[] = [];
  for (let z = zMin; z < zMax - 1e-6; z += D.slice) {
    const za = z;
    const zb = Math.min(zMax, z + D.slice);
    const A = xsAt(za + 1e-6);
    const B = xsAt(zb - 1e-6);
    if (!A || !B) continue;
    const lo = Math.max(A[0], B[0]);
    const hi = Math.min(A[1], B[1]);
    if (hi - lo < 0.3) continue;
    // (this slice's top: the deck's at the slice's centre, measured along the deck from its centre)
    const ux = (lo + hi) / 2 - c.x;
    const uz = (za + zb) / 2 - c.z;
    const tb = r3(topAtU(ux * f.x + uz * f.z));
    bands.push(box3(r3(lo), r3(tb - D.depth), r3(za), r3(hi), tb, r3(zb)));
  }
  const bz = (q: Box3) => (q.min.z + q.max.z) / 2;
  const midIdx = bands.reduce((m, q, i) => (Math.abs(bz(q) - c.z) < Math.abs(bz(bands[m]) - c.z) ? i : m), 0);
  const aabb = box3(r3(Math.min(...corners.map((q) => q.x))), r3(Math.min(...tops) - D.depth), r3(zMin), r3(Math.max(...corners.map((q) => q.x))), top, r3(zMax));
  return { cx: r3(c.x), cz: r3(c.z), yaw: Math.atan2(f.x, f.z), length: r3(length), width: D.width, top, tops, ends, corners, bands, mid: midIdx, aabb };
}
/** THE OLD STRAIGHT DECK of this crossing, by its own rule (`crossingDeck`), laid on a sheet of its own and never built: the stepping
 *  stones and the gates' wood keep their places from ITS box, so both stand exactly as they do without the turned deck, and nothing that
 *  is built after the wood is renumbered (Sol on #528) */
export function oldStreamDeck(route: Vec3[], phys: PhysicsWorld, terrain: JourneyCtx['terrain']): { box: Box3 } | null {
  const sheet = new Parts(terrain, 3, 0);
  crossingDeck(sheet, phys, 'stream-bridge', route, 3);
  const deck = sheet.out.checks.bridges.find((b) => b.name === 'stream-bridge');
  return deck ? { box: deck.box } : null;
}
/** the stream deck, once per terrain: leg 3 computes it, the late slices reuse it */
export const STREAM_DECK_OF = new WeakMap<object, ReturnType<typeof streamDeck>>();
/** the stream deck's other slices, applied at the very end of the build (after the gates' wood): no id anywhere moves */
export function journeyStreamDeck(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const route = (ctx.layout.paths.find((q) => q.id === 'stream-bridge')?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  const SD = STREAM_DECK_OF.get(ctx.terrain) ?? streamDeck(route, phys, P.hf);
  if (!SD) return P.out;
  SD.bands.forEach((b, i) => { if (i !== SD.mid) P.solid(b, 'wood', { tag: 'bridge-slice', key: `stream-bridge-${i}` }); });
  for (const b of streamSills(SD, P.hf)) P.solid(b, 'stone', { tag: STREAM_SILL.tag });
  if (STREAM_DECK_ON.rails) for (const b of streamRails(SD)) P.solid(b, 'wood', { tag: 'bridge-rail', shape: 'cylinder' }).slideTop = true;
  return P.out;
}
/** the sills' pieces, over the turned sill: its level part in strips along x, its slope in cells; none where the ground covers it */
export function streamSills(SD: NonNullable<ReturnType<typeof streamDeck>>, hf: { height(x: number, z: number): number }): Box3[] {
  const S = STREAM_SILL;
  const f = { x: Math.sin(SD.yaw), z: Math.cos(SD.yaw) };
  const hl = SD.length / 2;
  const hw = SD.width / 2;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const out: Box3[] = [];
  const lay = (x0: number, x1: number, z0: number, z1: number, top: number) => {
    const at: [number, number][] = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]];
    if (at.every(([x, z]) => hf.height(x, z) >= top)) return;
    out.push(box3(r3(x0), r3(top - STREAM_DECK.depth), r3(z0), r3(x1), r3(top), r3(z1)));
  };
  for (const end of [-1, 1]) {
    const c = [[hl - S.under, -hw], [hl + S.run, -hw], [hl + S.run, hw], [hl - S.under, hw]].map(([u, v]) => ({ x: SD.cx + f.x * u * end + f.z * v, z: SD.cz + f.z * u * end - f.x * v }));
    const past = (x: number, z: number) => ((x - SD.cx) * f.x + (z - SD.cz) * f.z) * end - hl; // m beyond the deck's end, along the bridge
    const zs = c.map((q) => q.z);
    const n = Math.ceil((Math.max(...zs) - Math.min(...zs)) / S.slice);
    for (let k = 0; k < n; k++) {
      const z0 = Math.min(...zs) + k * S.slice;
      const z1 = Math.min(Math.max(...zs), z0 + S.slice);
      // (its span at the band's own middle: the edge is a staircase half in, half out of the drawn one, by 7 cm at most)
      const zm = (z0 + z1) / 2;
      const xs: number[] = [];
      for (let i = 0; i < 4; i++) {
        const [p, q] = [c[i], c[(i + 1) % 4]];
        if ((p.z - zm) * (q.z - zm) <= 0 && Math.abs(q.z - p.z) > 1e-9) xs.push(p.x + ((zm - p.z) * (q.x - p.x)) / (q.z - p.z));
      }
      const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
      if (!(hi - lo > 0.05)) continue;
      // where this band passes the deck's end: level on the deck's side of it, sloping on the other
      const lip = Math.max(lo, Math.min(hi, SD.cx + (hl * end - (zm - SD.cz) * f.z) / f.x));
      const [level, slope] = end > 0 ? [[lo, lip], [lip, hi]] : [[lip, hi], [lo, lip]];
      if (level[1] - level[0] > 0.01) lay(level[0], level[1], z0, z1, SD.top);
      const m = slope[1] - slope[0] > 0.01 ? Math.ceil((slope[1] - slope[0]) / S.cell) : 0;
      for (let i = 0; i < m; i++) {
        const [x0, x1] = [slope[0] + ((slope[1] - slope[0]) * i) / m, slope[0] + ((slope[1] - slope[0]) * (i + 1)) / m];
        lay(x0, x1, z0, z1, SD.top - S.drop * Math.max(0, Math.min(1, past((x0 + x1) / 2, zm) / S.run)));
      }
    }
  }
  return out;
}
/** the railings' collision: the round posts' boxes, both sides, each from under the deck's edge to the rail's top there */
export function streamRails(SD: NonNullable<ReturnType<typeof streamDeck>>): Box3[] {
  const R = STREAM_RAIL;
  const f = { x: Math.sin(SD.yaw), z: Math.cos(SD.yaw) };
  const end = R.u - R.r;
  const n = Math.ceil((2 * end) / R.every);
  const out: Box3[] = [];
  for (const side of [-1, 1])
    for (let i = 0; i <= n; i++) {
      const u = -end + (2 * end * i) / n;
      const x = SD.cx + f.x * u + f.z * R.v * side;
      const z = SD.cz + f.z * u - f.x * R.v * side;
      const y = SD.tops[0] + ((SD.tops[1] - SD.tops[0]) * (u + SD.length / 2)) / SD.length;
      out.push(box3(x - R.r, y - STREAM_DECK.depth, z - R.r, x + R.r, y + R.top, z + R.r));
    }
  return out;
}
