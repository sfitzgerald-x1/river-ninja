// MEASURING ONLY, NEVER MERGED: the first bridge from the stream bed, World Construction's tries (rn/world-bridge-feet aac67676, bridgeFeet.test.ts `run`: crouched, standing,
// sliding, 10 s each; Sol's starts) on seeds 1 to 3; and from every place he is stopped at or under the deck the ways out in 16 directions, walking and crouching, no roll.
import { expect, it } from 'vitest';
import { CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { realPlayer } from '../../world/realTries.testkit';
import { inp } from './testkit';

type Way = 'crouched' | 'standing' | 'sliding';
type Start = [x: number, z: number, yaw: number];
it.each([1, 2, 3])('from the stream bed under the first bridge, 10 s a try, seed %i', (seed) => {
  const l = buildJourney(seed), D = l.solids.find((s) => s.group === 1320 && s.tag === 'bridge')!.box;
  const sim = new Sim(l), { p } = realPlayer(sim);
  const at = (): string => `(${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})`;
  const returns = (): number => p.unstuckReturns + p.hazardReturns;
  const inside = (m = 0): boolean => p.pos.x > D.min.x - m && p.pos.x < D.max.x + m && p.pos.z > D.min.z - m && p.pos.z < D.max.z + m && p.pos.y < D.min.y;
  /** World Construction's try, word for word in its inputs. Null: it does not count. */
  const go = ([x0, z, yaw]: Start, way: Way): { under: boolean; through: boolean; back: number; from: string } | null => {
    const x = x0 + (way !== 'sliding' ? 0 : x0 < D.min.x ? -2.5 : 2.5);
    const y = sim.physics.groundHeight(x, z, D.max.y + 3).y + 0.007, side = x < D.min.x ? -1 : 1, n = returns();
    if (y + CROUCH_HEIGHT > D.min.y + 0.25) return null;
    p.respawn({ x, y, z }, sim.context(inp({ yaw }), FIXED_DT));
    for (let k = 0; k < 14; k++) sim.step(inp({ yaw, down: way === 'crouched' ? ['sneak'] : [] }), FIXED_DT);
    if (!p.body.grounded || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.07) return null;
    let under = false, slid = -1;
    for (let k = 0; k < 600; k++) {
      if (way === 'sliding' && slid < 0 && (side < 0 ? p.pos.x > D.min.x - 1.7 : p.pos.x < D.max.x + 1.7)) slid = k;
      const slide = slid >= 0, from = at();
      sim.step(inp({ yaw, down: ['forward', ...(way === 'crouched' || slide ? ['sneak' as const] : []), ...(way === 'sliding' ? ['sprint' as const] : [])], pressed: k === slid ? ['sneak'] : [], held: way === 'sliding' ? { sprint: k * FIXED_DT } : {} }), FIXED_DT);
      if (returns() !== n) return { under, through: false, back: k + 1, from };
      if (inside()) under = true;
      if (under && p.pos.y < D.min.y && (side < 0 ? p.pos.x > D.max.x + 0.65 : p.pos.x < D.min.x - 0.65)) return { under, through: true, back: 0, from };
    }
    return { under, through: false, back: 0, from: at() };
  };
  const starts = [-1, 1].flatMap((side) => Array.from({ length: 49 }, (_, i) => D.min.z + 1 + i * 0.25).flatMap((z) => [-0.5, -0.25, 0, 0.25, 0.5].map((t): Start => [side < 0 ? 54.37 : 62.47, z, (-side * Math.PI) / 2 + t])));
  for (const way of ['crouched', 'standing', 'sliding'] as const) {
    let [tries, back, early, under, through] = [0, 0, 0, 0, 0];
    const backs: string[] = [], stopped: { s: Start; end: string }[] = [];
    for (const s of starts) {
      const r = go(s, way);
      if (!r) continue;
      tries++;
      if (r.under) under++;
      if (r.through) through++;
      if (r.back) { back++; if (r.back <= 270) early++; backs.push(`${r.from} after ${(r.back * FIXED_DT).toFixed(1)} s`); }
      else if (!r.through && inside(0.5)) stopped.push({ s, end: r.from });
    }
    console.log(`CROUCH10 seed ${seed} ${way}: ${tries} tries of 10 s, ${under} got under the deck, ${back} put back (${early} of them within 4.5 s), ${through} through, ${stopped.length} stopped at or under it`);
    if (backs.length) console.log(`CROUCH10 seed ${seed} ${way}, put back from: ${backs.slice(0, 60).join('; ')}`);
    expect(tries).toBeGreaterThan(200);
    for (const out of ['walking', 'crouching'] as const) {
      const ways: number[] = [], none: string[] = [];
      let putOut = 0;
      for (const { s, end } of stopped) {
        let free = 0;
        for (let i = 0; i < 16; i++) {
          if (!go(s, way)) continue;
          const n = returns(), yaw = (i * Math.PI) / 8;
          for (let k = 0; k < 180 && returns() === n && inside(0.5); k++) sim.step(inp({ yaw, down: out === 'walking' ? ['forward'] : ['forward', 'sneak'] }), FIXED_DT);
          if (returns() !== n) putOut++;
          else if (!inside(0.5)) free++;
        }
        ways.push(free);
        if (!free) none.push(end);
      }
      ways.sort((a, b) => a - b);
      console.log(`CROUCH10 seed ${seed} ${way}, then out ${out}: of ${stopped.length} stopped, ${none.length} find no way out; fewest ways ${ways[0] ?? '-'}, middle ${ways[ways.length >> 1] ?? '-'} of 16; put back while trying ${putOut}${none.length ? `; none from ${none.slice(0, 30).join('; ')}` : ''}`);
    }
  }
}, 1_100_000);
