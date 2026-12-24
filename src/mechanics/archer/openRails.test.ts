// OPEN RAILS (Rule A — Captain 7476233d, Mechanics Lead 4963403b):
// An open-work rail (`openRail === true`, or tag ending in `rail` with height <= 1.2 m and thickness <= 0.35 m)
// stays solid for movement, climbing and hanging, while archer sight, arrows and player shurikens pass both ways
// without sticking or sparking. Closed walls of the same height, thick posts, merlons and stone parapets still shelter.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, dist3 } from '../../core/math';
import { isOpenRail } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { throwShuriken } from '../shared/enemy';
import { canSee, inPicture } from '../shared/perception';
import { ARCHER, COMBAT } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

const T = { timeout: 120_000 };

describe('isOpenRail (Rule A)', () => {
  it('classifies open rails vs closed walls, thick posts, merlons, and parapets', () => {
    expect(isOpenRail(solid(box3(-4, 3, 1.8, 4, 3.7, 2.0), 'wood', { tag: 'cherry-walk-rail' }))).toBe(true);
    expect(isOpenRail(solid(box3(-4, 3, 1.8, 4, 3.7, 2.0), 'wood', { tag: 'custom', openRail: true }))).toBe(true);
    // Same height & thickness, closed wall tag -> solid!
    expect(isOpenRail(solid(box3(-4, 3, 1.8, 4, 3.7, 2.0), 'stone', { tag: 'wall' }))).toBe(false);
    // Thick post, merlon, stone parapet -> solid!
    expect(isOpenRail(solid(box3(-0.4, 3, 1.6, 0.4, 3.7, 2.4), 'wood', { tag: 'cherry-walk-rail' }))).toBe(false);
    expect(isOpenRail(solid(box3(-4, 3, 1.8, 4, 4.5, 2.0), 'wood', { tag: 'cherry-walk-rail' }))).toBe(false);
    expect(isOpenRail(solid(box3(-4, 3, 1.6, 4, 4.2, 2.0), 'stone', { tag: 'merlon' }))).toBe(false);
    expect(isOpenRail(solid(box3(-4, 3, 1.4, 4, 4.0, 2.0), 'stone', { tag: 'fort-parapet' }))).toBe(false);
    expect(isOpenRail(solid(box3(-4, 3, 1.6, 4, 4.0, 2.0), 'stone', { tag: 'summer-tower-battlement' }))).toBe(false);
  });

  it('arrow through an open rail hits a player on the lawn without sticking/sparking; closed wall of same height, post, merlon, and parapet block it', T, () => {
    // 0.95 m rail (<= 1.2 m) at z = 1.8..2.0; archer at z = 0.2 with guardBox so she cannot step past it;
    // player on lawn at z = 6.2 -> bow (4.35) to head (1.65) crosses z = 1.9 at y = 3.59 < 3.95 (RIGHT through the rail!).
    const cases: { name: string; barrier: Solid; hits: boolean }[] = [
      { name: 'cherry-walk-rail (0.95 m x 0.20 m)', barrier: solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail' }), hits: true },
      { name: 'explicit openRail=true', barrier: solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'balustrade', openRail: true }), hits: true },
      { name: 'closed wall (same 0.95 m x 0.20 m)', barrier: solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'stone', { tag: 'wall' }), hits: false },
      { name: 'thick post (0.80 m)', barrier: solid(box3(-0.4, 3, 1.2, 0.4, 5.0, 2.0), 'wood', { tag: 'cherry-walk-pier' }), hits: false },
      { name: 'merlon (1.20 m x 0.40 m)', barrier: solid(box3(-4, 3, 1.6, 4, 4.2, 2.0), 'stone', { tag: 'merlon' }), hits: false },
      { name: 'fort-parapet (1.00 m x 0.60 m)', barrier: solid(box3(-4, 3, 1.4, 4, 4.0, 2.0), 'stone', { tag: 'fort-parapet' }), hits: false },
    ];
    for (const c of cases) {
      const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
      const L = flatLevel([deck, c.barrier]);
      const w = arena([archerSpawn(9610, at(0, 3, 0.2), 0, { guardBox: box3(-0.6, 2.5, -0.4, 0.6, 5.5, 0.8) })], at(0, 0, 6.2), { level: L, player: 'real' });
      w.run(0.05);
      const hp0 = w.player.hp();
      w.alertAll();
      w.run(4.5, undefined, () => { Object.assign(w.player.pos, at(0, 0, 6.2)); });
      const arrows = w.releases(9610).length;
      const gotHit = w.player.hp() < hp0;
      const stuckInRail = w.events('projectileImpact').some((e) => { const pos = (e.p as { pos: { x: number; y: number; z: number } }).pos; return Math.abs(pos.z - 1.9) < 0.35 && pos.y >= 3.0 && pos.y <= 4.0; });
      console.log(`[open-rails] arrow vs ${c.name}: arrows=${arrows}, hit=${gotHit}, stuckInRail=${stuckInRail}`);
      if (c.hits) {
        expect(arrows, `${c.name}: archer shoots`).toBeGreaterThan(0);
        expect(gotHit, `${c.name}: arrow hits player on lawn`).toBe(true);
        expect(stuckInRail, `${c.name}: arrow does not spark/stick on rail`).toBe(false);
      } else {
        expect(gotHit, `${c.name}: barrier shelters player`).toBe(false);
      }
    }
  });

  it('player shuriken through the same open rail hurts her without sparking; wall, post, merlon, and parapet block it', T, () => {
    const cases: { name: string; barrier: Solid; hits: boolean }[] = [
      { name: 'cherry-walk-rail', barrier: solid(box3(-4, 3, 1.8, 4, 3.7, 2.0), 'wood', { tag: 'cherry-walk-rail' }), hits: true },
      { name: 'closed wall (same height)', barrier: solid(box3(-4, 3, 1.8, 4, 3.7, 2.0), 'stone', { tag: 'wall' }), hits: false },
      { name: 'thick post', barrier: solid(box3(-0.4, 3, 1.2, 0.4, 5.0, 2.0), 'wood', { tag: 'cherry-walk-pier' }), hits: false },
      { name: 'merlon', barrier: solid(box3(-4, 3, 1.6, 4, 4.2, 2.0), 'stone', { tag: 'merlon' }), hits: false },
      { name: 'fort-parapet', barrier: solid(box3(-4, 3, 1.4, 4, 4.0, 2.0), 'stone', { tag: 'fort-parapet' }), hits: false },
    ];
    for (const c of cases) {
      const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
      const L = flatLevel([deck, c.barrier]);
      const w = arena([archerSpawn(9620, at(0, 3, 0.5), 0)], at(0, 0, 7.5), { level: L, player: 'real' });
      w.run(0.05);
      const a = w.archers[0];
      const hp0 = a.hp();
      const from = at(0, 1.2, 7.5);
      const to = at(0, 3.9, 0.5); // crosses z=1.9 at y=3.36 (right through the 0.70 m rail!)
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = Math.hypot(dx, dy, dz);
      const spd = COMBAT.shurikenSpeed;
      throwShuriken(w.ctx(), w.kit.shuriken, {
        ownerId: w.player.id, faction: 'player', pos: from,
        vel: { x: (dx / len) * spd, y: (dy / len) * spd, z: (dz / len) * spd },
        damage: COMBAT.shurikenDamage, hitKind: 'shuriken',
      });
      w.run(0.6);
      const lost = hp0 - a.hp();
      const sparkedRail = w.events('projectileImpact').some((e) => { const pos = (e.p as { pos: { x: number; y: number; z: number } }).pos; return Math.abs(pos.z - 1.9) < 0.35 && pos.y >= 3.0 && pos.y <= 3.75; });
      console.log(`[open-rails] star vs ${c.name}: lost=${lost}, sparkedRail=${sparkedRail}`);
      if (c.hits) {
        expect(lost, `${c.name}: player star hurts archer through rail`).toBeGreaterThan(0);
        expect(sparkedRail, `${c.name}: star does not spark/stick on rail`).toBe(false);
      } else {
        expect(lost, `${c.name}: barrier blocks star`).toBe(0);
      }
    }
  });

  it('motor collision is unchanged: player still collides with the rail and cannot walk off through it', () => {
    const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
    const rail = solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail', slideTop: true });
    const w = arena([], at(0, 3, 1.0), { level: flatLevel([deck, rail]), player: 'real' });
    w.run(0.1);
    w.run(1.5, w.input(['forward'])); // walk straight toward +z rail
    expect(w.player.pos.z, 'rail still stops player body').toBeLessThan(1.85);
    expect(w.player.pos.y, 'player still on platform').toBeGreaterThan(2.9);
  });

  it('in-picture rule still holds: camera facing away from an archer behind an open rail sees her as out of picture', () => {
    const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
    const rail = solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail' });
    const w = arena([archerSpawn(9601, at(0, 3, 0.2), 0)], at(0, 0, 6.2), { level: flatLevel([deck, rail]), player: 'stub' });
    w.run(0.05);
    const a = w.archers[0];
    const pt = at(a.pos.x, a.pos.y + 1.1, a.pos.z);
    const facing = (yaw: number) => { (w.player as { yaw: number }).yaw = yaw; return inPicture(w.ctx(), pt, 1, isOpenRail); };
    expect(facing(Math.PI), 'facing archer through rail -> in picture').toBe(true);
    expect(facing(0), 'facing away -> out of picture').toBe(false);
  });

  it('canSee without skip is false through a rail and with isOpenRail is true; with a post or parapet between, false both ways (Lead 01499031)', () => {
    const vision = { range: 30, halfAngleDeg: 80, upDeg: 70, downDeg: 70, eyeHeight: 1.35 };
    const check = (barrier: Solid) => {
      const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
      const L = flatLevel([deck, barrier]);
      const w = arena([archerSpawn(9630, at(0, 3, 0.2), 0)], at(0, 0, 6.2), { level: L, player: 'stub' });
      w.run(0.05);
      const obs = { pos: at(0, 3, 0.2), yaw: 0 };
      return { off: canSee(w.ctx(), obs, w.player, vision).seen, on: canSee(w.ctx(), obs, w.player, vision, isOpenRail).seen };
    };
    const rail = check(solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail' }));
    const post = check(solid(box3(-0.4, 3, 1.2, 0.4, 5.0, 2.0), 'wood', { tag: 'cherry-walk-pier' }));
    const parapet = check(solid(box3(-4, 3, 1.4, 4, 4.0, 2.0), 'stone', { tag: 'fort-parapet' }));
    console.log(`[open-rails] canSee: rail=${JSON.stringify(rail)}, post=${JSON.stringify(post)}, parapet=${JSON.stringify(parapet)}`);
    expect(rail).toEqual({ off: false, on: true });
    expect(post).toEqual({ off: false, on: false });
    expect(parapet).toEqual({ off: false, on: false });
  });

  it('on today’s main buildJourney(1), none of the 13 archers’ fields change under Rule A', T, () => {
    const L = buildJourney(1);
    const archers = L.spawns.enemies.filter((e) => e.class === 'archer');
    const w = arena(archers.map((e) => structuredClone(e)), { ...L.spawns.player }, { level: L, player: 'stub' });
    w.run(0.05);
    const ph = w.sim.physics;
    let changed = 0;
    for (const a of w.archers) {
      const sp = archers.find((e) => e.id === a.id)!;
      const range = L.forts?.find((f) => f.id === sp.fortId)?.shortBows ? 30 : ARCHER.maxRange;
      const bow = { x: a.pos.x, y: a.pos.y + ARCHER_AI.bowHeight, z: a.pos.z };
      for (let dx = -range; dx <= range; dx += 3) for (let dz = -range; dz <= range; dz += 3) {
        const d2 = Math.hypot(dx, dz); if (d2 < 6 || d2 > range) continue;
        const x = a.pos.x + dx, z = a.pos.z + dz;
        if (ph.waterAt(x, z)) continue;
        const g = ph.groundHeight(x, z, a.pos.y + 6);
        if (Math.abs(g.y - a.pos.y) > 20) continue;
        const chest = { x, y: g.y + 1.02, z };
        if (dist3(bow, chest) > range) continue;
        if (ph.lineOfSight(bow, chest) !== ph.lineOfSight(bow, chest, isOpenRail)) changed++;
      }
    }
    console.log(`[open-rails] buildJourney(1) main archers LOS points changed under Rule A: ${changed}`);
    expect(changed, '0 main archers change under Rule A').toBe(0);
  });
});
