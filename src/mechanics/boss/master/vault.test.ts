// The master VAULTS a low solid only on the move (abilities v2 tree, decent seed 0, 54–60 s: pinned at a brazier's corner
// with the player standing beyond it, his steering's jump hopped him straight up, over and over — vy ≈ 10 m/s every
// ≈ 0.65 s — and an airborne master never commits, so he stood "ready" for 6 s).
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../../core/input';
import { at, engage, masterSpawn, setup, templeHall } from './testkit';

describe('the master vaults only on the move', () => {
  it('pinned at the brazier corner with the player standing 4 m beyond it: no take-off in place over 4 s, and he leaves the corner', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    const start = { ...m.pos };
    let inPlace = 0;
    let airborne = 0;
    let wasUp = false;
    for (let i = 0; i < 240; i++) {
      w.step(emptyInput());
      const up = m.pos.y > 0.05;
      if (up) airborne++;
      if (up && !wasUp && Math.hypot(m.vel.x, m.vel.z) < 0.5) inPlace++;
      wasUp = up;
    }
    const left = Math.hypot(m.pos.x - start.x, m.pos.z - start.z);
    console.log(`[vault] take-offs in place ${inPlace}, airborne frames ${airborne} of 240, left the corner by ${left.toFixed(2)} m`);
    expect(inPlace).toBe(0);
    expect(left).toBeGreaterThan(1); // he is not pinned there: he goes round (or over) the brazier
  });

  it('(with the footwork) he WALKS ROUND the brazier: within 3 s of the engage beat he is within 2 m of the player, and his first attack is a real one, started within 6 s', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    let firstTell = -1;
    let tellDist = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === m.id && firstTell < 0) {
        firstTell = w.sim.time;
        tellDist = Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z);
      }
    });
    const t0 = w.sim.time;
    let closeAt = -1;
    for (let i = 0; i < 360; i++) {
      w.step(emptyInput());
      if (closeAt < 0 && Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z) < 2) closeAt = w.sim.time - t0;
    }
    console.log(`[vault] within 2 m at +${closeAt.toFixed(2)} s; first tell at +${(firstTell - t0).toFixed(2)} s from ${tellDist.toFixed(2)} m`);
    expect(closeAt).toBeGreaterThan(0);
    expect(closeAt).toBeLessThan(1.2 + 3 + 0.5); // the 1.2 s engage beat, then about 3 s round the brazier
    expect(firstTell).toBeGreaterThan(0);
    expect(firstTell - t0).toBeLessThan(6);
    expect(tellDist).toBeLessThan(3.5); // a real attack: not a chain swung into the brazier from 4 m
  });
});
