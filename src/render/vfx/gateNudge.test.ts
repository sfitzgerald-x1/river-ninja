import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { GateNudge, NUDGE_FADE } from './gateNudge';
import type { Batch } from './ink';
import type { CharacterView } from '../../core/contract';

/** A batch that records every stamp (matrix, colour, alpha). */
function recorder() {
  const stamps: { m: T.Matrix4; color: T.Color; alpha: number }[] = [];
  const batch = { add: (m: T.Matrix4, color: T.Color, alpha: number) => { stamps.push({ m: m.clone(), color: color.clone(), alpha }); return 0; } };
  return { stamps, batch: batch as unknown as Batch };
}
const player = (hp = 5) => ({ kind: 'player', id: 1, pos: { x: 2, y: 30, z: 3 }, anim: 'idle', vel: { x: 0, y: 0, z: 0 }, height: 1.7, hp, grounded: true } as unknown as CharacterView);
const nudge = (dir: { x: number; y: number; z: number }) => ({ fortId: 3, actorId: 1, dir, minClear: 0.4 });
const draw = (g: GateNudge, time: number, views: readonly CharacterView[] = [player()]) => { const r = recorder(); g.draw(time, views, r.batch); return r.stamps; };
const ink = new T.Color('#1b1315');

describe('the door line\'s push, drawn: ink chevrons under his feet along the inward axis', () => {
  it('draws nothing without a nudge', () => {
    expect(draw(new GateNudge(), 1)).toHaveLength(0);
  });
  for (const dir of [{ x: 0, y: 0, z: 1 }, { x: -1, y: 0, z: 0 }, { x: 0.6, y: 0, z: -0.8 }]) {
    it(`while nudged along (${dir.x}, ${dir.z}): flat brush chevrons at his feet, pointing inward`, () => {
      const g = new GateNudge();
      g.push(nudge(dir), 1);
      const s = draw(g, 1.01);
      expect(s.length).toBeGreaterThan(4);
      const arms = s.filter(x => x.color.equals(ink));
      let left = 0, right = 0;
      for (const a of arms) {
        const at = new T.Vector3().setFromMatrixPosition(a.m);
        expect(Math.hypot(at.x - 2, at.z - 3)).toBeLessThan(1.2); // at his feet
        expect(Math.abs(at.y - 30.045)).toBeLessThan(0.01); // on the ground under him
        expect(Math.abs(new T.Vector3().setFromMatrixColumn(a.m, 2).normalize().y)).toBeGreaterThan(0.99); // laid flat
        // Each arm runs back from its chevron's tip (the chevron points along dir), left or right of the axis.
        const along = new T.Vector3().setFromMatrixColumn(a.m, 0).normalize();
        expect(along.x * dir.x + along.z * dir.z).toBeLessThan(-0.6);
        if (along.x * -dir.z + along.z * dir.x > 0) left++; else right++;
      }
      expect(left).toBeGreaterThan(0); expect(left).toBe(right);
    });
  }
  it('stays full while nudges arrive, fades after the last, and is gone within NUDGE_FADE s', () => {
    const g = new GateNudge();
    const peak = (s: ReturnType<typeof draw>) => Math.max(0, ...s.map(x => x.alpha));
    for (let k = 0; k < 6; k++) g.push(nudge({ x: 0, y: 0, z: 1 }), 1 + k / 60);
    const full = peak(draw(g, 1 + 5 / 60 + 0.005)), later = peak(draw(g, 1 + 5 / 60 + 0.12));
    expect(later).toBeLessThan(full);
    expect(draw(g, 1 + 5 / 60 + NUDGE_FADE + 0.01)).toHaveLength(0);
    expect(g.active(1 + 5 / 60 + NUDGE_FADE + 0.01)).toBe(0);
  });
  it('a nudge stamped a tick ahead of the frame (the game emits after the sim clock advances) shows on that frame', () => {
    const g = new GateNudge();
    for (let k = 1; k <= 13; k++) {
      g.push(nudge({ x: 0, y: 0, z: 1 }), 1 + (k + 1) / 60); // stamped sim.time + stepDt, after sim.step advanced it
      expect(draw(g, 1 + k / 60).length, `frame ${k}`).toBeGreaterThan(4); // drawn at the committed sim.time
    }
    expect(g.active(1 + 13 / 60)).toBe(1);
    // Far ahead is not a nudge in flight (a bad clock): nothing.
    const h = new GateNudge(); h.push(nudge({ x: 0, y: 0, z: 1 }), 2); expect(draw(h, 1)).toHaveLength(0);
  });
  it('draws nothing for a body that is gone or dead, and nothing once cleared', () => {
    const g = new GateNudge(); g.push(nudge({ x: 0, y: 0, z: 1 }), 1);
    expect(draw(g, 1.01, [])).toHaveLength(0);
    expect(draw(g, 1.01, [player(0)])).toHaveLength(0);
    g.clear(); expect(draw(g, 1.01)).toHaveLength(0);
  });
});
