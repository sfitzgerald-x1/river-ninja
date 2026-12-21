import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { FIRE_EDGE_SLACK, FIRE_GRACE, FireTell } from './fireTell';
import { Stamp, STROKE_BODY } from './ink';
import type { Batch } from './ink';

/** A batch that records every stamp (its matrix, colour, alpha and tile). */
function recorder() {
  const stamps: { m: T.Matrix4; color: T.Color; alpha: number; tile: number }[] = [];
  const batch = { addClipped: (m: T.Matrix4, color: T.Color, alpha: number, tile: number) => { stamps.push({ m: m.clone(), color: color.clone(), alpha, tile }); return 0; } };
  return { stamps, batch: batch as unknown as Batch };
}
const camera = new T.PerspectiveCamera();
const flatGround = () => ({ y: 0, normal: { x: 0, y: 1, z: 0 } });
const isGround = (m: T.Matrix4) => Math.abs(new T.Vector3().setFromMatrixColumn(m, 2).normalize().y) > 0.9;
const corners = (m: T.Matrix4) => [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => new T.Vector3(u, v, 0).applyMatrix4(m));
const soot = new T.Color('#240f17');
const same = (a: T.Color, b: T.Color) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.02;
/** Whether ground point (x, z) lies under the visible body of an ink-base stamp (its middle STROKE_BODY across). */
const covered = (bases: T.Matrix4[], x: number, z: number) => bases.some(m => {
  const local = new T.Vector3(x, new T.Vector3().setFromMatrixPosition(m).y, z).applyMatrix4(m.clone().invert());
  return Math.abs(local.x) <= 0.5 && Math.abs(local.y) <= 0.5 * STROKE_BODY;
});

const ring = (extra: object = {}) => ({ ownerId: 7, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: { x: 0, y: 0, z: 0 }, duration: 1.6, startTime: 0, ...extra });
const lane = (extra: object = {}) => ({ ownerId: 7, kind: 'fireLine', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: 26 }, halfWidth: 1.4, duration: 0.5, startTime: 0, ...extra });
const segOff = (x: number, z: number) => Math.hypot(x, z - Math.min(26, Math.max(0, z)));
/** Her band's drawn edges: the published half-widths (a body, 0.3 m in radius, touching them is hit). */
const LANE_EDGE = 1.4 + FIRE_GRACE, RING_HALF = 0.8 + FIRE_GRACE;

describe('fire tell: ragged but honest edges', () => {
  it('her lane is drawn to its edge (1.4 m): its whole edge is inked, nothing past it by more than the slack', () => {
    for (const time of [0.02, 0.2, 0.35, 0.48]) {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(lane() as never, flatGround);
      tell.draw(time, 0, camera, batch);
      for (const s of stamps) if (isGround(s.m)) for (const c of corners(s.m)) expect(segOff(c.x, c.z)).toBeLessThanOrEqual(LANE_EDGE + FIRE_EDGE_SLACK + 1e-6);
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m);
      // Its edge (1.4 m from its axis, round both caps) lies under the ink base all the way round.
      for (let k = 0; k < 60; k++) {
        const z = 0.5 + 25 * k / 59;
        expect(covered(bases, LANE_EDGE, z) && covered(bases, -LANE_EDGE, z), `side at z ${z.toFixed(1)}`).toBe(true);
      }
      for (let k = 0; k <= 12; k++) {
        const a = Math.PI * k / 12;
        expect(covered(bases, LANE_EDGE * Math.cos(a), -LANE_EDGE * Math.sin(a)), `cap A ${k}`).toBe(true);
        expect(covered(bases, LANE_EDGE * Math.cos(a), 26 + LANE_EDGE * Math.sin(a)), `cap B ${k}`).toBe(true);
      }
    }
  });
  it('her ring: its band (±0.8 m of its line) is inked edge to edge as it closes, nothing past the slack', () => {
    for (const time of [0, 0.4, 0.8, 1.2]) {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(ring() as never, flatGround);
      tell.draw(time, 0, camera, batch);
      const r = 8 * (1 - time / 1.6);
      for (const s of stamps) if (isGround(s.m)) for (const c of corners(s.m)) {
        const d = Math.hypot(c.x, c.z);
        expect(d).toBeLessThanOrEqual(r + RING_HALF + FIRE_EDGE_SLACK + 1e-6);
      }
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m);
      for (let k = 0; k < 96; k++) {
        const a = 2 * Math.PI * k / 96;
        for (const d of [r - RING_HALF, r, r + RING_HALF]) if (d > 0.3) expect(covered(bases, d * Math.cos(a), d * Math.sin(a)), `r ${d.toFixed(2)} at ${k}`).toBe(true);
      }
    }
  });
  it('its border wanders: the edge is not a perfect circle (the ink base\'s reach varies round it and over time)', () => {
    const reach = (time: number) => {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(ring() as never, flatGround); tell.draw(time, 0, camera, batch);
      return stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length());
    };
    const a = reach(0.1), b = reach(0.6);
    expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(0.08);
    expect(a.some((w, i) => Math.abs(w - b[i]) > 0.02)).toBe(true);
  });
  it('from overhead the outline is irregular: the ink\'s reach past the true edge, the wash\'s width and a lane\'s caps vary', () => {
    const tell = new FireTell(), { stamps, batch } = recorder();
    tell.start(ring() as never, flatGround); tell.draw(0.4, 0, camera, batch);
    const r = 8 * (1 - 0.4 / 1.6), scarlet = new T.Color('#e3310b');
    const outer = (pick: (s: (typeof stamps)[number]) => boolean) => stamps.filter(s => isGround(s.m) && s.tile === Stamp.Stroke && pick(s)).map(s => {
      const c = new T.Vector3().setFromMatrixPosition(s.m), w = new T.Vector3().setFromMatrixColumn(s.m, 1).length();
      return Math.hypot(c.x, c.z) + w / 2 - (r + RING_HALF);
    });
    const wash = outer(s => same(s.color, scarlet));
    // The dark outline as it shows, direction by direction (48 bins round the ring): how far its visible ink reaches past
    // the true edge — a base stroke's opaque body (STROKE_BODY of its width), a tooth's tip, a blot's splash. It wanders
    // within the slack instead of tracing a circle.
    const bins = new Array(48).fill(-Infinity);
    for (const s of stamps) if (isGround(s.m) && same(s.color, soot)) {
      const c = new T.Vector3().setFromMatrixPosition(s.m), d = Math.hypot(c.x, c.z);
      const w = new T.Vector3().setFromMatrixColumn(s.m, 1).length(), l = new T.Vector3().setFromMatrixColumn(s.m, 0).length();
      const reach = s.tile === Stamp.Stroke ? d + 0.5 * STROKE_BODY * w : s.tile === Stamp.Spill ? d + 0.4 * Math.max(w, l)
        : Math.max(...corners(s.m).map(p => Math.hypot(p.x, p.z)));
      const k = Math.floor(((Math.atan2(c.z, c.x) / (2 * Math.PI) + 1) % 1) * 48);
      bins[k] = Math.max(bins[k], reach - (r + RING_HALF));
    }
    expect(Math.max(...bins) - Math.min(...bins)).toBeGreaterThan(0.1);
    expect(Math.max(...wash) - Math.min(...wash)).toBeGreaterThan(0.25 * RING_HALF); // the scarlet runs unevenly inside the band
    expect(stamps.filter(s => s.tile === Stamp.Spill && same(s.color, soot)).length).toBeGreaterThan(2); // blots
    // A lane's caps are not semicircles: how far the ink reaches past the true edge varies round each cap.
    const lt = new FireTell(), l = recorder();
    lt.start(lane() as never, flatGround); lt.draw(0.45, 0, camera, l.batch);
    for (const inCap of [(z: number) => z < 0, (z: number) => z > 26]) {
      const reach = l.stamps.filter(s => isGround(s.m) && s.tile === Stamp.Stroke && same(s.color, soot)).map(s => {
        const c = new T.Vector3().setFromMatrixPosition(s.m), w = new T.Vector3().setFromMatrixColumn(s.m, 1).length();
        return { z: c.z, out: segOff(c.x, c.z) + w / 2 - LANE_EDGE };
      }).filter(x => inCap(x.z) && x.out > -0.5).map(x => x.out);
      expect(reach.length).toBeGreaterThan(4);
      expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThan(0.1);
    }
  });
  it('her ring stops at each sector\'s reach: in a sector a wall cuts at 4 m, nothing paints past 4 m', () => {
    // 96 rays; rays 20..39 reach 4.0 m (between two rays the limit is the smaller): the sector 20..40 is limited to 4.
    const reach = Array.from({ length: 96 }, (_, k) => (k >= 20 && k < 40 ? 4 : 8));
    for (const time of [0.85, 0.95, 1.05, 1.2]) {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(ring({ reach }) as never, flatGround); tell.draw(time, 0, camera, batch);
      let inSector = 0;
      for (const s of stamps) {
        if (!isGround(s.m)) continue;
        const c = new T.Vector3().setFromMatrixPosition(s.m);
        const ang = ((Math.atan2(c.z, c.x) / (2 * Math.PI) + 1) % 1) * 96;
        if (ang < 23 || ang > 37) continue; // well inside it (the GPU clips stamps at the sector's sides)
        inSector++;
        for (const p of corners(s.m)) expect(Math.hypot(p.x, p.z), `t ${time}`).toBeLessThanOrEqual(4 + 1e-6);
      }
      expect(inSector).toBeGreaterThan(0);
    }
  });
});

describe('fire tell: cost', () => {
  it('a ring that walls clip costs no more than the cap (192 stamps), whatever the walls', () => {
    const rays = (f: (k: number) => number) => Array.from({ length: 96 }, (_, k) => f(k));
    for (const reach of [undefined, rays(k => (k > 10 && k < 30 ? 3 : 8)), rays(k => (k % 12 < 2 ? 3 + (k % 5) : 8)),
      rays(k => 3 + 5 * Math.abs(Math.sin(k * 0.7))), rays(k => (k % 2 ? 2 : 8))]) {
      let peak = 0;
      for (let tick = 0; tick < 96; tick++) {
        const tell = new FireTell(), { stamps, batch } = recorder();
        tell.start(ring(reach ? { reach } : {}) as never, flatGround); tell.draw(tick / 60, 0, camera, batch);
        peak = Math.max(peak, stamps.length);
      }
      expect(peak).toBeLessThanOrEqual(192);
    }
  });
  it('one ring drawn on every tick as it closes (walls cutting in and clearing) stays within the cap on every frame', () => {
    const rays = (f: (k: number) => number) => Array.from({ length: 96 }, (_, k) => f(k));
    for (const reach of [rays(k => (k > 10 && k < 30 ? 3 : 8)), rays(k => (k % 12 < 2 ? 3 + (k % 5) : 8)),
      rays(k => 3 + 5 * Math.abs(Math.sin(k * 0.7))), rays(k => (k % 2 ? 2 : 8)), rays(k => (k < 48 ? 5 : 8)),
      // Walls that split edges, so a piece is dark while its neighbour is live, then all clear (a stale run doubled them).
      rays(k => (k % 3 === 0 ? 4 : 8)), rays(k => 4 + (k % 7) * 0.6),
      rays(k => [8, 6.3, 5.1, 4.4, 4.0, 5.5, 7.2, 8, 8, 3.6, 3.9, 8][k % 12])]) {
      const tell = new FireTell();
      tell.start(ring({ reach }) as never, flatGround);
      let peak = 0;
      for (let tick = 0; tick < 96; tick++) {
        const { stamps, batch } = recorder();
        tell.draw(tick / 60, 0, camera, batch);
        peak = Math.max(peak, stamps.length);
      }
      expect(peak).toBeLessThanOrEqual(192);
    }
  });
});

describe('fire tell: deep water', () => {
  // Water 0.4 m deep for x > 2 (her fire does no damage in water deeper than 5 cm); a 1 cm film for x < -6.
  const water = (x: number) => (x > 2 ? 0.4 : x < -6 ? 0.01 : NaN);
  const gold = new T.Color('#ffbd42'), scarlet = new T.Color('#e3310b');
  const burning = (s: { color: T.Color }) => same(s.color, gold) || same(s.color, scarlet);
  it('her ring draws no burning band over deep water (a dark broken line and steam), and burns on a shallow film', () => {
    const tell = new FireTell(), { stamps, batch } = recorder();
    tell.start(ring({ radius: 8 }) as never, flatGround, false, water); tell.draw(0.2, 0, camera, batch);
    const at = (s: { m: T.Matrix4 }) => new T.Vector3().setFromMatrixPosition(s.m);
    expect(stamps.filter(s => burning(s) && at(s).x > 3.2)).toHaveLength(0);
    expect(stamps.filter(s => s.tile === Stamp.Mist && at(s).x > 2)).not.toHaveLength(0); // steam
    expect(stamps.filter(s => burning(s) && at(s).x < -6.5)).not.toHaveLength(0); // a film is not deep: it burns
  });
  it('her lane over deep water is quenched; the Shogun\'s flat-ended lane (no wet veto) still burns there', () => {
    const across = (flat: boolean) => {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start({ ownerId: 7, kind: 'fireLine', a: { x: -10, y: 0, z: 0 }, b: { x: 12, y: 0, z: 0 }, halfWidth: 1, duration: 0.5, startTime: 0 } as never, flatGround, flat, water);
      tell.draw(0.45, 0, camera, batch);
      return stamps.filter(s => burning(s) && new T.Vector3().setFromMatrixPosition(s.m).x > 4).length;
    };
    expect(across(false)).toBe(0);
    expect(across(true)).toBeGreaterThan(5);
  });
});

describe('fire tell: her lane\'s seep and water', () => {
  it('no seep is laid across a narrow deep channel that runs between two dry edge samples', () => {
    const water = (_x: number, zz: number) => (zz > 11.5 && zz < 12.3 ? 0.4 : NaN);
    const tell = new FireTell(), { stamps, batch } = recorder();
    tell.start(lane() as never, flatGround, false, water); tell.draw(0.4, 0, camera, batch);
    const seeps = stamps.filter(s => s.tile === Stamp.Stroke && isGround(s.m)).filter(s => {
      const c = new T.Vector3().setFromMatrixPosition(s.m);
      return segOff(c.x, c.z) < LANE_EDGE - 0.35; // well inside the lane: the seep, not the edge strokes
    });
    expect(seeps.length).toBeGreaterThan(4);
    for (const s of seeps) {
      const zs = corners(s.m).map(p => p.z);
      expect(Math.max(...zs) < 11.5 || Math.min(...zs) > 12.3, `seep over z ${Math.min(...zs).toFixed(1)}..${Math.max(...zs).toFixed(1)}`).toBe(true);
    }
  });
});

describe('fire tell: her lane\'s warning builds', () => {
  it('ink seeps in from its edges toward the axis, embers gather, and it brightens just before it lights', () => {
    const frame = (time: number) => {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(lane() as never, flatGround); tell.draw(time, 0, camera, batch);
      return stamps;
    };
    // The seep: band stamps lying inside the lane (centre well in from its edge); how far in they reach.
    // (Mid-lane: its ends light first.)
    const seepDepth = (stamps: ReturnType<typeof frame>) => Math.max(0, ...stamps.filter(s => s.tile === Stamp.Stroke).map(s => {
      const p = new T.Vector3().setFromMatrixPosition(s.m), half = new T.Vector3().setFromMatrixColumn(s.m, 1).length() / 2;
      if (p.z < 8 || p.z > 18) return 0;
      const inward = LANE_EDGE - segOff(p.x, p.z);
      return inward > 0.1 ? inward + half : 0;
    }));
    const early = frame(0.03), mid = frame(0.25), late = frame(0.47);
    expect(seepDepth(mid)).toBeGreaterThan(seepDepth(early) + 0.3);
    const embers = (s: ReturnType<typeof frame>) => s.filter(x => x.tile === Stamp.Bead).length;
    expect(embers(late)).toBeGreaterThan(embers(early));
    // Brighter at the end: the gold accent is wider just before ignition.
    const accent = (s: ReturnType<typeof frame>) => Math.max(0, ...s.filter(x => same(x.color, new T.Color('#ffbd42')) && x.tile === Stamp.Stroke)
      .map(x => new T.Vector3().setFromMatrixColumn(x.m, 1).length()));
    expect(accent(late)).toBeGreaterThan(accent(mid));
  });
});

describe('fire tell: warning before it can hurt, then lit (dangerStart); low fire looks low (hurtHeight)', () => {
  const scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
  const warm = (c: T.Color) => {
    // On the scarlet → orange line: the colour of fire that burns.
    const k = (c.g - scarlet.g) / (orange.g - scarlet.g), on = scarlet.clone().lerp(orange, Math.min(1, Math.max(0, k)));
    return k >= -0.05 && k <= 1.05 && Math.abs(c.r - on.r) + Math.abs(c.g - on.g) + Math.abs(c.b - on.b) < 0.05;
  };
  const armedRing = { ...ring(), duration: 2.3, dangerStart: 0.7, hurtHeight: 0.6 };
  const frame = (tell: object, time: number) => {
    const t = new FireTell(), { stamps, batch } = recorder();
    t.start(tell as never, flatGround); t.draw(time, 0, camera, batch);
    return stamps;
  };
  const radii = (s: ReturnType<typeof frame>) => s.filter(x => isGround(x.m) && x.tile === Stamp.Stroke).map(x => Math.hypot(x.m.elements[12], x.m.elements[14]));
  // Every stamp with its wedge clip (the batch keeps only what lies in [start, start + span) round (x, z); span 0: all).
  const clipped = (tell: object, time: number) => {
    const st: { m: T.Matrix4; color: T.Color; tile: number; x: number; z: number; start: number; span: number; exact: boolean }[] = [];
    const batch = { addClipped: (m: T.Matrix4, color: T.Color, _a: number, tile: number, x: number, z: number, start: number, span: number, exact = false) => {
      st.push({ m: m.clone(), color: color.clone(), tile, x, z, start, span, exact }); return 0; } } as unknown as Batch;
    const t = new FireTell(); t.start(tell as never, flatGround); t.draw(time, 0, camera, batch);
    return st;
  };
  /** THE STAMP SHADER'S OWN PREDICATE (ink.ts): signed distances to the wedge's two rays, with its pixel margin — here
   *  2 cm, about a pixel of the ground from the chase camera — on both, unless the clip is exact (none). */
  const PIXEL = 0.02;
  const inClip = (q: { x: number; z: number; start: number; span: number; exact?: boolean }, px: number, pz: number) => {
    if (!(q.span > 0) || q.span >= Math.PI * 2) return true;
    const rx = px - q.x, rz = pz - q.z, m = q.exact ? 0 : PIXEL;
    const fromStart = Math.cos(q.start) * rz - Math.sin(q.start) * rx, toEnd = Math.cos(q.start + q.span) * rz - Math.sin(q.start + q.span) * rx;
    return q.span <= Math.PI ? fromStart >= m && toEnd <= -m : !(toEnd > -m && fromStart < m);
  };
  const fillC = new T.Color('#a3241a');
  /** Whether (x, z) lies under the solid body of a warning-fill stamp, inside its clip. */
  const underWarning = (st: ReturnType<typeof clipped>, x: number, z: number) => st.some(q => {
    if (!same(q.color, fillC) || !inClip(q, x, z)) return false;
    const local = new T.Vector3(x, q.m.elements[13], z).applyMatrix4(q.m.clone().invert());
    if (q.tile === Stamp.Spill) return Math.hypot(local.x, local.y) <= 0.4;
    if (q.tile === Stamp.Stroke) return Math.abs(local.x) <= 0.5 && Math.abs(local.y) <= 0.5 * STROKE_BODY; // (band segments meet at their feathered ends)
    return false;
  });
  /** The mechanics' reach that way: strictly between rays k and k + 1, min(reach[k], reach[k + 1]). */
  const reachAt = (reach: number[], a: number) => {
    const n = reach.length, k = Math.floor((((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2 / n)) % n;
    return Math.min(reach[k], reach[(k + 1) % n]);
  };
  const walls = [
    Array.from({ length: 96 }, (_, k) => (k === 0 ? 2 : 8)), // the reviewer's case: one ray of 96 at 2 m
    Array.from({ length: 96 }, (_, k) => (k > 10 && k < 30 ? 3 : 8)),
    Array.from({ length: 96 }, (_, k) => [8, 6.3, 5.1, 4.4, 4.0, 5.5, 7.2, 8, 8, 3.6, 3.9, 8][k % 12]),
  ];
  it('her ring\'s warning marks EVERY point it can reach, each way out to that way\'s own reach (a wall never unmarks its neighbours)', () => {
    for (const reach of walls) {
      const st = clipped({ ...armedRing, reach }, 0.35);
      for (let r = 0.15; r <= 8.7; r += 0.25) for (let d = 0.6; d < 360; d += 1.3) {
        const a = d * Math.PI / 180;
        if (r > reachAt(reach, a) - 0.04) continue; // it never hurts there
        const x = r * Math.cos(a), z = r * Math.sin(a);
        expect(underWarning(st, x, z), `unmarked at ${r.toFixed(2)} m, ${d.toFixed(1)}° (reach ${reachAt(reach, a)})`).toBe(true);
      }
    }
  });
  it('her ring\'s warning leaves no seam at its fill strokes\' joins under the real shader (its pixel margin): every reach 8 m', () => {
    const reach = Array.from({ length: 96 }, () => 8);
    const st = clipped({ ...armedRing, reach }, 0.35);
    const joins = [...new Set(st.filter(q => q.tile === Stamp.Stroke && same(q.color, fillC) && q.span > 0 && q.span < Math.PI).map(q => +q.start.toFixed(6)))];
    expect(joins.length).toBeGreaterThan(20);
    for (const j of joins) for (const r of [1, 2, 4, 6, 7.5]) for (const off of [-0.1, -0.02, 0.02, 0.1]) {
      const a = j + (off * Math.PI) / 180, x = r * Math.cos(a), z = r * Math.sin(a);
      expect(underWarning(st, x, z), `seam at ${(j * 180 / Math.PI).toFixed(2)}° ${off > 0 ? '+' : ''}${off}°, ${r} m`).toBe(true);
    }
  });
  it('her ring\'s warning paints nothing past a wall: every bit of its fill lies within that way\'s reach', () => {
    for (const reach of walls) {
      const st = clipped({ ...armedRing, reach }, 0.35).filter(q => same(q.color, fillC));
      for (const q of st) for (let u = -0.5; u <= 0.5; u += 0.05) for (let v = -0.5; v <= 0.5; v += 0.05) {
        if (q.tile === Stamp.Spill && Math.hypot(u, v) > 0.45) continue; // (the blot's round body)
        if (q.tile === Stamp.Stroke && Math.abs(v) > 0.5 * STROKE_BODY) continue; // (its body; transparent beyond)
        const p = new T.Vector3(u, v, 0).applyMatrix4(q.m);
        if (!inClip(q, p.x, p.z)) continue;
        const a = Math.atan2(p.z, p.x), lim = Math.max(reachAt(reach, a - 1e-4), reachAt(reach, a + 1e-4));
        expect(Math.hypot(p.x, p.z), `past the wall at ${(a * 180 / Math.PI).toFixed(1)}°`).toBeLessThanOrEqual(lim + 0.01);
      }
    }
  });
  it('her ring\'s warning stays within the cap (192 stamps) through its whole warning, whatever the walls', () => {
    const rays = (f: (k: number) => number) => Array.from({ length: 96 }, (_, k) => f(k));
    for (const reach of [...walls, rays(k => (k % 2 ? 2 : 8)), rays(k => 4 + (k % 7) * 0.6), rays(k => 3 + 5 * Math.abs(Math.sin(k * 0.7))), rays(k => (k % 3 === 0 ? 4 : 8))]) {
      let peak = 0;
      for (let tick = 0; tick < 42; tick++) peak = Math.max(peak, clipped({ ...armedRing, reach }, tick / 60).length);
      expect(peak).toBeLessThanOrEqual(192);
    }
  });
  it('announced (litEvent + tellId) WITHOUT startTime: never lit on its own, however long; lit on lit()', () => {
    const ann = { ...armedRing, litEvent: true, tellId: 3 } as Record<string, unknown>;
    delete ann.startTime;
    const t = new FireTell(); t.start(ann as never, flatGround);
    for (let tick = 0; tick < 120; tick++) {
      const { stamps, batch } = recorder(); t.draw(tick / 60, 1 / 60, camera, batch);
      expect(stamps.filter(x => warm(x.color)), `tick ${tick}`).toHaveLength(0);
    }
    t.lit(2);
    const { stamps, batch } = recorder(); t.draw(2 + 1 / 60, 1 / 60, camera, batch);
    expect(stamps.filter(x => warm(x.color)).length).toBeGreaterThan(20);
  });
  it('a lit ring is painted burning THROUGH its closing tick (the mechanics still hurt on it): its centre disc covered at its end, gone a tick later', () => {
    const red = new T.Color('#e3310b');
    /** Burning paint over the disc it hurts (its centre, and round it out to 0.7 m): a scarlet stroke's body there. */
    const centreBurning = (st: ReturnType<typeof recorder>['stamps']) => [[0.05, 0.05], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].every(([x, z]) => st.some(q => {
      if (!same(q.color, red) || q.tile !== Stamp.Stroke || !isGround(q.m)) return false;
      const local = new T.Vector3(x, q.m.elements[13], z).applyMatrix4(q.m.clone().invert());
      return Math.abs(local.x) <= 0.3 && Math.abs(local.y) <= 0.5 * STROKE_BODY;
    }));
    // By the clock: lit at 0.7, its end (2.3) is its closing tick.
    for (const time of [2.25, 2.3]) {
      const t = new FireTell(), { stamps, batch } = recorder();
      t.start(armedRing as never, flatGround); t.draw(time, 0, camera, batch);
      expect(centreBurning(stamps), `clock, at ${time}`).toBe(true);
    }
    { const t = new FireTell(), { stamps, batch } = recorder(); t.start(armedRing as never, flatGround); t.draw(2.3 + 1 / 60, 0, camera, batch); expect(stamps).toHaveLength(0); }
    // Announced (the reviewer's repro: lit on its event, its closing 1.6 s later): the same.
    const t = new FireTell(); t.start({ ...armedRing, litEvent: true, tellId: 9 } as never, flatGround);
    for (const time of [1, 2, 3]) t.draw(time, 0, camera, recorder().batch);
    t.lit(3.983);
    t.ended(); // its owner's groundTellEnd, in the closing step
    { const { stamps, batch } = recorder(); t.draw(3.983 + 1.6, 0, camera, batch); expect(centreBurning(stamps), 'announced, its closing tick').toBe(true); }
    { const { stamps, batch } = recorder(); t.draw(3.983 + 1.6 + 1 / 60, 0, camera, batch); expect(stamps).toHaveLength(0); }
  });
  it('the reviewer\'s hit-stop repro: an announced lit ring is painted until its owner\'s groundTellEnd (never expired by this clock): still burning on the frame after a last damaging step that started past its nominal end; gone the frame after its end', () => {
    const red = new T.Color('#e3310b');
    const centreBurning = (st: ReturnType<typeof recorder>['stamps']) => st.some(x => (warm(x.color) || same(x.color, red)) && isGround(x.m));
    const t = new FireTell(); t.start({ ...armedRing, litEvent: true, tellId: 9 } as never, flatGround);
    for (const time of [1, 2, 3, 4]) t.draw(time, 0, camera, recorder().batch);
    t.lit(4.033333); // its nominal end: 4.033333 + 1.6 = 5.633333
    for (const time of [5.6, 5.633333, 5.64]) { const { stamps, batch } = recorder(); t.draw(time, 0, camera, batch); expect(centreBurning(stamps), `at ${time}`).toBe(true); }
    // A hit-stop shifted the steps: the last damaging one started at 5.640; its frame is at 5.656667, its end event in it.
    { const { stamps, batch } = recorder(); t.draw(5.656667, 0, camera, batch); expect(centreBurning(stamps), 'past its nominal end, not yet ended').toBe(true); }
    t.ended();
    { const { stamps, batch } = recorder(); t.draw(5.656667 + 1e-6, 0, camera, batch); expect(centreBurning(stamps), 'the frame carrying its end').toBe(true); }
    { const { stamps, batch } = recorder(); t.draw(5.673333, 0, camera, batch); expect(stamps).toHaveLength(0); }
    // No end event at all: a bounded fail-safe past its nominal end.
    const f = new FireTell(); f.start({ ...armedRing, litEvent: true, tellId: 10 } as never, flatGround); f.lit(4.033333);
    { const { stamps, batch } = recorder(); f.draw(5.633333 + 0.3, 0, camera, batch); expect(stamps).toHaveLength(0); }
  });
  it('the reviewer\'s wall repro: the closing disc is painted PER DIRECTION, each way out to its own reach (never capped at the shortest ray); nothing past any reach', () => {
    const red = new T.Color('#e3310b');
    // One short ray (0.669 m, east) and every other way open; half-width 1.1 (damage reaches radius + 1.1 on the closing tick).
    const reach = Array.from({ length: 96 }, (_, k) => (k === 0 ? 0.669 : 8));
    const tell = { ...armedRing, halfWidth: 1.1, reach, litEvent: true, tellId: 11 };
    const st: { m: T.Matrix4; color: T.Color; tile: number; x: number; z: number; start: number; span: number; exact: boolean }[] = [];
    const batch = { addClipped: (m: T.Matrix4, color: T.Color, _a: number, tile: number, x: number, z: number, start: number, span: number, exact = false) => {
      st.push({ m: m.clone(), color: color.clone(), tile, x, z, start, span, exact }); return 0; } } as unknown as Batch;
    const t = new FireTell(); t.start(tell as never, flatGround); t.draw(0.5, 0, camera, recorder().batch); t.lit(0.7);
    t.draw(0.7 + 1.6, 0, camera, batch); // its closing tick
    const painted = (x: number, z: number) => st.some(q => same(q.color, red) && inClip(q, x, z) && (() => {
      const local = new T.Vector3(x, q.m.elements[13], z).applyMatrix4(q.m.clone().invert());
      return q.tile === Stamp.Stroke && Math.abs(local.x) <= 0.5 && Math.abs(local.y) <= 0.5 * STROKE_BODY;
    })());
    expect(painted(-1.03, 0), 'his feet, 1.03 m west (open)').toBe(true);
    for (const d of [90, 135, 180, 225, 270]) for (const r of [0.3, 0.7, 1.0, 1.05]) {
      const a = d * Math.PI / 180; expect(painted(r * Math.cos(a), r * Math.sin(a)), `${d}° ${r} m`).toBe(true);
    }
    // Nothing of it past any direction's reach (the short ray's two intervals: 0.669 m).
    for (const q of st) if (same(q.color, red) && q.tile === Stamp.Stroke) for (let u = -0.5; u <= 0.5; u += 0.05) for (let v = -0.5 * STROKE_BODY; v <= 0.5 * STROKE_BODY; v += 0.05) {
      const p = new T.Vector3(u, v, 0).applyMatrix4(q.m);
      if (!inClip(q, p.x, p.z)) continue;
      const a = Math.atan2(p.z, p.x), lim = Math.max(reachAt(reach, a - 1e-4), reachAt(reach, a + 1e-4));
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(Math.min(lim, 1.1) + 0.01);
    }
  });
  it('announced WITHOUT startTime, on long render frames (250 ms): lit on the frame after its groundTellLit, its flare anchored to the event', () => {
    const ann = { ...lane(), dangerStart: 0.5, litEvent: true, tellId: 4 } as Record<string, unknown>;
    delete ann.startTime;
    const t = new FireTell(); t.start(ann as never, flatGround);
    for (const time of [0, 0.25, 0.5, 0.75]) {
      const { stamps, batch } = recorder(); t.draw(time, time ? 0.25 : 0, camera, batch);
      expect(stamps.filter(x => warm(x.color)), `at ${time}`).toHaveLength(0);
    }
    t.lit(1.0); // at the END of the next 250 ms interval
    const { stamps, batch } = recorder(); t.draw(1.0, 0.25, camera, batch);
    expect(stamps.filter(x => warm(x.color)).length).toBeGreaterThan(10); // that frame shows it lit
  });
  it('announced with startTime: its whole warning footprint holds until lit(), however late; it contracts from lit()', () => {
    const ann = { ...armedRing, litEvent: true, tellId: 3 };
    const t = new FireTell(); t.start(ann as never, flatGround);
    for (const time of [0.69, 1.0, 1.5]) {
      const { stamps, batch } = recorder(); t.draw(time, 0, camera, batch);
      const r = radii(stamps); expect(r.reduce((a, b) => a + b, 0) / r.length, `at ${time}`).toBeCloseTo(8, 0);
    }
    t.lit(1.5);
    const { stamps, batch } = recorder(); t.draw(1.5 + 0.8, 0, camera, batch);
    const r = radii(stamps); expect(r.reduce((a, b) => a + b, 0) / r.length).toBeCloseTo(4, 0); // halfway, 0.8 s after Lit
  });
  it('announced (litEvent): the warning holds past dangerStart until lit() and lights on it; lit late, it closes late by as much; dropped, it never lights', () => {
    const ann = { ...armedRing, litEvent: true, tellId: 3 };
    const t = new FireTell();
    t.start(ann as never, flatGround);
    for (const time of [0.69, 0.71, 0.9, 1.2]) {
      const { stamps, batch } = recorder(); t.draw(time, 0, camera, batch);
      expect(stamps.filter(x => warm(x.color)), `at ${time}`).toHaveLength(0);
      expect(t.warningAt(time)).toBe(true);
    }
    t.lit(1.25);
    { const { stamps, batch } = recorder(); t.draw(1.25, 0, camera, batch); expect(stamps.filter(x => warm(x.color)).length).toBeGreaterThan(20); }
    { const { stamps, batch } = recorder(); t.draw(1.25 + 0.8, 0, camera, batch);
      const r = radii(stamps); expect(r.reduce((a, b) => a + b, 0) / r.length).toBeCloseTo(4, 0); } // halfway closed 0.8 s after it lit
    const d = new FireTell(); d.start(ann as never, flatGround);
    d.drop(0.9, true); d.lit(1.0);
    { const { stamps, batch } = recorder(); d.draw(1.05, 0, camera, batch); expect(stamps.filter(x => warm(x.color))).toHaveLength(0); }
    // Without a tellId it cannot be announced: the clock, as before.
    const c = new FireTell(); c.start({ ...armedRing, litEvent: true } as never, flatGround);
    { const { stamps, batch } = recorder(); c.draw(0.75, 0, camera, batch); expect(stamps.filter(x => warm(x.color)).length).toBeGreaterThan(20); }
  });
  it('her ring\'s warning covers ALL the ground it will sweep: its whole disc, inside each way\'s wall, never past one', () => {
    const fill = new T.Color('#a3241a');
    const blots = (st: ReturnType<typeof frame>) => st.filter(x => x.tile === Stamp.Spill && same(x.color, fill)).map(x => ({
      x: x.m.elements[12], z: x.m.elements[14], size: new T.Vector3().setFromMatrixColumn(x.m, 0).length(), m: x.m }));
    for (const time of [0.02, 0.35, 0.68]) {
      const b = blots(frame(armedRing, time));
      expect(b.length).toBeGreaterThan(10);
      // Every point of the disc inside the band (to 7.2 m) lies under a blot's solid body (within 0.4 of its size).
      for (let r = 0.1; r <= 7.2; r += 0.3) for (let k = 0; k < 64; k++) {
        const a = k * Math.PI * 2 / 64, x = r * Math.cos(a), z = r * Math.sin(a);
        expect(b.some(q => Math.hypot(q.x - x, q.z - z) <= 0.4 * q.size + 1e-6), `uncovered at r ${r.toFixed(1)}, ${k}`).toBe(true);
      }
      expect(frame(armedRing, time).length).toBeLessThanOrEqual(192); // within the cap, interior included
    }
    expect(blots(frame(armedRing, 0.75))).toHaveLength(0); // lit: the warning's interior is gone
  });
  it('her ring warns at its starting radius (the exact band, oxblood, its edges brightening), with no fire, then burns and closes', () => {
    for (const time of [0.02, 0.35, 0.68]) {
      const s = frame(armedRing, time);
      expect(s.filter(x => x.tile === Stamp.Rise)).toHaveLength(0); // no flames
      expect(s.filter(x => warm(x.color))).toHaveLength(0); // no fire's orange
      const r = radii(s);
      expect(r.length).toBeGreaterThan(40);
      for (const d of r) expect(Math.abs(d - 8)).toBeLessThan(1.25); // on the band it will burn, at 8 m
    }
    const lit = frame(armedRing, 0.75);
    expect(lit.filter(x => warm(x.color)).length).toBeGreaterThan(20); // lit: it burns
    const mid = radii(frame(armedRing, 0.7 + 0.8));
    expect(mid.reduce((a, b) => a + b, 0) / mid.length).toBeCloseTo(4, 0); // closing over the 1.6 s after its warning
  });
  it('her lane warns (oxblood seeping in, no fire) until its dangerStart, then is lit', () => {
    const armed = { ...lane(), duration: 0.9, dangerStart: 0.5, hurtHeight: 0.6 };
    const warn = frame(armed, 0.3);
    expect(warn.filter(x => x.tile === Stamp.Rise)).toHaveLength(0);
    expect(warn.filter(x => warm(x.color))).toHaveLength(0);
    expect(frame(armed, 0.6).filter(x => warm(x.color)).length).toBeGreaterThan(20);
  });
  it('low fire: no flame on her ring or lane stands taller than it hurts (0.6 m)', () => {
    for (const [tell, times] of [[armedRing, [0.8, 1.2, 1.8, 2.2]], [{ ...lane(), duration: 0.9, dangerStart: 0.5, hurtHeight: 0.6 }, [0.6, 0.8]]] as const) {
      let flames = 0;
      for (const time of times) for (const x of frame(tell, time)) {
        if (x.tile !== Stamp.Rise) continue;
        flames++;
        const top = x.m.elements[13] + new T.Vector3().setFromMatrixColumn(x.m, 1).length() / 2;
        expect(top).toBeLessThanOrEqual(0.6 + 0.1);
      }
      expect(flames).toBeGreaterThan(4);
    }
  });
});

describe('fire tell: the moment it lights', () => {
  it('a tell lights at dangerStart exactly, never before (what is drawn lit is what hurts)', () => {
    const scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
    const warm = (c: T.Color) => {
      const k = (c.g - scarlet.g) / (orange.g - scarlet.g), on = scarlet.clone().lerp(orange, Math.min(1, Math.max(0, k)));
      return k >= -0.05 && k <= 1.05 && Math.abs(c.r - on.r) + Math.abs(c.g - on.g) + Math.abs(c.b - on.b) < 0.05;
    };
    for (const tell of [{ ...lane(), duration: 0.9, dangerStart: 0.5, hurtHeight: 0.6 }, { ...ring(), duration: 2.3, dangerStart: 0.7, hurtHeight: 0.6 }]) {
      const at = (time: number) => { const t = new FireTell(), { stamps, batch } = recorder(); t.start(tell as never, flatGround); t.draw(time, 0, camera, batch); return stamps.filter(s => warm(s.color)).length; };
      expect(at(tell.dangerStart - 0.001)).toBe(0);
      expect(at(tell.dangerStart)).toBeGreaterThan(10);
    }
  });
  it('her lane, whose tell ends the instant it lights (duration = dangerStart), still flares lit for a moment', () => {
    const scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
    const warm = (c: T.Color) => {
      const k = (c.g - scarlet.g) / (orange.g - scarlet.g), on = scarlet.clone().lerp(orange, Math.min(1, Math.max(0, k)));
      return k >= -0.05 && k <= 1.05 && Math.abs(c.r - on.r) + Math.abs(c.g - on.g) + Math.abs(c.b - on.b) < 0.05;
    };
    const at = (time: number) => {
      const t = new FireTell(), { stamps, batch } = recorder();
      t.start({ ...lane(), duration: 0.5, dangerStart: 0.5, hurtHeight: 0.6 } as never, flatGround); t.draw(time, 0, camera, batch);
      return stamps;
    };
    expect(at(0.3).filter(s => warm(s.color))).toHaveLength(0); // its warning
    // Lit at dangerStart EXACTLY (it was clamped to 98 % of duration: lit 10 ms before it could hurt).
    for (const early of [0.49, 0.499]) expect(at(early).filter(s => warm(s.color)), `at ${early}`).toHaveLength(0);
    expect(at(0.5).filter(s => warm(s.color)).length).toBeGreaterThan(10);
    expect(at(0.55).filter(s => warm(s.color)).length).toBeGreaterThan(10); // lit, at the moment it hurts
    expect(at(0.75)).toHaveLength(0); // then gone (its fire is the patches')
  });
});
