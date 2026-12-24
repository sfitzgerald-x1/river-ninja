// The sorcerer who waits above a roof and fights over the camp across the brook (EnemySpawn.fightAt): how he waits, how he
// crosses, whom he leaves alone, how he goes home. REAL player and REAL combat kit throughout.
import { describe, expect, it, vi } from 'vitest';
import type { Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, dist3, distXZ, wrapAngle } from '../../core/math';
import { makeHit } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 60_000 });

// NORTH is +z. The brook runs along x, 8 m wide (z -4 to 4) and 0.7 m deep; the house stands north of it, the camp lies south.
const BANK = 4;
const WATER = -0.2;
const BED = -0.9;
const ROOF = 4.5;
const PERCH = at(0, ROOF + 0.5, 9);
const CAMP = at(0, 0, -14);
const SOUTH = Math.PI; // (the yaw that looks south)
const DECK = WATER + 1;
const BRIDGE = 7.5; // x of its middle

/** (the solids' ids are fixed, so that two such levels are the same to the letter) */
const village = (more: Solid[] = []): Level =>
  flat({
    height: (_, z) => (Math.abs(z) < BANK ? BED : 0),
    solids: [
      solid(box3(-2, 0, 7.5, 2, ROOF, 10.5), { id: 1, slideTop: true, tag: 'house' }),
      solid(box3(BRIDGE - 1.5, DECK - 0.3, -5, BRIDGE + 1.5, DECK, 5), { id: 2, tag: 'bridge' }),
      // (two steps up to the deck at either end)
      ...[1, -1].flatMap((s, k) => [0.27, 0.54].map((top, n) => {
        const far = s * (6 - n * 0.5);
        const near = s * (5.5 - n * 0.5);
        return solid(box3(BRIDGE - 1.5, 0, Math.min(far, near), BRIDGE + 1.5, top, Math.max(far, near)), { id: 3 + k * 2 + n });
      })),
      ...more,
    ],
    extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [2 * BANK, 2 * BANK], surfaceY: [WATER, WATER], flow: 0 }] },
  });
/** Him above the roof, and a player who is never killed. */
const roof = (playerAt: Vec3, o: { level?: Level; pos?: Vec3; yaw?: number } = {}) => {
  const w = arena([spawn(301, { ...(o.pos ?? PERCH) }, SOUTH, { fightAt: { ...CAMP } })], playerAt, { level: o.level ?? village(), yaw: o.yaw ?? 0, maxHp: 500 });
  w.step();
  return w;
};
const facing = (w: Arena, down: string[] = [], pressed: string[] = []): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput(down as never, pressed as never, [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** The camera's pitch raised until he is in the middle of the screen, as a player who aims at him does. */
const aimed = (w: Arena, pressed: string[] = []): InputState => {
  const c = w.rig.position;
  w.rig.pitch = Math.atan2(chestOf(w.sorcerers[0]).y - c.y, distXZ(c, w.sorcerers[0].pos));
  return facing(w, [], pressed);
};
const hitBy = (w: Arena, damage: number) =>
  w.sorcerers[0].receiveHit(makeHit(w.player, w.sorcerers[0], { kind: 'shuriken', damage, knockback: 2.5 }), w.ctx());
const until = (w: Arena, f: () => boolean, max = 14, input?: () => InputState) => expect(w.run(max, input, f)).toBe(true);
/** Until he is so far into a warning that a shuriken lands: outside a cast he is gone before it does. */
const midCast = (w: Arena) => until(w, () => w.sorcerers[0].debug().act === 'charge' && !w.sorcerers[0].debug().warping, 14, () => facing(w));
/** The charges he has announced (a warning taken back says 0 s). */
const warnings = (w: Arena) => w.events('enemyTelegraph', (p) => (p.duration as number) > 0);
/** Every step: no jump in any direction, nothing solid inside him. */
const glides = (w: Arena) => {
  let was = { ...w.sorcerers[0].pos };
  return () => {
    const s = w.sorcerers[0];
    for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(s.pos[k] - was[k])).toBeLessThanOrEqual(0.25);
    expect(w.sim.physics.querySolids(s.bounds())).toHaveLength(0);
    was = { ...s.pos };
    return false;
  };
};
const over = (w: Arena) => w.sorcerers[0].pos.z < -5.9; // (his way ends 2 m past the south bank)
const away = (w: Arena) => Object.assign(w.player.pos as object, { x: 75, y: 0, z: -75 });
const isHome = (w: Arena, pos: Vec3 = PERCH) => {
  const s = w.sorcerers[0];
  expect(s.awareness()).toBe('unaware');
  expect(dist3(s.pos, pos)).toBeLessThan(0.05);
  expect(Math.abs(wrapAngle(s.yaw - SOUTH))).toBeLessThan(0.01);
};

describe('waiting above the roof', () => {
  it('unaware he hangs exactly at his place for 10 s, looks along his yaw, and is not on the ground', () => {
    const w = roof(at(30, 0, -60));
    const s = w.sorcerers[0];
    w.run(10, undefined, () => {
      expect(s.pos).toEqual(PERCH);
      expect(Math.abs(wrapAngle(s.yaw - SOUTH))).toBeLessThan(1e-6);
      expect(s.view()).toMatchObject({ grounded: false, awareness: 'unaware', anim: 'levitate' });
      return false;
    });
    expect(s.atRest()).toBe(true);
  });

  it('a player who stands still 9 m behind him goes unnoticed for 10 s', () => {
    const w = roof(at(0, 0, 18), { yaw: SOUTH });
    w.run(10, undefined, () => (expect(w.sorcerers[0].awareness()).toBe('unaware'), false));
    expect(w.sorcerers[0].canBeAssassinatedBy(w.player as Actor)).toBe(false);
  });

  it('a player who steps onto the bridge in his view is noticed there, and not before', () => {
    const w = roof(at(BRIDGE, 0, 9), { yaw: SOUTH });
    const s = w.sorcerers[0];
    let noticed = null as Vec3 | null;
    // (he runs onto the deck and stops in the middle of it)
    until(w, () => {
      if (!noticed && s.awareness() !== 'unaware') noticed = { ...w.player.pos };
      return s.awareness() === 'alert';
    }, 8, () => scriptedInput(w.player.pos.z > 0 ? ['forward'] : [], [], [], SOUTH));
    expect(noticed!.y).toBeGreaterThan(DECK - 0.05);
    expect(noticed!.z).toBeLessThan(5.5);
  });

  it('suspicious he turns and looks, but does not leave his place', () => {
    const w = roof(at(30, 0, -60));
    const s = w.sorcerers[0];
    s.notice(w.ctx(), at(10, 0, 9), 'noise');
    expect(s.awareness()).toBe('suspicious');
    let turned = 0;
    until(w, () => {
      expect(s.pos).toEqual(PERCH);
      turned = Math.max(turned, Math.abs(wrapAngle(s.yaw - SOUTH)));
      return s.awareness() === 'unaware';
    });
    expect(turned).toBeGreaterThan(1);
    w.run(3);
    isHome(w);
  });
});

describe('crossing over', () => {
  /** Roused, with every step looked at, until he has warned of three spells. */
  const cross = (w: Arena) => {
    const s = w.sorcerers[0];
    const look = glides(w);
    let known = 0;
    let began = NaN;
    const charges: number[] = [];
    let arrived = false;
    w.alertAll();
    until(w, () => {
      look();
      arrived ||= over(w);
      const now = warnings(w).length;
      if (now > known) {
        expect(arrived).toBe(true);
        expect(s.pos.z).toBeLessThan(-BANK);
        expect(Math.abs(s.pos.y - SORCERER.height)).toBeLessThanOrEqual(1);
        began = w.sim.time;
        known = now;
      }
      if (s.debug().act === 'cast' && !Number.isNaN(began)) {
        charges.push(w.sim.time - began);
        began = NaN;
      }
      return charges.length === 3;
    }, 40, () => facing(w));
    for (const e of warnings(w)) expect(e.p.duration).toBe(SORCERER.charge);
    for (const c of charges) expect(c).toBeCloseTo(SORCERER.charge, 1);
  };

  it('roused he crosses without a jump, through nothing solid, and warns of no spell before he is over the south bank at his height', () =>
    cross(roof(at(0, 0, -22))));

  it('something tall in his way is flown over, not through', () => {
    const w = roof(at(0, 0, -22), { level: village([solid(box3(-3, 0, 5, 3, 6, 6), { id: 20 })]) });
    let top = 0;
    const s = w.sorcerers[0];
    const look = glides(w);
    w.alertAll();
    until(w, () => (look(), (top = Math.max(top, s.pos.y)), over(w)), 14, () => facing(w));
    expect(top).toBeGreaterThan(6);
  });

  it('waiting on the ground across the brook, he rises 3 m first, then crosses, and comes back to stand there', () => {
    const post = at(-6, 0, 9);
    const w = roof(at(0, 0, -22), { pos: post });
    const s = w.sorcerers[0];
    const look = glides(w);
    const low = () => {
      look();
      if (s.pos.y < 2.99) expect(distXZ(s.pos, post)).toBeLessThan(1e-6);
      return false;
    };
    expect(s.view().grounded).toBe(true);
    w.alertAll();
    until(w, () => low() || over(w), 14, () => facing(w));
    away(w);
    w.run(60, undefined, low);
    isHome(w, post);
    expect(s.view().grounded).toBe(true);
    expect(s.atRest()).toBe(true);
  });

  it('hit from hiding he takes double; thrown at on his way he is gone before it lands and goes on from where he was; neither pushes him aside, and he still arrives', () => {
    const w = roof(at(10, 0, 9), { yaw: -Math.PI / 2 });
    const s = w.sorcerers[0];
    const D = COMBAT.shurikenDamage;
    w.run(1, () => aimed(w));
    expect(s.awareness()).toBe('unaware');
    w.step(aimed(w, ['throw']));
    until(w, () => s.hp() < SORCERER.hp, 2, () => aimed(w));
    expect(SORCERER.hp - s.hp()).toBe(2 * D);
    w.step(aimed(w));
    expect(s.view()).toMatchObject({ anim: 'hurt', grounded: false });
    expect(s.awareness()).toBe('alert');
    const look = glides(w);
    const straight = () => (look(), expect(Math.abs(s.pos.x)).toBeLessThan(1e-6), false);
    until(w, () => straight() || s.pos.z < 8.2, 4, () => aimed(w));
    // (a throw at a moving man may miss: again every half second until one would have met him)
    let n = 0;
    until(w, () => straight() || s.stats.warps > 0, 2, () => aimed(w, n++ % 30 === 0 ? ['throw'] : []));
    expect(s.pos.z).toBeGreaterThan(-BANK); // (he was still on his way)
    const port = w.events('teleport', (p) => p.actorId === 301)[0].p as { from: Vec3; to: Vec3 };
    expect(distXZ(port.from, port.to)).toBeLessThan(1e-6); // (there is no ground of his to come out on yet)
    until(w, () => straight() || !s.debug().warping, 1, () => aimed(w));
    expect(SORCERER.hp - s.hp()).toBe(2 * D);
    until(w, () => straight() || over(w), 10, () => aimed(w));
    expect(warnings(w)).toHaveLength(0);
  });
});

describe('whom he casts at', () => {
  const NORTH_BANK = at(3, 0, 5);
  const ON_DECK = at(BRIDGE, DECK, 0);
  /** He has come across and the player, who looks at him, stays where he is. */
  const met = (playerAt: Vec3) => {
    const w = roof(playerAt);
    w.rig.pitch = -0.1; // (a little up from the resting camera, so that all of him is on the screen)
    w.alertAll();
    until(w, () => over(w), 14, () => facing(w));
    return w;
  };

  it('never at a player on the north bank or on the deck who leaves him alone, not even one who jumps there', () => {
    for (const where of [NORTH_BANK, ON_DECK]) {
      const w = met(where);
      let n = 0;
      w.run(25, () => facing(w, [], n++ % 180 === 90 ? ['jump'] : []));
      expect(distXZ(w.player.pos, where)).toBeLessThan(0.5);
      expect(distXZ(w.player.pos, CAMP)).toBeLessThan(SORCERER.leash); // (it is the brook that shelters the player, not the distance)
      expect(w.sorcerers[0].awareness()).toBe('alert');
      expect(warnings(w)).toHaveLength(0);
    }
  });

  it('at a player who wades in the brook, as at one on his own bank', () => {
    for (const where of [at(3, BED, 0), at(0, 0, -22)]) {
      const w = met(where);
      w.run(12, () => facing(w));
      expect(warnings(w).length).toBeGreaterThan(0);
    }
  });

  it('struck at from the deck he is gone before it lands, answers with exactly one spell a throw, and only from his own ground', () => {
    const w = met(ON_DECK);
    const s = w.sorcerers[0];
    w.run(4, () => facing(w));
    expect(warnings(w)).toHaveLength(0);
    // (counted by the casts he begins: one warning is told a second time when he makes room in smoke)
    let begun = 0;
    let was = s.debug().act;
    for (let throws = 1; throws <= 3; throws++) {
      expect(hitBy(w, 1)).toMatchObject({ applied: false, evaded: true });
      w.run(9, () => facing(w), () => {
        const { act } = s.debug();
        if (act === 'charge' && was !== 'charge') {
          begun++;
          expect(s.pos.z).toBeLessThan(BANK);
          expect(distXZ(s.pos, CAMP)).toBeLessThanOrEqual(SORCERER.leash);
        }
        was = act;
        return false;
      });
      expect(begun).toBe(throws);
    }
    expect(s.hp()).toBe(SORCERER.hp);
  });
});

describe('going home', () => {
  it('losing the player he comes back to his place and his yaw with his wounds, sleeps only there, and crosses again when roused', () => {
    const w = roof(at(0, 0, -22));
    const s = w.sorcerers[0];
    w.alertAll();
    until(w, () => over(w), 14, () => facing(w));
    midCast(w);
    expect(hitBy(w, 8)).toMatchObject({ applied: true, damage: 8 });
    // (the player goes only when that cast is over, and nothing carries him any more)
    until(w, () => s.debug().act === 'none' && !s.debug().warping && !s.debug().darting, 14, () => facing(w));
    w.run(0.5, () => facing(w));
    const look = glides(w);
    away(w);
    const calm = () => {
      look();
      if (s.atRest()) expect(dist3(s.pos, PERCH)).toBeLessThan(0.05);
      return false;
    };
    w.run(60, undefined, calm);
    isHome(w);
    expect(s.atRest()).toBe(true);
    expect(s.hp()).toBe(SORCERER.hp - 8);
    w.alertAll();
    until(w, () => (look(), over(w)));
  });

  it('roused on his way home he turns round and crosses again from where he is', () => {
    const w = roof(at(0, 0, -22));
    const s = w.sorcerers[0];
    w.alertAll();
    until(w, () => over(w), 14, () => facing(w));
    away(w);
    const look = glides(w);
    until(w, () => (look(), s.awareness() === 'unaware' && s.pos.z > 0), 60);
    w.alertAll();
    let north = s.pos.z;
    until(w, () => (look(), (north = Math.max(north, s.pos.z)), over(w)));
    expect(north).toBeLessThan(3); // (he slowed down and turned; he did not go home first)
  });

  it("the player's death sends him home from the middle of his way", () => {
    const w = roof(at(0, 0, -22));
    const s = w.sorcerers[0];
    w.alertAll();
    until(w, () => s.pos.z < 2, 14, () => facing(w));
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    away(w);
    expect(s.awareness()).toBe('unaware');
    w.run(10, undefined, glides(w));
    isHome(w);
    expect(s.atRest()).toBe(true);
  });
});

describe('the field and what it leaves alone', () => {
  it('fighting where he stands (fightAt equal to a post on the ground), 30 s of a fight are the same as without the field', () => {
    const fight = (field: boolean) => {
      const w = arena([spawn(301, { ...CAMP }, 0, field ? { fightAt: { ...CAMP } } : {})], at(0, 0, -30), { level: village(), maxHp: 500 });
      const track: Vec3[] = [];
      w.step();
      w.alertAll();
      let n = 0;
      // (he runs at him, circles, throws; the brook and the bridge are within his ground)
      w.run(30, () => {
        const k = n++;
        return facing(w, k % 360 < 200 ? ['forward'] : ['left'], k % 150 === 100 ? ['throw'] : []);
      }, () => (track.push({ ...w.sorcerers[0].pos }), false));
      return { track, log: w.log };
    };
    const [without, withIt] = [fight(false), fight(true)];
    expect(without.track).toHaveLength(Math.round(30 / FIXED_DT));
    expect(without.log.some((e) => e.type === 'enemyTelegraph')).toBe(true);
    expect(withIt.track).toEqual(without.track);
    expect(withIt.log).toEqual(without.log);
  });

  it('killed unseen over the roof, or calm on his way home, he falls and comes to rest, and not on the roof; roused on his way no throw lands', () => {
    for (const where of ['roof', 'way'] as const) {
      const w = roof(where === 'roof' ? at(10, 0, 9) : at(0, 0, -22));
      const s = w.sorcerers[0];
      if (where === 'way') {
        w.alertAll();
        until(w, () => s.pos.z < 5, 14, () => facing(w));
        expect(hitBy(w, 99)).toMatchObject({ applied: false, evaded: true });
        until(w, () => over(w), 14, () => facing(w));
        away(w);
        until(w, () => s.awareness() === 'unaware' && s.pos.z > 5, 60);
        expect(s.pos.z).toBeLessThan(7);
      }
      expect(hitBy(w, 99)).toMatchObject({ applied: true, killed: true });
      expect(s.isDead()).toBe(true);
      const from = s.pos.y;
      w.run(6);
      const lies = { ...s.pos };
      expect(lies.y).toBeLessThan(from - 3);
      expect(lies.y).toBeLessThan(0.3);
      expect(s.view()).toMatchObject({ anim: 'dead', grounded: true });
      w.run(1);
      expect(s.pos).toEqual(lies);
    }
  });
});
