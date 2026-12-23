// NO WHITE ASSASSIN ARRIVES WITHIN 3 m OF A RESUME SHRINE (the Mechanics Lead's ruling, from the palace owner's measure: he
// stands 2–6 m from the forecourt's shrine and 28 of 110 arrivals came within 3 m of it, the nearest at 0.9 m).
import { afterEach, describe, expect, it } from 'vitest';
import { checkAppear, SHRINE_CLEAR } from './appear';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const C0 = SHRINE_CLEAR.clear;
afterEach(() => void (SHRINE_CLEAR.clear = C0));
const SHRINE = at(5, 0, -10);

/** he stands `d` m from the shrine at 8 bearings, looking away from it, 15 s each, two assassins on him: how near the shrine every
 *  strike opened, and the fight step by step */
function stand(d: number, shrine: { pos: B; shrine?: boolean } | null) {
  const near: number[] = [], frames: string[] = [];
  for (let b = 0; b < 8; b++) {
    const a = (b * Math.PI) / 4, me = at(SHRINE.x + Math.sin(a) * d, 0, SHRINE.z + Math.cos(a) * d);
    const level = flatLevel() as B;
    level.checkpoints = shrine ? [{ ...shrine, radius: 4 }] : [];
    const w = setup([spawn(901, at(me.x + 9, 0, me.z), 0, 'phantom', { groupId: 9 }), spawn(902, at(me.x - 9, 0, me.z + 3), 0, 'phantom', { groupId: 9 })], me, level, a) as B, p = w.player;
    w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && near.push(Math.hypot(e.to.x - SHRINE.x, e.to.z - SHRINE.z)));
    w.run(0.1);
    for (const h of w.phantoms) alertOn(w, h);
    for (let k = 0; k < 15 * 60; k++) {
      Object.assign(p.pos, { x: me.x, z: me.z });
      w.step();
      if (k % 10 === 0) frames.push(w.phantoms.map((h: B) => `${h.pos.x},${h.pos.y},${h.pos.z},${h.seq},${h.presence}`).join('|'));
    }
  }
  return { near, frames };
}

describe('no arrival within 3 m of a resume shrine', () => {
  it('he stands 2, 4 and 6 m from it: none; without the rule, some', () => {
    const all: number[] = [], before: number[] = [];
    for (const d of [2, 4, 6]) {
      SHRINE_CLEAR.clear = C0;
      all.push(...stand(d, { pos: SHRINE, shrine: true }).near);
      SHRINE_CLEAR.clear = 0;
      before.push(...stand(d, { pos: SHRINE, shrine: true }).near);
    }
    console.log(`[shrine] ${all.length} arrivals, nearest ${Math.min(...all).toFixed(2)} m, within 3 m ${all.filter((x) => x < 3).length}; without the rule ${before.length}, nearest ${Math.min(...before).toFixed(2)} m, within 3 m ${before.filter((x) => x < 3).length}`);
    expect(all.length).toBeGreaterThan(20);
    expect(all.filter((x) => x < 3)).toEqual([]);
    expect(before.filter((x) => x < 3).length).toBeGreaterThan(0);
  }, 120_000);

  it('no resume shrine (none, a plain checkpoint, or one far off): identical with the rule and without', () => {
    for (const c of [null, { pos: SHRINE }, { pos: at(80, 0, 80), shrine: true }]) {
      SHRINE_CLEAR.clear = C0;
      const on = stand(4, c).frames;
      SHRINE_CLEAR.clear = 0;
      expect(stand(4, c).frames).toEqual(on);
    }
  }, 120_000);

  it('a roof over the shrine is still the shrine; one 7 m over it is not', () => {
    for (const [y, shut] of [[5, true], [7, false]] as const) {
      const level = flatLevel() as B;
      level.checkpoints = [{ pos: { ...SHRINE, y: -y }, radius: 4, shrine: true }]; // (the ground here is y above the shrine)
      const me = at(SHRINE.x, 0, SHRINE.z - 6), w = setup([spawn(901, at(40, 0, 40), 0)], me, level) as B;
      w.run(0.1);
      const r = checkAppear(w.ctx(), null, w.player, { ...w.player.pos }, { x: SHRINE.x, y: 0.001, z: SHRINE.z });
      expect(r === 'shrine').toBe(shut);
    }
  });
});
