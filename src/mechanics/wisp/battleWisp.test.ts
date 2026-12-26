// THE GARDEN's WISPS: their full part in a battle (wisp.ts, WispHost.garden) and act 4's spawner (battleWisp.ts). Real wisps, the real shared turn, the stub
// player; the whites and reds are dummies that stand and fall as they are told. Without a published projection the picture is ±VIEW_HALF_DEG round his yaw.
// The Hollow Ronin's own wisps are wisp.test.ts, unchanged.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { angleDiff, box3, distXZ, yawOf, type Box3, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { at, flatLevel, setup, spawn } from '../enemies/testkit';
import { onGround, setStandsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { VIEW_HALF_DEG } from '../shared/perception';
import { TrainingDummy } from '../shared/testing/stubs';
import { TURN } from '../shared/turn';
import { GARDEN_WISP, GardenWisps, type GardenWispSpec } from './battleWisp';
import { chargeIsClear, WISP, type WispActor } from './wisp';

const G = 90, KEEPER = 9004, IDS = [9041, 9042, 9043, 9044, 9045, 9046];
const TICKS = 3 * FIXED_DT;
const WIDE = [box3(-25, 0, -20, 25, 0, 35)];
const SPOTS = [at(-6, 0, 14), at(0, 0, 16), at(6, 0, 14)];

interface Opts { areas?: GardenWispSpec['areas']; actGround?: Box3[]; ground?: Box3[]; he?: Vec3; spots?: Vec3[]; men?: Vec3[] }
/** The battle, the player looking along +Z, the act's keeper far off, and its whites and reds at `men`. Not started yet. */
function garden({ areas, actGround, ground = WIDE, he = at(0, 0, 0), spots = SPOTS, men = [] }: Opts = {}) {
  const acts = actGround && [{ keeper: KEEPER - 1, ground }, { keeper: KEEPER, ground: actGround }];
  const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground, acts, pressing: { max: TURN.pressing.max, within: TURN.pressing.within } }] };
  const w = setup([], he, level), place = { ...he };
  const dummy = (id: number, pos: Vec3) => {
    const d = new TrainingDummy({ id, pos, groupId: G });
    w.sim.add(d);
    return d;
  };
  const keeper = dummy(KEEPER, actGround ? at(0, 0, 19) : at(22, 0, 32)), all = men.map((pos, i) => dummy(IDS[i], pos));
  // With quarters use the real season clock, resuming at the keeper's act. The raised wisps have runtime ids, not roster ids.
  let clock: Battles | undefined;
  if (actGround) {
    const other = dummy(KEEPER - 1, at(22, 0, 32));
    level.spawns.enemies.push(...[other, keeper].map((a) => spawn(a.id, a.pos, 0, { groupId: G })));
    clock = new Battles(level);
    clock.setClearedActs(G, 1);
  }
  const g = new GardenWisps(level, { groupId: G, spots, areas, members: all.map((m) => m.id), keeper: KEEPER });
  const rises: { t: number; id: number; at: Vec3; far: number }[] = [], strikes: { t: number; id: number }[] = [], cancels: number[] = [], lit: number[] = [];
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'wispRise') rises.push({ t: w.sim.time, id: e.ownerId, at: { ...e.a }, far: distXZ(e.a, w.player.pos) });
    if (e.kind === 'wispStrike') strikes.push({ t: w.sim.time, id: e.ownerId });
  });
  w.sim.events.on('groundTellCancel', (e) => cancels.push(e.tellId));
  w.sim.events.on('groundTellLit', (e) => lit.push(e.tellId));
  let most = 0;
  const step = () => {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, place);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    w.step();
    Object.assign(w.player.pos, place);
    clock?.step(w.ctx());
    g.step(w.ctx());
    most = Math.max(most, g.active().length);
  };
  const run = (secs: number, each: () => void = () => {}) => {
    for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
      step();
      each();
    }
  };
  const swipe = (q: WispActor) => deliverHit(w.ctx(), q, makeHit(w.player, q, { kind: 'swipe', damage: 10, knockback: 0 }));
  /** One that can be hit falls to his sword. */
  const cut = () => {
    const q = g.active().find((x) => x.alive());
    if (!q) throw new Error('no wisp to cut');
    expect(swipe(q).applied).toBe(true);
  };
  /** Up to the first step in which one warns of its charge. */
  const toWindup = (): WispActor => {
    for (let i = 0; i < 20 * 60; i++) {
      step();
      const q = g.active().find((x) => x.currentSeq() === 'windup');
      if (q) return q;
    }
    throw new Error('no charge');
  };
  const inView = (p: Vec3) => Math.abs(angleDiff(w.player.yaw, yawOf({ x: p.x - place.x, y: 0, z: p.z - place.z }))) <= (VIEW_HALF_DEG * Math.PI) / 180 + 1e-6;
  return { w, g, clock, keeper, men: all, rises, strikes, cancels, lit, step, run, swipe, cut, toWindup, inView, most: () => most, moveTo: (p: Vec3) => void Object.assign(place, p), turn: () => squadFor(w.sim.physics, G).turn!, start: () => g.start(w.ctx()) };
}
type Garden = ReturnType<typeof garden>;
const fall = (m: TrainingDummy) => void (m.health.hp = 0);
type Inside = { places: Map<number, unknown> };
const placed = (f: Garden) => (f.turn() as unknown as Inside).places;

describe('a wisp\'s part in the battle', () => {
  it('across the edge: it does not follow him, warns of nothing, and his blow is turned; back on the ground, they charge', () => {
    // GUARDS wisp.ts hover(): `this.host.garden && this.keepsOut(ctx, p)`; WispHost.battleGroup (without it no hit is turned)
    const f = garden({ ground: [box3(-25, 0, 0, 25, 0, 35)], he: at(0, 0, 2) });
    f.start();
    f.run(WISP.rise.time + 0.2);
    expect(f.strikes).toEqual([]);
    f.moveTo(at(0, 0, -1));
    f.step();
    const before = f.g.active().map((q) => ({ ...q.pos }));
    expect(before.length).toBe(GARDEN_WISP.initialCount);
    f.run(5);
    expect(f.g.active().map((q) => ({ ...q.pos }))).toEqual(before);
    expect(f.strikes).toEqual([]);
    const one = f.g.active()[0];
    expect(one.alive()).toBe(true);
    expect(f.swipe(one).applied).toBe(false);
    expect(one.active()).toBe(true);
    f.moveTo(at(0, 0, 2));
    f.toWindup();
    expect(f.strikes.length).toBe(1);
  });

  it('standing by: at its post, it begins nothing, and turns his blow', () => {
    // GUARDS wisp.ts keepsOut(): `stands` and the way back to `post`
    const f = garden();
    f.start();
    f.run(WISP.rise.time + 0.3);
    for (const q of f.g.active()) setStandsBy(f.w.sim.physics, q.id, true);
    f.run(6);
    expect(f.strikes).toEqual([]);
    for (const q of f.g.active()) expect(distXZ(q.pos, f.rises.find((r) => r.id === q.id)!.at)).toBeLessThan(0.4);
    const one = f.g.active()[0];
    expect(f.swipe(one)).toMatchObject({ applied: false, deflected: true });
    expect(one.active()).toBe(true);
  });

  it('called off in its warning: the mark is cancelled and the turn free in the same step', () => {
    // GUARDS wisp.ts callOff() / abandon(): callOffTell and releaseCharge; GardenWisps.releaseCharge: `turn?.end`
    const f = garden();
    f.start();
    const q = f.toWindup(), { tellId } = q.tell()!;
    expect(f.turn().holds(q.id)).toBe(true);
    q.callOff(f.w.ctx());
    expect([f.turn().current(), q.currentSeq(), f.cancels]).toEqual([null, 'hover', [tellId]]);
    f.run(1.5);
    expect(f.lit).not.toContain(tellId);
  });

  it('called off on its contact tick: the cut lands all the same', () => {
    // GUARDS wisp.ts callOff(): `ctx.time < this.contactAt`
    const f = garden();
    f.start();
    const q = f.toWindup(), t = q.tell()!;
    while (f.w.sim.time < t.at + t.dangerStart - 1e-9) f.step();
    expect(q.currentSeq()).toBe('cut');
    expect(f.turn().holds(q.id), 'its turn lasts through dash and cut').toBe(true);
    q.callOff(f.w.ctx());
    expect(f.cancels).toEqual([]);
    f.step();
    expect(f.lit).toEqual([t.tellId]);
    expect(f.turn().holds(q.id), 'and ends with the cut').toBe(false);
  });

  it.each(['killed', 'retire', 'remove', 'dissolve'] as const)('%s in its warning: turn and place are free in the same step, the mark cancelled once', (how) => {
    // GUARDS wisp.ts dissolve() / remove(): callOffTell, releaseCharge, and the drop of its place
    const f = garden();
    f.start();
    const q = f.toWindup(), { tellId } = q.tell()!;
    expect(placed(f).has(q.id)).toBe(true);
    if (how === 'killed') expect(f.swipe(q).applied).toBe(true);
    else q[how](f.w.ctx());
    expect([f.turn().current(), placed(f).has(q.id), f.cancels]).toEqual([null, false, [tellId]]);
    f.run(1.5);
    expect(f.cancels.filter((id) => id === tellId).length).toBe(1);
    expect(f.lit).not.toContain(tellId);
  });

  it('inside: four press already, but a summoned wisp can warn on its blade turn without a place', () => {
    const f = garden(), four = [1, 2, 3, 4];
    f.turn().setCloseQuarters(true);
    const fill = () => { for (const id of four) f.turn().mayPress(id, f.w.sim.time, 3); };
    fill();
    f.start();
    f.run(10, () => {
      fill();
      expect([...placed(f).keys()]).toEqual(four);
    });
    expect(f.strikes.length).toBeGreaterThan(0);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });

  it('crossing indoors: a far wisp yields to a red at the ring, never at the cost of an open warning', () => {
    const f = garden(), turn = f.turn();
    f.start();
    const q = f.toWindup(), tell = q.tell()!;
    expect(placed(f).has(q.id)).toBe(true);
    // The player has moved away: the wisp was last seen well beyond the ring.
    const press = (id: number, d = 3) => turn.mayPress(id, f.w.sim.time, d);
    expect(press(q.id, 20)).toBe(true);
    for (const id of [1, 2, 3]) press(id);
    turn.setCloseQuarters(true);
    expect(press(4)).toBe(false);
    expect(turn.holds(q.id)).toBe(true);
    expect(placed(f).has(q.id)).toBe(true);
    while (f.w.sim.time < tell.at + tell.dangerStart + FIXED_DT) {
      f.step();
      for (const id of [1, 2, 3, 4]) press(id);
    }
    expect(f.cancels).toEqual([]);
    expect(f.lit).toContain(tell.tellId);
    expect(placed(f).has(q.id)).toBe(false);
    expect(placed(f).has(4)).toBe(true);
  });

  it('four press him already: it keeps to the ring and does not charge; it comes in turn, and there is never a fifth', () => {
    // GUARDS wisp.ts hover(): `ready && !ring`; askPlace(): `turn.mayPress(...)`
    const f = garden(), fakes = [1, 2, 3, 4], strays: number[] = [];
    let most = 0, nearest = Infinity;
    const four = () => { for (const id of fakes) f.turn().mayPress(id, f.w.sim.time, 3); };
    f.w.sim.events.on('groundTell', (e) => {
      if (e.kind === 'wispStrike' && !placed(f).has(e.ownerId)) strays.push(e.ownerId);
    });
    const each = () => {
      most = Math.max(most, placed(f).size);
      four();
    };
    four();
    f.start();
    f.run(TURN.pressFor - 1, () => {
      each();
      for (const q of f.g.active()) nearest = Math.min(nearest, distXZ(q.pos, f.w.player.pos));
    });
    expect(f.strikes, 'no place, no charge').toEqual([]);
    expect(nearest).toBeGreaterThan(TURN.ring.min - 0.5);
    f.run(25, each);
    expect(f.strikes.length, 'in turn').toBeGreaterThan(0);
    expect(strays).toEqual([]);
    expect(most).toBe(TURN.pressing.max);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

describe('the keeper’s act, not the whole battle', () => {
  const actGround = [box3(-7, 0, -10, 7, 0, 20)];
  const inside = (p: Vec3) => onGround(actGround, p.x, p.z);

  it('checks the named spots and brings a fall in the next act back onto this one', () => {
    const outside = at(10, 0, 18);
    expect(() => garden({ actGround, spots: [...SPOTS.slice(0, 2), outside] })).toThrow(/outside/);
    const f = garden({ actGround, men: [outside] });
    f.start();
    fall(f.men[0]);
    f.run(GARDEN_WISP.riseDelay + TICKS);
    expect(f.rises).toHaveLength(4);
    expect(f.rises.every((r) => inside(r.at))).toBe(true);
  });

  it('two ends on its ground: a dash may cross a seam, not the bite out of the act between them', () => {
    const f = garden({ actGround: [box3(-7, 0, -10, 7, 0, 9), box3(-7, 0, 11, 7, 0, 20), box3(-7, 0, 9, -3, 0, 11)] });
    f.start();
    const [left, middle] = f.g.active();
    expect(chargeIsClear(f.w.ctx(), left.host, left.pos, Math.PI, 10)).not.toBeNull();
    expect(chargeIsClear(f.w.ctx(), middle.host, middle.pos, Math.PI, 10)).toBeNull();
  });

  it('10 m outside during a warning: returns at once, harmless, without stopping the season clock', () => {
    const f = garden({ actGround });
    f.start();
    const q = f.toWindup(), { tellId } = q.tell()!, start = f.w.sim.time;
    f.moveTo(at(15, 0, 0)); // two metres from it, close enough to hold the clock if it counted as a pursuing member
    Object.assign(q.pos, at(17, 0, 0));
    f.step();
    expect(q.pos.x).toBeCloseTo(17 - WISP.hover.drift * FIXED_DT);
    expect(f.cancels).toContain(tellId);
    expect(f.turn().holds(q.id)).toBe(false);
    const bound = 10 / WISP.hover.drift + 1;
    while (!inside(q.pos) && f.w.sim.time - start < bound) f.step();
    const flight = f.w.sim.time - start, outside = f.clock!.reports()[0].outside;
    console.info(`Wisp 10 m back: ${flight.toFixed(3)} s, outside clock +${outside.toFixed(3)} s`);
    expect(inside(q.pos)).toBe(true);
    expect(flight).toBeLessThanOrEqual(bound);
    expect(outside).toBeCloseTo(flight, 9);
    expect(q.stats.cuts).toBe(0);
    expect(f.lit).not.toContain(tellId);
  });

  it.each([
    ['edge', at(7, 0, 14), at(5, 0, 14)],
    ['corner', at(6.996, 0, 19.996), at(5, 0, 18)],
  ] as const)('backed against the %s: finds room to warn within 2.5 s; neither drift nor dash takes it out', (_, from, player) => {
    const f = garden({ actGround, spots: [...SPOTS.slice(0, 2), from] });
    f.start();
    f.run(WISP.rise.time);
    f.cut();
    f.cut();
    const [q] = f.g.active();
    expect(distXZ(q.pos, from)).toBeLessThan(1e-6);
    f.moveTo(player);
    const start = f.w.sim.time, off: string[] = [];
    let dashed = false;
    f.run(6, () => {
      const tell = q.tell();
      if (!inside(q.pos) || (tell && (!inside(tell.a) || !inside(tell.b)))) off.push(q.currentSeq());
      if (q.currentSeq() === 'dash' && Math.hypot(q.vel.x, q.vel.z) > WISP.hover.drift) dashed = true;
    });
    expect(off).toEqual([]);
    expect(f.strikes[0]?.id).toBe(q.id);
    console.info(`Wisp from (${from.x}, ${from.z}): warning after ${(f.strikes[0].t - start).toFixed(3)} s, ${off.length} outside ticks`);
    expect(f.strikes[0].t - start).toBeLessThanOrEqual(2.5);
    expect(dashed).toBe(true);
  });
});

describe('act 4\'s spawner', () => {
  it('three rise at the lake\'s edge in the step the act opens, each behind its mark; none before', () => {
    // GUARDS battleWisp.ts start(): `slice(0, GARDEN_WISP.initialCount)` and the step in it; step(): `if (!this.on) return`
    const f = garden();
    f.run(1);
    expect(f.rises).toEqual([]);
    f.start();
    expect(f.rises.length).toBe(GARDEN_WISP.initialCount);
    f.rises.forEach((r, i) => {
      expect(distXZ(r.at, SPOTS[i])).toBeLessThan(0.01);
      expect(r.far).toBeGreaterThanOrEqual(GARDEN_WISP.minRiseDist);
      for (const q of f.rises.slice(0, i)) expect(distXZ(q.at, r.at)).toBeGreaterThanOrEqual(GARDEN_WISP.spotGap);
    });
    f.run(3);
    expect(f.rises.length, 'and no more by themselves').toBe(GARDEN_WISP.initialCount);
  });

  it('too few spots, or two too near each other: refused', () => {
    // GUARDS battleWisp.ts constructor
    expect(() => garden({ spots: SPOTS.slice(1) })).toThrow(/2 spots/);
    expect(() => garden({ spots: [SPOTS[0], at(-4, 0, 14), SPOTS[2]] })).toThrow(/nearer/);
  });

  it('a fallen ninja: one wisp 1.5 s later, about where he fell; a fallen wisp: none', () => {
    // GUARDS battleWisp.ts watch(): `due: ctx.time + GARDEN_WISP.riseDelay`, `this.settled.add(a.id)`
    const f = garden({ men: [at(3, 0, 9)] });
    f.start();
    f.run(2);
    f.cut();
    f.run(4);
    expect(f.rises.length, 'for a wisp').toBe(3);
    fall(f.men[0]);
    const t = f.w.sim.time;
    f.run(5);
    expect(f.rises.length).toBe(4);
    expect(f.rises[3].t - t).toBeGreaterThan(GARDEN_WISP.riseDelay - TICKS);
    expect(f.rises[3].t - t).toBeLessThan(GARDEN_WISP.riseDelay + TICKS);
    expect(distXZ(f.rises[3].at, f.men[0].pos)).toBeLessThanOrEqual(3);
  });

  it('one who breaks off, or was never seen alive in the act: none, whatever becomes of him', () => {
    // GUARDS battleWisp.ts leaves(); watch(): `this.stood.has(a)`
    const f = garden({ men: [at(3, 0, 9), at(-3, 0, 9)] });
    fall(f.men[1]);
    f.start();
    f.run(1);
    f.g.leaves([f.men[0].id]);
    fall(f.men[0]);
    f.run(4);
    expect(f.rises.length).toBe(3);
  });

  it('the keeper falls: nothing owed rises any more, nor for one who falls with him, and those up fade', () => {
    // GUARDS battleWisp.ts step(): `this.keeperFell(ctx)` before watch(); end()
    const f = garden({ men: [at(3, 0, 9), at(-3, 0, 9)] });
    f.start();
    f.run(2);
    fall(f.men[0]);
    f.run(0.5);
    expect(f.g.counts().owed).toBe(1);
    fall(f.men[1]);
    fall(f.keeper);
    f.step();
    expect(f.g.counts()).toEqual({ risen: 3, up: 0, owed: 0 });
    f.run(4);
    expect(f.rises.length).toBe(3);
  });

  it('its keeper stands by: nobody rises, however long; one step after the keeper is free the first three do; for who fell meanwhile none, for who falls later one', () => {
    // GUARDS battleWisp.ts step(): `keeperWaits` before watch()
    const f = garden({ men: [at(3, 0, 9), at(-3, 0, 9)] }), wait = (on: boolean) => setStandsBy(f.w.sim.physics, KEEPER, on);
    wait(true);
    f.start();
    f.run(4);
    fall(f.men[0]);
    f.run(6);
    expect([f.rises.length, f.g.counts().up]).toEqual([0, 0]);
    wait(false);
    f.step();
    expect(f.rises.length, 'the keeper first').toBe(0);
    f.step();
    expect(f.rises.length).toBe(GARDEN_WISP.initialCount);
    f.run(2);
    f.cut();
    f.run(GARDEN_WISP.riseDelay + 2);
    expect(f.g.counts().risen, 'none for the one who fell meanwhile').toBe(GARDEN_WISP.initialCount);
    fall(f.men[1]);
    f.run(GARDEN_WISP.riseDelay + 2);
    expect(f.g.counts().risen, 'one for who falls now').toBe(GARDEN_WISP.initialCount + 1);
  });

  it('four up at once and no more: the owed wait, and each rises as one falls; never an eighth', () => {
    // GUARDS battleWisp.ts step(): `this.active().length >= GARDEN_WISP.maxAlive`; owe(): `this.granted >= GARDEN_WISP.totalCap`
    const f = garden({ men: [at(3, 0, 9), at(-3, 0, 9), at(5, 0, 12), at(-5, 0, 12), at(2, 0, 20), at(-2, 0, 20)] });
    f.start();
    f.run(2);
    for (const m of f.men.slice(0, 4)) fall(m);
    f.run(GARDEN_WISP.riseDelay + 0.1);
    expect(f.g.counts()).toEqual({ risen: 4, up: 4, owed: 3 });
    f.run(3);
    expect(f.rises.length, 'none while four are up').toBe(4);
    for (let n = 5; n <= GARDEN_WISP.totalCap; n++) {
      f.cut();
      f.run(TICKS);
      expect(f.rises.length, `the ${n}th as one falls`).toBe(n);
      f.run(1);
      expect(f.rises.length).toBe(n);
    }
    for (const m of f.men.slice(4)) fall(m);
    f.cut();
    f.cut();
    f.run(4);
    expect(f.rises.length).toBe(GARDEN_WISP.totalCap);
    expect(f.g.counts().owed).toBe(0);
    expect(f.most()).toBe(GARDEN_WISP.maxAlive);
  });

  it.each([['1 m from him', at(1, 0, 0)], ['behind him', at(0, 0, -8)]] as const)('he fell %s: it rises in the picture, 5 m off at least, on the ground', (_, pos) => {
    // GUARDS battleWisp.ts fit(): `GARDEN_WISP.minRiseDist`, `inPicture`
    const f = garden({ men: [{ ...pos }] });
    f.start();
    f.run(1);
    fall(f.men[0]);
    f.run(GARDEN_WISP.riseDelay + 0.2);
    expect(f.rises.length).toBe(4);
    const r = f.rises[3];
    expect(r.far).toBeGreaterThanOrEqual(GARDEN_WISP.minRiseDist);
    expect(f.inView(r.at)).toBe(true);
    expect(onGround(WIDE, r.at.x, r.at.z)).toBe(true);
    // (the nearest such place is 4 to 5 m from the one beside him, 11 to 13 m from the one behind him; a wisp in the way costs a metre or two)
    expect(distXZ(r.at, pos)).toBeLessThan(pos.z < 0 ? 16 : 8);
  });

  it('he looks off the ground: nobody rises unseen; he turns round, and they do', () => {
    // GUARDS battleWisp.ts step(): `this.askAt = ctx.time + GARDEN_WISP.retry`
    const f = garden({ he: at(0, 0, -18) });
    f.w.player.yaw = Math.PI;
    f.start();
    f.run(2);
    expect(f.rises).toEqual([]);
    f.w.player.yaw = 0;
    f.run(GARDEN_WISP.retry + TICKS);
    expect(f.rises.length).toBe(3);
    for (const r of f.rises) expect(f.inView(r.at)).toBe(true);
  });

  it('rise areas bind both the first marks and a later fall outside them; the old five metres still apply without areas', () => {
    const spots = [at(0, 0, 5.5), ...SPOTS.slice(1)];
    const legacy = garden({ spots });
    legacy.start();
    expect(legacy.rises[0].far).toBe(5.5);
    const areas = [{ x0: -9, z0: 5, x1: 9, z1: 11 }];
    const f = garden({ areas, spots, men: [at(0, 0, 18)] });
    f.start();
    expect(f.rises).toHaveLength(3);
    fall(f.men[0]);
    f.run(GARDEN_WISP.riseDelay + TICKS);
    expect(f.rises).toHaveLength(4);
    for (const r of f.rises) {
      expect(Math.abs(r.at.x)).toBeLessThanOrEqual(9);
      expect(r.at.z).toBeGreaterThanOrEqual(5);
      expect(r.at.z).toBeLessThanOrEqual(11);
      expect(r.far).toBeGreaterThanOrEqual(6);
      expect(f.inView(r.at)).toBe(true);
    }
  });

  it('the lawn behind him: wait without a body or a mark; rise within two seconds of seeing it', () => {
    const f = garden({ areas: [{ x0: -8, z0: 10, x1: 8, z1: 20 }] });
    f.w.player.yaw = Math.PI;
    f.start();
    f.run(1);
    expect(f.g.counts()).toEqual({ up: 0, risen: 0, owed: 3 });
    expect(f.rises).toHaveLength(0);
    f.w.player.yaw = 0;
    f.run(2);
    expect(f.rises[0].t).toBeLessThanOrEqual(3);
  });

  it('no permitted spot: nothing alive, and the keeper falling cancels even the waiting wisps', () => {
    const f = garden({ areas: [] });
    f.start();
    expect(f.g.active()).toHaveLength(0);
    expect(f.g.counts().owed).toBe(3);
    fall(f.keeper);
    f.step();
    expect(f.g.counts()).toEqual({ up: 0, risen: 0, owed: 0 });
  });

  it('it starts over: all gone at once, and the next attempt has its own three', () => {
    // GUARDS battleWisp.ts reset()
    const f = garden({ men: [at(3, 0, 9)] });
    f.start();
    f.run(2);
    fall(f.men[0]);
    f.run(0.5);
    f.g.reset(f.w.ctx());
    expect(f.g.counts()).toEqual({ risen: 0, up: 0, owed: 0 });
    f.run(3);
    expect(f.rises.length).toBe(3);
    f.start();
    expect(f.rises.length).toBe(6);
  });
});
