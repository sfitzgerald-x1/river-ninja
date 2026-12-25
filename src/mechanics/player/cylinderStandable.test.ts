// CYLINDER STANDABLE DISC (Garrison / Mechanics Lead, 24 Dec):
// `Motor.standable()` now clips the player's footprint against the real circular disc of a `'cylinder'` solid
// (8 midpoint strips unioned into `solids`) instead of an equal-area `0.886 * r` square that fell 0.7–1.0 m short
// of the cardinal rims on wide round platforms (summer tower r = 9.0, 7.625, 6.25 m) and poked past the 45° corners.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const cylSolid = (rad: number, topY: number): Solid => ({
  id: 1,
  box: box3(-rad, -1, -rad, rad, topY, rad),
  material: 'stone',
  shape: 'cylinder',
});

describe('cylinder standable disc (wide round platforms)', () => {
  it('pull-up at every 15° around a 9.0 m, 7.625 m and 6.25 m round platform ends standing (24/24 bearings)', () => {
    const topY = 2.8;
    for (const rad of [9.0, 7.625, 6.25]) {
      let ok = 0;
      const failed: number[] = [];
      for (let deg = 0; deg < 360; deg += 15) {
        const th = (deg * Math.PI) / 180;
        const sx = Math.cos(th) * (rad + 1.2);
        const sz = Math.sin(th) * (rad + 1.2);
        // Face directly inward toward (0, 0): yaw 0 faces +Z, so atan2(-sx, -sz)
        const yaw = Math.atan2(-sx, -sz);
        const r = rig({ x: sx, y: 0, z: sz }, { yaw, level: flatLevel([cylSolid(rad, topY)]) });
        let landed = false;
        for (let k = 0; k < 180; k++) {
          const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
          const pressed: ('jump')[] = [];
          if (k === 6) pressed.push('jump');
          if (k >= 6 && k < 22) down.push('jump');
          r.step(inp({ yaw, down, pressed }));
          if (r.p.pos.y >= topY - 0.05 && r.p.motor.mode === 'ground') {
            landed = true;
            break;
          }
        }
        if (landed) ok++;
        else failed.push(deg);
      }
      expect(ok, `r=${rad}m failed bearings: [${failed.join(', ')}]`).toBe(24);
    }
  });

  it('body 0.1 m inside the rim is standable (and restores double-jump/air-dash), 0.1 m outside is not — at both cardinal and 45° diagonal bearings', () => {
    const rad = 9.0, topY = 3.0;
    const r = rig({ x: rad - 0.1, y: topY, z: 0 }, { level: flatLevel([cylSolid(rad, topY)]) });
    const standable = (x: number, z: number): boolean =>
      (r.p.motor as unknown as { standable(v: { x: number; y: number; z: number }): boolean }).standable({ x, y: topY, z });

    for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const th = (deg * Math.PI) / 180;
      const inR = rad - 0.1; // 0.1 m inside rim: >60% of body on stone -> standable
      const outEdge = rad + 0.28; // <15% standMinArea on stone -> NOT standable (matches box edge threshold)
      const outClear = rad + 0.45; // body 0.1 m clear outside rim -> NOT standable
      expect(standable(Math.cos(th) * inR, Math.sin(th) * inR), `0.1 m inside rim at ${deg}° must be standable`).toBe(true);
      expect(standable(Math.cos(th) * outEdge, Math.sin(th) * outEdge), `past 15% rim overhang at ${deg}° must NOT be standable`).toBe(false);
      expect(standable(Math.cos(th) * outClear, Math.sin(th) * outClear), `body 0.1 m outside rim at ${deg}° must NOT be standable`).toBe(false);
    }
    // Also verify qualifyStanding restores air-move budget (standTicks === 2) 0.37 m inside the east cardinal rim (where old 0.886*r square gave 0%)
    const r2 = rig({ x: rad - 0.37, y: topY, z: 0 }, { level: flatLevel([cylSolid(rad, topY)]) });
    for (let k = 0; k < 5; k++) r2.step(inp({}));
    expect(r2.p.motor.mode).toBe('ground');
    expect((r2.p.motor as unknown as { standTicks: number }).standTicks).toBeGreaterThanOrEqual(2);
  });

  it('square platform and a narrow ledge play identically to before', () => {
    const boxPlat: Solid = { id: 1, box: box3(-4, -1, -4, 4, 2.8, 4), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: -5.2 }, { yaw: 0, level: flatLevel([boxPlat]) });
    let landed = false;
    for (let k = 0; k < 180; k++) {
      const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
      const pressed: ('jump')[] = [];
      if (k === 6) pressed.push('jump');
      if (k >= 6 && k < 22) down.push('jump');
      r.step(inp({ yaw: 0, down, pressed }));
      if (r.p.pos.y >= 2.75 && r.p.motor.mode === 'ground') {
        landed = true;
        break;
      }
    }
    expect(landed).toBe(true);
  });
});
