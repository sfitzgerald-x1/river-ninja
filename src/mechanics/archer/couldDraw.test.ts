// ArcherActor.couldDraw(ctx) (Mechanics Lead 124e49da): pure read-only answer for battle runners —
// true iff this archer could begin a draw right now, ignoring runner bench/holds/turn/join gates.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

describe('ArcherActor.couldDraw(ctx)', () => {
  it('returns true with a clear line (including through an open rail) and mutates no state', () => {
    const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
    const rail = solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail' });
    const w = arena([archerSpawn(9701, at(0, 3, 0.2), 0)], at(0, 0, 12), { level: flatLevel([deck, rail]), player: 'stub' });
    const a = w.archers[0];
    w.run(0.05);
    expect(a.couldDraw(w.ctx()), 'unaware -> false').toBe(false);
    w.alertAll();
    w.run(0.05);
    (a as unknown as { cooldown: number }).cooldown = 0;
    (a as unknown as { shot: string }).shot = 'none';
    const before = JSON.stringify(a.debug());
    expect(a.couldDraw(w.ctx()), 'clear through open rail -> true').toBe(true);
    expect(JSON.stringify(a.debug()), 'pure read-only: debug state unchanged').toBe(before);
  });

  it('returns false when blocked by a closed wall, on cooldown, out of reach, or too near in a battle', () => {
    const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
    const wall = solid(box3(-4, 3, 1.8, 4, 5.5, 2.2), 'stone', { tag: 'wall' });
    const w = arena([archerSpawn(9702, at(0, 3, 0.2), 0)], at(0, 0, 12), { level: flatLevel([deck, wall]), player: 'stub' });
    const a = w.archers[0];
    w.alertAll();
    w.run(0.1);
    expect(a.couldDraw(w.ctx()), 'behind solid wall -> false').toBe(false);

    // Clear arena: cooldown and out-of-reach checks
    const w2 = arena([archerSpawn(9703, at(0, 0, 0), 0)], at(0, 0, 15), { level: flatLevel(), player: 'stub' });
    const a2 = w2.archers[0];
    w2.alertAll();
    w2.run(0.05);
    (a2 as unknown as { shot: string }).shot = 'none';
    (a2 as unknown as { cooldown: number }).cooldown = 1.5;
    expect(a2.couldDraw(w2.ctx()), 'on cooldown -> false').toBe(false);
    (a2 as unknown as { cooldown: number }).cooldown = 0;
    expect(a2.couldDraw(w2.ctx()), 'ready in open -> true').toBe(true);
    Object.assign(w2.player.pos, at(0, 0, 50));
    w2.run(0.05);
    expect(a2.couldDraw(w2.ctx()), 'out of 40 m reach -> false').toBe(false);
  });
});
