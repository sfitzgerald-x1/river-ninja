// SUMMER SORCERER STREAM CROSSING + SEASON GROUND GUARD (Lead d4735fa5):
// In a battle with `acts`, for a sorcerer who has arrived in the open act (`arrivedInAct` or on-ground):
//   1. A place on the open act's ground (`onActiveGround(..., false)`) is NEVER closed by `farBank` (he crosses summer's 0.4 m stream).
//   2. A place off the open act's ground is closed (never leaves summer's ground at z=20.0 (summer/autumn edge) or toward autumn).
// Outside `acts` battles (Watch, graveyard, journey), `farBank` and `edge` stay bit-for-bit untouched.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf } from '../../core/math';
import { onActiveGround, setArrivedInAct } from '../shared/battle';
import { arena, at, flat, spawn } from './testkit';

const SUMMER_BOX = box3(-50, -2, -20, 50, 18, 20);
const AUTUMN_BOX = box3(-50, -2, 20, 50, 18, 50);
const STREAM = {
  id: 1,
  points: [{ x: 0.5, y: -25 }, { x: 0.5, y: 25 }],
  widths: [4.0, 4.0],
  surfaceY: [0.4, 0.4],
  flow: 1,
};

function streamLevel(withActs: boolean) {
  return flat({
    extra: {
      rivers: [STREAM],
      battles: [
        {
          groupId: 81,
          gap: 0.4,
          ground: [SUMMER_BOX],
          ...(withActs ? { strip: 4, acts: [{ ground: [SUMMER_BOX] }, { ground: [AUTUMN_BOX] }] } : {}),
        },
      ],
    },
  });
}

describe('summer sorcerer stream crossing & season ground guard (Lead d4735fa5)', { timeout: 60_000 }, () => {
  it('1. player west of 0.4 m stream at (45, 852), sorcerer east at (88, 852) in acts battle: crosses stream & warns within 8 s', () => {
    const lv = streamLevel(true);
    const w = arena([spawn(3105, at(8, 0, 0), -Math.PI / 2, { groupId: 81 })], at(-18, 0, 0), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    setArrivedInAct(w.sim.physics, 81, new Set([s.id]));
    w.step();
    w.alertAll();
    let minX = s.pos.x, firstWarn = -1;
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      if (s.pos.x < minX) minX = s.pos.x;
      if (s.debug().act === 'charge' && firstWarn < 0) firstWarn = w.sim.time;
    }
    console.log(`[seasonStream] 1. acts battle across 0.4 m stream: minX=${minX.toFixed(1)} (stream=0.5), firstWarn=${firstWarn.toFixed(2)}s (bar <= 8.0s)`);
    expect(minX, 'crosses west of stream (x < 68)').toBeLessThan(-2);
    expect(firstWarn, 'warns within 8 s after crossing').toBeGreaterThan(0);
    expect(firstWarn).toBeLessThanOrEqual(8.0);
  });

  it('2. never steps off summer active ground at stream, z=20.0 (summer/autumn edge) edge, or toward autumn', () => {
    const lv = streamLevel(true);
    const bat = lv.battles![0];
    const w = arena([spawn(3105, at(8, 0, 18.5), Math.PI, { groupId: 81 })], at(8, 0, 8.5), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    setArrivedInAct(w.sim.physics, 81, new Set([s.id]));
    w.step();
    w.alertAll();
    let outsideSteps = 0, maxZ = -Infinity;
    for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      w.step(scriptedInput(d > 2.5 ? ['forward', 'sprint'] : [], [], [], yaw));
      if (s.pos.z > maxZ) maxZ = s.pos.z;
      if (!onActiveGround(w.sim.physics, bat, s.pos.x, s.pos.z, undefined, false)) outsideSteps++;
    }
    console.log(`[seasonStream] 2. summer edge z=20.0 (summer/autumn edge) (25 s): maxZ=${maxZ.toFixed(2)}, outsideSteps=${outsideSteps}`);
    expect(outsideSteps, 'never leaves summer active ground').toBe(0);
  });

  it('3. non-acts battle keeps farBank intact (stays east of 0.4 m stream)', () => {
    const lv = streamLevel(false);
    const w = arena([spawn(3106, at(8, 0, 0), -Math.PI / 2, { groupId: 81 })], at(-18, 0, 0), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let minX = s.pos.x;
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.pos.x < minX) minX = s.pos.x;
    }
    console.log(`[seasonStream] 3. non-acts battle farBank: minX=${minX.toFixed(1)} (stream=0.5)`);
    expect(minX, 'non-acts battle still respects farBank (stays east of stream)').toBeGreaterThan(-1.5);
  });

  it('4. acts battle BEFORE runner marks arrivedInAct (e.g. summer sorcerer while spring is open): keeps farBank intact (Lead 3a1906a6)', () => {
    const lv = streamLevel(true);
    const w = arena([spawn(3107, at(8, 0, 0), -Math.PI / 2, { groupId: 81 })], at(-18, 0, 0), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    // Do NOT call setArrivedInAct -> arrivedInAct(physics, s) is false!
    w.step();
    w.alertAll();
    let minX = s.pos.x;
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.pos.x < minX) minX = s.pos.x;
    }
    console.log(`[seasonStream] 4. not-yet-arrived acts sorcerer: minX=${minX.toFixed(1)} (stream=0.5)`);
    expect(minX, 'before arrivedInAct, keeps farBank intact').toBeGreaterThan(-1.5);
  });
});
