// #470 round 6, the reviewer's (c): the Ronin's evade search never accepts a pose whose full footprint stands on a
// flagged slideTop chip (the shared `onCap` predicate inside blinkSpotOk, so the arrival re-check refuses it too).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { flatLevel } from '../player/kickkit';
import { rig } from '../player/testkit';
import { onCap } from '../shared/kinematics';
import { blinkSpotOk, findEvadePoint, type Blinker } from './blink';

describe('the Ronin evade search and a slideTop chip (#470)', () => {
  for (const flagged of [true, false])
    it(`the reviewer's (c): a radius-0.4 blinker at (0, 0.001, 3) evading from (0, 0.001, 6) at radius 3, a 0.5 mm chip under (0, 0.001, 0)${flagged ? ': (0, ·, 0) is refused, and whatever it picks is not on a cap' : ' UNFLAGGED: (0, ·, 0) accepted as before'}`, () => {
      const chip = { id: 7601, box: box3(0.11, -0.01, 0.06, 0.27, 0.0005, 0.22), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid;
      const r = rig({ x: 20, y: 0, z: 20 }, { level: flatLevel([chip]) });
      const ctx = r.sim.context(emptyInput(), FIXED_DT);
      const b: Blinker = { self: r.p, pos: { x: 0, y: 0.001, z: 3 }, yaw: Math.PI, radius: 0.4, height: 1.8, chest: 1.2, inArena: () => true, sameSide: () => true };
      expect(blinkSpotOk(ctx, b, { x: 0, y: 0.001, z: 0 })).toBe(!flagged); // (the arrival re-check: the same predicate)
      const p = findEvadePoint(ctx, b, { x: 0, y: 0.001, z: 6 }, [3]);
      if (flagged) {
        if (p) expect(onCap(r.sim.physics, p, 0.4, 1.8)).toBe(false);
      } else expect(p && Math.hypot(p.x, p.z)).toBeLessThan(1e-6);
    });
});
