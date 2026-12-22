// THE WAY TO THE CAMPFIRE WITH THE BANDIT KING ALIVE (the Mechanics Lead's rows): from the back corner of the fort to the clearing, and the whole
// way along the foot of the fort's south wall, sneaking, running and sprinting: does the King, or any man near it, wake? The real enemies of the
// built level at their posts. MEASURE=1 (RUNS=20) npx vitest run <this file>
import { describe, expect, it } from 'vitest';
import type { Action } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { Rng } from '../core/math';
import { Sim } from '../core/sim';
import { buildJourney } from '../world/ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../world/campfireGround';
import { CAMPFIRE, CAMPFIRE_ON } from '../world/journey/campfire';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20);
type P2 = readonly [number, number];

describe.runIf(env.MEASURE === '1')('the way to the campfire, the King alive', () => {
  const was = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
  CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = true;
  const level = buildJourney(1);
  [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = was;
  // (whoever stands within 45 m of the way: the King 900, his three, his archers, the two at the stair's foot and the stair's four)
  const near = level.spawns.enemies.filter((e) => e.pos.x > -95 && e.pos.x < 26 && e.pos.z > -200 && e.pos.z < -78), name = (id: number) => `${id}${id === 900 ? ' THE KING' : ''}`;
  const lane = CAMPFIRE.lane.line as readonly P2[], [cx, cz] = CAMPFIRE.ring.at;
  // (in the ring he goes on past the trunk to the fire)
  const last: P2[] = [...lane.slice(1), [cx + 5, cz - 6], [-57, -141.6]];
  const ways: Record<string, P2[]> = { 'from the back corner': [lane[0], ...last], 'the whole way along the south wall': [[22, -165], [16, -163.6], [-20, -163.6], [-27.5, -163.4], [-30, -158], [-33, -154], lane[0], ...last] };

  for (const [what, line] of Object.entries(ways)) it(what, () => {
    console.log(`WAY posts: ${near.map((e) => `${name(e.id)} (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`).join(' ')}`);
    expect(near.some((e) => e.id === 900)).toBe(true);
    for (const gait of ['sneak', 'run', 'sprint'] as const) {
      const woke = new Map<string, number>(), first: string[] = [], stuck: string[] = [];
      let [arrived, engaged, closest, secs, lost] = [0, 0, Infinity, 0, 0];
      for (let n = 0; n < RUNS; n++) {
        const rng = new Rng(6101 + n), sim = new Sim(level), side = rng.range(-0.5, 0.5), x = line[0][0] + side, z = line[0][1] + rng.range(-0.5, 0.5);
        const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x, y: sim.physics.groundHeight(x, z).y, z }, playerYaw: Math.atan2(line[1][0] - x, line[1][1] - z) } }), hp = p.hp();
        components.spawnSome(sim, level, near);
        let boss = false;
        sim.events.on('bossEngaged', () => { boss = true; });
        // (the watchmen walk their round: he sets off at another moment of it each time)
        const wait = rng.range(0, 14), roused = new Set<string>();
        let k = 1, t = 0;
        for (; t < 150 && k < line.length && p.alive(); t += FIXED_DT) {
          while (k < line.length && Math.hypot(line[k][0] - p.pos.x, line[k][1] - p.pos.z) < 0.9) k++;
          if (k >= line.length) break;
          const go: Action[] = t < wait ? ['sneak'] : gait === 'run' ? ['forward'] : ['forward', gait];
          sim.step(scriptedInput(go, [], [], Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z)), FIXED_DT);
          for (const a of sim.actors) {
            if (a === (p as unknown)) continue;
            if (a.id === 900) closest = Math.min(closest, Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z));
            const w = a.awareness();
            if (w === 'unaware' || roused.has(`${name(a.id)} ${w}`)) continue;
            roused.add(`${name(a.id)} ${w}`);
            if (first.length < 6) first.push(`run ${n}: ${name(a.id)} ${w} with him at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
          }
        }
        if (k >= line.length) { arrived++; secs += t - wait; } else stuck.push(`run ${n} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        if (boss) engaged++;
        lost += hp - Math.max(0, p.hp());
        for (const r of roused) woke.set(r, (woke.get(r) ?? 0) + 1);
      }
      console.log(`WAY ${what} | ${gait} | arrived ${arrived}/${RUNS}, ${(secs / Math.max(1, arrived)).toFixed(1)} s | the King's fight began in ${engaged}, nearest to him ${closest.toFixed(1)} m | hearts lost in all ${lost} | woke: ${[...woke].map(([w, c]) => `${w} in ${c}`).join(', ') || 'nobody'}${first.length ? ` | ${first.join('; ')}` : ''}${stuck.length ? ` | not there: ${stuck.slice(0, 5).join('; ')}` : ''}`);
    }
  }, 3_000_000);
});
