// A HIT OUT OF THE GROWTH (the lead, 25901a9a): the growth is cover, not a free kill. Archer 2051 does not see him, his star lands on her: she turns to where it
// came from and begins a draw or a stab within 3 s, 20 of 20. On her real ground, her box as short as the lead ruled it (to z 45).
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { SUMMER_WOOD, summerSwitches } from '../../world/journey/summerWood';
import { stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { arena } from './testkit';

describe('archer 2051 struck from the growth', () => {
  it('she did not see him, and answers within 3 s, 20 of 20', { timeout: 900_000 }, () => {
    const undo = summerSwitches(true);
    const four = SUMMER_WOOD.quiet as unknown as { on: boolean };
    const was = four.on;
    four.on = true;
    const L = buildJourney(1);
    four.on = was;
    undo();
    const spawn: EnemySpawn = structuredClone(L.spawns.enemies.find((e) => e.id === 2051)!);
    spawn.guardBox!.max.z = Math.min(45, spawn.guardBox!.max.z);
    // where the growth hides one who stands still, with a line to her, and no other group's ground
    const s = arena([structuredClone(spawn)], spawn.pos, { level: L });
    const all: Vec3[] = [];
    for (let x = -3; x <= 24; x += 1)
      for (let z = 26; z <= 44; z += 1) {
        const far = Math.hypot(x - spawn.pos.x, z - spawn.pos.z);
        if (far < 3 || far > 16) continue;
        const p = { x, y: s.sim.physics.groundHeight(x, z, spawn.pos.y + 3).y, z };
        if (!s.sim.physics.lineOfSight({ x, y: p.y + 1.2, z }, { x: spawn.pos.x, y: spawn.pos.y + 1, z: spawn.pos.z }) || s.archers[0].inNoDrawZone(s.ctx(), p)) continue;
        Object.assign(s.player.pos, p);
        s.run(0.25);
        if (stealthOf(s.player).hidden && Math.hypot(s.player.pos.x - x, s.player.pos.z - z) < 0.5) all.push(p);
      }
    console.log(`[growth] ${all.length} places in the growth, 3 to 16 m from her, with a line to her stand`);
    expect(all.length).toBeGreaterThanOrEqual(20);
    const late: string[] = [];
    let struck = 0, n = 0;
    for (const alert of [false, true])
      for (let i = 0; i < 20; i++) {
        const p = all[Math.floor(((i + 0.5) * all.length) / 20)];
        const w = arena([structuredClone(spawn)], { x: p.x, y: p.y + 0.05, z: p.z }, { level: L, playerYaw: yawToward(p, spawn.pos) });
        const a = w.archers[0];
        const eyes = a as unknown as { seen: boolean };
        w.run(0.2);
        if (alert) w.alertAll();
        n++;
        let unseen = 0, thrown = -1, hit = -1, sawAtHit = false, answer = -1;
        w.run(20, (t) => {
          const from = { x: w.player.pos.x, y: w.player.pos.y + 1.5, z: w.player.pos.z };
          const d = { x: a.pos.x - from.x, y: a.pos.y + 1 - from.y, z: a.pos.z - from.z }, l = Math.hypot(d.x, d.y, d.z);
          const u = { x: d.x / l, y: d.y / l, z: d.z / l };
          unseen = eyes.seen ? 0 : unseen + 1;
          const now = thrown < 0 && unseen >= 60;
          if (now) thrown = t;
          w.setCamera(yawToward(w.player.pos, a.pos));
          const q = w.input([], now ? ['throw'] : []);
          q.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
          q.aimDir = u;
          q.cameraPitch = Math.asin(u.y);
          return q;
        }, () => {
          if (hit < 0 && w.events('hit', (e) => e.targetId === a.id).length) {
            hit = w.sim.time;
            sawAtHit = eyes.seen;
          }
          if (hit >= 0 && answer < 0) answer = w.events('enemyTelegraph', (e) => e.enemyId === a.id).find((e) => e.time >= hit)?.time ?? -1;
          return answer >= 0 || (hit >= 0 && w.sim.time > hit + 10);
        });
        const what = `${alert ? 'alarmed' : 'unaware'}, he at (${p.x}, ${p.z}), ${Math.hypot(p.x - spawn.pos.x, p.z - spawn.pos.z).toFixed(1)} m`;
        if (hit < 0) {
          console.log(`[growth] ${what}: ${thrown < 0 ? 'she saw him all the time' : 'his star did not reach her'}`);
          continue;
        }
        struck++;
        const s0 = answer < 0 ? Infinity : answer - hit;
        console.log(`[growth] ${what}: struck${sawAtHit ? ' (she saw him by then)' : ''}, she answers ${answer < 0 ? 'NOT within 10 s' : `after ${s0.toFixed(2)} s`}; ${a.awareness()}/${a.debug().role}`);
        if (s0 > 3) late.push(what);
      }
    console.log(`[growth] ${struck} of ${n} stars land; ${late.length} answered later than 3 s or not at all`);
    expect(struck).toBeGreaterThanOrEqual(20);
    expect(late).toEqual([]);
  });
});
