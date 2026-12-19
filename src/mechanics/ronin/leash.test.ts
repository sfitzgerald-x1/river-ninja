// THE LEASH (the Lead): his leash is the ENCLOSED fight area — the fort's bounds — not the court rectangle inset 2 m from
// his walls. A player fighting along the inside of his walls never starts it; a player beyond the walls still resets him
// as before. In his REAL shrine (buildAscent), no ward (main's shrine: the fallen gaps are open).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { shrineArena } from './bots';
import { engage, setupReal } from './testkit';

/** Engage him, then hold the (unkillable) player at `at` for `seconds`: the bossDisengaged events while he lives. */
function holdAt(at: (l: Level) => Vec3, seconds: number): { resets: number; engaged: boolean } {
  const a = shrineArena(1);
  const level = a.level();
  const w = setupReal(a.spawns(level), a.start(level, { range: (lo: number) => lo } as never), level, 0);
  w.step();
  engage(w);
  let resets = 0;
  w.sim.events.on('bossDisengaged', () => {
    if (w.player.alive()) resets++;
  });
  const hp = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const p = at(level);
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    hp.hp = hp.max; // (the test holds him alive: only the leash may end the fight)
    w.player.pos.x = p.x;
    w.player.pos.z = p.z;
    w.step();
  }
  return { resets, engaged: !!(w.ronin as unknown as { engaged: boolean }).engaged };
}
const fortOf = (l: Level) => l.forts!.find((f) => f.id === l.spawns.enemies.find((e) => e.boss === 'hollowRonin')!.fortId)!;

describe('the Ronin leash is his enclosure, not the court rectangle', () => {
  it('a player in the 2 m strip along the inside of his west wall (outside the court rectangle) for 10 s: no reset', { timeout: 120_000 }, () => {
    const r = holdAt((l) => {
      const f = fortOf(l);
      return { x: f.courtyard.min.x - 1, y: 0, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    }, 10);
    expect(r.resets).toBe(0);
    expect(r.engaged).toBe(true);
  });
  it('a player beyond his walls (outside the fort bounds) still resets him after the leash time, as before', { timeout: 120_000 }, () => {
    const r = holdAt((l) => {
      const f = fortOf(l);
      return { x: f.bounds.min.x - 3, y: 0, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    }, 10);
    expect(r.resets).toBe(1);
  });
});
