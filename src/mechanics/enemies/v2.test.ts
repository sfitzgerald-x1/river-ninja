// Enemies v2: climbing pursuers and body discovery.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { squadFor } from './index';
import { PURSUIT } from './nav';
import { at, flatLevel, setup, spawn } from './testkit';

const PI = Math.PI;

describe('climbing pursuers', () => {
  const climbTo = (ninjaAt: ReturnType<typeof at>, playerAt: ReturnType<typeof at>, seconds: number) => {
    const w = setup([spawn(900, ninjaAt, 0)], playerAt);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const anims = new Set<string>();
    let maxY = 0;
    w.run(seconds, emptyInput(), () => {
      anims.add(n.view().anim);
      maxY = Math.max(maxY, n.pos.y);
    });
    return { w, n, anims, maxY };
  };

  it('climbs the 12 m test cliff (away from the ledge) to reach a player on the plateau', () => {
    const r = climbTo(at(12, 0, 74), at(12, 12, 86), 8);
    expect(r.anims.has('climb')).toBe(true);
    expect(r.anims.has('mantle')).toBe(true);
    expect(r.n.pos.y).toBeGreaterThan(11.9);
    expect(r.n.awareness()).toBe('alert');
    expect(squadFor(r.w.sim.physics, 1).climbers.size).toBe(0); // token released at the top
  });

  it('climbs the 8 m fort wall to reach a player standing on it', () => {
    const r = climbTo(at(12, 0, 146), at(15, 8, 150.75), 6);
    expect(r.anims.has('climb')).toBe(true);
    expect(r.n.pos.y).toBeGreaterThan(7.9);
  });

  it('never climbs a non-climbable face (the 10 m stone shaft wall)', () => {
    const r = climbTo(at(-47, 0, 74), at(-44.5, 10, 74), 8);
    expect(r.anims.has('climb')).toBe(false);
    expect(r.maxY).toBeLessThan(1);
  });

  it('a hit while climbing knocks it off: it falls, staggers on landing (PURSUIT.knockStagger), and recovers', () => {
    const w = setup([spawn(900, at(12, 0, 74), 0)], at(12, 12, 86));
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 600 && !(n.view().anim === 'climb' && n.pos.y > 4); i++) w.step();
    expect(n.view().anim).toBe('climb');
    const y0 = n.pos.y;
    deliverHit(w.ctx(), n, makeHit({ id: 77, pos: at(12, y0, 70) }, n, { kind: 'shuriken', damage: 8, knockback: 2.5 }));
    expect(n.debug().action).toBe('fall');
    expect(n.debug().holdsClimb).toBe(false);
    let landed = false;
    let staggered = 0;
    w.run(2.5, emptyInput(), () => {
      if (n.pos.y < 0.5 && n.view().grounded) landed = true;
      if (n.debug().action === 'stagger') staggered++;
    });
    expect(landed).toBe(true);
    expect(Math.abs(staggered - Math.round(PURSUIT.knockStagger * 60))).toBeLessThanOrEqual(1);
    expect(n.alive()).toBe(true);
    expect(n.debug().action === 'none' || n.debug().action === 'climb').toBe(true); // recovered (and may climb again)
  });

  it('no climbing while unaware or searching', () => {
    // unaware: the player stands on the plateau unseen
    const u = setup([spawn(900, at(12, 0, 77), 0)], at(12, 12, 86));
    const anims = new Set<string>();
    u.run(6, emptyInput(), () => anims.add(u.ninjas[0].view().anim));
    expect(u.ninjas[0].awareness()).toBe('unaware');
    expect(anims.has('climb')).toBe(false);
    // searching: ghost player, the ninja only remembers the plateau
    const s = setup([spawn(900, at(12, 0, 74), 0)], at(12, 12, 86));
    s.sim.player = null;
    s.run(0.1);
    s.ninjas[0].notice(s.ctx(), at(12, 12, 86), 'group');
    const anims2 = new Set<string>();
    s.run(12, emptyInput(), () => anims2.add(s.ninjas[0].view().anim));
    expect(s.awarenessOf(900).map((e) => e.level)).toContain('searching');
    expect(anims2.has('climb')).toBe(false);
  });

  it('at most PURSUIT.maxInTransit pursuers per squad at a time', () => {
    const w = setup([spawn(900, at(12, 0, 74), 0), spawn(901, at(14, 0, 74), 0), spawn(902, at(10, 0, 74), 0)], at(12, 12, 86));
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 1);
    w.run(5, emptyInput(), () => {
      expect(sq.climbers.size).toBeLessThanOrEqual(PURSUIT.maxInTransit);
      expect(w.ninjas.filter((n) => n.view().anim === 'climb').length).toBeLessThanOrEqual(PURSUIT.maxInTransit);
    });
  });
});

describe('body discovery', () => {
  const kill = (w: ReturnType<typeof setup>, id: number) => {
    const b = w.ninjas.find((n) => n.id === id)!;
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0, heavy: true }));
    expect(b.alive()).toBe(false);
  };

  it('a kill out of sight at 5 m: the guard hears it and goes to look', () => {
    const w = setup([spawn(900, at(0, 0, 0), PI), spawn(901, at(0, 0, 5), 0)], at(-50, 0, -50), flatLevel());
    w.run(0.1);
    kill(w, 901);
    const guard = w.ninjas[0];
    expect(w.events('awareness', (p) => p.enemyId === 900)).toMatchObject([{ p: { level: 'suspicious', reason: 'noise' } }]);
    expect(guard.debug().bodiesSeen).toEqual([]);
    w.run(1);
    expect(distXZ(guard.pos, at(0, 0, 5))).toBeLessThan(5);
  });

  it('a kill out of sight just beyond 5 m: nobody reacts', () => {
    const w = setup([spawn(900, at(0, 0, 0), PI), spawn(901, at(0, 0, 5.01), 0)], at(-50, 0, -50), flatLevel());
    w.run(0.1);
    kill(w, 901);
    w.run(4);
    expect(w.events('awareness')).toEqual([]);
    expect(w.ninjas[0].debug().bodiesSeen).toEqual([]);
  });

  it('a kill in view of a squad-mate: suspicious → walks to the body → alert (body) → shout → longer search', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(0, 0, 7), 0), spawn(902, at(6, 0, -4), PI)], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.1);
    kill(w, 901);
    w.step();
    w.step();
    const a = w.ninjas[0];
    expect(a.awareness()).toBe('suspicious');
    w.run(4);
    expect(w.awarenessOf(900).map((e) => e.level).slice(0, 2)).toEqual(['suspicious', 'alert']);
    expect(a.debug().alertReason).toBe('body');
    expect(distXZ(a.pos, at(0, 0, 7))).toBeLessThan(2);
    expect(w.awarenessOf(902).map((e) => e.level)).toContain('alert'); // the shout
    // the body search lasts searchTime × 2
    w.run(25);
    const seq = w.awarenessOf(900);
    const s = seq.find((e) => e.level === 'searching')!;
    const u = seq.find((e) => e.level === 'unaware' && e.time > s.time)!;
    expect(u.time - s.time).toBeGreaterThan(2 * 5 - 0.2);
  });

  it('each body is discovered once per ninja', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(0, 0, 7), 0)], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.1);
    kill(w, 901);
    w.run(3);
    expect(w.awarenessOf(900).filter((e) => e.level === 'suspicious')).toHaveLength(1);
    expect(w.ninjas[0].debug().bodiesSeen).toEqual([901]);
  });

  it('an expired corpse is not discovered', () => {
    const w = setup([spawn(900, at(0, 0, 0), PI), spawn(901, at(0, 0, 7), 0)], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.1);
    kill(w, 901);
    w.run(3.3);
    expect(w.ninjas[1].corpseExpired()).toBe(true);
    w.ninjas[0].yaw = 0; // turn to face it
    w.step();
    expect(w.events('awareness')).toEqual([]);
  });
});
