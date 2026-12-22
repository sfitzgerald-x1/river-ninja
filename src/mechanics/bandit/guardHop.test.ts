// GUARD BOX, the Mechanics Lead's question: does the edge help a player who hops in and out over it every 0.4 s, swinging all the
// time? HIS BAR: no worse than against bandits WITHOUT a box. (Hit and run helps against any three bandits: the third waits his
// turn and can die before it comes, box or no box, so "none dies without having begun a swing" is no bar for this player.)
import { describe, expect, it } from 'vitest';
import { box3, Rng, type Box3 } from '../../core/math';
import { GameEye, senseFor } from '../combat/fighter';
import { at, flatLevel, setupReal, spawn } from './testkit';

const BIG: Box3 = box3(-14, 0, 0, 14, 0, 38);

/** At most a minute. `hearts`: he has that many and none comes back by waiting; 0: he is refilled every step. */
function minute(seed: number, hop: boolean, box: boolean, hearts = 0) {
  const rng = new Rng(0x4095 + seed * 131);
  const w = setupReal([-4, 0, 4].map((x, i) => spawn(9301 + i, at(x + rng.range(-1.5, 1.5), 0, rng.range(7, 9)), Math.PI, { groupId: 93, ...(box ? { guardBox: BIG } : {}) })), at(0, 0, hop ? -1 : 2.5), flatLevel(), 0, { check: false, autoRespawn: false });
  const foes = w.bandits();
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  if (hearts > 0) {
    health.max = health.hp = hearts;
    (health as unknown as { heal(n: number): void }).heal = () => {};
  }
  let last = -Infinity;
  let crossed = 0;
  let was = false;
  for (let i = 0; i < 60 * 60 && foes.some((b) => b.alive()) && w.player.alive(); i++) {
    if (hearts === 0) health.hp = health.max;
    const s = senseFor(w.sim, w.player, foes, []);
    const near = [...s.enemies].sort((a, b) => s.dist(a) - s.dist(b))[0];
    const z = w.player.pos.z;
    // the hopper: 0.4 s in, 0.4 s out, never far from the edge; the other: to the nearest, but never out over it
    const want = hop ? (z > 1.5 ? -1 : z < -3.2 ? 1 : Math.floor(i / 24) % 2 === 0 ? 1 : -1) : z < 1.2 ? 1 : near && s.dist(near) > 2.2 ? (near.pos.z > z ? 1 : 0) : 0;
    const aim = near ? s.chest(near) : at(0, 1, 10);
    const facing = Math.cos(Math.atan2(aim.x - w.player.pos.x, aim.z - z)); // (forward is toward the one he aims at)
    const keys = want === 0 ? [] : [want * facing > 0 ? 'forward' : 'back'];
    const swing = !!near && s.dist(near) <= 3.5 && s.t - last >= 7 / 60 - 1e-9;
    if (swing) last = s.t;
    w.step(eye.see(s.aim(aim, keys as never, swing ? ['attack'] : [])));
    const inside = w.player.pos.z >= 0;
    if (inside !== was) crossed++;
    was = inside;
  }
  const swung = (id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id).length > 0;
  return {
    won: w.player.alive() && foes.every((b) => !b.alive()),
    left: Math.max(0, health.hp),
    t: w.sim.time,
    crossed,
    fallen: foes.filter((b) => !b.alive()).length,
    silent: foes.filter((b) => !b.alive() && !swung(b.id)).length,
    his: w.events('hit', (p) => p.attackerId === w.player.id && (p.damage as number) > 0).length,
    theirs: w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0).length,
    begun: w.events('enemyTelegraph').length,
  };
}

describe('a player who hops in and out over the edge', () => {
  const seeds = Array.from({ length: 20 }, (_, k) => k + 1);
  const sum = (rows: ReturnType<typeof minute>[], f: (r: ReturnType<typeof minute>) => number) => rows.reduce((a, r) => a + f(r), 0);
  it('20 stands: no more bandits die without having begun a swing, and he is hit about as often, as without a box', () => {
    const line = (box: boolean) => {
      const rows = seeds.map((s) => minute(s, true, box));
      const t = sum(rows, (r) => r.t);
      const out = { silent: sum(rows, (r) => r.silent), hits: (60 * sum(rows, (r) => r.his)) / t, blows: (60 * sum(rows, (r) => r.theirs)) / t };
      console.log(`[guardHop] ${box ? 'box' : 'no box'}: fallen ${sum(rows, (r) => r.fallen)} of 60, without a swing begun ${out.silent} | his hits a minute ${out.hits.toFixed(1)} | theirs on him ${out.blows.toFixed(1)} | the edge crossed ${(sum(rows, (r) => r.crossed) / rows.length).toFixed(0)} times a stand`);
      return out;
    };
    const boxed = line(true);
    const free = line(false);
    expect(boxed.silent).toBeLessThanOrEqual(free.silent + 2);
    expect(boxed.hits).toBeLessThanOrEqual(free.hits * 1.05);
    expect(boxed.blows).toBeGreaterThanOrEqual(free.blows * 0.75);
  }, 120_000);
  it('with 4 hearts that do not come back: hopping the edge wins him no fight he would lose without a box', () => {
    const line = (hop: boolean, box: boolean) => {
      const rows = seeds.map((s) => minute(s, hop, box, 4));
      console.log(`[guardHop] 4 hearts, ${hop ? 'hopping' : 'inside'}, ${box ? 'box' : 'no box'}: survives all three in ${sum(rows, (r) => (r.won ? 1 : 0))} of 20, hearts left ${(sum(rows, (r) => r.left) / rows.length).toFixed(2)} on average`);
      return { won: sum(rows, (r) => (r.won ? 1 : 0)), left: sum(rows, (r) => r.left) / rows.length };
    };
    const boxed = line(true, true);
    const free = line(true, false);
    line(false, true);
    line(false, false);
    expect(boxed.won).toBeLessThanOrEqual(free.won + 1);
    expect(boxed.left).toBeLessThanOrEqual(free.left + 0.5);
  }, 120_000);
});
