// R8 (Sol confirmation of c316abb): the standing area is the UNION of the supporting regions (overlapping trims count
// once), terrain is judged by heightfield cells / blocks in connected patches (no point-sample aliasing), the mantle
// rollback never ends above the move's start or on a living body (the crawl during a slide attack: mcrawl.test.ts).
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { TrainingDummy } from '../shared/testing/stubs';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const walls = (h: number) => [P(11_001, -3, -1, -10, -1.5, h, 90), P(11_002, 1.5, -1, -10, 3, h, 90)];
/** The reviewer's alley script ((b) + face +Z on 127–128, Space toward +X on 129): never tops; never standing up there. */
function play(level: (l: Level) => void, h: number) {
  const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level });
  let top = false;
  for (let i = 0; i < 320; i++) {
    const pressed: Action[] = [13, 24, 45, 66, 87, 100, 129].includes(i) ? ['jump'] : [];
    const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
    const yaw = i >= 129 ? Math.PI / 2 : i >= 127 ? 0 : i >= 88 ? -Math.PI / 2 : -0.7;
    r.step({ down, pressed, yaw });
    if (r.p.motor.grounded && r.p.pos.y > 4) expect(r.p.body.wallHistory.standTicks, `tick ${i}: standing up there (y ${r.p.pos.y.toFixed(3)})`).toBeLessThan(2);
    if (topped(r, h)) top = true;
  }
  return top;
}

describe('R8: overlapping supports count once', () => {
  const trims = () => [P(11_501, -1.5, 4.84, 23.11, -1.483, 5.05, 24.35), ...[4.69, 4.78, 4.87].map((t, k) => P(11_510 + k, -1.572, t - 0.02, 23.11, -1.452, t, 24.65))];
  for (const h of [7.5, 11.5])
    it(`the 1.7 cm rail + THREE stacked 12 cm trims (tops 4.69 / 4.78 / 4.87): never standing up there, never tops the ${h} m wall`, () => {
      expect(play(flatLevel([...walls(h), ...trims()]), h)).toBe(false);
    });
});

describe('R8: terrain by cells and connected patches', () => {
  it('a 5 mm heightfield with three thin diagonal ridges (x − z = −0.05 / 0 / +0.05 around the rail spot, tops 5.02 m): never standing up there, never tops 11.5 m', () => {
    const level = (l: Level) => {
      flatLevel(walls(11.5))(l);
      l.terrain = terrainFromFn(-2.5, 21.5, 0.005, 501, 701, (x, z) => {
        if (z < 22.7 || z > 23.9 || x < -1.5 || x > -0.9) return 0;
        const u = x + 1.455 - (z - 23.3);
        return [-0.05, 0, 0.05].some((c) => Math.abs(u - c) <= 0.004) ? 5.02 : 0;
      });
    };
    expect(play(level, 11.5)).toBe(false);
  });
});

describe('R8: the mantle rollback never ends above its start or on a living body', () => {
  /** The 6.4 m terrace (dynamic platform before an 8 m roof); `onLast` runs right before the completion step. */
  function lastTick(onLast: (r: Rig, start: { x: number; y: number; z: number }) => void) {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(11_601, -20, -1, 23, 20, 8, 29)]) });
    r.sim.physics.setDynamicSolids([P(11_602, -20, -1, 20, 20, 5, 23, { material: 'stone' as Solid['material'] })]);
    const m = r.p.body as unknown as { modeTime: number; mantleDur: number; mantlePath: { x: number; y: number; z: number }[] };
    let done = false;
    let after: { x: number; y: number; z: number } | null = null;
    let startY = 0;
    for (let i = 0; i < 240; i++) {
      if (done && after === null) after = { ...r.p.pos };
      if (!done && r.p.motor.mode === 'mantle' && m.modeTime + 1 / 60 >= m.mantleDur - 1e-9) {
        done = true;
        startY = m.mantlePath[0].y;
        onLast(r, { ...m.mantlePath[0] });
      }
      r.step({ yaw: 0, down: ['forward', 'sprint', ...(i === 80 || (i > 80 && i < 112) ? (['jump'] as Action[]) : [])], pressed: i === 80 ? ['jump'] : [] });
      expect(r.p.motor.grounded && r.p.pos.y > 7.9, `tick ${i}`).toBe(false);
    }
    expect(done).toBe(true);
    return { after: after!, startY, r };
  }
  const overlaps = (r: Rig, d: TrainingDummy) => Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z) < 0.7 - 1e-6 && Math.abs(r.p.pos.y - d.pos.y) < 1.7;
  it('platform removed before the completion tick with a living body at the move\'s start: back at or below the start, never inside the body', () => {
    let dummy: TrainingDummy | null = null;
    const o = lastTick((r, s) => {
      r.sim.physics.setDynamicSolids([]);
      dummy = new TrainingDummy({ id: 3801, pos: { ...s } });
      r.sim.add(dummy as unknown as Actor);
    });
    expect(o.after.y).toBeLessThanOrEqual(o.startY + 0.05);
    expect(overlaps(o.r, dummy!)).toBe(false);
  });
  it('a living body entering the landing on the final tick: the rejected RAISED destination rolls back to the approach side (not left up near it)', () => {
    const o = lastTick((r) => {
      const to = (r.p.body as unknown as { mantlePath: { x: number; y: number; z: number }[] }).mantlePath.at(-1)!;
      r.sim.add(new TrainingDummy({ id: 3802, pos: { ...to } }) as unknown as Actor);
    });
    expect(o.after.y, `after ${JSON.stringify(o.after)}`).toBeLessThanOrEqual(o.startY + 0.05);
  });
});
