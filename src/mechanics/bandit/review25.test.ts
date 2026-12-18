// K-SLEEP — Actor.canSleep for bandits OUTSIDE forts under the Sim's `activation` option (off by default): only the
// motionless and unaware sleep (seated resters, guards at their post, road ambushers lying in wait); never a patrol,
// never in a fight, never a King's henchman or a post inside a fort, never an ambusher whose trigger reaches beyond
// sleepTriggerReach. Real player + real kit; the same seeded scenes run with the option off and on.
import { describe, expect, it, vi } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { ACTIVATION } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CAMP, campLevel, kingSpawn } from './arena';
import { BANDIT_AI, type BanditActor } from './bandit';
import { at, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

/** A 400 m plain with the toll camp at its centre (the camp's own bandits are inside a fort: they never sleep). */
const plain = () => ({ ...campLevel(), bounds: box3(-200, -30, -200, 200, 60, 200), terrain: terrainFromFn(-200, -200, 1, 401, 401, () => 0) });
/** Road groups north of the camp (clear of its palisade), 70–140 m from a player standing at (0, 0, −60): a seated rest group, a standing
 *  guard pair, a near-trigger ambush pair, a patrol and a far-trigger ambusher. */
function roadSpawns(): EnemySpawn[] {
  return [
    spawn(801, at(-40, 0, 40), Math.PI, { groupId: 81, rest: 'sit' }),
    spawn(802, at(-38.5, 0, 40), Math.PI, { groupId: 81, rest: 'sit' }),
    spawn(811, at(45, 0, 50), Math.PI, { groupId: 82 }),
    spawn(812, at(47, 0, 50), Math.PI, { groupId: 82 }),
    spawn(821, at(-45, 0, 25), 0, { groupId: 83, ambush: { at: at(-40, 0, 20), radius: 2.5 } }),
    spawn(822, at(-35, 0, 25), 0, { groupId: 83, ambush: { at: at(-40, 0, 20), radius: 2.5 } }),
    spawn(831, at(40, 0, 70), 0, { groupId: 84, patrol: [at(40, 0, 70), at(40, 0, 80)] }),
    spawn(841, at(60, 0, 100), 0, { groupId: 85, ambush: { at: at(60, 0, 30), radius: 3 } }),
  ];
}
type W = ReturnType<typeof setupReal>;
const scene = (activation: boolean, player = at(0, 0, -60)) => setupReal([kingSpawn(), ...roadSpawns()], player, plain(), 0, { activation, autoRespawn: false });
const road = (w: W) => w.bandits().filter((b) => b.groupId >= 81) as BanditActor[];
const state = (b: BanditActor) => `${b.id} ${b.pos.x.toFixed(9)},${b.pos.y.toFixed(9)},${b.pos.z.toFixed(9)} y${b.view().yaw.toFixed(9)} ${b.awareness()} ${b.isSeated() ? 'sit' : ''}${b.isLurking() ? 'lurk' : ''} ${b.debug().action} hp${b.hp()}`;

describe('K-SLEEP: who sleeps', () => {
  it('the motionless and unaware sleep (seated, guards at their post, a near-trigger ambush); a patrol, a far-trigger ambusher and the camp (a fort, the King\'s henchmen) never do', () => {
    const w = scene(true);
    w.run(2);
    const sleeps = new Map(road(w).map((b) => [b.id, b.canSleep(w.ctx())]));
    expect([801, 802, 811, 812, 821, 822].map((id) => sleeps.get(id))).toEqual([true, true, true, true, true, true]);
    expect(sleeps.get(831)).toBe(false); // patrol
    expect(sleeps.get(841)).toBe(false); // its trigger is 70 m from its hide
    expect(distXZ(at(60, 0, 100), at(60, 0, 30)) + 3).toBeGreaterThan(BANDIT_AI.sleepTriggerReach);
    const camp = w.bandits().filter((b) => b.groupId === CAMP.groupId);
    for (const b of camp) expect(b.canSleep(w.ctx())).toBe(false);
  });
});

describe('K-SLEEP: equivalence — the option changes nothing a player can notice', () => {
  for (const [label, z] of [['70–140 m (the thin tier)', -60], ['beyond 120 m (dormant), then walked back into the thin tier', -150]] as const)
    it(`20 s with the player standing ${label}: every road bandit ends in the same state (positions to 1e-9) with the option off and on — and the sleepers really slept`, () => {
      const a = scene(false, at(0, 0, z));
      const b = scene(true, at(0, 0, z));
      a.run(10);
      b.run(10);
      const sleepers = road(b).filter((x) => [801, 802, 811, 812, 821, 822].includes(x.id));
      for (const x of sleepers) {
        expect(x.canSleep(b.ctx())).toBe(true);
        expect(distXZ(x.pos, b.player.pos)).toBeGreaterThan(ACTIVATION.full);
      }
      const walk = (t: number) => (t < 25 && z < -100 ? scriptedInput(['forward'], [], [], 0) : scriptedInput([], [], [], 0));
      a.run(10, walk);
      b.run(10, walk);
      expect(road(b).map(state)).toEqual(road(a).map(state));
    });

  for (const seed of [1, 2, 3, 4, 5, 6])
    it(`seeded approach ${seed}: the player sprints in from 150 m — every awareness change and ambush happens on the SAME tick with the option off and on`, () => {
      const rng = new Rng(seed);
      const targets = [at(-39, 0, 40), at(46, 0, 50), at(-40, 0, 20)]; // clear of the camp's palisade
      const goal = targets[seed % targets.length];
      const start = at(goal.x + rng.range(-30, 30), 0, goal.z - 150);
      const yaw = Math.atan2(goal.x - start.x, goal.z - start.z);
      const run = (activation: boolean) => {
        const w = setupReal([kingSpawn(), ...roadSpawns()], start, plain(), 0, { activation, autoRespawn: false });
        w.run(20, () => scriptedInput(['forward', 'sprint'], [], [], yaw));
        return w.log.filter((e) => (e.type === 'awareness' || e.type === 'ambush') && ((e.p.enemyId as number) >= 800 || e.type === 'ambush')).map((e) => `${Math.round(e.time * 60)} ${e.type} ${e.p.enemyId ?? e.p.groupId} ${e.p.level ?? ''}`);
      };
      const off = run(false);
      const on = run(true);
      expect(off.length).toBeGreaterThan(0);
      expect(on).toEqual(off);
    });
});

describe('K-SLEEP: never asleep in a fight', () => {
  it('on every tick of a road fight and of the King\'s camp fight, no bandit that is not unaware and still — and no henchman — can sleep', () => {
    const w = setupReal([kingSpawn(), ...roadSpawns()], at(-39, 0, 30), plain(), 0, { activation: true, autoRespawn: false });
    let checked = 0;
    for (let n = 0; n < 900; n++) {
      w.step(n % 20 === 0 ? scriptedInput([], ['attack'], [], 0) : n % 47 === 0 ? scriptedInput([], ['dodge'], [], 0) : undefined);
      for (const b of w.bandits()) {
        if (!b.alive()) continue;
        const busy = b.awareness() !== 'unaware' || b.debug().action !== 'none' || b.groupId === CAMP.groupId;
        if (busy) {
          checked++;
          expect(b.canSleep(w.ctx()), `${b.id} ${b.awareness()} ${b.debug().action}`).toBe(false);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('the camp at the King\'s fire (inside his fort): none of his henchmen ever sleeps, even 100 m from the player', () => {
    const sitters = [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.fire.x - 1.5 + i * 1.5, 0, CAMP.fire.z + 1.6), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
    const w = setupReal([kingSpawn(), ...sitters], at(0, 0, -110), plain(), 0, { activation: true, autoRespawn: false });
    for (let n = 0; n < 120; n++) {
      w.step();
      for (const b of w.bandits()) expect(b.canSleep(w.ctx())).toBe(false);
    }
    expect(ACTIVATION.full).toBeLessThan(110);
  });
});
