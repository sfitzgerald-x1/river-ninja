// THE RUN FACE AT THE LEAP past the summer village (`raiseLeapFace` in leg2.ts; the user, 2026-12-26: "this wall needs to be a touch taller, its hard to wall run and I often
// end up climbing it accidentally"): the real player on the level the game builds (seed 1, built once) goes at it as a player at the keys does, with every mix of pace, distance,
// angle, take-off and jump; how often does he end up on top of it instead of running past, and does he still come over the gap at least as often?
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import type { LegStructures } from './types';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let L: Level;
let leg2: LegStructures;
beforeAll(() => { L = buildJourney(1); leg2 = JOURNEY_PARTS.get(L)!.legs.find((q) => q.leg === 2)!; }, 300_000);
const faceOf = (l: Level): Solid => l.solids.find((s) => s.leg === 2 && s.tag === 'run-rock')!;
/** as the leg builds it: 3.9 m over the road */
const WAS = 3.9;

interface Count { tries: number; ran: number; top: number; over: number }
/** `top`: the face's height over the road for this row */
function tries(top: number, second: boolean): Count {
  const l = structuredClone(L);
  const gap = leg2.checks.gap!;
  const [S, N, road] = [gap.south, gap.north, gap.road];
  const face = faceOf(l);
  face.box.max.y = road + top;
  l.spawns.enemies = [];
  const sim = new Sim(l, { activation: true });
  const p = components.createPlayer(sim, l) as unknown as Actor & B;
  const c: Count = { tries: 0, ran: 0, top: 0, over: 0 };
  for (const sprint of [false, true]) for (const off of [0.6, 1, 1.6, 2.2]) for (const deg of [15, 25, 35, 45]) for (const at of [-4, -3, -2, -1, -0.3]) for (const hold of [0.08, 0.35]) {
    c.tries++;
    const [x0, z0] = [face.box.max.x + 0.35 + off, S.max.z - 9];
    p.respawn({ x: x0, y: sim.physics.groundHeight(x0, z0, road + 2).y + 0.02, z: z0 }, sim.context(emptyInput(), FIXED_DT));
    let [jumped, ran] = [-1, false];
    for (let n = 0; n < 260; n++) {
      const inp = emptyInput();
      // (along the road; just before he takes off he turns into the face and keeps to it)
      inp.cameraYaw = jumped >= 0 || p.pos.z > S.max.z + at - 1.5 ? -(deg * Math.PI) / 180 : 0;
      inp.move = { x: 0, y: 1 };
      inp.down.forward = true;
      if (sprint) { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
      if (jumped < 0 && p.pos.z >= S.max.z + at) { inp.pressed.jump = true; jumped = n; }
      const t = jumped < 0 ? -1 : (n - jumped) * FIXED_DT;
      if (t >= 0 && t < hold) { inp.down.jump = true; inp.held.jump = t; }
      if (second && t >= 0.4 && t < 0.4 + FIXED_DT * 1.5 && p.body.mode === 'air') inp.pressed.jump = true;
      if (second && t >= 0.4 && t < 0.4 + hold) inp.down.jump = true;
      sim.step(inp, FIXED_DT);
      ran ||= p.body.mode === 'wallRun';
      if (p.pos.y > face.box.max.y - 0.05 && p.pos.x < face.box.max.x + 0.4) { c.top++; break; }
      if (p.pos.y < road - 2) break;
      if (p.pos.z > N.min.z + 0.3 && Math.abs(p.pos.y - road) < 0.4) { c.over++; break; }
    }
    if (ran) c.ran++;
  }
  return c;
}

describe('the run face at the leap', () => {
  it('stands 5.4 m over the road, the same box but for its top; the leg records what stands', () => {
    const gap = leg2.checks.gap!;
    const { box } = faceOf(L);
    expect(box.max.y - gap.road).toBeCloseTo(5.4, 3);
    expect(gap.face).toEqual(box);
    expect(leg2.solids.filter((s) => s.tag === 'run-rock').map((s) => s.box)).toEqual([box]);
    expect([box.max.z - box.min.z > gap.length + 3.9, box.max.x - box.min.x]).toEqual([true, expect.closeTo(1.4, 6)]);
  });

  it('with one jump hardly anybody ends on top of it, with two far fewer than before; he runs it and gets over the gap at least as often', () => {
    const say = (c: Count) => `of ${c.tries} he ran it in ${c.ran}, ended on top in ${c.top}, came over the gap in ${c.over}`;
    const now = faceOf(L).box.max.y - leg2.checks.gap!.road;
    for (const second of [false, true]) {
      const [was, is] = [tries(WAS, second), tries(now, second)];
      console.log(`LEAP FACE, ${second ? 'a jump and a double jump' : 'one jump'}: at ${WAS} m ${say(was)}; at ${now.toFixed(1)} m ${say(is)}`);
      expect(is.top / is.tries, 'ends on top').toBeLessThan(second ? 0.05 : 0.015);
      expect(is.ran, 'runs along it').toBeGreaterThanOrEqual(was.ran);
      expect(is.over, 'comes over the gap').toBeGreaterThanOrEqual(was.over);
    }
  }, 300_000);
});
