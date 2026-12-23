// MEASURING ONLY, NEVER MERGED: the first bridge from the stream bed, crouched and standing (Sol's 285 approaches, zzSolRailUnderEntry.test.ts): put back, through, or
// stopped; and from every place he is stopped at, the ways out in 16 directions, walking and crouching, no roll and no jump.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { realPlayer } from '../../world/realTries.testkit';
import { inp } from './testkit';

it('from the stream bed under the first bridge', () => {
  const l = buildJourney(1), d = l.solids.find((s) => s.group === 1320 && s.tag === 'bridge')!.box;
  const sim = new Sim(l), { p } = realPlayer(sim);
  let back = '';
  sim.events.on('playerReturned', (e) => void (back = e.reason));
  const at = (v: { x: number; y: number; z: number }): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
  const inside = (m = 0): boolean => p.pos.x > d.min.x - m && p.pos.x < d.max.x + m && p.pos.z > d.min.z - m && p.pos.z < d.max.z + m && p.pos.y < d.min.y;
  type Start = { side: number; x: number; y: number; z: number; yaw: number };
  /** Sol's approach: 14 steps of sneaking on the spot, then 270 forward. Null: he does not count this start. */
  const go = (s: Start, sneak: boolean): { under: boolean; exit: boolean; back: string } | null => {
    p.respawn({ x: s.x, y: s.y, z: s.z }, sim.context(inp({ yaw: s.yaw }), FIXED_DT));
    for (let k = 0; k < 14; k++) sim.step(inp({ yaw: s.yaw, down: ['sneak'] }), FIXED_DT);
    if (!p.body.grounded || Math.abs(p.pos.x - s.x) > 0.05 || Math.abs(p.pos.z - s.z) > 0.05) return null;
    let under = false;
    back = '';
    for (let k = 0; k < 270; k++) {
      sim.step(inp({ yaw: s.yaw, down: sneak ? ['forward', 'sneak'] : ['forward'] }), FIXED_DT);
      if (inside()) under = true;
      if (under && ((s.side < 0 && p.pos.x > d.max.x + 0.65) || (s.side > 0 && p.pos.x < d.min.x - 0.65)) && p.pos.y < d.min.y) return { under, exit: true, back };
      if (back) break;
    }
    return { under, exit: false, back };
  };
  for (const sneak of [true, false]) {
    const how = sneak ? 'crouched' : 'standing', stopped: { s: Start; end: string; under: boolean }[] = [];
    let [n, put, through, under] = [0, 0, 0, 0];
    const puts: string[] = [];
    for (const side of [-1, 1]) for (let iz = 0; iz <= 48; iz++) for (const theta of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const x = side < 0 ? 54.37 : 62.47, z = d.min.z + 1 + iz * 0.25, yaw = (-side * Math.PI) / 2 + theta;
      const y = sim.physics.groundHeight(x, z, d.max.y + 3).y + 0.007;
      if (y + 1.05 > d.min.y + 0.25) continue;
      const s = { side, x, y, z, yaw }, r = go(s, sneak);
      if (!r) continue;
      n++;
      if (r.under) under++;
      if (r.back) { put++; puts.push(`${at(s)} yaw ${yaw.toFixed(4)}: ${r.back}`); }
      else if (r.exit) through++;
      else if (inside(0.5)) stopped.push({ s, end: at(p.pos), under: inside() });
    }
    console.log(`CROUCH ${how}: ${n} approaches, ${under} got under the deck, ${put} put back, ${through} through to the other side, ${stopped.length} stopped at or under it (${stopped.filter((q) => q.under).length} under it), ${n - put - through - stopped.length} elsewhere`);
    if (puts.length) console.log(`CROUCH ${how}, put back: ${puts.join('; ')}`);
    expect(n).toBeGreaterThan(200);
    // the ways out: 3 s in one direction; out = half a metre clear of the deck's outline
    for (const out of ['walking', 'crouching'] as const) {
      let none = 0, least = 17, putOut = 0;
      const worst: string[] = [], ways: number[] = [];
      for (const { s, end } of stopped) {
        let free = 0;
        for (let i = 0; i < 16; i++) {
          if (!go(s, sneak)) continue;
          back = '';
          const yaw = (i * Math.PI) / 8;
          for (let k = 0; k < 180 && !back && inside(0.5); k++) sim.step(inp({ yaw, down: out === 'walking' ? ['forward'] : ['forward', 'sneak'] }), FIXED_DT);
          if (back) putOut++;
          else if (!inside(0.5)) free++;
        }
        ways.push(free);
        least = Math.min(least, free);
        if (!free) none++;
        if (free < 4) worst.push(`${end} from ${at(s)}: ${free}`);
      }
      ways.sort((a, b) => a - b);
      console.log(`CROUCH ${how}, then out ${out}: of ${stopped.length} stopped, ${none} find no way out in 16 directions; fewest ways ${stopped.length ? least : '-'}, middle ${ways[ways.length >> 1] ?? '-'}; put back while trying: ${putOut}${worst.length ? `; under 4 ways: ${worst.slice(0, 30).join('; ')}` : ''}`);
    }
  }
}, 1_500_000);
