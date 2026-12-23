// A HIT NAMES THE PROJECTILE THAT DELIVERED IT (MechanicsHitInfo.sourceId): a shuriken's hit, an Ink Fire bolt's direct
// hit and every splash hit carry the `projectileId` of the `throw` event that launched them; two throws in flight carry
// different ids; an enemy's projectile names itself too; a sword's hit carries none. (The hunters' lantern glade refuses
// a hit by its source.)
import { describe, expect, it } from 'vitest';
import type { Action, HitInfo, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import type { MechanicsHitInfo } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AT, dummy, makeArena } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const R = 'ability2' as Action;
const arena = (dummies: Parameters<typeof makeArena>[3]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
/** Camera behind his chest looking +z (yaw 0). */
const look = (w: Arena, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraYaw = 0;
  return i;
};
/** Record every HitInfo a body receives. */
const record = (a: { receiveHit: (h: HitInfo, c: never) => unknown }) => {
  const got: MechanicsHitInfo[] = [];
  const orig = a.receiveHit.bind(a);
  a.receiveHit = (h: HitInfo, c: never) => {
    got.push(h as MechanicsHitInfo);
    return orig(h, c);
  };
  return got;
};
const throws = (w: Arena) => w.events('throw') as unknown as { projectileId: number; kind?: string; ownerId: number }[];

describe('a hit names the projectile that delivered it (sourceId)', () => {
  it("a shuriken's hit carries its throw event's projectileId; two throws in flight carry different ids", () => {
    const w = arena([dummy(50, AT(-20, 24), { hp: 999, awareness: 'alert' })]);
    const got = record(w.ds[0] as never);
    w.step(look(w, [], ['throw']));
    // the second press once the throw cooldown (0.3 s) allows, while the first is still in flight (24 m at 38 m/s)
    let k = 0;
    while (throws(w).length < 2 && k++ < 40) w.step(look(w, [], k % 2 ? ['throw'] : []));
    const inFlight = w.sim.projectiles.filter((q) => !(q as unknown as { stuck?: boolean }).stuck).length;
    w.step(look(w), 60);
    const t = throws(w).filter((e) => (e.kind ?? 'shuriken') === 'shuriken' && e.ownerId === w.p.id);
    expect(t.length).toBe(2);
    expect(inFlight).toBe(2);
    expect(t[0].projectileId).not.toBe(t[1].projectileId);
    const hits = got.filter((h) => h.kind === 'shuriken');
    expect(hits.length).toBe(2);
    expect(hits.map((h) => h.sourceId)).toEqual(t.map((e) => e.projectileId));
  });

  it("an Ink Fire bolt's direct hit and EVERY splash hit carry the bolt's projectileId", () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999, awareness: 'alert' }), dummy(51, AT(-18.8, 8.6), { hp: 999, awareness: 'alert' }), dummy(52, AT(-21.2, 8.6), { hp: 999, awareness: 'alert' })]);
    (w.kit.combat as unknown as { ammo: number }).ammo = 0; // (no shuriken: R's mark is the bolt's)
    const got = w.ds.map((d) => record(d as never));
    w.step(look(w, [], [R]));
    w.step(look(w), 90);
    const bolt = throws(w).find((e) => e.kind === 'fireBolt');
    expect(bolt).toBeDefined();
    const fire = got.flat().filter((h) => h.kind === 'fire');
    expect(fire.filter((h) => !h.splash).length).toBe(1);
    expect(fire.filter((h) => h.splash).length).toBe(2);
    for (const h of fire) expect(h.sourceId, h.splash ? 'splash' : 'direct').toBe(bolt!.projectileId);
  });

  it("…and the place it was let go from (thrownFrom), not where he stands when it bursts; every hit its own copy", () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999, awareness: 'alert' }), dummy(51, AT(-18.8, 8.6), { hp: 999, awareness: 'alert' }), dummy(52, AT(-21.2, 8.6), { hp: 999, awareness: 'alert' })]);
    (w.kit.combat as unknown as { ammo: number }).ammo = 0;
    const got = w.ds.map((d) => record(d as never));
    w.step(look(w, [], [R]));
    const bolt = () => (throws(w) as unknown as { kind?: string; pos: { x: number; y: number; z: number } }[]).find((e) => e.kind === 'fireBolt');
    for (let k = 0; k < 60 && !bolt(); k++) w.step(look(w));
    expect(bolt()).toBeDefined();
    expect(got.flat()).toHaveLength(0); // (it is in flight…)
    w.p.pos.x -= 5; // (…and he is 5 m aside before it lands)
    w.step(look(w), 90);
    const from = bolt()!.pos;
    expect(Math.hypot(w.p.pos.x - from.x, w.p.pos.z - from.z)).toBeGreaterThan(4);
    const fire = got.flat().filter((h) => h.kind === 'fire');
    expect(fire.map((h) => !!h.splash).sort()).toEqual([false, true, true]);
    for (const h of fire) expect(h.thrownFrom, h.splash ? 'splash' : 'direct').toEqual(from);
    expect(new Set(fire.map((h) => h.thrownFrom)).size).toBe(3);
  });

  it("an enemy's projectile names itself too (the same Shuriken): the player's hit carries its throw event's id", () => {
    const w = arena([]);
    const got = record(w.p as never);
    const c = chestOf(w.p);
    throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: c.x, y: c.y, z: c.z + 8 }, vel: { x: 0, y: 0, z: -22 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0 });
    w.step(emptyInput(), 30);
    const t = throws(w).find((e) => e.ownerId === 900)!;
    const h = got.find((x) => x.kind === 'enemyShuriken');
    expect(h).toBeDefined();
    expect(h!.sourceId).toBe(t.projectileId);
  });

  it("a sword's hit carries no sourceId", () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999, awareness: 'alert' })]);
    const got = record(w.ds[0] as never);
    w.step(look(w, [], ['attack']));
    w.step(look(w), 30);
    const sw = got.filter((h) => h.kind === 'swipe');
    expect(sw.length).toBe(1);
    expect(sw[0].sourceId).toBeUndefined();
  });
});
