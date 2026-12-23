// WHERE A RUNNER IS CAUGHT (a report, not a bar): the places of the long run on 5f46da92, one line a tenth of a second: him, his speed and his way,
// the dragon's head, how far it is, whether it strikes, the clear floor ahead of him, and whoever stands within 2 m. The bench's runner (looks 7 m
// ahead) and one that runs straight away from the head whatever is there.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { yawToward } from '../shared/targeting';
import { DragonRun, huntDragonOf } from './bots';
import { DRAGON } from './empress';
import { court, type Court } from './testkit';

const SHIPPED = { ...DRAGON };
afterEach(() => void Object.assign(DRAGON, SHIPPED));
let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
const CAUGHT: [her: [number, number], him: [number, number]][] = [
  [[-7.1, 234.1], [-22.1, 226.0]],
  [[-33.6, 228.1], [-20.9, 235.2]],
  [[-6.0, 237.7], [-24.0, 230.2]],
  [[-14.9, 231.1], [-25.3, 224.6]],
  [[-11.9, 237.8], [-19.6, 220.3]],
  [[-15.8, 243.0], [-17.3, 221.5]],
];
function start(home: [number, number], me: [number, number]): Court {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const y = her.pos.y;
  const enemies = base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: s.id === her.id ? { x: home[0], y, z: home[1] } : { ...s.pos } }));
  const w = court({ level: { ...base, spawns: { ...base.spawns, enemies } }, gates: true, playerAt: { x: me[0], y, z: me[1] }, playerYaw: 0 });
  w.run(0.05);
  w.engage();
  const E = w.empress as unknown as { force: string | null; castCd: number; health: { hp: number; max: number } };
  E.health.hp = E.health.max / 2;
  E.castCd = 0;
  E.force = 'fan';
  for (let i = 0; i < 90 && !w.empress.stats.dragons; i++) w.step(scriptedInput([], [], [], 0));
  return w;
}
const at = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;

describe('where a runner is caught', () => {
  for (const [home, me] of CAUGHT)
    it(`her (${home.join(', ')}), him (${me.join(', ')})`, { timeout: 300_000 }, () => {
      Object.assign(DRAGON, { on: true, ways: 6 });
      const name = `her (${home.join(', ')}) him (${me.join(', ')})`;
      for (const how of ['bench', 'straight away'] as const) {
        const w = start(home, me);
        if (!w.empress.stats.dragons) {
          console.log(`[dragon-trace] ${name}: no dragon here, refused ${JSON.stringify(w.empress.stats.dragonRefused)}`);
          return;
        }
        const runner = new DragonRun(w);
        const lines: string[] = [];
        const t0 = w.sim.time;
        let k = 0;
        for (let v = huntDragonOf(w.empress); v && k < 400; v = huntDragonOf(w.empress), k++) {
          const p = w.player.pos;
          const yaw = how === 'bench' ? runner.next(v.line[0]) : yawToward(v.line[0], p);
          if (k % 6 === 0) {
            const near = w.heavies.filter((h) => h.alive() && distXZ(h.pos, p) < 2).map((h) => `guard ${h.id} ${distXZ(h.pos, p).toFixed(1)} m`);
            const patch = w.empress.debug().act;
            lines.push(`${(w.sim.time - t0).toFixed(1)} s he ${at(p)} ${Math.hypot(w.player.vel.x, w.player.vel.z).toFixed(1)} m/s toward ${((yaw * 180) / Math.PI).toFixed(0)}°, head ${at(v.line[0])} ${distXZ(v.line[0], p).toFixed(1)} m${v.striking ? ' STRIKING' : ''}, she ${patch}${near.length ? `, ${near.join(', ')}` : ''}`);
          }
          w.step(scriptedInput(['forward'], [], [], yaw));
        }
        const by = Object.keys(w.empress.stats.dragonEnds)[0] ?? 'none';
        console.log(`[dragon-trace] ${name} | ${how}: ended by ${by} after ${(w.sim.time - t0).toFixed(2)} s`);
        if (by === 'hit') for (const l of lines) console.log(`[dragon-trace]    ${l}`);
      }
      expect(true).toBe(true);
    });
});
