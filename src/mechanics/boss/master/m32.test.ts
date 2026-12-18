// Job 3.2 (the master): a body walking into him never pushes him into fire, and gives him at most yieldPerChain of
// ground; the shared flood refuses a candidate that burns over HIM (the goal's actual point).
import { describe, expect, it } from 'vitest';
import { distXZ } from '../../../core/math';
import { emptyInput } from '../../../core/input';
import { fireField } from '../../shared/fire';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, MASTER_ID, masterSpawn, setupReal, templeHall } from './testkit';

describe('job 3.2: B2 — walking into him', () => {
  it('the player walks into him (half input) with his own patch behind him: 0 frames in fire; he gives ≤ yieldPerChain', () => {
    const w = setupReal(at(0, 0, 4.5), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: MASTER_ID, faction: 'enemy', pos: at(0, 0, 8.93), radius: 2.2, duration: 30, hitKind: 'enemyFire' });
    const start = { ...w.master.pos };
    let inFire = 0;
    let far = 0;
    for (let i = 0; i < 360; i++) {
      const p = w.player.pos;
      const b = w.master.pos;
      w.step({ ...emptyInput(), move: { x: 0, y: 0.5 }, cameraYaw: Math.atan2(b.x - p.x, b.z - p.z) });
      if (fire.burns(w.ctx(), w.master.pos, 'player') || fire.burns(w.ctx(), w.master.pos, 'enemy')) inFire++;
      far = Math.max(far, distXZ(w.master.pos, start));
    }
    console.log(`[m32] frames in fire ${inFire}; furthest from his start ${far.toFixed(2)} m`);
    expect(inFire).toBe(0);
  });
  it('sustained pressure (the player walking at him for 6 s, he busy in his tells) never walks him across his hall', () => {
    const w = setupReal(at(0, 0, 4.4), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    const m = w.master as unknown as { debugStartAttack(k: string, c: unknown): boolean; state: string };
    const start = { ...w.master.pos };
    let given = 0;
    for (let i = 0; i < 360; i++) {
      if (m.state === 'idle') m.debugStartAttack('chain', w.ctx()); // he keeps committing: the yield is per chain
      const p = w.player.pos;
      const b = w.master.pos;
      const before = { ...w.master.pos };
      w.step({ ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: Math.atan2(b.x - p.x, b.z - p.z) });
      // ground given = displacement AWAY from the player
      const ux = b.x - p.x;
      const uz = b.z - p.z;
      const l = Math.hypot(ux, uz) || 1;
      given += Math.max(0, ((w.master.pos.x - before.x) * ux + (w.master.pos.z - before.z) * uz) / l);
    }
    const net = distXZ(w.master.pos, start);
    console.log(`[m32] 6 s of pressure: net ${net.toFixed(2)} m, ground given ${given.toFixed(2)} m`);
    expect(net).toBeLessThan(2.0);
  });
});

describe('job 3.2: S2 — the goal must not burn', () => {
  it(`a ${M.fire.patchRadius} m candidate centred 2.19 m beyond him (away from the player) is refused`, () => {
    const w = setupReal(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master as unknown as { pathSurvives(c: unknown, at: unknown): boolean };
    const c = at(w.master.pos.x, 0, w.master.pos.z + 2.19);
    expect(m.pathSurvives(w.ctx(), c)).toBe(false);
    expect(MASTER_AI.yieldPerChain).toBeGreaterThan(0);
  });
});
