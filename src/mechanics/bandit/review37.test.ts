// THE LATENT STALL (the lead's rn/bandit-stall): on the fort's old bridge bug he stood 13 s in `approach` at
// (18.0, 5.2, −103.6) — his route was COMPLETE, so the stall fallback ("no progress for stallTime s → stand and throw
// while the search continues") never fired. Progress is now what he is doing: following a full route, stallGain m of
// ground covered along it. Pinned by rebuilding the pre-fix planner behaviour: a complete route whose next leg his body
// cannot walk (straight across a 3 m ditch).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { GroundPlanner } from './groundPath';
import { at, flatLevel, setupReal } from './kingkit';

vi.setConfig({ testTimeout: 60_000 });
afterEach(() => vi.restoreAllMocks());

const opts = { autoRespawn: false, check: false, henchmen: false };
const small = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };

describe('the stall fallback keys on real progress along a route', () => {
  // open ground, the player 40 m away (beyond the cleaver's 30 m: no throw to fall back on) with the straight way to him
  // clear; a 3 m ditch to the east. The pre-fix planner behaviour: a COMPLETE route east across the ditch, then north.
  // (like the bridge bug: from wherever he stands, the route's next leg is across the drop)
  const bogus = () =>
    vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation((from) => (from.x < 6 ? [at(7.5, 0, from.z), at(11, 0, from.z), at(11, 0, 40), at(0, 0, 40)] : [at(0, 0, 40)]));
  const level = () => ({ ...flatLevel(), terrain: terrainFromFn(-60, -60, 1, 121, 121, (x) => (x > 6 && x < 9 ? -3 : 0)), forts: [small] });
  const run = () => {
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0.001, 40), level(), Math.PI, opts);
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    let far = 0;
    let back = 0; // the most he ever gained back on the player after the dead route had taken him away
    let firstStall = -1;
    for (let i = 0; i < 14 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, at(0, 0.001, 40));
      w.step();
      const d = Math.hypot(k.pos.x, k.pos.z - 40);
      far = Math.max(far, d);
      back = Math.max(back, far - d);
      if (firstStall < 0 && (k as unknown as { stallTurn?: boolean }).stallTurn) firstStall = (i + 1) * FIXED_DT;
    }
    return { far, back, firstStall };
  };
  it('a COMPLETE route whose next leg he cannot walk (across a ditch): the fallback fires after stallTime s of no progress toward the route\'s waypoints, and he leaves the dead route', () => {
    bogus();
    const r = run();
    console.log(`[review37] complete route across a ditch: the stall turn began at ${r.firstStall.toFixed(2)} s; the dead route took him up to ${r.far.toFixed(1)} m from the player; the most he gained back ${r.back.toFixed(1)} m`);
    expect(r.firstStall).toBeGreaterThan(0);
    expect(r.firstStall).toBeLessThanOrEqual(1 + 4 + 0.5); // ≤ 1 s to reach the edge + stallTime
    expect(r.back).toBeGreaterThanOrEqual(20);
  });
});
