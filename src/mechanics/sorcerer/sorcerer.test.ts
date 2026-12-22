// The sorcerer against his brief: the loop, the opening, what a hit in the air does, both spells and their warnings, the
// turn-taking beside others, and the basics every enemy has. REAL player and REAL combat kit throughout.
import { describe, expect, it, vi } from 'vitest';
import type { Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { NINJA } from '../shared/tuning';
import { RING_HALF, SORCERER, leavesWay, patchAllowed } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 60_000 });
const LAP = 12; // s: long enough for a whole cycle
const until = (w: Arena, f: () => boolean, max = LAP) => expect(w.run(max, undefined, f)).toBe(true);
const act = (w: Arena, i = 0) => w.sorcerers[i].debug().act;
const hitBy = (w: Arena, kind: 'shuriken' | 'swipe' | 'heavy' | 'drop', damage: number, heavy = false) =>
  w.sorcerers[0].receiveHit(makeHit(w.player, w.sorcerers[0], { kind, damage, knockback: 3, heavy }), w.ctx());
/** One alerted sorcerer 11 m in front of a player who looks at him. */
const duel = (o: Parameters<typeof arena>[2] = {}, d = 11) => {
  const w = arena([spawn(301, at(0, 0, d))], at(0, 0, 0), o);
  w.step();
  w.alertAll();
  return w;
};
/** Never hurt, so a long watch is not cut short by his death. */
const watcher = (o: Parameters<typeof arena>[2] = {}, d = 11) => duel({ maxHp: 500, ...o }, d);

describe('the loop', () => {
  it('rises 0.4 s to 2.5 m, charges 1.2 s, casts and drops, cools 2.0 s on the ground, then rests at least 1.5 s', () => {
    const w = watcher();
    const s = w.sorcerers[0];
    until(w, () => act(w) === 'rise');
    const t0 = w.sim.time;
    until(w, () => act(w) === 'charge');
    expect(w.sim.time - t0).toBeCloseTo(SORCERER.rise, 1);
    expect(s.pos.y).toBeCloseTo(SORCERER.height, 1);
    until(w, () => act(w) === 'fall');
    expect(w.sim.time - t0).toBeCloseTo(SORCERER.rise + SORCERER.charge, 1);
    until(w, () => act(w) === 'cool', 1);
    const landed = w.sim.time;
    expect(s.pos.y).toBeLessThan(0.05);
    const where = { ...s.pos };
    until(w, () => act(w) === 'none', 3);
    expect(w.sim.time - landed).toBeCloseTo(SORCERER.cool, 1);
    expect(distXZ(where, s.pos)).toBeLessThan(0.05);
    const cooled = w.sim.time;
    until(w, () => act(w) === 'rise');
    expect(w.sim.time - cooled).toBeGreaterThanOrEqual(SORCERER.rest * 0.85 - 0.05);
  });

  it('shows the opening on his view for exactly as long as it lasts', () => {
    const w = watcher();
    until(w, () => act(w) === 'cool');
    const v = w.sorcerers[0].view();
    expect([v.anim, v.exposed]).toEqual(['recover', true]);
    expect(v.exposedLeft).toBeCloseTo(SORCERER.cool, 1);
    until(w, () => act(w) === 'none', 3);
    expect(w.sorcerers[0].view().exposed).toBeUndefined();
  });

  it('has less health than a red ninja: one full three-swipe combo or four shurikens', () => {
    expect(SORCERER.hp).toBeLessThan(NINJA.hp);
    expect(SORCERER.hp).toBeLessThanOrEqual(34);
    expect(SORCERER.hp).toBe(4 * 8);
  });

  it('every wind-up is announced on the step it begins, and the view carries the tell until the release', () => {
    const w = watcher();
    for (let n = 0; n < 4; n++) {
      until(w, () => act(w) === 'rise');
      const e = w.events('enemyTelegraph').at(-1)!;
      expect(e.p).toMatchObject({ kind: 'fire', duration: SORCERER.rise + SORCERER.charge });
      while (act(w) === 'rise' || act(w) === 'charge') {
        expect(w.sorcerers[0].view().telegraph).toBe('fire');
        w.step();
      }
      until(w, () => act(w) === 'none');
    }
  });
});

describe('hit in the air', () => {
  for (const [name, kind, dmg] of [['one shuriken', 'shuriken', 8], ['one air swipe', 'swipe', 10]] as const)
    it(`${name} breaks the cast: its warning is taken back, he falls, 1.0 s stunned and 2.0 s cooling`, () => {
      const w = watcher();
      until(w, () => act(w) === 'charge' && w.sorcerers[0].debug().spell === 'ring', 30);
      const tell = w.events('groundTell').at(-1)!.p.tellId;
      expect(hitBy(w, kind, dmg).applied).toBe(true);
      expect(w.events('groundTellCancel').at(-1)!.p.tellId).toBe(tell);
      expect(w.events('enemyTelegraph').at(-1)!.p.duration).toBe(0);
      until(w, () => act(w) === 'stun', 1);
      const t = w.sim.time;
      expect(w.sorcerers[0].view().exposedLeft).toBeCloseTo(3, 1);
      until(w, () => act(w) === 'none', 4);
      expect(w.sim.time - t).toBeCloseTo(SORCERER.stun + SORCERER.cool, 1);
      expect(w.events('groundTellLit', (p) => p.tellId === tell)).toHaveLength(0);
    });

  it('a swipe from the ground does not reach him while he hovers', () => {
    const w = watcher({}, 9);
    until(w, () => act(w) === 'charge');
    const p = w.player.pos as { x: number; y: number; z: number };
    Object.assign(p, { x: w.sorcerers[0].pos.x, y: 0, z: w.sorcerers[0].pos.z - 1.2 });
    w.run(0.4, (t) => scriptedInput([], Math.round(t * 60) % 7 === 0 ? ['attack'] : [], [], 0));
    expect(w.events('hit', (e) => e.targetId === 301)).toHaveLength(0);
  });

  it('a jump and an air swipe does reach him', () => {
    const w = watcher({}, 9);
    until(w, () => act(w) === 'charge');
    const p = w.player.pos as { x: number; y: number; z: number };
    Object.assign(p, { x: w.sorcerers[0].pos.x, y: 0, z: w.sorcerers[0].pos.z - 1.2 });
    const t0 = w.sim.time;
    w.run(0.6, (t) => scriptedInput(['jump'], t - t0 < 0.01 ? ['jump'] : t - t0 > 0.18 && t - t0 < 0.2 ? ['attack'] : [], [], 0));
    expect(w.events('hit', (e) => e.targetId === 301).length).toBeGreaterThan(0);
  });

  it('is executed in the stun only at half health or below', () => {
    const w = watcher();
    until(w, () => act(w) === 'charge');
    hitBy(w, 'shuriken', 8);
    until(w, () => act(w) === 'stun', 1);
    expect(w.sorcerers[0].finishable()).toBe(false);
    hitBy(w, 'shuriken', 8);
    expect(w.sorcerers[0].finishable()).toBe(true);
  });
});

describe('the fan', () => {
  const firstFan = (o: Parameters<typeof arena>[2] = {}, input?: (t: number, w: Arena) => InputState) => {
    const w = duel(o);
    until(w, () => act(w) === 'charge' && w.sorcerers[0].debug().spell === 'fan');
    w.run(3, input && ((t) => input(t, w)), () => act(w) === 'cool' && !w.sorcerers[0].casting());
    return w;
  };
  it('throws three bolts over 40°; a player who stands still loses exactly one heart to it', () => {
    const w = firstFan();
    const shots = w.events('throw', (p) => p.ownerId === 301);
    expect(shots).toHaveLength(3);
    // (measured round his own way to the player, −Z: no wrap at ± 180°)
    const yaw = shots.map((e) => Math.atan2((e.p.vel as { x: number }).x, -(e.p.vel as { z: number }).z));
    expect(((Math.max(...yaw) - Math.min(...yaw)) * 180) / Math.PI).toBeCloseTo(SORCERER.fan.spreadDeg, 0);
    expect(w.events('playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0)).toBe(1);
  });
  it('is not cast from outside the player\'s view: then he uses the ring, warned at the player\'s feet', () => {
    const w = watcher();
    w.look(Math.PI); // the camera looks the other way
    w.run(30);
    expect(w.events('throw', (p) => p.ownerId === 301)).toHaveLength(0);
    expect(w.events('groundTellLit').length).toBeGreaterThan(1);
  });
});

describe('the ring', () => {
  const ringOn = (o: Parameters<typeof arena>[2] = {}) => {
    const w = duel(o);
    w.look(Math.PI);
    until(w, () => act(w) === 'charge');
    return w;
  };
  it('is fixed where the player stood as the charge began, and cannot hurt before its warning is over', () => {
    const w = ringOn();
    const tell = w.events('groundTell').at(-1)!;
    expect(tell.p).toMatchObject({ kind: 'fireRing', radius: SORCERER.ring.outer, dangerStart: SORCERER.charge, litEvent: true });
    expect(distXZ(tell.p.a as never, w.player.pos)).toBeLessThan(0.1);
    w.run(3);
    const lit = w.events('groundTellLit')[0].time;
    expect(lit - tell.time).toBeGreaterThanOrEqual(SORCERER.charge - FIXED_DT);
    const hurt = w.events('playerDamaged');
    expect(hurt[0].time).toBeGreaterThanOrEqual(lit);
    expect(w.events('groundTellEnd')).toHaveLength(1);
  });
  // The real player's own legs, straight out from the ring's centre, no roll, no jump. `react`: he starts that long after
  // the mark appears. (Dense growth closes round him once the rise has begun: standing in it unseen, he is never cast at.)
  const walkOut = (keys: readonly string[], growth: boolean, react: number) => {
    const w = duel();
    w.look(Math.PI);
    until(w, () => act(w) === 'rise');
    if (growth) w.level.zones.push({ id: 1, kind: 'thicket', box: box3(-20, -1, -20, 20, 3, 4) } as never);
    until(w, () => act(w) === 'charge', 2);
    const c = { ...(w.events('groundTell').at(-1)!.p.a as { x: number; y: number; z: number }) };
    const t0 = w.sim.time;
    let out = 0;
    w.run(1.8, (t) => {
      if (t - t0 <= SORCERER.charge) out = distXZ(c, w.player.pos);
      return scriptedInput(t - t0 < react ? [] : ([...keys] as never), [], [], Math.PI);
    });
    expect(w.events('groundTellLit')).toHaveLength(1);
    return { out, hurt: w.events('playerDamaged').length };
  };
  for (const [gait, keys] of [['sneaking', ['forward', 'sneak']], ['running', ['forward']], ['sprinting', ['forward', 'sprint']]] as const)
    for (const growth of [false, true])
      it(`${gait} out ${growth ? 'through dense growth' : 'over open ground'} from the mark on escapes it without a scratch`, () => {
        const rows = [0, 0.15, 0.25, 0.35].map((react) => ({ react, ...walkOut(keys, growth, react) }));
        console.log(`[sorcerer] ring, ${gait}${growth ? ' in dense growth' : ''}: ${rows.map((r) => `reacting after ${r.react} s ${r.out.toFixed(2)} m out as it lights, ${r.hurt ? 'HIT' : 'clear'}`).join('; ')}`);
        expect(rows[0].hurt).toBe(0);
      });
  it('never hurts a body whose feet are outside the circle it published', () => {
    const w = ringOn();
    const c = { ...w.player.pos };
    Object.assign(w.player.pos as object, { x: c.x + SORCERER.ring.outer + 0.05, y: 0, z: c.z });
    w.run(2);
    expect(RING_HALF).toBeGreaterThan(0.05);
    expect(w.events('playerDamaged')).toHaveLength(0);
  });
});

describe('where his fire may burn', () => {
  const ctxOf = (o: Parameters<typeof flat>[0]) => arena([spawn(301, at(0, 0, 40))], at(0, 0, -20), { level: flat(o) }).ctx();
  it('open ground yes; a deck, a shrine\'s surroundings and a lantern glade no', () => {
    expect(patchAllowed(ctxOf({}), at(0, 0, 0))).not.toBeNull();
    expect(patchAllowed(ctxOf({ solids: [solid(box3(-3, 0, -3, 3, 0.4, 3))] }), at(0, 0.4, 0))).toBeNull();
    expect(patchAllowed(ctxOf({ extra: { checkpoints: [{ pos: at(3, 0, 0), yaw: 0, shrine: true } as never] } }), at(0, 0, 0))).toBeNull();
    expect(patchAllowed(ctxOf({ extra: { hunts: [{ glades: [{ pos: at(0, 0, 0), radius: 3 }] } as never] } }), at(2, 0, 0))).toBeNull();
  });
  it('never across a trail too narrow to pass it; allowed where 1.5 m stays open', () => {
    const walls = (half: number) => ({ solids: [solid(box3(-20, 0, -30, -half, 4, 30)), solid(box3(half, 0, -30, 20, 4, 30))] });
    expect(leavesWay(ctxOf(walls(1.5)), at(0, 0, 0), SORCERER.patch.radius)).toBe(false);
    expect(leavesWay(ctxOf(walls(6)), at(0, 0, 0), SORCERER.patch.radius)).toBe(true);
  });
  it('burns 2.5 s and is gone', () => {
    const w = watcher();
    until(w, () => w.events('fireZone').length > 0, 30);
    const t = w.sim.time;
    until(w, () => w.events('fireZoneEnd').length > 0, 4);
    expect(w.sim.time - t).toBeCloseTo(SORCERER.patch.burn, 1);
  });
});

describe('beside others', () => {
  it('only one sorcerer casts, or has fire in the air, at a time, whatever their groups', () => {
    const w = arena([spawn(301, at(-6, 0, 10)), spawn(302, at(6, 0, 10), Math.PI, { groupId: 2 }), spawn(303, at(0, 0, 12), Math.PI, { groupId: 3 })], at(0, 0, 0), { maxHp: 500 });
    w.step();
    w.alertAll();
    let most = 0;
    w.run(40, undefined, () => ((most = Math.max(most, w.sorcerers.filter((s) => s.casting()).length)), false));
    expect(most).toBe(1);
    for (const s of w.sorcerers) expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThan(0);
  });
  it('no cast at a player beside a resume shrine, or in a lantern glade', () => {
    for (const extra of [{ checkpoints: [{ pos: at(0, 0, 2), yaw: 0, shrine: true } as never] }, { hunts: [{ glades: [{ pos: at(0, 0, 0), radius: 4 }] } as never] }]) {
      const w = duel({ level: flat({ extra }) });
      w.run(12);
      expect(w.sorcerers[0].debug().awareness).toBe('alert');
      expect(w.sorcerers[0].stats.casts).toEqual({ fan: 0, ring: 0 });
    }
  });
});

describe('the basics', () => {
  it('notices a player in front of him; not one who stays behind him and still', () => {
    const seen = arena([spawn(301, at(0, 0, 10))]);
    seen.run(2);
    expect(seen.sorcerers[0].awareness()).toBe('alert');
    const behind = arena([spawn(301, at(0, 0, 10), 0)]);
    behind.run(5);
    expect(behind.sorcerers[0].awareness()).toBe('unaware');
  });
  it('unaware on the ground he is assassinated from behind; never while he hovers', () => {
    const w = arena([spawn(301, at(0, 0, 1.5), 0)]);
    w.run(0.5, () => scriptedInput(['sneak'], [], [], 0));
    expect(w.sorcerers[0].canBeAssassinatedBy(w.player as Actor)).toBe(true);
    const f = watcher();
    until(f, () => act(f) === 'charge');
    expect(f.sorcerers[0].canBeAssassinatedBy(f.player as Actor)).toBe(false);
  });
  it('loses a player who is gone, searches, walks home and faces as he was posted', () => {
    const w = duel({}, 11);
    w.run(1);
    Object.assign(w.player.pos as object, { x: 70, y: 0, z: -70 });
    w.run(45);
    const s = w.sorcerers[0];
    expect(s.awareness()).toBe('unaware');
    expect(distXZ(s.pos, at(0, 0, 11))).toBeLessThan(0.6);
    expect(s.atRest()).toBe(true);
  });
  it('sleeps far away at his post, and wakes to a player who comes near', () => {
    const w = arena([spawn(301, at(0, 0, 70))], at(0, 0, -75), { activation: true });
    w.run(2);
    expect(w.sorcerers[0].canSleep(w.ctx())).toBe(true);
    Object.assign(w.player.pos as object, { x: 0, y: 0, z: 60 });
    w.run(3);
    expect(w.sorcerers[0].awareness()).toBe('alert');
  });
  it('knocked off a ledge or standing on a slope he keeps his feet, and never walks into deep water', () => {
    const pond = { id: 1, kind: 'deepWater', box: box3(-30, -5, 14, 30, 2, 40) } as never;
    const w = watcher({ level: flat({ zones: [pond], height: (x) => x * 0.2 }) }, 9);
    w.run(40, undefined, () => (expect(w.sorcerers[0].pos.z).toBeLessThan(14.3), false));
    expect(w.sorcerers[0].alive()).toBe(true);
    expect(w.sorcerers[0].stats.casts.fan + w.sorcerers[0].stats.casts.ring).toBeGreaterThan(2);
  });
  it('the player\'s death puts his fire out; retire leaves no fire, no warning and no claim behind', () => {
    for (const how of ['death', 'retire'] as const)
      for (const when of ['warned', 'burning'] as const) {
        const w = watcher();
        const burning = () => fireField(w.sim.physics).views().length;
        until(w, () => (when === 'burning' ? burning() > 0 : act(w) === 'charge' && w.sorcerers[0].debug().spell === 'ring'), 40);
        const s = w.sorcerers[0];
        if (how === 'retire') s.retire(w.ctx());
        else w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
        expect(s.casting()).toBe(false);
        expect(burning()).toBe(0);
        const tells = w.events('groundTell').length;
        expect(w.events('groundTellCancel').length + w.events('groundTellEnd').length).toBe(tells);
        expect(s.pressureFacts().shootingAt).toBeNull();
      }
  });
  it('a second living sorcerer with the same id stays inert', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const w = arena([spawn(301, at(0, 0, 10)), spawn(301, at(4, 0, 10))]);
    w.run(1);
    expect(w.sorcerers.map((s) => s.alive())).toEqual([true, false]);
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });
});
