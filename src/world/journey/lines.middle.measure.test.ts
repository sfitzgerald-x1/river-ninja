// MEASURE ONLY: the line up the middle, its one point no longer inside a rock; and a real player in the corner of those rocks
import { expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { judge } from './lines.judge.testkit';
it('the corner of the rocks at (91.8, 359.5): the real player pushes into it and leaves', () => {
  const L = buildJourney(1), into = Math.atan2(93.6 - 91.8, 360.7 - 359.5);
  for (const way of ['on foot', 'sprinting', 'sprinting and hopping'] as const) {
    let [tries, left, longest, over, home] = [0, 0, 0, 0, 0];
    const shut = new Map<number, number>();
    for (let k = 0; k < 20; k++) for (let d = 0; d < 16; d++) {
      const sim = new Sim(L), x = 91.3 + (k % 5) * 0.15, z = 358.6 + Math.floor(k / 5) * 0.25;
      const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z, 43).y, z }, yaw: into, autoRespawn: false });
      sim.add(p);
      const step = (yaw: number, t: number) => {
        const hop = way === 'sprinting and hopping' && t % 30 === 0;
        const down: Action[] = way === 'on foot' ? ['forward'] : ['forward', 'sprint', ...(hop ? (['jump'] as Action[]) : [])];
        sim.step(inp({ yaw, down, pressed: hop ? ['jump'] : [] }), FIXED_DT);
      };
      for (let t = 0; t < 90; t++) step(into, t);
      const at = { x: p.pos.x, z: p.pos.z };
      if (Math.hypot(at.x - 91.8, at.z - 359.5) > 1.5) { over++; continue; }
      tries++;
      let done = -1;
      for (let t = 0; t < 180 && done < 0; t++) { step((d * Math.PI) / 8, t + 1); if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 1.5) done = t; }
      if (done < 0) shut.set(d, (shut.get(d) ?? 0) + 1); else { left++; longest = Math.max(longest, done * FIXED_DT); if (d === 8) home++; }
    }
    console.log(`CORNER ${way}: ${tries} tries from inside the corner in 16 directions, 1.5 m away in ${left}, longest ${longest.toFixed(2)} s; back the way he came (south) ${home}; shut directions ${[...shut].map(([d, n]) => `${(d * 22.5).toFixed(0)} deg x${n}`).join(', ') || 'none'}; went past the rocks while pushing: ${over}`);
  }
  expect(true).toBe(true);
}, 600_000);
it('up the middle, off and on, 6 hearts', () => { judge(false, 6, false, 'up the middle'); judge(true, 6, false, 'up the middle'); expect(true).toBe(true); }, 3_000_000);
