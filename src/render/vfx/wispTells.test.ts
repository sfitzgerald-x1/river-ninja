import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { WISP_DROP, WISP_STAMPS, WispTells } from './wispTells';
import type { Batch } from './ink';
import type { GameEvents } from '../../core/contract';
import { PALETTE as P } from '../../core/palette';

/** A batch recording every stamp (matrix, colour, alpha). */
function recorder() {
  const stamps: { m: T.Matrix4; color: T.Color; alpha: number }[] = [];
  const batch = { add: (m: T.Matrix4, color: T.Color, alpha: number) => { stamps.push({ m: m.clone(), color: color.clone(), alpha }); return 0; } };
  return { stamps, batch: batch as unknown as Batch };
}
const v = (x: number, y: number, z: number) => ({ x, y, z });
const strike = (over: Partial<GameEvents['groundTell']> = {}): GameEvents['groundTell'] => ({
  ownerId: 41, kind: 'wispStrike', a: v(0, 0, 0), b: v(0, 0, 7.2), halfWidth: 0.35, radius: 1.5, halfAngleDeg: 20,
  duration: 1.0 + 0.25 + 1 / 60, dangerStart: 1.0, startTime: 10, tellId: 3, ...over,
});
const rise: GameEvents['groundTell'] = { ownerId: 52, kind: 'wispRise', a: v(3, 0, 2), radius: 1.0, duration: 1.2, startTime: 10, tellId: 8, dangerStart: 1.2 };
const draw = (w: WispTells, t: number) => { const r = recorder(); w.draw(t, r.batch); return r.stamps; };
const ink = new T.Color(P.ink);
const mist = new T.Color('#dfe9f2'), cold = new T.Color('#2f7fe0');
/** The four corners of a stamp (unit quad scaled by its matrix) in XZ. */
const corners = (m: T.Matrix4) => [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new T.Vector3(x, y, 0).applyMatrix4(m));

describe('the wisps\' tells', () => {
  it('a rise: a cold paper circle and slips, never a dark (hurt) edge, gone after its time', () => {
    const w = new WispTells(); w.start(rise, 0);
    const mid = draw(w, 10.8);
    expect(mid.length).toBeGreaterThan(20);
    expect(mid.some(s => s.color.equals(ink))).toBe(false); // nothing dark: it never hurts
    for (const s of mid) {
      const p = new T.Vector3().setFromMatrixPosition(s.m);
      expect(Math.hypot(p.x - 3, p.z - 2)).toBeLessThan(1.3);
      expect(s.color.b).toBeGreaterThanOrEqual(s.color.r); // cold: blue at least as strong as red
    }
    expect(draw(w, 10 + 1.2 + 0.2)).toHaveLength(0);
    expect(w.count).toBe(0);
  });

  it('a strike: the wedge shows from its first tick (the 0.5 s windup reads at once), the lane faint and edgeless', () => {
    const w = new WispTells(); w.start(strike(), 0);
    const first = draw(w, 10 + 1 / 60);
    const dark = first.filter(s => s.color.equals(ink));
    expect(dark.length).toBeGreaterThan(10); // the cut's rim and edges are already down
    for (const s of dark) expect(new T.Vector3().setFromMatrixPosition(s.m).z).toBeGreaterThan(7.2 - 0.1); // all at b
    const lane = first.filter(s => s.color.equals(mist));
    expect(lane.length).toBeGreaterThan(5);
    for (const s of lane) { expect(s.alpha).toBeLessThan(0.3); expect(new T.Vector3().setFromMatrixPosition(s.m).z).toBeLessThan(7.2); }
    expect(w.lit(41, 10.5)).toBe(false);
  });

  it('lights exactly at dangerStart in a vivid cold blue, then lifts off', () => {
    const w = new WispTells(); w.start(strike(), 0);
    const warn = draw(w, 10.99);
    expect(warn.some(s => s.color.equals(cold))).toBe(false);
    expect(w.lit(41, 10.99)).toBe(false); expect(w.lit(41, 11.0)).toBe(true);
    const lit = draw(w, 11.05);
    expect(lit.filter(s => s.color.equals(cold) && s.alpha > 0.5).length).toBeGreaterThan(15);
    expect(lit.some(s => s.color.equals(mist) && s.alpha > 0.01)).toBe(false); // the path is gone: only the cut
    expect(draw(w, 10 + 1.27 + 0.2)).toHaveLength(0);
  });

  for (const [ax, az, bx, bz, r, deg] of [[0, 0, 0, 7.2, 1.5, 20], [2, 1, -3, 6, 1.5, 20], [5, 5, 1, 2, 1.5, 20], [0, 0, 4, 0, 1.5, 20], [2, 1, -3, 6, 1.8, 60], [0, 0, 4, 0, 1.8, 60]] as const) {
    it(`every drawn stamp of the cut stays inside the real wedge (${r} m ± ${deg}°, a ${ax},${az} → b ${bx},${bz}), warning and lit`, () => {
      const w = new WispTells(); w.start(strike({ a: v(ax, 0, az), b: v(bx, 0, bz), radius: r, halfAngleDeg: deg }), 0);
      const yaw = Math.atan2(bx - ax, bz - az), half = (deg * Math.PI) / 180;
      for (const t of [10.3, 10.99, 11.02, 11.2]) {
        for (const s of draw(w, t)) {
          if (s.color.equals(mist)) continue; // the lane: its path, not the cut
          for (const c of corners(s.m)) {
            const dx = c.x - bx, dz = c.z - bz, d = Math.hypot(dx, dz);
            expect(d, `t ${t}`).toBeLessThanOrEqual(r + 0.02);
            if (d < 0.02) continue;
            let off = Math.atan2(dx, dz) - yaw; off = Math.atan2(Math.sin(off), Math.cos(off));
            // Inside the wedge: the perpendicular distance past an edge is at most 2 cm.
            expect(d * Math.sin(Math.max(0, Math.abs(off) - half)), `t ${t} corner off ${off.toFixed(3)} at ${d.toFixed(2)}`).toBeLessThanOrEqual(0.02);
          }
        }
      }
    });
  }

  it('a cancel before dangerStart fades the warning out, never lit; one for another tell, or after it ended, changes nothing', () => {
    const run = (cancelAt: number | null, tellId = 3) => {
      const w = new WispTells(); w.start(strike(), 0);
      draw(w, 10.4);
      if (cancelAt !== null) w.cancel(41, tellId, cancelAt);
      return { lit: w.lit(41, 11.05), at: draw(w, 11.05), after: draw(w, 10.4 + WISP_DROP + 0.02) };
    };
    const off = run(10.4);
    expect(off.lit).toBe(false); expect(off.at.some(s => s.color.equals(cold))).toBe(false); expect(off.after).toHaveLength(0);
    expect(run(10.4, 9).lit).toBe(true);
    expect(run(null).lit).toBe(true);
    // After the tell has ended a cancel changes nothing (there is nothing left to call off).
    const w = new WispTells(); w.start(strike(), 0); draw(w, 11.45); w.cancel(41, 3, 11.45); expect(draw(w, 11.45)).toHaveLength(0);
  });

  it('a cancel ON the ignition tick (killed before its cut was delivered): no lit stamp after that frame, no flash', () => {
    const white = new T.Color('#ffffff');
    // Sol's regressions: (a) at dangerStart exactly; (b) the first sim tick after an off-grid dangerStart; and a tick past
    // it (the event clock a tick ahead) and in the spacing hold.
    for (const [at, danger] of [[11.0, 1.0], [10 + 60 / 60, 0.9931], [11.0 + 1 / 60, 1.0], [11.1, 1.0]] as const) {
      const w = new WispTells(); w.start(strike({ dangerStart: danger }), 0);
      const before = draw(w, at); // that frame may already be lit
      expect(before.some(s => s.color.equals(cold))).toBe(true);
      w.cancel(41, 3, at);
      expect(w.lit(41, at)).toBe(false);
      for (const t of [at, at + 1 / 60, at + 0.1]) {
        const frame = draw(w, t);
        expect(frame.some(s => s.color.equals(cold) && s.alpha > 0.01), `${at} → ${t}: cold`).toBe(false);
        expect(frame.some(s => s.color.equals(white) && s.alpha > 0.01), `${at} → ${t}: flash`).toBe(false);
      }
      expect(draw(w, at + WISP_DROP + 0.02)).toHaveLength(0); // faded out
    }
  });

  it('a rise called off before it completes fades out where it is; one called off late, or another id, changes nothing', () => {
    const run = (cancelAt: number | null, tellId = 8) => {
      const w = new WispTells(); w.start(rise, 0);
      draw(w, 10.4);
      if (cancelAt !== null) w.cancel(52, tellId, cancelAt);
      return { mid: draw(w, 10.5).length, gone: draw(w, 10.4 + WISP_DROP + 0.02).length };
    };
    const off = run(10.4);
    expect(off.mid).toBeGreaterThan(0); expect(off.gone).toBe(0); // fading, then gone well before its 1.2 s
    expect(run(null).gone).toBeGreaterThan(0); expect(run(10.4, 99).gone).toBeGreaterThan(0);
  });

  it('two wisps up at once (one rising, one charging; two charges) each keep their own tell; a dead wisp\'s fades', () => {
    const w = new WispTells();
    w.start(rise, 0); w.start(strike(), 0); w.start(strike({ ownerId: 42, tellId: 7, a: v(10, 0, 0), b: v(10, 0, 6), startTime: 10.2 }), 0);
    expect(w.count).toBe(3);
    expect(w.lit(41, 11.05)).toBe(true); expect(w.lit(42, 11.05)).toBe(false); expect(w.lit(42, 11.25)).toBe(true);
    const r = recorder(); w.draw(10.5, r.batch, id => id === 42);
    w.draw(10.5 + WISP_DROP + 0.02, recorder().batch, id => id === 42);
    expect(w.lit(42, 11.25)).toBe(false);
  });

  it('allocates nothing per frame (fixed slots and buffers) and stays within its stamp budget', () => {
    const w = new WispTells();
    for (let i = 0; i < 4; i++) w.start({ ...rise, ownerId: 60 + i, a: v(i * 3, 0, 0) }, 0);
    for (let i = 0; i < 3; i++) w.start(strike({ ownerId: 70 + i, tellId: i, a: v(0, 0, i * 4), b: v(9.5, 0, i * 4) }), 0);
    let most = 0;
    for (let t = 10; t < 11.3; t += 1 / 60) most = Math.max(most, draw(w, t).length);
    expect(most).toBeLessThanOrEqual(WISP_STAMPS);
    const slots = w as unknown as { rises: unknown[]; strikes: unknown[] };
    expect(slots.rises.length).toBe(4); expect(slots.strikes.length).toBe(3);
  });
});
