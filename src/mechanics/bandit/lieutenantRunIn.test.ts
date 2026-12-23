// THE RUN-IN of the bandit lieutenant: one who keeps backing away from his guard is struck all the same (without it: never, at 1.7 m/s and more).
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { BANDIT } from '../shared/tuning';
import { isBandit, type BanditActor } from './bandit';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setup, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
const SWITCH = LIEUTENANT.runIn as { on: boolean };
afterEach(() => { SWITCH.on = true; });
const field = (): Level => ({ ...flatLevel(), bounds: box3(-80, -30, -40, 80, 60, 640), terrain: terrainFromFn(-80, -40, 4, 41, 171, () => 0) });
/** The player held by hand, backing straight away from him at `speed`, `secs` long. */
function play(on: boolean, speed: number, secs: number, men = 0, L = 900) {
  SWITCH.on = on;
  const q = at(0, 0, 6);
  const w = setup([spawn(L, at(0, 0, 0), 0, {}, 'lieutenant'), ...Array.from({ length: men }, (_, i) => spawn(L + 1 + i, at(i ? 2.5 : -2.5, 0, -1), 0))], q, field(), 0, { check: false });
  const all = w.sim.actors.filter(isBandit) as BanditActor[], he = all.find(isLieutenant) as LieutenantActor, p = w.player as unknown as Held;
  const hold = () => { Object.assign(p.pos, q); Object.assign(p.vel, at(0, 0, 0)); p.health.hp = p.health.max; p.health.invuln = 0; };
  hold(); w.step();
  for (const b of all) b.notice(w.ctx(), { ...p.pos } as Vec3, 'boss');
  let first = Infinity, told = Infinity, early = 0;
  for (let i = 0; i < secs * 60; i++) {
    const d = Math.max(distXZ(he.pos, q), 1e-3);
    q.x = Math.max(-75, Math.min(75, q.x + ((q.x - he.pos.x) / d) * (speed / 60)));
    q.z += ((q.z - he.pos.z) / d) * (speed / 60);
    const [tells, hits] = [w.events('enemyTelegraph').filter((e) => e.p.enemyId === L).length, w.events('hit').filter((e) => e.p.attackerId === L).length];
    hold(); w.step();
    if (w.events('enemyTelegraph').filter((e) => e.p.enemyId === L).length > tells) { told = i / 60; first = Math.min(first, told); }
    // (never a blow without its whole warning before it)
    if (w.events('hit').filter((e) => e.p.attackerId === L).length > hits && i / 60 - told < BANDIT.swing.telegraph - 0.02) early++;
  }
  const n = (id: (k: number) => boolean) => w.events('enemyTelegraph').filter((e) => id(e.p.enemyId as number)).length;
  return { first, his: n((k) => k === L), men: n((k) => k !== L), hits: w.events('hit').filter((e) => e.p.targetId === p.id).length, early };
}

describe('the run-in', () => {
  it.each([1.7, 2.2, 3, 3.5])('backing away at %f m/s: he attacks, every blow told in full', (speed) => {
    const off = play(false, speed, 20), on = play(true, speed, 20);
    console.log(`[runin] ${speed} m/s: first attack ${off.first.toFixed(1)} -> ${on.first.toFixed(1)} s, attacks in 20 s ${off.his} -> ${on.his}, hits ${off.hits} -> ${on.hits}, untold ${on.early}`);
    expect(on.first).toBeLessThan(15);
    expect(on.early).toBe(0);
  });
  it('a player who stands: nothing changes', () => {
    expect(play(true, 0, 20)).toEqual(play(false, 0, 20));
  });
  it('his men strike as often as before beside him', () => {
    // (six runs each: one alone swings by a tenth either way)
    for (const speed of [0, 1.7, 3.5]) {
      const S = [0, 0, 0, 0];
      for (let k = 0; k < 6; k++) {
        const off = play(false, speed, 60, 2, 900 + 10 * k), on = play(true, speed, 60, 2, 900 + 10 * k);
        [off.men, on.men, off.hits, on.hits].forEach((v, i) => { S[i] += v / 6; });
      }
      console.log(`[runin] with two men, ${speed} m/s, a minute: men's blows ${S[0].toFixed(1)} -> ${S[1].toFixed(1)}, hits in all ${S[2].toFixed(1)} -> ${S[3].toFixed(1)}`);
      expect(S[1]).toBeGreaterThanOrEqual(0.9 * S[0]);
    }
  });
});
