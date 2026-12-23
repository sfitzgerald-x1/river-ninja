// THE WATCH's TWO ARCHERS, checked on the built tower (src/world/journey/watchTower.ts, WATCH.posts): does each stand on its post, see its
// watch points, shoot at a player there, stay on its floor, and leave the stair alone? Real archer, real level (seed 1).
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchPost, watchTreads } from '../../world/journey/watchTower';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn } from './testkit';

const POINTS: Record<'upper' | 'lower', [number, number][]> = {
  upper: [[80, 286], [77, 291], [84, 292]],
  lower: [[82, 281], [78, 284], [84, 286]],
};
type A = { pos: Vec3; role: string; perched: boolean; onPostSurface(ph: unknown, p: Vec3): boolean };
let L: Level;
beforeAll(() => { L = buildJourney(1); }, 300_000);

for (const who of ['upper', 'lower'] as const)
  describe(`the ${who} archer`, () => {
    const rig = (at: Vec3, watch = true) => {
      const p = watchPost(who), [x, z] = watchAt(p.a, p.r);
      const ground = arena([], at, { level: L, player: 'stub' }).sim.physics;
      const meadow = ground.terrainHeight(WATCH.c.x - 12, WATCH.c.z + 10);
      const y = ground.groundHeight(x, z, meadow + p.y + 1).y;
      const pts = POINTS[who].map(([px, pz]) => ({ x: px, y: ground.groundHeight(px, pz, 200).y, z: pz }));
      const w = arena([archerSpawn(9001, { x, y, z }, (p.a * Math.PI) / 180, watch ? { watch: pts } : {})], at, { level: L, player: 'stub' });
      return { w, a: w.archers[0] as unknown as A, post: { x, y, z }, pts, meadow, ph: w.sim.physics };
    };
    const far = { x: 60, y: 60, z: 330 };

    it('stands on its post, and how much level floor it has round it', { timeout: 120_000 }, () => {
      const { w, a, post, ph, meadow } = rig(far);
      w.run(1);
      const reach: string[] = [];
      for (let deg = 0; deg < 360; deg += 30) {
        let r = 0;
        for (let d = 0.1; d <= 2.5; d += 0.1) {
          const q = { x: post.x + Math.sin((deg * Math.PI) / 180) * d, y: a.pos.y, z: post.z + Math.cos((deg * Math.PI) / 180) * d };
          q.y = ph.groundHeight(q.x, q.z, a.pos.y + 0.3).y;
          if (!a.onPostSurface(ph, q) || !ph.isFree({ min: { x: q.x - 0.32, y: q.y + 0.06, z: q.z - 0.32 }, max: { x: q.x + 0.32, y: q.y + 1.7, z: q.z + 0.32 } })) break;
          r = d;
        }
        reach.push(`${deg}:${r.toFixed(1)}`);
      }
      console.log(`[watch-posts] ${who}: post (${post.x.toFixed(2)}, ${post.y.toFixed(2)}, ${post.z.toFixed(2)}), ${(post.y - meadow).toFixed(2)} m over the meadow, moved ${Math.hypot(a.pos.x - post.x, a.pos.z - post.z).toFixed(2)} m in 1 s; free floor by heading (deg:m) ${reach.join(' ')}`);
      expect(Math.hypot(a.pos.x - post.x, a.pos.z - post.z)).toBeLessThan(0.3);
      expect(Math.abs(a.pos.y - post.y)).toBeLessThan(0.05);
    });

    it('each watch point: in range, a clear line from its chest, and a player standing there is shot at with the whole tell', { timeout: 300_000 }, () => {
      const bad: string[] = [];
      for (const [i, [px, pz]] of POINTS[who].entries()) {
        const probe = rig(far);
        const at = probe.pts[i];
        const { w, a, post, ph } = rig(at);
        const chest = { x: post.x, y: post.y + 1.02, z: post.z };
        const d = Math.hypot(px - chest.x, at.y - chest.y, pz - chest.z);
        const clear = ph.lineOfSight(chest, at), body = ph.lineOfSight(chest, { ...at, y: at.y + 1 });
        w.run(0.1);
        w.alertAll();
        w.run(12, w.input(), () => { Object.assign(w.player.pos, at); w.player.vel.x = w.player.vel.z = 0; });
        const tells = w.events('enemyTelegraph', (p) => p.enemyId === 9001 && p.kind === 'shoot');
        console.log(`[watch-posts] ${who} point ${i + 1} (${px}, ${pz}): ${d.toFixed(1)} m, line to the ground there ${clear}, to a chest ${body}; draws ${tells.length}, first at ${tells[0]?.time.toFixed(2)}, loosed ${w.releases(9001).length}, hits ${w.arrowHits().length}; he ended ${Math.hypot(a.pos.x - post.x, a.pos.z - post.z).toFixed(2)} m from the post, ${(post.y - a.pos.y).toFixed(2)} m below it`);
        if (d > 30 || !clear || !tells.length || !w.releases(9001).length || post.y - a.pos.y > 0.3) bad.push(`point ${i + 1}`);
        for (const t of tells) expect(t.p.duration).toBe(ARCHER.drawTelegraph);
      }
      expect(bad).toEqual([]);
    });

    it('unaware, it notices a player who stands on a watch point', { timeout: 300_000 }, () => {
      const at = rig(far).pts[0];
      const { w } = rig(at);
      let seen = -1;
      w.run(30, w.input(), () => { Object.assign(w.player.pos, at); if (seen < 0 && w.archers[0].awareness() === 'alert') seen = w.sim.time; });
      console.log(`[watch-posts] ${who}: unaware, alert after ${seen.toFixed(1)} s`);
      expect(seen).toBeGreaterThan(0);
    });

    // THE FIRST FLIGHT (the lead): the tower's stone hides it from the upper archer altogether, and from the lower one up to the 16th of its 25
    // treads (the pier beside him, his post). Wider than that, and he shoots down a stair on which nobody can step aside
    const SEES_FROM = who === 'upper' ? Infinity : 17;
    it(`the first flight of the stair: ${who === 'upper' ? 'no draw at a player anywhere on it' : `a draw only at a player on treads ${SEES_FROM} to ${WATCH.stair.one.n}`}`, { timeout: 900_000 }, () => {
      const drawn: number[] = [];
      const first = watchTreads().slice(0, WATCH.stair.one.n);
      for (const [i, t] of first.entries()) {
        // (near its inner and its outer edge, and in the middle)
        for (const r of [5.3, 5.8, 6.4]) {
          const [x, z] = watchAt(t.a, r);
          const base = rig(far);
          const at = { x, y: base.ph.groundHeight(x, z, base.meadow + t.top + 0.3).y, z };
          const { w } = rig(at);
          w.run(0.1);
          w.alertAll();
          w.run(4, w.input(), () => { Object.assign(w.player.pos, at); });
          if (!w.events('enemyTelegraph', (p) => p.enemyId === 9001 && p.kind === 'shoot').length) continue;
          drawn.push(i + 1);
          break;
        }
      }
      console.log(`[watch-posts] ${who}: treads of the first flight it draws at: ${drawn.length ? drawn.join(', ') : 'none'} (of ${first.length}, counted from the ground)`);
      expect(drawn.filter((n) => n < SEES_FROM), 'a tread the stone should hide').toEqual([]);
      if (who === 'lower') expect(drawn.length, 'he does see the last ones').toBeGreaterThan(0);
    });
  });
