import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { FIRE_EDGE_SLACK, FireTell } from './fireTell';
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

describe('fire tell: ragged but honest edges', () => {
  it('her lane: nothing on the ground reaches past its edge by more than the slack, and its whole edge is inked', () => {
    for (const time of [0.02, 0.2, 0.35, 0.48]) {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(lane() as never, flatGround);
      tell.draw(time, 0, camera, batch);
      for (const s of stamps) if (isGround(s.m)) for (const c of corners(s.m)) expect(segOff(c.x, c.z)).toBeLessThanOrEqual(1.4 + FIRE_EDGE_SLACK + 1e-6);
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m);
      // The true edge (1.4 m from its axis, round both caps) lies under the ink base all the way round.
      for (let k = 0; k < 60; k++) {
        const z = 0.5 + 25 * k / 59;
        expect(covered(bases, 1.4, z) && covered(bases, -1.4, z), `side at z ${z.toFixed(1)}`).toBe(true);
      }
      for (let k = 0; k <= 12; k++) {
        const a = Math.PI * k / 12;
        expect(covered(bases, 1.4 * Math.cos(a), -1.4 * Math.sin(a)), `cap A ${k}`).toBe(true);
        expect(covered(bases, 1.4 * Math.cos(a), 26 + 1.4 * Math.sin(a)), `cap B ${k}`).toBe(true);
      }
    }
  });
  it('her ring: the 1.6 m band is inked edge to edge as it closes, and nothing on the ground strays past the slack', () => {
    for (const time of [0, 0.4, 0.8, 1.2]) {
      const tell = new FireTell(), { stamps, batch } = recorder();
      tell.start(ring() as never, flatGround);
      tell.draw(time, 0, camera, batch);
      const r = 8 * (1 - time / 1.6);
      for (const s of stamps) if (isGround(s.m)) for (const c of corners(s.m)) {
        const d = Math.hypot(c.x, c.z);
        expect(d).toBeLessThanOrEqual(r + 0.8 + FIRE_EDGE_SLACK + 1e-6);
      }
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m);
      for (let k = 0; k < 96; k++) {
        const a = 2 * Math.PI * k / 96;
        for (const d of [r - 0.8, r, r + 0.8]) if (d > 0.3) expect(covered(bases, d * Math.cos(a), d * Math.sin(a)), `r ${d.toFixed(2)} at ${k}`).toBe(true);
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
      const inward = 1.4 - segOff(p.x, p.z);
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
