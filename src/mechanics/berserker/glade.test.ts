// THE BERSERKER at the sakura glade's own stream (the real level): the stepping stones are no refuge and no cheaper place to
// stand, and a player who gets onto one while he winds up has baited his rush (the lead's rows, 2026-12-22).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { chooseLevel } from '../../game/registry';
import { BERSERKER as B } from './index';
import { alert, at, setup, spawn } from './testkit';

const level = await chooseLevel(new URLSearchParams('at=56,-269&yaw=0'));
const y0 = level.spawns.player.y;
/** The stones' middles, from the bank out (x, z). */
const STONES = level.solids.filter((s) => s.tag === 'stepping-stone' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - 53, (s.box.min.z + s.box.max.z) / 2 + 278) < 5).map((s) => at((s.box.min.x + s.box.max.x) / 2, s.box.max.y, (s.box.min.z + s.box.max.z) / 2)).sort((a, b) => b.z - a.z);

/** He starts 12 m off, alert; the player cannot die, stands at `p` and keeps his eyes on him. */
function face(x: number, z: number) {
  const w = setup([spawn(701, at(56, y0, -257))], at(x, y0, z), level);
  const ground = (px: number, pz: number) => at(px, w.sim.physics.groundHeight(px, pz, y0 + 1.5).y, pz);
  const b = w.berserkers()[0];
  Object.assign(b.pos, ground(56, -257));
  const hold = (p: Vec3) => {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, p);
    Object.assign(w.player.vel, at(0, 0, 0));
    (w.player as unknown as { yaw: number }).yaw = Math.atan2(b.pos.x - p.x, b.pos.z - p.z);
  };
  hold(ground(x, z));
  w.step();
  alert(w, b);
  return { w, b, hold, ground, hits: () => w.events('hit', (q) => q.targetId === w.player.id).length };
}

describe('the sakura glade', () => {
  it('no rush starts at a player on a stepping stone, who loses no fewer hearts a minute than at the cheapest open spot beside the stream', () => {
    const minute = (x: number, z: number) => {
      const f = face(x, z);
      const p = f.ground(x, z);
      f.w.run(60, () => f.hold(p));
      return { hits: f.hits(), rushes: f.b.stats.rush };
    };
    const open = [minute(56, -269), minute(54, -273), minute(58, -273)];
    const stones = STONES.map((s) => minute(s.x, s.z));
    console.log(`[glade] hits a minute: open ${open.map((o) => o.hits).join(', ')}; stones ${stones.map((o) => o.hits).join(', ')}`);
    expect(stones.length).toBe(5);
    expect(stones.map((s) => s.rushes)).toEqual([0, 0, 0, 0, 0]);
    expect(open.every((o) => o.rushes > 0)).toBe(true);
    expect(Math.min(...stones.map((s) => s.hits))).toBeGreaterThanOrEqual(Math.min(...open.map((o) => o.hits)));
  }, 60_000);

  it('the bait: onto the first stone while he winds up, and the rush ends at the bank without a hit; he recovers for its full time', () => {
    const { w, b, hold, ground, hits } = face(55, -273.6);
    const bank = ground(55, -273.6);
    const until = (ok: () => boolean, p: Vec3): number => {
      for (let t = 0; t < 5; t += FIXED_DT) {
        if (ok()) return t;
        hold(p);
        w.step();
      }
      throw new Error('never happened');
    };
    until(() => b.debug().attack === 'rush' && b.debug().action === 'tell', bank);
    w.run(0.2, () => hold(bank));
    const stone = STONES[1];
    until(() => b.debug().action === 'rush', stone);
    until(() => b.debug().action !== 'rush', stone);
    expect(b.debug().action).toBe('recover');
    expect(distXZ(b.pos, stone)).toBeGreaterThan(0.95);
    expect(until(() => b.debug().action !== 'recover', stone)).toBeCloseTo(B.rush.recover, 1);
    expect(hits()).toBe(0);
  });
});
