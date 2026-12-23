// HOW MUCH ROOM MUST HE HAVE? (DRAGON.ways, the lead's reading, fixed before the numbers): the smallest of 12, 10, 8 and 6 m of clear floor in
// two directions at which a runner is still never hit, from 30 starting places in her court; and a dragon must be a thing he meets: at
// least one in 15 of 20 whole fights, never more than three in one. Report only, long form (JOURNEY_LONG=1).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, Rng, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { HUNT_DRAGON } from '../shared/huntDragon';
import { DragonRun, fight, huntDragonOf } from './bots';
import { DRAGON } from './empress';
import { court, type Court } from './testkit';

const AS_SHIPPED = { ...DRAGON };
const WAYS = [12, 10, 8, 6];
const PLACES = 30;
let base: Level;
beforeAll(() => {
  if (longForm()) base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
afterEach(() => void Object.assign(DRAGON, AS_SHIPPED));

/** Her court with her two guards; she stands at `home` if it is given. */
function level(home?: Vec3): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const enemies = base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...(s.id === her.id && home ? home : s.pos) } }));
  return { ...base, spawns: { ...base.spawns, enemies } };
}
type Her = { force: string | null; castCd: number; health: { hp: number; max: number } };

describe.runIf(longForm())('the hunting dragon: how much room he needs', () => {
  for (const ways of WAYS)
    it(`${ways} m: a runner from ${PLACES} places in her court`, { timeout: 3_600_000 }, () => {
      Object.assign(DRAGON, { on: true, ways });
      const probe = court({ level: level() });
      const c = probe.empress.courtRect;
      const floorY = probe.empress.pos.y;
      const rng = new Rng(0xd157);
      const spot = (): Vec3 => {
        for (;;) {
          const p = { x: rng.range(c.x0 + 0.6, c.x1 - 0.6), y: floorY, z: rng.range(c.z0 + 0.6, c.z1 - 0.6) };
          const y = probe.sim.physics.groundHeight(p.x, p.z, floorY + 1).y;
          if (Math.abs(y - floorY) < 0.4 && probe.sim.physics.isFree(bodyBox({ pos: { ...p, y: y + 0.05 }, radius: 0.4, height: 1.8 }))) return { ...p, y };
        }
      };
      const hit: Record<string, string[]> = { 'at once': [], '0.4 s late': [] };
      const ends: Record<string, number> = {};
      const refused: Record<string, number> = {};
      let allowed = 0, drawn = 0;
      for (; allowed < PLACES && drawn < 1500; drawn++) {
        const [home, me] = [spot(), spot()];
        if (distXZ(home, me) < HUNT_DRAGON.minBirth + 1.2) continue;
        const start = (): Court => {
          const w = court({ level: level(home), gates: true, playerAt: me, playerYaw: 0 }); // (shut at once: he cannot run out through leaves still swinging)
          w.run(0.05);
          w.engage();
          const E = w.empress as unknown as Her;
          E.health.hp = E.health.max / 2;
          E.castCd = 0;
          E.force = 'fan';
          for (let i = 0; i < 90 && !w.empress.stats.dragons && !Object.keys(w.empress.stats.dragonRefused).length; i++) w.step(scriptedInput([], [], [], 0));
          return w;
        };
        let cast = true;
        for (const [name, late] of [['at once', 0], ['0.4 s late', 0.4]] as const) {
          const w = start();
          if (!w.empress.stats.dragons) {
            const why = Object.keys(w.empress.stats.dragonRefused)[0] ?? 'no cast';
            refused[why] = (refused[why] ?? 0) + 1;
            cast = false;
            break;
          }
          const runner = new DragonRun(w);
          const from = w.sim.time + late;
          for (let v = huntDragonOf(w.empress), i = 0; v && i < 400; v = huntDragonOf(w.empress), i++)
            w.step(w.sim.time < from - 1e-9 ? scriptedInput([], [], [], 0) : scriptedInput(['forward'], [], [], runner.next(v.line[0])));
          const by = Object.keys(w.empress.stats.dragonEnds)[0] ?? 'none';
          if (name === 'at once') ends[by] = (ends[by] ?? 0) + 1;
          if (by === 'hit') hit[name].push(`her (${home.x.toFixed(1)}, ${home.z.toFixed(1)}) him (${me.x.toFixed(1)}, ${me.z.toFixed(1)})`);
        }
        if (cast) allowed++;
      }
      console.log(`[dragon-ways] ${ways} m: ${allowed} places from ${drawn} drawn, refused ${JSON.stringify(refused)}; runs at once: hit ${hit['at once'].length}, ends ${JSON.stringify(ends)}; 0.4 s late: hit ${hit['0.4 s late'].length}${hit['at once'].length ? `; hit from ${hit['at once'].join(' | ')}` : ''}`);
      expect(drawn).toBeGreaterThan(0);
      expect(ends.owner ?? 0, 'every dragon hunted to its own end').toBe(0);
    });

  for (const otherFire of [AS_SHIPPED.otherFire, 1.5])
    for (const ways of WAYS)
      it(`${ways} m, ${otherFire} s after other fire: 20 whole fights`, { timeout: 7_200_000 }, () => {
        Object.assign(DRAGON, { on: true, ways, otherFire });
        const per: number[] = [];
        const refused: Record<string, number> = {};
        const by = { fan: 0, line: 0, ring: 0 };
        let won = 0, hits = 0, inWay = 0, phase2 = 0;
        for (const kind of ['decent', 'skilled'] as const)
          for (let seed = 1; seed <= 10; seed++) {
            let e: Court['empress'] | null = null;
            let p2 = 0;
            const r = fight(kind, seed, {
              arena: level(),
              berserk: true,
              setup: (w) => void (e = w.empress),
              onStep: (w) => {
                if (w.empress.alive() && w.empress.bossInfo().phase === 2) p2 += FIXED_DT;
              },
            });
            per.push(r.dragons);
            phase2 += p2;
            for (const [k, v] of Object.entries((e as unknown as Court['empress']).stats.dragonRefused)) refused[k] = (refused[k] ?? 0) + v;
            for (const k of ['fan', 'line', 'ring'] as const) by[k] += r.castsBy[k];
            won += r.won ? 1 : 0;
            hits += r.dragonHits;
            inWay += r.guardInWay > 0 ? 1 : 0;
          }
        console.log(`[dragon-ways] fights, ${ways} m, ${otherFire} s: met in ${per.filter((n) => n > 0).length} of 20, most in one ${Math.max(...per)}, each ${per.join(' ')} (10 decent, 10 skilled); pips lost to them ${hits}, won ${won}, ${(phase2 / 20).toFixed(0)} s of her second phase each; casts ${JSON.stringify(by)}; refused ${JSON.stringify(refused)}; fights with a guard in his way ${inWay}`);
        expect(per.length).toBe(20);
      });
});
