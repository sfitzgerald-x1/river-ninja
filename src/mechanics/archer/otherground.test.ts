// THE 40 m BOW AND ANOTHER GROUP's FIGHT (the lead's rule): beyond the 30 m she always had, an archer begins no draw at a player who stands on
// another group's ground, unless he has hit her with something thrown; that lapses when she loses him. Inside 30 m, and on open ground, nothing
// changes; another group's ambush ground stays closed at any distance.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';

import { box3, Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { alongYaw } from '../bandit/botkit';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, onGround, otherGrounds, type ArcherActor } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid, type Arena } from './testkit';

const G = ARCHER_AI.otherGround;
const PI = Math.PI;
const T = { timeout: 120_000 };
/** A posted lookout at z `d` over a player at the origin; group 7's spawns stand in the level's data only (nobody of it in the world). */
function over(d: number, others: EnemySpawn[], o: { wall?: boolean; player?: Vec3 } = {}): Arena {
  const L: Level = flatLevel(o.wall ? [solid(box3(28, 0, -2, 32, 6, -1))] : []);
  L.spawns.enemies = others;
  const w = arena([archerSpawn(10, at(0, 0, d), PI, { watch: [at(0, 1.2, 0)] })], o.player ?? at(0, 0, 0), { level: L, player: 'stub' });
  w.run(0.05);
  return w;
}
const hold = (w: Arena, d: number) => {
  Object.assign(w.archers[0].pos, { x: 0, z: d });
  w.archers[0].vel.x = w.archers[0].vel.z = 0;
};
const draws = (w: Arena) => w.events('enemyTelegraph', (p) => p.kind === 'shoot' && p.enemyId === 10).length;
const watched = (w: Arena, d: number, s: number) =>
  w.run(s, undefined, () => {
    hold(w, d);
    w.alertAll();
  });
const throwAt = (w: Arena, a: ArcherActor, from: Vec3) => {
  const hit = makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0, lift: 0 });
  hit.thrownFrom = { x: from.x, y: from.y + 1.02, z: from.z };
  deliverHit(w.ctx(), a, hit);
};
const post7 = bladeSpawn(70, at(4, 0, 0), 0, { groupId: 7 });

describe("another group's ground, beyond 30 m", () => {
  it('no draw at 36 m while he stands on it; at 28 m, or off it, or on her own group’s, she shoots as ever', T, () => {
    const count = (d: number, others: EnemySpawn[]) => {
      const w = over(d, others);
      watched(w, d, 8);
      return draws(w);
    };
    const row = { 'on it, 36 m': count(36, [post7]), 'on it, 28 m': count(28, [post7]), 'open ground, 36 m': count(36, [bladeSpawn(70, at(G.r + 2, 0, 0), 0, { groupId: 7 })]), 'her own group, 36 m': count(36, [{ ...post7, groupId: 1 }]) };
    console.log(`[other-ground] draws in 8 s: ${Object.entries(row).map(([k, n]) => `${k}: ${n}`).join(' · ')}`);
    expect(row['on it, 36 m']).toBe(0);
    for (const k of ['on it, 28 m', 'open ground, 36 m', 'her own group, 36 m'] as const) expect(row[k], k).toBeGreaterThan(0);
  });

  it('a fight leaves its posts behind: at 36 m on open ground she holds while a living, alert man of another group is within 15 m of him; not for one farther off, dead, or of her own', T, () => {
    const count = (foe: EnemySpawn, how?: (e: Actor) => void) => {
      const L = flatLevel();
      const w = arena([archerSpawn(10, at(0, 0, 36), PI, { watch: [at(0, 1.2, 0)] }), foe], at(0, 0, 0), { level: L, player: 'stub' });
      const e = w.enemies.find((q) => q.id === foe.id)!;
      const stay = { ...e.pos };
      w.run(0.05);
      w.run(8, undefined, () => {
        hold(w, 36);
        Object.assign(e.pos, stay); // (he is held where the row wants him)
        (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
        w.alertAll();
        how?.(e);
      });
      return draws(w);
    };
    // (his post stands 60 m off in the level's data: the level the arena is given has no spawns, so no ground of his is there at all)
    const f = (x: number, groupId: number): EnemySpawn => bladeSpawn(80, at(x, 0, 0), 0, { groupId });
    const row = { 'at him, 12 m': count(f(12, 7)), 'vanished for a leap, 12 m': count(f(12, 7), (e) => void ((e as unknown as { alive(): boolean }).alive = () => false)), '20 m off': count(f(20, 7)), 'her own group': count(f(12, 1)) };
    console.log(`[other-ground] another's fight, draws in 8 s: ${Object.entries(row).map(([k, n]) => `${k}: ${n}`).join(' · ')}`);
    expect(row['at him, 12 m']).toBe(0);
    expect(row['vanished for a leap, 12 m']).toBe(0);
    expect(row['20 m off']).toBeGreaterThan(0);
    expect(row['her own group']).toBeGreaterThan(0);
  });

  it('he throws at her from there and hits: she answers; once she has lost him, she is back under the rule', T, () => {
    const w = over(36, [post7], { wall: true });
    watched(w, 36, 3);
    expect(draws(w)).toBe(0);
    throwAt(w, w.archers[0], w.player.pos);
    watched(w, 36, 6);
    const answered = draws(w);
    expect(answered, 'she answers').toBeGreaterThan(0);
    // out of her sight behind a wall until she has lost him (nobody tells her where he is), then back on that ground
    Object.assign(w.player.pos, at(30, 0, -6));
    w.run(20, undefined, () => {
      hold(w, 36);
      return w.archers[0].awareness() !== 'alert';
    });
    expect(w.archers[0].awareness(), 'she has lost him').not.toBe('alert');
    Object.assign(w.player.pos, at(0, 0, 0));
    w.run(4, undefined, () => hold(w, 36)); // (an arrow or a draw of before is over)
    const n = draws(w);
    watched(w, 36, 8);
    console.log(`[other-ground] ${answered} draws after his throw; ${draws(w) - n} in 8 s once she had lost him`);
    expect(draws(w) - n).toBe(0);
  });

  it('a hit that was not thrown at her changes nothing, nor does another player’s ground: an ambush stays closed at any distance', T, () => {
    const w = over(36, [post7]);
    deliverHit(w.ctx(), w.archers[0], makeHit(w.player, w.archers[0], { kind: 'swipe', damage: 1, knockback: 0, lift: 0 }));
    watched(w, 36, 6);
    expect(draws(w)).toBe(0);
    const trap = { ...post7, ambush: { at: at(4, 0, 0), radius: 3 } } as EnemySpawn;
    const near = over(24, [trap]);
    watched(near, 24, 6);
    expect(draws(near)).toBe(0);
  });
});

describe('a fight lasts a moment longer than its last step within 15 m', () => {
  it('his man is at 12 m, then at 20 m: no draw at 36 m for 3 s more, then she shoots; is that man killed as they part, she shoots at once', T, () => {
    const first = (dies: boolean, phase = 0) => {
      const w = arena([archerSpawn(10, at(0, 0, 36), PI, { watch: [at(0, 1.2, 0)] }), bladeSpawn(80, at(12, 0, 0), 0, { groupId: 7 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
      const e = w.enemies.find((q) => q.id === 80)!;
      const run = (s: number, x: number, called: boolean) =>
        w.run(s, undefined, () => {
          hold(w, 36);
          Object.assign(e.pos, { x, z: 0 });
          (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
          if (called) w.alertAll();
        });
      w.run(0.05);
      run(5 + phase * 0.23, 12, true);
      expect(draws(w), 'while he is at 12 m').toBe(0);
      const t0 = w.sim.time;
      if (dies) deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage: 999, knockback: 0 }));
      run(12, 20, true);
      const d = w.events('enemyTelegraph', (p) => p.kind === 'shoot' && p.enemyId === 10).find((q) => q.time >= t0);
      return d ? d.time - t0 : Infinity;
    };
    const parted = first(false), killed = first(true);
    console.log(`[other-ground] the fight parts at 20 m: her first draw ${parted.toFixed(2)} s later; its man killed: ${killed.toFixed(2)} s`);
    expect(parted).toBeGreaterThanOrEqual(G.linger - 1e-6);
    expect(parted).toBeLessThan(G.linger + 4);
    expect(killed).toBeLessThan(G.linger);
    // (a player who has really got away is an ordinary target again: 20 fights parted at other moments of her clock)
    const all = Array.from({ length: 20 }, (_, i) => first(false, i + 1));
    console.log(`[other-ground] 20 fights parted: first draws after ${Math.min(...all).toFixed(2)} to ${Math.max(...all).toFixed(2)} s`);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(G.linger - 1e-6);
    expect(all.filter((t) => t < G.linger + 4).length).toBeGreaterThanOrEqual(18);
  });
});

describe('on the journey: archer 2101 and group 233 (the pair that gains most)', () => {
  it('20 fights of a minute on its ground: no draw at him from beyond 30 m; one throw at her, and she answers', { timeout: 1_200_000 }, () => {
    const L = buildJourney(1);
    const her = L.spawns.enemies.find((e) => e.id === 2101)!;
    const foes = L.spawns.enemies.filter((e) => e.groupId === 233);
    const quiet = otherGrounds(L, her.groupId).filter((g) => g.groupId === 233);
    expect(foes.length).toBeGreaterThan(0);
    // places on 233's ground in her clear view, 30 to 40 m off
    const probe = arena([her], foes[0].pos, { level: L, player: 'stub' });
    const bow = { x: her.pos.x, y: her.pos.y + 1.35, z: her.pos.z };
    const places: Vec3[] = [];
    for (let dx = -60; dx <= 60; dx += 1)
      for (let dz = -60; dz <= 60; dz += 1) {
        const p = { x: her.pos.x + dx, y: 0, z: her.pos.z + dz };
        p.y = probe.sim.physics.groundHeight(p.x, p.z, foes[0].pos.y + 4).y;
        const chest = { x: p.x, y: p.y + 1.02, z: p.z };
        const d = Math.hypot(chest.x - bow.x, chest.y - bow.y, chest.z - bow.z);
        if (d > 31.5 && d < ARCHER.maxRange - 1.5 && onGround(quiet, p) && probe.sim.physics.lineOfSight(bow, chest)) places.push(p);
      }
    expect(places.length, 'she can see some of it from there').toBeGreaterThan(0);
    const rng = new Rng(0x2101);
    let far = 0, near = 0, onIt = 0, offIt = 0, steps = 0, answered = 0, refused = 0, widest = 0, worlds = 0;
    const fails: string[] = [];
    for (let run = 0; run < 20; run++) {
      const start = places[rng.int(0, places.length - 1)];
      // (233 is one phantom: he strikes only once she has been alert to him for a second, or his first stroke would be an assassination and the
      //  minute a second long; should she die all the same, the minute goes on in a fresh world)
      for (let k = 0, fresh = 0; k < 3600; fresh++) {
      expect(fresh, `run ${run}: fights that end at once are no fights`).toBeLessThan(30);
      const w = arena([her, ...foes], start, { level: L });
      const a = w.archers.find((q) => q.id === 2101)!;
      const me = w.player;
      const range = () => Math.hypot(a.pos.x - me.pos.x, a.pos.y + 1.35 - me.pos.y - 1.02, a.pos.z - me.pos.z);
      const fromPosts = () => Math.min(...foes.map((f) => Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z)));
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId !== 2101 || e.kind !== 'shoot') return;
        if (range() <= G.beyond) near++;
        else {
          far++;
          fails.push(`run ${run} at ${w.sim.time.toFixed(1)} s: from ${range().toFixed(1)} m, he ${fromPosts().toFixed(1)} m from the group's nearest post${onGround(quiet, me.pos) ? ', on its ground' : ''}`);
        }
      });
      w.run(0.05);
      // the fight goes where it goes: in even runs he stands and trades strokes, in odd ones he runs from them and turns again (kiting). Nobody
      // dies of it (a minute is a minute), and she is told where he is all the while
      const well = (x: unknown) => (x as { health?: { heal?(n: number): void } }).health?.heal?.(99);
      let awake = 0;
      for (; k < 3600; k++) {
        well(me);
        for (const e of w.enemies) if (e.id !== 2101 && e.hp() > 0) well(e);
        if (k % 30 === 0) w.alertAll();
        const far2 = (e: Actor) => Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        const foe = (w.enemies as Actor[]).filter((e) => e.id !== 2101 && e.hp() > 0).sort((p, q) => far2(p) - far2(q))[0]; // (by health: vanished for a leap, a phantom is not alive() and yet at him)
        if (!foe) break;
        awake = (foe as unknown as { awareness(): string }).awareness() === 'alert' ? awake + 1 : 0;
        const toFoe = Math.atan2(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z);
        const flees = run % 2 === 1 && k % 300 < 170; // (2.8 s away, 2.2 s back at them)
        const yaw = flees ? toFoe + Math.PI + (run % 4 === 1 ? 0.5 : -0.5) : toFoe;
        w.step(alongYaw(me, yaw, null, flees || far2(foe) > 1.6 ? ['forward'] : [], !flees && awake > 60 && foe.alive() && far2(foe) < 2.4 && k % 18 === 0 ? ['attack'] : []));
        steps++;
        widest = Math.max(widest, fromPosts());
        if (range() > G.beyond && range() <= ARCHER.maxRange && a.debug().sinceSeen === 0) onGround(quiet, me.pos) ? onIt++ : offIt++;
      }
      refused += a.otherGroundRefused;
      worlds++;
      }
      // alone with her at the place he began at: a minute's rule still holds, then one thrown hit
      const q = arena([her], start, { level: L, player: 'stub' });
      const b = q.archers[0];
      q.run(3, undefined, () => q.alertAll());
      expect(q.events('enemyTelegraph').length, `run ${run}: silent before his throw`).toBe(0);
      throwAt(q, b, start);
      q.run(8, undefined, () => q.alertAll());
      if (q.events('enemyTelegraph').length) answered++;
    }
    const share = (n: number) => `${((100 * n) / steps).toFixed(0)} %`;
    console.log(`[other-ground] 2101 over group 233: ${places.length} places; 20 fights in ${worlds} worlds, ${(steps / 3600).toFixed(1)} minutes, as far as ${widest.toFixed(1)} m from its posts; in her sight 30 to 40 m off on its ground ${share(onIt)}, off it ${share(offIt)} of the time; draws at him from beyond 30 m ${far}, from nearer ${near}; refused by the rule ${refused}; answered his throw in ${answered} of 20`);
    for (const f of fails) console.log(`[other-ground]   ${f}`);
    expect(steps, 'twenty whole minutes').toBe(20 * 3600);
    expect(onIt + offIt, 'the fights were in her reach at all').toBeGreaterThan(0);
    expect(fails, 'wherever the fight goes, no draw at him from beyond 30 m').toEqual([]);
    expect(answered).toBe(20);
  });
});
