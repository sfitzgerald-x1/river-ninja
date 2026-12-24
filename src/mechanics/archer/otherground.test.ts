// ANOTHER GROUP's FIGHT (the lead's rule, a36d7fe8): an archer begins no draw at a player who stands on another group's ground, at any distance,
// unless he has hit her, with blade or star; that lapses when she loses him. (Before it held only beyond 30 m, for a thrown hit.) Beyond the 30 m
// she always had, a living man of theirs at him closes him to her wherever he stands. The pairs by name and her own ground: border2051.test.ts.
import { describe, expect, it } from 'vitest';
import { makeBanditKing } from '../bandit';
import type { Actor, EnemySpawn, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';

import { box3, Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { placeGarrison } from '../../world/journey/palace/garrison';
import { palaceLift } from '../../world/journey/palace/graph';
import { alongYaw } from '../bandit/botkit';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, ArcherActor, onGround, otherGrounds } from './archer';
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

describe("another group's ground, at any distance", () => {
  it('no draw at 36 m nor at 28 m while he stands on it; off it, or on her own group’s, she shoots as ever', T, () => {
    const count = (d: number, others: EnemySpawn[]) => {
      const w = over(d, others);
      watched(w, d, 8);
      return draws(w);
    };
    const row = { 'on it, 36 m': count(36, [post7]), 'on it, 28 m': count(28, [post7]), 'open ground, 36 m': count(36, [bladeSpawn(70, at(G.r + 2, 0, 0), 0, { groupId: 7 })]), 'her own group, 36 m': count(36, [{ ...post7, groupId: 1 }]) };
    console.log(`[other-ground] draws in 8 s: ${Object.entries(row).map(([k, n]) => `${k}: ${n}`).join(' · ')}`);
    expect(row['on it, 36 m']).toBe(0);
    expect(row['on it, 28 m']).toBe(0);
    for (const k of ['open ground, 36 m', 'her own group, 36 m'] as const) expect(row[k], k).toBeGreaterThan(0);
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

  it('a blow of his that was not thrown opens it to her too; an ambush stays closed at any distance', T, () => {
    const w = over(36, [post7]);
    deliverHit(w.ctx(), w.archers[0], makeHit(w.player, w.archers[0], { kind: 'swipe', damage: 1, knockback: 0, lift: 0 }));
    watched(w, 36, 6);
    expect(draws(w), 'she answers').toBeGreaterThan(0);
    const trap = { ...post7, ambush: { at: at(4, 0, 0), radius: 3 } } as EnemySpawn;
    const near = over(24, [trap]);
    watched(near, 24, 6);
    expect(draws(near)).toBe(0);
  });
});

describe("he runs onto another group's ground, far off", () => {
  const ground = bladeSpawn(70, at(14, 0, 0), 0, { groupId: 7 }); // (10 m round it: he stands 4 m outside at x 0, inside at x 6)
  type P = { shot: string; aborts: Record<string, number>; pressureFacts(): { eligibleSince: number; eligibleAt: number } };
  /** An archer `d` m off, and a living man of group 7 kept at x 14, alert, with no ground of his own in the level: he stands at x -1.2, 15.2 m from him.
   *  (From there he is moved 5.7 m at once: more than 6, and she takes it for a man who has vanished.) */
  const beside = (d: number, x = -1.2) => {
    const w = arena([archerSpawn(10, at(0, 0, d), PI, { watch: [at(0, 1.2, 0)] }), bladeSpawn(80, at(14, 0, 0), 0, { groupId: 7 })], at(x, 0, 0), { level: flatLevel(), player: 'stub' });
    const foe = w.enemies.find((q) => q.id === 80)!;
    const me = { x }; // (where he is kept: every hit pushes him, and moved from there he would go more than 6 m)
    const step = (s: number, until?: () => boolean) =>
      w.run(s, undefined, () => {
        hold(w, d);
        Object.assign(w.player.pos, { x: me.x, z: 0 });
        Object.assign(foe.pos, { x: 14, z: 0 });
        (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
        w.alertAll();
        return until?.();
      });
    w.run(0.05);
    return { w, step, me };
  };
  it('in the middle of her draw from 36 m he runs up to a living, alert man of theirs: called off, nothing loosed; from 28 m, once he has hit her, or on their bare ground, she looses', T, () => {
    const loosed = (k: { w: Arena; me?: { x: number }; step: (s: number, until?: () => boolean) => void }, hits = false) => {
      const a = k.w.archers[0] as unknown as P;
      if (hits) throwAt(k.w, k.w.archers[0], k.w.player.pos);
      k.step(8, () => a.shot === 'draw');
      expect(a.shot, 'she draws at him in the open').toBe('draw');
      const n = k.w.releases(10).length;
      k.w.player.pos.x = 4.5;
      if (k.me) k.me.x = 4.5;
      k.step(ARCHER.drawTelegraph + 0.3);
      return { loosed: k.w.releases(10).length - n, off: a.aborts.zone ?? 0 };
    };
    const bare = over(36, [ground]);
    const row = { far: loosed(beside(36)), near: loosed(beside(28)), answered: loosed(beside(36), true), ground: loosed({ w: bare, step: (s, until) => bare.run(s, undefined, () => { hold(bare, 36); bare.alertAll(); return until?.(); }) }) };
    console.log(`[other-ground] mid-draw he runs up to their man: at 36 m ${row.far.loosed} loosed, ${row.far.off} called off; at 28 m ${row.near.loosed} loosed; after his hit, at 36 m ${row.answered.loosed} loosed; onto their bare ground, at 36 m ${row.ground.loosed} loosed`);
    expect(row.far).toEqual({ loosed: 0, off: 1 });
    expect(row.near).toEqual({ loosed: 1, off: 0 });
    expect(row.answered).toEqual({ loosed: 1, off: 0 });
    expect(row.ground).toEqual({ loosed: 1, off: 0 });
  });
  it('20 of each: with one of theirs at him the draw is broken off; on the ground of a group that is dead it finishes, and a roll dodges that arrow like any other', { timeout: 300_000 }, () => {
    let off = 0, done = 0, dodged = 0;
    for (let i = 0; i < 20; i++) {
      const k = beside(36);
      const a = k.w.archers[0] as unknown as P;
      k.step(0.2 + i * 0.17);
      k.step(8, () => a.shot === 'draw');
      expect(a.shot, `run ${i}: she draws at him in the open`).toBe('draw');
      const n = k.w.releases(10).length;
      k.me.x = k.w.player.pos.x = 4.5;
      k.step(ARCHER.drawTelegraph + 0.3);
      if (k.w.releases(10).length === n && a.aborts.zone === 1) off++;
      // the same place, its man killed before she begins: the ground is still theirs in the level
      for (const rolls of [false, true]) {
        const L = flatLevel();
        L.spawns.enemies = [ground];
        const w = arena([archerSpawn(10, at(0, 0, 36), PI, { watch: [at(0, 1.2, 0)] }), ground], at(0, 0, 0), { level: L, player: 'real' });
        w.run(0.05);
        const foe = w.enemies.find((q) => q.id === 70)!;
        deliverHit(w.ctx(), foe, makeHit(w.player, foe, { kind: 'swipe', damage: 999, knockback: 0 }));
        expect(foe.hp(), 'dead').toBeLessThanOrEqual(0);
        const b = w.archers[0] as unknown as P;
        const each = () => {
          hold(w, 36);
          w.alertAll();
        };
        w.run(0.2 + i * 0.17, undefined, each);
        w.run(8, undefined, () => {
          each();
          return b.shot === 'draw';
        });
        expect(b.shot, 'she draws at him in the open').toBe('draw');
        w.player.pos.x = 5; // (9 m from his post: 1 m inside)
        const t0 = w.sim.time, m = w.releases(10).length;
        let pressed = false;
        w.run(ARCHER.drawTelegraph + ARCHER.arrowLife, (t) => {
          if (rolls && !pressed && t >= t0 + ARCHER.drawTelegraph - 0.15) {
            pressed = true;
            return w.input([i % 2 ? 'left' : 'right'], ['dodge']);
          }
          return w.input([]);
        }, () => hold(w, 36)); // (nobody calls her any more: one arrow)
        const loosed = w.releases(10)[m];
        if (!rolls && loosed) done++;
        if (rolls && loosed && !w.events('projectileImpact', (q) => q.projectileId === loosed.p.projectileId && q.onEntity === true).length) dodged++;
      }
    }
    console.log(`[other-ground] 20 of each: broken off with one of theirs at him ${off}; finished on a dead group's ground ${done}; that arrow dodged by a roll ${dodged}`);
    expect(off).toBe(20);
    expect(done).toBe(20);
    expect(dodged).toBeGreaterThanOrEqual(19);
  });
  it('an alert man of theirs 12 m across and 20 m over his head is not at him: she finishes her draw, and begins the next', T, () => {
    const w = arena([archerSpawn(10, at(0, 0, 36), PI, { watch: [at(0, 1.2, 0)] }), bladeSpawn(80, at(12, 0, 0), 0, { groupId: 7 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    const foe = w.enemies.find((q) => q.id === 80)!;
    const a = w.archers[0] as unknown as P;
    let y = 60;
    const step = (s: number, until?: () => boolean) =>
      w.run(s, undefined, () => {
        hold(w, 36);
        Object.assign(foe.pos, { x: 12, y, z: 0 });
        Object.assign(foe.vel, at(0, 0, 0));
        Object.assign(w.player.pos, at(0, 0, 0));
        (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
        w.alertAll();
        return until?.();
      });
    w.run(0.05);
    step(8, () => a.shot === 'draw');
    expect(a.shot).toBe('draw');
    y = 20;
    step(8);
    console.log(`[other-ground] their man 12 m across, 20 m up: ${w.releases(10).length} loosed in 8 s, ${a.aborts.zone ?? 0} called off`);
    expect((foe as unknown as { awareness(): string }).awareness()).toBe('alert');
    expect(a.aborts.zone ?? 0).toBe(0);
    expect(w.releases(10).length).toBeGreaterThanOrEqual(2);
  });
  it('an arrow already loosed flies on and lands', T, () => {
    const { w, step, me } = beside(36);
    step(8, () => w.releases(10).length > 0);
    expect(w.releases(10)).toHaveLength(1);
    me.x = w.player.pos.x = -0.9; // (0.3 m, to within 15 m of their man: the arrow is still at his body)
    step(ARCHER.arrowLife);
    expect(w.events('projectileImpact', (p) => p.projectileId === w.releases(10)[0].p.projectileId && p.onEntity === true)).toHaveLength(1);
  });
  it('she holds no place in the queue for a turn while the rule refuses her, and her waiting age starts fresh when he is off it', T, () => {
    const w = over(36, [ground], { player: at(6, 0, 0) });
    const a = w.archers[0] as unknown as P;
    watched(w, 36, 3);
    expect(w.sim.time - a.pressureFacts().eligibleAt, 'not eligible while he is on it').toBeGreaterThan(1);
    w.player.pos.x = -2;
    const out = w.sim.time;
    w.run(3, undefined, () => {
      hold(w, 36);
      w.alertAll();
      return a.pressureFacts().eligibleAt >= out;
    });
    expect(a.pressureFacts().eligibleAt, 'eligible once he is off it').toBeGreaterThanOrEqual(out);
    expect(a.pressureFacts().eligibleSince).toBeGreaterThanOrEqual(out - 1e-9);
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

describe('on the journey: archer 3012 over the Arrow Walk', () => {
  it('where she may not shoot from afar she steps up to within 30 m and shoots, as before the 40 m bow; with her reach at 40 m there she stood, was refused, and never shot', { timeout: 600_000 }, () => {
    const L = buildJourney(1);
    placeGarrison(L);
    const her = L.spawns.enemies.find((e) => e.id === 3012)!;
    const play = (x: number) => {
      const probe = arena([her], her.pos, { level: L, player: 'stub' }).sim.physics;
      const w = arena([structuredClone(her)], { x, y: probe.groundHeight(x, 825.8, 68.6 + palaceLift(L)).y, z: 825.8 }, { level: L });
      let from = Infinity;
      w.sim.events.on('enemyTelegraph', (t) => {
        const a = w.archers[0].pos, m = w.player.pos;
        if (t.kind === 'shoot' && t.enemyId === her.id && from === Infinity) from = Math.hypot(a.x - m.x, a.y + 1.35 - m.y - 1.02, a.z - m.z);
      });
      w.alertAll();
      w.run(10, undefined, () => from < Infinity);
      return from;
    };
    const places = [30, 33, 36, 38]; // (the four she lost)
    const now = places.map(play);
    const P = ArcherActor.prototype as unknown as { reachNow(c: unknown): number }, cured = P.reachNow;
    P.reachNow = () => ARCHER.maxRange; // (the control: as it was in the package)
    let before: number[];
    try {
      before = places.map(play);
    } finally {
      P.reachNow = cured;
    }
    console.log(`[other-ground] 3012 over the Arrow Walk, he at x ${places.join(', ')}: her first draw from ${now.map((d) => d.toFixed(1)).join(', ')} m; without the cure ${before.map((d) => (d === Infinity ? 'none' : `${d.toFixed(1)} m`)).join(', ')}`);
    for (const d of now) expect(d).toBeLessThanOrEqual(G.beyond + 0.5); // (her bow is 0.45 m in front of her)
    expect(before.every((d) => d === Infinity), 'the control never shoots').toBe(true);
  });
});

describe("on the journey: the King's own fort archers in his fight", () => {
  it('113, 114 and 115 begin no draw at him from beyond 30 m while his fight runs, the King 12 or 18 m from him, thrown at or not; inside 30 m they draw', { timeout: 600_000 }, () => {
    const L = buildJourney(1);
    const boss = L.spawns.enemies.find((e) => e.kind === 'shogun' && e.boss === 'banditKing')!;
    for (const id of [113, 114, 115]) {
      const her = L.spawns.enemies.find((e) => e.id === id)!;
      expect(her.groupId, 'a group of their own').not.toBe(boss.groupId);
      const probe = arena([her], boss.pos, { level: L, player: 'stub' });
      const bow = { x: her.pos.x, y: her.pos.y + 1.35, z: her.pos.z };
      const far: Vec3[] = [], near: Vec3[] = [];
      for (let dx = -13; dx <= 13; dx += 1)
        for (let dz = -13; dz <= 13; dz += 1) {
          const p = { x: boss.pos.x + dx, y: 0, z: boss.pos.z + dz };
          p.y = probe.sim.physics.groundHeight(p.x, p.z, boss.pos.y + 0.6).y;
          const chest = { x: p.x, y: p.y + 1.02, z: p.z };
          const d = Math.hypot(chest.x - bow.x, chest.y - bow.y, chest.z - bow.z);
          if (Math.abs(p.y - boss.pos.y) > 0.6 || !probe.sim.physics.lineOfSight(bow, chest)) continue;
          if (d > 31.5 && d < ARCHER.maxRange - 1.5) far.push(p);
          else if (d > 14 && d < 28.5) near.push(p);
        }
      const drew = (p: Vec3, away = 12, hits = false) => {
        const w = arena([her], p, { level: L, player: 'stub' });
        const king = makeBanditKing(structuredClone(boss), L, { shuriken: w.kit.shuriken }, { henchmen: false });
        w.sim.add(king);
        // (he is kept `away` m from the player, on the side away from her: outside his duel's 8 m and out of her line)
        const l = Math.hypot(p.x - her.pos.x, p.z - her.pos.z);
        const there = { x: p.x + ((p.x - her.pos.x) / l) * away, y: p.y, z: p.z + ((p.z - her.pos.z) / l) * away };
        // (from where she stands as she begins: out of reach she steps forward on her post, as on main, and may then shoot from inside 30 m)
        let beyond = 0, inside = 0;
        w.sim.events.on('enemyTelegraph', (t) => {
          if (t.kind !== 'shoot' || t.enemyId !== id) return;
          const a = w.archers[0].pos, m = w.player.pos;
          if (Math.hypot(a.x - m.x, a.y + 1.35 - m.y - 1.02, a.z - m.z) > G.beyond + 0.5) beyond++; // (her bow is 0.45 m in front of her)
          else inside++;
        });
        w.run(0.05);
        let threw = !hits;
        w.run(10, undefined, () => {
          if (!threw && king.engaged) {
            threw = true;
            throwAt(w, w.archers[0], p);
          }
          Object.assign(king.pos, there);
          Object.assign(king.vel, at(0, 0, 0));
          Object.assign(w.player.pos, p);
          (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(99);
          king.notice(w.ctx(), w.player.pos, 'boss');
          w.alertAll();
        });
        expect(king.engaged && threw, 'his fight ran').toBe(true);
        return { beyond, inside };
      };
      const pick = (l: Vec3[]) => l.filter((_, i) => i % Math.max(1, Math.floor(l.length / 4)) === 0).slice(0, 4);
      const f = [[12, false], [18, false], [12, true], [18, true]].flatMap(([away, hits]) => pick(far).map((p) => drew(p, away as number, hits as boolean)));
      const n = pick(near).map((p) => drew(p));
      console.log(`[other-ground] the King's fight, archer ${id}: ${far.length} places in her line beyond 30 m, draws in ${f.length} fights there (the King 12 and 18 m off, then the same with a throw that hit her): from beyond 30 m ${f.map((k) => k.beyond).join(' ')}, after a step forward ${f.map((k) => k.inside).join(' ')}; ${near.length} inside, draws at ${n.length} of them ${n.map((k) => k.inside).join(' ')}`);
      expect(far.length + near.length, `${id} sees his court at all`).toBeGreaterThan(0);
      expect(f.every((k) => k.beyond === 0), `${id} from beyond 30 m`).toBe(true);
      if (n.length) expect(n.some((k) => k.inside > 0), `${id} inside 30 m`).toBe(true);
    }
  });
});

describe('on the journey: archer 2101 and group 233 (the pair that gains most)', () => {
  it('stepping onto their ground to break her draw is no free switch: she breaks it off only when one of them is alert and at him; else she looses', { timeout: 600_000 }, () => {
    const L = buildJourney(1);
    const her = L.spawns.enemies.find((e) => e.id === 2101)!;
    const foes = L.spawns.enemies.filter((e) => e.groupId === 233);
    const quiet = otherGrounds(L, her.groupId);
    const probe = arena([her], foes[0].pos, { level: L, player: 'stub' });
    const bow = { x: her.pos.x, y: her.pos.y + 1.35, z: her.pos.z };
    const stand = (x: number, z: number): Vec3 | null => {
      const p = { x, y: probe.sim.physics.groundHeight(x, z, foes[0].pos.y + 4).y, z };
      const c = { x, y: p.y + 1.02, z };
      const d = Math.hypot(c.x - bow.x, c.y - bow.y, c.z - bow.z);
      const shut = (probe.archers[0] as unknown as { inNoDrawZone(c: unknown, p: Vec3): boolean }).inNoDrawZone(probe.ctx(), p); // (group 232's ambush ground is beside it)
      return d > 31 && d < ARCHER.maxRange - 0.7 && !shut && probe.sim.physics.lineOfSight(bow, c) ? p : null;
    };
    const post = foes[0].pos;
    const pairs: [Vec3, Vec3][] = [];
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * 2 * PI;
      for (const out of [10.6, 11.5, 12.5]) {
        const from = stand(post.x + Math.sin(a) * out, post.z + Math.cos(a) * out);
        const to = stand(post.x + Math.sin(a) * 9, post.z + Math.cos(a) * 9);
        if (from && to && !onGround(quiet, from) && onGround(quiet, to)) pairs.push([from, to]);
      }
    }
    expect(pairs.length, 'places at the edge in her view').toBeGreaterThan(0);
    let began = 0, broken = 0, free = 0, loosed = 0, first = 0;
    for (let run = 0; run < 20; run++) {
      const [from, to] = pairs[Math.floor((run * pairs.length) / 20)];
      const w = arena([her, ...foes], from, { level: L, player: 'stub' });
      const a = w.archers.find((q) => q.id === 2101)!;
      const them = w.enemies.filter((e) => e.id !== 2101) as unknown as { awareness(): string; pos: Vec3 }[];
      w.run(0.05 + run * 0.13);
      const drawing = () => a.debug().shot === 'draw';
      w.run(8, undefined, () => {
        a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (only she is told of him)
        return drawing();
      });
      if (!drawing()) { // (233 was at him before she could begin: then she begins none)
        if (them.some((e) => e.awareness() === 'alert')) first++;
        continue;
      }
      began++;
      const shots = w.releases(2101).length;
      Object.assign(w.player.pos, to);
      let near = false;
      w.run(ARCHER.drawTelegraph + 0.3, undefined, () => {
        near ||= them.some((e) => e.awareness() === 'alert' && Math.hypot(e.pos.x - w.player.pos.x, e.pos.z - w.player.pos.z) <= G.fight);
        return w.releases(2101).length > shots;
      });
      if (w.releases(2101).length > shots) loosed++;
      else {
        broken++;
        if (!near) free++;
      }
    }
    console.log(`[other-ground] onto 233's ground in the middle of 2101's draw (${pairs.length} places): she began ${began} of 20 (in ${first} the group was on him first), loosed ${loosed}, broke off ${broken}, of these with nobody of 233 alert at him ${free}`);
    expect(began + first).toBe(20);
    expect(began).toBeGreaterThanOrEqual(10);
    expect(loosed, 'on their bare ground, nobody at him, she finishes').toBeGreaterThan(0);
    expect(free).toBe(0);
  });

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
