// THE LAST SHRINE AS THE LAST WAY BACK: he is put back where no safe ground lies near, and then falls into a pit. The game sends him to his last shrine, not
// to the start of the level. Staged with the real player, through the game's own `resumePlayer`; no shrine of the journey needs it today.
import { expect, it } from 'vitest';
import type { Level, Zone } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { box3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
import { flatLevel } from '../mechanics/player/kickkit';
import { inp, rig } from '../mechanics/player/testkit';
import mainText from './main.ts?raw';
import { resumePlayer } from './resume';

const START = { x: -20, y: 0, z: 0 }, SHRINE = { x: -30, y: 0, z: 12 };
for (const given of [true, false])
  it(`put back over a pit, no safe ground near: ${given ? 'to the shrine the game passes on' : 'CONTROL without one: to the start of the level'}`, () => {
    const r = rig({ ...START }, { yaw: 0, level: (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (x) => (x > 10 && x < 34 ? -12 : 0));
      l.zones = [{ id: 991, kind: 'killVolume', box: box3(10, -12, -30, 34, -2, 30) } as Zone];
      l.spawns.player = { ...START };
      l.bounds = box3(-40, -20, -40, 40, 40, 40);
    } });
    resumePlayer(r.p, { x: 22, y: 1, z: 0 }, r.sim.context(inp({}), FIXED_DT), given ? SHRINE : undefined);
    const n = r.p.hazardReturns;
    for (let k = 0; k < 240 && r.p.hazardReturns === n; k++) r.step({});
    expect(r.p.hazardReturns, 'the pit sent him back').toBe(n + 1);
    const to = given ? SHRINE : START;
    expect(Math.hypot(r.p.pos.x - to.x, r.p.pos.z - to.z), `he is at ${r.p.pos.x.toFixed(2)}, ${r.p.pos.z.toFixed(2)}`).toBeLessThan(1);
  });
it('main.ts passes on the place of his last shrine (it starts the whole game, so this reads its text)', () => {
  expect(mainText.match(/resumePlayer\([^\n]*/g)).toEqual(['resumePlayer(player, pose.pos, ctx, pt.pos);']);
});
