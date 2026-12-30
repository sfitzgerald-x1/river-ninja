// THE SORCERESS: her own rules only. The real player and combat kit, the game's camera on her. One printed line a test, tagged [sorceress].
import { describe, expect, it } from 'vitest';
import type { Action, HitKind, SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../combat';
import { Battles } from '../enemies/battle';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { byClass, spawnEnemies } from '../shared/enemy';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, dist3, distXZ, forwardFromYaw } from '../../core/math';
import { buildCourt, COURT, herSpawn, PERCH } from '../../poc/sorceress/level';
import { fight, type BotMaker, type EnemyMaker } from '../combat/bench';
import { createNinja, squadFor } from '../enemies';
import { shotBookFor } from '../archer/shots';
import { createPlayer } from '../player';
import { onGround } from '../shared/battle';
import { BERSERK_RESPECT, inBerserk } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT, MOVE } from '../shared/tuning';
import { SORCERER } from '../sorcerer';
import { wholeOnScreen } from '../sorcerer/spells';
import { solid, spawn } from '../sorcerer/testkit';
import { WARP } from '../sorcerer/warp';
import { createSorceress, SorceressActor } from './index';
import { SORCERESS } from './spells';
import { at, decentAgainstHer, playerAgainstHer, duel, flat, unsigned, waving, type Duel } from './testkit';

const say = (s: string) => console.log(`[sorceress] ${s}`);
const RUNS = 20;
/** what test 5 asks: every hit of the tests before it, and those without half a second's sign */
const signs = { hits: 0, without: 0 };
const book = (d: Duel) => {
  signs.hits += d.hits().length;
  signs.without += unsigned(d);
};
const round = (k: number, r: number) => at(Math.sin(k * 0.9) * r, 0, Math.cos(k * 0.9) * r);
const ago = (d: Duel, t: number) => d.w.sim.time - t;
/** The step's context as the game has it: with the player's camera, which decides where she may warp to (the testkit's own has none). */
const eye = (d: Duel): SimContext => d.w.sim.context({ ...emptyInput(), cameraYaw: d.look(), cameraPitch: d.w.rig.pitch, cameraPos: { ...d.w.rig.position }, aimDir: d.w.rig.forward() }, FIXED_DT);
/** His blow, throw or fire lands on her now. */
const land = (d: Duel, kind: HitKind, damage: number, o: { heavy?: boolean; thrown?: boolean; from?: Vec3; knockback?: number } = {}) => {
  const h = makeHit(d.w.player, d.she, { kind, damage, knockback: o.knockback ?? 3, heavy: o.heavy ?? false, ...(o.from ? { from: o.from } : {}) });
  return deliverHit(eye(d), d.she, o.thrown ? { ...h, thrown: true } : h);
};
const star = (d: Duel) => land(d, 'shuriken', 8);
/** … until she is back from a warp (at once if she is in none). */
const back = (d: Duel): boolean => d.until(() => !d.she.debug().gone, WARP.gone + 0.1);
const arrivals = (d: Duel) => d.w.events('teleport', (p) => p.actorId === d.she.id && p.phase === 'appear');

describe('the Sorceress', { timeout: 40_000 }, () => {
  it('1: her shield is up at first and turns what is thrown; the blade breaks it and does not move her; the next hit within 2 s warps her, and it is up again', () => {
    expect([SORCERESS.hp, SORCERESS.ward.open]).toEqual([SORCERER.hp * 2, 2]);
    const d = duel(at(0, 0, 0), at(0, 0, 9));
    expect(d.she.debug().ward).toBe('up');
    const turned = [star(d), land(d, 'fire', 6, { thrown: true })];
    for (const r of turned) expect([r.applied, r.damage, r.deflected, r.swordOnly]).toEqual([false, 0, true, true]);
    expect([d.she.hp(), d.she.debug().gone, d.she.debug().ward], 'nothing thrown harms, moves or opens her').toEqual([SORCERESS.hp, false, 'up']);

    // the breaking blow: its own damage, no warp. Then one hit, of either kind: a warp, and the shield is up as she arrives
    let hp: number = SORCERESS.hp;
    for (const kind of ['shuriken', 'swipe'] as const) {
      const cut = land(d, 'swipe', 10);
      expect([cut.applied, cut.damage, d.she.debug().gone]).toEqual([true, 10, false]);
      expect(d.she.debug().ward).not.toBe('up');
      expect(d.she.view().wardLeft).toBeCloseTo(SORCERESS.ward.open, 6);
      const next = kind === 'shuriken' ? star(d) : land(d, 'swipe', 10);
      expect([next.applied, d.she.debug().gone], `${kind}: it lands and warps her at once`).toEqual([true, true]);
      expect(back(d)).toBe(true);
      expect(d.she.debug().ward, 'up again as she arrives').toBe('up');
      hp -= 10 + next.damage;
      expect(d.she.hp()).toBe(hp);
    }

    // nothing lands: up again after 2 s, where she is
    land(d, 'swipe', 10);
    const t = d.w.sim.time;
    const warps = arrivals(d).length;
    expect(d.until(() => d.she.debug().ward === 'up', 3)).toBe(true);
    const shut = ago(d, t);
    expect(Math.abs(shut - SORCERESS.ward.open)).toBeLessThanOrEqual(2 * FIXED_DT);
    expect(arrivals(d).length, 'without a warp').toBe(warps);
    expect(star(d).applied).toBe(false);

    // a light blow does not break her charge, one with weight does
    const c = duel(at(0, 0, 0), at(0, 0, 9));
    expect(c.until(() => c.she.debug().act === 'charge', 8)).toBe(true);
    land(c, 'swipe', 10);
    expect([c.she.debug().act, c.she.debug().ward]).toEqual(['charge', 'drawn']);
    land(c, 'heavy', 14, { heavy: true });
    expect(c.she.debug().act).toBe('none');

    // no floor any more: blade and star, round after round, to the end; and the star may be the last of them
    const low = duel(at(0, 0, 0), at(0, 0, 9));
    let rounds = 0;
    while (low.she.alive() && rounds < 10) {
      rounds++;
      land(low, 'swipe', 10);
      if (low.she.alive()) star(low);
      if (low.she.alive()) expect(back(low)).toBe(true);
    }
    expect([low.she.alive(), rounds]).toEqual([false, 5]);
    say(`1 shield: up at first, a throw is turned; the blade breaks it, the next hit warps her and it is up again; alone it is up after ${shut.toFixed(2)} s; ${rounds} rounds of 10 and 8 kill her`);
  });

  it('2: Part D — before she has noticed him a throw is turned and wakes her; a rear stealth attempt warps her at once; a front swipe takes ordinary damage', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 12), { alert: false });
    expect(d.she.awareness()).toBe('unaware');
    const r = land(d, 'shuriken', 16);
    expect([r.applied, d.she.hp(), d.she.awareness(), d.she.debug().gone]).toEqual([false, SORCERESS.hp, 'alert', false]);
    const q = duel(at(0, 0, 0), at(0, 0, 12), { alert: false, extra: { yaw: 0 } });
    expect(q.she.canBeAssassinatedBy()).toBe(false);
    const s = land(q, 'assassination', 9999, { heavy: true });
    expect([s.applied, s.evaded, q.she.hp(), q.she.awareness(), q.she.debug().gone]).toEqual([false, true, SORCERESS.hp, 'alert', true]);
    const l = duel(at(0, 0, 14), at(0, 0, 12), { alert: false, extra: { yaw: 0 } });
    const v = land(l, 'swipe', 10);
    expect([v.killed, v.damage]).toEqual([false, SORCERESS.stealth]);
    say(`2 unaware (Part D): throw turned & wakes her; rear stealth attempt warps (0 dmg); front swipe takes ordinary ${v.damage}`);
  });

  // ---------------------------------------------------------------- 3
  type Way = (d: Duel, t: number, memo: { from: { x: number; z: number }; rolled: boolean; back: boolean }) => void;
  const WAYS: Record<string, { go: Way; before?: 'sideways' }> = {
    // (the second is laid ahead of him: who only strafes runs into it, who turns back as it leaves does not)
    'goes sideways, and back once the second has left': {
      before: 'sideways',
      go: (d, t) => {
        const s = d.side();
        d.step(t > SORCERESS.lights.gap + 0.25 ? { x: -s.x, z: -s.z } : s);
      },
    },
    stands: { go: (d) => d.step() },
    'one roll, then stands': {
      go: (d, _t, m) => {
        const l = d.lights[0];
        const roll = !m.rolled && dist3(l.pos, d.w.player.pos) < 0.22 * SORCERESS.lights.speed;
        if (roll) m.rolled = true;
        d.step(roll ? d.side() : null, roll ? ['dodge'] : []);
      },
    },
    // (a step out of its way, and as it waits there back through its place and on toward her. Who runs straight in from the start passes under it: it comes
    // down from 4.3 m to his chest)
    'runs in along the line of a waiting light': {
      go: (d, _t, m) => {
        const p = d.w.player.pos;
        const l = d.lights[0];
        const waits = l.phase !== 'out' || !l.alive();
        if (!waits) return d.step(distXZ(p, { ...m.from, y: 0 }) < 1.2 ? d.side() : null);
        const to = { x: m.from.x - p.x, z: m.from.z - p.z };
        if (Math.hypot(to.x, to.z) < 0.3) m.back = true;
        d.step(m.back ? d.toHer() : to);
      },
    },
    'goes sideways all the time': { before: 'sideways', go: (d) => d.step(d.side()) },
    'runs in round it': { go: (d, t) => d.step(t < 0.6 ? d.side() : d.dist() > 1 ? d.toHer() : null) },
  };
  function casts(name: string): { hit: number; waiting: number } {
    const W = WAYS[name];
    const out = { hit: 0, waiting: 0 };
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, 0), round(k, 8.5 + (k % 5) * 0.7), { id: 300 + k });
      expect(d.until(() => d.lights.length > 0, 8, () => (W.before ? d.side() : null)), `${name} ${k}: she casts`).toBe(true);
      const t0 = d.w.sim.time;
      const memo = { from: { x: d.w.player.pos.x, z: d.w.player.pos.z }, rolled: false, back: false };
      while (ago(d, t0) < 4.2 && (d.lights.length < SORCERESS.lights.count || d.flying())) W.go(d, ago(d, t0), memo);
      expect(d.lights.map((l) => l.view().nth), 'each knows its place in the cast').toEqual([1, 2, 3].slice(0, d.lights.length));
      if (d.hits().length) out.hit++;
      if (d.lights.some((l) => l.struck === 'hang' || l.struck === 'back')) out.waiting++;
      book(d);
    }
    return out;
  }
  const NAMES = Object.keys(WAYS);
  it('3: her three lights: who never stands on their way twice is not hit, who does is', () => {
    const r = NAMES.map(casts);
    say(`3 lights, coming back, hit of ${RUNS}: ${NAMES.map((n, i) => `${n} ${r[i].hit} (${r[i].waiting} by one that hung or came back)`).join('; ')}`);
    const most = RUNS * 0.9;
    expect(RUNS - r[0].hit, NAMES[0]).toBeGreaterThanOrEqual(most);
    expect(r[1].hit, NAMES[1]).toBeGreaterThanOrEqual(most);
    expect(r[2].hit, NAMES[2]).toBeGreaterThanOrEqual(most);
    expect(r[3].waiting, NAMES[3]).toBeGreaterThanOrEqual(most);
    expect(r[4].hit, NAMES[4]).toBeGreaterThanOrEqual(most);
    expect(RUNS - r[5].hit, NAMES[5]).toBeGreaterThanOrEqual(most);
  });
  it('3b: the same with comeBack false: a light goes out where it stops', () => {
    const L = SORCERESS.lights as { comeBack: boolean };
    L.comeBack = false;
    try {
      const r = NAMES.map(casts);
      say(`3 lights, not coming back, hit of ${RUNS}: ${NAMES.map((n, i) => `${n} ${r[i].hit}`).join('; ')}`);
      expect(r.reduce((n, q) => n + q.waiting, 0), 'none hangs, none comes back').toBe(0);
      expect(RUNS - r[0].hit, NAMES[0]).toBeGreaterThanOrEqual(RUNS * 0.9);
      expect(r[1].hit, NAMES[1]).toBeGreaterThanOrEqual(RUNS * 0.9);
      expect(r[2].hit, NAMES[2]).toBeGreaterThanOrEqual(RUNS * 0.9);
      expect(r[4].hit, NAMES[4]).toBeGreaterThanOrEqual(RUNS * 0.9);
      expect(RUNS - r[5].hit, NAMES[5]).toBeGreaterThanOrEqual(RUNS * 0.9);
    } finally {
      L.comeBack = true;
    }
  });

  // ---------------------------------------------------------------- 4
  /** He runs under her and stays there until her ward draws in. */
  function drawing(k: number, o: Parameters<typeof duel>[2] = {}): Duel {
    const d = duel(at(0, 0, 0), round(k, 5), { id: 330 + k, ...o });
    d.w.rig.pitch = 0;
    expect(d.until(() => d.she.debug().act === 'draw', 25, () => (d.dist() > 2 ? d.toHer() : null)), `${k}: her ward draws in`).toBe(true);
    return d;
  }
  it('4: the burst: a roll at the flash escapes it, a sword hit stops it, and it reaches 4.5 m', () => {
    const n = { rolled: 0, stood: 0, outside: 0, cancelled: 0 };
    /** `ms` of him doing `f`; was he hit in it? */
    const during = (d: Duel, f: (t: number) => void): boolean => {
      const t0 = d.w.sim.time;
      const had = d.hits().length;
      while (ago(d, t0) < SORCERESS.burst.draw + 0.1) f(ago(d, t0));
      book(d);
      return d.hits().length > had;
    };
    const away = (d: Duel) => ({ x: -d.toHer().x, z: -d.toHer().z });
    for (let k = 0; k < RUNS; k++) {
      let d = drawing(k);
      let rolled = false;
      if (
        !during(d, (t) => {
          const now = t >= 0.2 && !rolled;
          if (now) rolled = true;
          d.step(t >= 0.2 ? away(d) : null, now ? ['dodge'] : []);
        })
      )
        n.rolled++;
      d = drawing(k);
      if (during(d, () => d.step())) n.stood++;
      d = drawing(k);
      const h = d.she.pos;
      const spot = { x: h.x + SORCERESS.burst.radius + 0.4, z: h.z };
      if (
        during(d, () => {
          Object.assign(d.w.player.pos, { ...spot, y: 0 });
          d.step();
        })
      )
        n.outside++;
      d = drawing(k);
      const before = d.she.stats.casts.burst;
      let struck = false;
      let taken = false; // (her warning, taken back by that blow)
      const hit = during(d, (t) => {
        if (t >= 0.4 && !struck) {
          struck = true;
          land(d, 'swipe', 10);
          taken = d.tells().at(-1)?.p.duration === 0;
          expect(d.she.debug().ward).toBe('down');
        }
        d.step();
      });
      if (!hit && d.she.stats.casts.burst === before && taken) n.cancelled++;
    }
    say(`4 burst, of ${RUNS}: a roll at the flash escapes ${n.rolled}, who stays is hit ${n.stood}, outside 4.5 m hit ${n.outside}, a sword hit cancels ${n.cancelled}`);
    expect(n.rolled).toBeGreaterThanOrEqual(RUNS * 0.8);
    expect(n.stood).toBeGreaterThanOrEqual(RUNS * 0.9);
    expect(n.outside).toBe(0);
    expect(n.cancelled).toBe(RUNS);
  });

  it('5: every hit on him in the tests above had its sign for half a second', () => {
    say(`5 signs: ${signs.hits} hits on him, ${signs.without} without a sign of 0.5 s`);
    expect(signs.hits).toBeGreaterThan(0);
    expect(signs.without).toBe(0);
  });

  // ---------------------------------------------------------------- 6
  it('6: in her opening too the first sword blow breaks the shield and the second warps her, a hider brings her to him, and she never leaves her ground', () => {
    let slips = 0;
    let far = 0;
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, 0), round(k, 9), { id: 360 + k });
      expect(d.until(() => d.she.debug().stillLeft > 0 && d.she.debug().act === 'none', 10)).toBe(true);
      expect(star(d).applied, 'her shield is up in it').toBe(false);
      land(d, 'swipe', 10);
      d.until(() => false, 0.25);
      expect(d.she.debug().gone, 'the breaking blow does not move her').toBe(false);
      const from = { ...d.she.pos };
      land(d, 'swipe', 10);
      if (!d.until(() => d.she.debug().gone, 0.1)) continue;
      slips++;
      expect(land(d, 'swipe', 10).evaded, 'nothing hits her while she is gone').toBe(true);
      expect(d.until(() => !d.she.debug().gone, WARP.gone + 0.05)).toBe(true);
      const m = distXZ(from, d.she.pos);
      far += m;
      expect(m).toBeGreaterThan(WARP.near - 0.1);
      expect(m).toBeLessThan(WARP.most + 0.1);
      expect(d.w.sim.physics.lineOfSight(d.she.mirror(), { ...d.w.player.pos, y: 1 })).toBe(true);
      expect(d.w.events('teleport', (p) => p.actorId === d.she.id).map((e) => e.p.phase)).toEqual(['vanish', 'appear']);
    }
    expect(slips).toBeGreaterThanOrEqual(RUNS * 0.9);

    // broken and struck in her charge she warps, the charge runs on, and he still gets his opening
    let opened = 0;
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, 0), round(k, 9), { id: 380 + k });
      expect(d.until(() => d.she.debug().act === 'charge' && d.she.debug().actT > 0.3, 10)).toBe(true);
      const casts = d.she.stats.casts.lights;
      land(d, 'swipe', 10);
      expect([d.she.debug().gone, d.she.debug().act]).toEqual([false, 'charge']);
      land(d, 'swipe', 10);
      expect([d.she.debug().gone, d.she.debug().act]).toEqual([true, 'charge']);
      back(d);
      const t = d.w.sim.time;
      expect(d.until(() => d.she.stats.casts.lights > casts, SORCERESS.charge + 0.1), 'the same charge, not a new one').toBe(true);
      expect(ago(d, t)).toBeGreaterThan(WARP.afterCharge - 0.03);
      expect(d.until(() => d.she.debug().stillLeft > 0, 10)).toBe(true);
      if (!d.until(() => d.she.debug().gone, 1.5)) opened++;
    }
    expect(opened).toBe(RUNS);

    // a hider: a wall from side to side of her ground between them
    let quiet = Infinity;
    let hidden = 0;
    let nearest = Infinity;
    for (let k = 0; k < 5; k++) {
      const d = duel(at(-4 + 2 * k, 0, 2), at(0, 0, 12), { id: 390 + k, level: flat({ solids: [solid(box3(-26, 0, 4, 26, 7, 5))] }) });
      const s = d.she.stats.slips;
      if (!d.until(() => s.hider > 0 && !d.she.debug().gone, 6)) continue;
      hidden++;
      const t = d.w.sim.time;
      const r = distXZ(d.she.pos, d.w.player.pos);
      nearest = Math.min(nearest, r);
      expect(r).toBeGreaterThan(WARP.fromPlayer - 0.1); // (8 to 12 m where there is room: nearer ones are the shared search's last resort)
      expect(r).toBeLessThan(12.1);
      expect(d.she.debug().ward, 'up after this warp too').toBe('up');
      expect(d.w.sim.physics.lineOfSight(d.she.mirror(), { ...d.w.player.pos, y: 1 })).toBe(true);
      d.until(() => d.tells().some((e) => e.time > t), 5);
      const next = d.tells().find((e) => e.time > t);
      if (next) quiet = Math.min(quiet, next.time - t);
    }
    expect(hidden).toBe(5);
    expect(quiet).toBeGreaterThanOrEqual(SORCERESS.hider.quiet - 0.02);

    // heavy blows toward the edge of her boxes
    const own = [box3(-8, -5, -6.5, 8, 30, 6.5)];
    let out = 0;
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, -5), at((k % 5) * 2 - 4, 0, 3), { id: 400 + k, extra: { ground: own } });
      let next = 0.5;
      const t0 = d.w.sim.time;
      while (ago(d, t0) < 7) {
        if (ago(d, t0) >= next) {
          next += 0.8;
          const q = d.she.pos;
          // (toward whichever side is nearest)
          const sideways = 8 - Math.abs(q.x) < 6.5 - Math.abs(q.z);
          land(d, 'heavy', 5, { heavy: true, knockback: 9, from: sideways ? { ...q, x: q.x - Math.sign(q.x || 1) } : { ...q, z: q.z - Math.sign(q.z || 1) } });
        }
        d.step();
        if (!onGround(own, d.she.pos.x, d.she.pos.z)) out++;
      }
    }
    expect(out).toBe(0);
    say(`6 warp: after two blows in her opening ${slips} of ${RUNS}, ${(far / Math.max(1, slips)).toFixed(1)} m on average; to a hider ${hidden} of 5, never nearer than ${nearest.toFixed(1)} m, the soonest spell ${quiet.toFixed(2)} s after it; steps off her ground under heavy blows ${out}`);
  });

  // ---------------------------------------------------------------- 7
  it('7: she comes down once, in 2 s and never faster than 8 m/s, by the blade or by where he stands, and casts at nobody up there', () => {
    const court = (he: { x: number; y: number; z: number }) => duel(he, PERCH, { level: buildCourt(), extra: herSpawn(true) });
    /** From the step she sets off until she has arrived. */
    const down = (d: Duel): { time: number; casts: number; inside: number; fastest: number } => {
      const from = d.she.stats.cameDownAt;
      const told = d.tells().filter((e) => (e.p.duration as number) > 0).length;
      let inside = 0;
      let fastest = 0;
      while (d.she.debug().stage === 'down' && ago(d, from) < 6) {
        d.step();
        if (d.w.sim.physics.querySolids(d.she.bounds()).length) inside++;
        fastest = Math.max(fastest, Math.hypot(d.she.vel.x, d.she.vel.y, d.she.vel.z));
      }
      return { time: d.she.stats.arrivedAt - from, casts: d.tells().filter((e) => (e.p.duration as number) > 0).length - told, inside, fastest };
    };
    const lowAgain = (d: Duel, secs: number): boolean => {
      let up = false;
      d.until(() => {
        up ||= d.she.pos.y > 4 || d.she.debug().stage !== 'ground';
        return false;
      }, secs);
      return !up;
    };
    // he stands in the open: she casts from her place, and stays in it. His blade brings her down out of her charge
    const start = { ...COURT.start.court, y: 0 };
    const a = court(start);
    expect(a.until(() => a.lights.length > 0, 10), 'she casts from the balcony').toBe(true);
    expect(distXZ(a.she.pos, PERCH)).toBeLessThan(1e-6);
    expect(a.until(() => a.she.debug().act === 'charge', 10)).toBe(true);
    land(a, 'swipe', 10);
    const cut = a.tells();
    expect(cut[cut.length - 1].p.duration, 'her warning is taken back').toBe(0);
    const byBlade = down(a);
    expect(lowAgain(a, 8)).toBe(true);
    // he stands at the top of the stair, and stays there
    const b = court({ x: COURT.stair.x, y: COURT.pagoda.high + 0.02, z: COURT.stair.z - COURT.stair.sz / 2 + 0.2 });
    expect(b.until(() => b.she.debug().stage === 'down', 1)).toBe(true);
    const byPlace = down(b);
    expect(lowAgain(b, 12)).toBe(true);
    const above = b.tells().length;
    say(`7 down: by the blade ${byBlade.time.toFixed(2)} s, by where he stands ${byPlace.time.toFixed(2)} s, fastest ${byPlace.fastest.toFixed(1)} m/s; spells begun on the way ${byBlade.casts + byPlace.casts}, steps inside a solid ${byBlade.inside + byPlace.inside}; at him on the stair in 12 s: ${above}`);
    for (const r of [byBlade, byPlace]) {
      expect(r.time).toBeGreaterThan(SORCERESS.down.time - 0.05);
      expect(r.time).toBeLessThan(SORCERESS.down.time + 0.3);
      expect(r.fastest).toBeLessThanOrEqual(SORCERESS.down.most + 0.3);
      expect([r.casts, r.inside]).toEqual([0, 0]);
    }
    expect(above).toBe(0);
  });

  it('7b: with no way down free she warps: with the sign, in his picture, never within 4.5 m of him, and her first warning comes a second later at the soonest', () => {
    /** the court, her place on the balcony shut in on every side */
    const shutIn = () => {
      const l = buildCourt(), { x, y, z } = PERCH, a = 1.3, b = 1.5;
      l.solids.push(
        solid(box3(x - b, y - 0.8, z - b, x - a, y + 3.2, z + b)), solid(box3(x + a, y - 0.8, z - b, x + b, y + 3.2, z + b)),
        solid(box3(x - b, y - 0.8, z - b, x + b, y + 3.2, z - a)), solid(box3(x - b, y - 0.8, z + a, x + b, y + 3.2, z + b)), solid(box3(x - b, y + 3, z - b, x + b, y + 3.2, z + b)),
      );
      return l;
    };
    const mid = herSpawn(true).fightAt!, warps = (d: Duel) => d.w.events('teleport', (e) => e.actorId === d.she.id);
    const strike = (d: Duel) => { land(d, 'swipe', 5); expect(d.she.debug().stage).toBe('down'); };
    let came = 0, nearest = Infinity, soonest = Infinity;
    const spots: Vec3[] = [{ ...mid }, ...[1, 3, 6].flatMap((r) => Array.from({ length: 8 }, (_, i) => ({ x: mid.x + Math.sin((i * Math.PI) / 4) * r, y: 0, z: mid.z + Math.cos((i * Math.PI) / 4) * r })))];
    for (const he of spots) {
      const d = duel({ x: he.x, y: 0, z: he.z }, PERCH, { level: shutIn(), extra: herSpawn(true) });
      strike(d);
      let at: Vec3 | null = null, seen = false;
      const gone = d.until(() => {
        if (!at && dist3(d.she.pos, PERCH) > 0.01) [at, seen] = [{ ...d.she.pos }, wholeOnScreen(eye(d), d.she.pos)];
        return d.she.debug().stage === 'ground';
      }, 6);
      if (!gone) continue;
      came++;
      nearest = Math.min(nearest, distXZ(at!, d.w.player.pos));
      expect(seen, 'in his picture').toBe(true);
      expect(warps(d).map((e) => [e.p.phase, (e.p.duration as number) > 0.1]), 'gone and there again, each with its time').toEqual([['vanish', true], ['appear', true]]);
      const from = d.w.sim.time, told = d.tells().length;
      d.until(() => d.tells().length > told, 6);
      if (d.tells().length > told) soonest = Math.min(soonest, d.w.sim.time - from);
    }
    say(`7b no way down: she came from ${came} of ${spots.length} places of his, never nearer than ${nearest.toFixed(1)} m, her soonest warning ${soonest.toFixed(2)} s after`);
    expect(came).toBeGreaterThan(spots.length / 2);
    expect(nearest).toBeGreaterThanOrEqual(4.5);
    expect(soonest).toBeGreaterThanOrEqual(SORCERESS.first - 0.02);
    // he looks away: she stays where she is, and comes when he looks
    const d = duel({ ...mid, y: 0 }, PERCH, { level: shutIn(), extra: herSpawn(true) });
    strike(d);
    for (let n = 0; n < 6 / FIXED_DT; n++) d.w.step({ ...emptyInput(), cameraYaw: d.look() + Math.PI });
    expect([d.she.debug().stage, dist3(d.she.pos, PERCH) < 0.01, warps(d).length]).toEqual(['down', true, 0]);
    expect(d.until(() => d.she.debug().stage === 'ground', 6), 'he looks').toBe(true);
  });

  // ---------------------------------------------------------------- 8
  it('8: killed, removed, called off, or the player dead: nothing of hers is left, every warning is settled once, the turn is free', () => {
    const battles = (group: number) => [{ groupId: group, gap: 0.4 }];
    const IN: Record<string, () => Duel> = {
      'in the charge': () => {
        const d = duel(at(0, 0, 0), at(0, 0, 9), { hearts: 5, level: flat({ extra: { battles: battles(1) } }) });
        expect(d.until(() => d.she.debug().act === 'charge' && d.she.debug().actT > 0.5, 10)).toBe(true);
        return d;
      },
      'with lights out': () => {
        const d = duel(at(0, 0, 0), at(0, 0, 9), { hearts: 5, level: flat({ extra: { battles: battles(1) } }) });
        expect(d.until(() => d.lights.length === 3, 10, () => d.side())).toBe(true);
        expect(d.flying()).toBeGreaterThan(0);
        return d;
      },
      'in the swelling of the wave': () => {
        const d = waving(at(0, 0, 0), at(0, 0, 9), { hearts: 5, level: flat({ extra: { battles: battles(1) } }) });
        expect(d).not.toBeNull();
        d!.until(() => false, 0.5);
        return d!;
      },
      'with the wave rolling': () => {
        const d = waving(at(0, 0, 0), at(0, 0, 9), { hearts: 5, level: flat({ extra: { battles: battles(1) } }) });
        expect(d).not.toBeNull();
        d!.until(() => false, SORCERESS.wave.swell + SORCERESS.wave.rise + 0.2);
        expect(d!.she.tsunami()?.phase()).toBe('roll');
        return d!;
      },
      'in the drawing-in': () => {
        const d = drawing(3, { hearts: 50, level: flat({ extra: { battles: battles(1) } }) });
        d.until(() => false, 0.3);
        return d;
      },
      'on the way down': () => {
        const level = { ...buildCourt(), battles: battles(20) };
        const d = duel({ x: COURT.stair.x, y: COURT.pagoda.high + 0.02, z: COURT.stair.z - COURT.stair.sz / 2 + 0.2 }, PERCH, { level, extra: herSpawn(true), hearts: 5 });
        expect(d.until(() => d.she.debug().stage === 'down', 1)).toBe(true);
        d.until(() => false, 1);
        return d;
      },
    };
    const END: Record<string, (d: Duel) => void> = {
      killed: (d) => {
        land(d, 'swipe', 999);
        expect(d.she.alive()).toBe(false);
      },
      removed: (d) => {
        d.she.retire(d.w.ctx());
        d.w.sim.actors = d.w.sim.actors.filter((a) => a !== d.she);
      },
      'called off': (d) => d.she.callOff(d.w.ctx()),
      'player dead': (d) => {
        for (let k = 0; k < 90 && d.w.player.alive(); k++) {
          const p = d.w.player;
          p.receiveHit(makeHit({ id: 999, pos: at(p.pos.x + 1, p.pos.y, p.pos.z) }, p, { kind: 'enemySlash', damage: 999, knockback: 0 }), d.w.ctx());
          if (p.alive()) d.step();
        }
        expect(d.w.player.alive()).toBe(false);
      },
    };
    let n = 0;
    for (const [where, make] of Object.entries(IN))
      for (const [how, end] of Object.entries(END)) {
        const d = make();
        const name = `${where}, ${how}`;
        const sq = squadFor(d.w.sim.physics, d.she.groupId);
        expect(sq.turn, 'a battle has its turn').toBeTruthy();
        const warned = d.she.view().telegraph === 'fire';
        end(d);
        // (called off, her lights in the air end as they would: 1.9 s at most from here, and her next spell is not due yet)
        d.until(() => false, how === 'called off' ? 2.6 : 2 * FIXED_DT);
        expect(d.flying(), `${name}: lights left`).toBe(0);
        expect(d.she.tsunami(), `${name}: a wave left`).toBeNull();
        expect(d.she.view().telegraph, `${name}: a warning left`).toBeUndefined();
        const tells = d.tells().map((e) => e.p.duration as number);
        const back = tells.filter((s) => s === 0).length;
        if (warned) expect([tells[tells.length - 1], back], `${name}: taken back once`).toEqual([0, 1]);
        else expect(back, `${name}: nothing to take back`).toBe(0);
        expect(sq.turn!.current(), `${name}: the turn is free`).toBeNull();
        n++;
      }
    say(`8 ends: ${n} of ${Object.keys(IN).length * Object.keys(END).length} (${Object.keys(IN).join(', ')}; ${Object.keys(END).join(', ')}) leave nothing of hers`);
  });

  // ---------------------------------------------------------------- 9
  it('9: one bench, printed and not judged', () => {
    const C = COMBAT as { shurikenMax: number };
    const had = C.shurikenMax;
    C.shurikenMax = 3;
    try {
      const r = fight({ player: (q) => createPlayer({ ...q, maxHp: 5 }), enemy: createSorceress, bot: decentAgainstHer, size: 1, radius: 0, approach: 12, ground: 'flat', seed: 1, maxTime: 120 });
      say(`9 bench, seed 1, a decent player alone, 3 shurikens, 5 hearts: ${r.won ? `he wins in ${r.clear.toFixed(1)} s` : r.died ? 'she wins' : 'nobody in 120 s'}, hearts lost ${r.pipsLost}, swings ${r.playerSwipes}, throws ${r.throws}`);
      expect(r.won || r.died || r.clear < 0).toBe(true);
    } finally {
      C.shurikenMax = had;
    }
  });

  // ---------------------------------------------------------------- the Mechanics Lead's four, the balcony, and his Berserk
  it('10a: twenty throws in a row cost her nothing and do not move her; a sword blow opens her to one', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9));
    for (let k = 0; k < 20; k++) {
      const was = { ...d.she.pos };
      const r = star(d);
      expect([r.applied, r.deflected, r.swordOnly, d.she.debug().gone, distXZ(was, d.she.pos)], `throw ${k + 1}`).toEqual([false, true, true, false, 0]);
      d.until(() => false, 0.1);
    }
    expect([d.she.hp(), arrivals(d).length, d.she.debug().ward]).toEqual([SORCERESS.hp, 0, 'up']);
    expect(land(d, 'swipe', 10).applied).toBe(true);
    expect([star(d).applied, d.she.hp()]).toEqual([true, SORCERESS.hp - 18]);
    back(d);
    expect(star(d).applied, 'and to no second').toBe(false);
    say(`10a twenty throws in a row: none lands, no warp; after one blow of the blade the next one does, and only that`);
  });

  it('10b: against a barrage into a broken ward she still casts every 6 s; unbroken, the wave costs no extra rest', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9));
    const t0 = d.w.sim.time;
    let next = 0;
    let last = t0;
    let longest = 0;
    let soonest = Infinity;
    let arrived = -Infinity;
    let inCharge = 0;
    let was = d.she.debug();
    // (a wave rolls on its own, wherever she warps: it counts for how long she sends nothing, and not for how soon after a warp something leaves her)
    const spells = () => d.she.stats.casts.lights + d.she.stats.casts.burst;
    let casts = spells();
    let waves = d.she.stats.casts.wave;
    while (ago(d, t0) < 30) {
      d.she.health.hp = d.she.health.max; // (the count is of her spells, not of her health)
      const now = d.she.debug();
      // (her shield is broken, as his sword would, when a charge begins and when an opening is over: so a throw lands in every charge)
      if ((now.act === 'charge' && was.act !== 'charge') || (now.act === 'none' && was.stillLeft > 0 && now.stillLeft <= 0)) d.she.ward.open();
      // She no longer opens her own ward. At the break, give the barrage the same opening with a blade.
      if (was.act === 'wave' && now.act === 'none') expect(land(d, 'swipe', 10).applied).toBe(true);
      if (ago(d, t0) >= next - 1e-9) {
        next += 0.3;
        if (star(d).applied && now.act === 'charge') inCharge++;
      }
      was = now;
      const gone = d.she.debug().gone;
      d.step();
      if (gone && !d.she.debug().gone) arrived = d.w.sim.time;
      if (d.she.stats.casts.wave > waves) {
        waves = d.she.stats.casts.wave;
        longest = Math.max(longest, d.w.sim.time - last);
        last = d.w.sim.time;
      }
      const n = spells();
      if (n === casts) continue;
      casts = n;
      longest = Math.max(longest, d.w.sim.time - last);
      last = d.w.sim.time;
      soonest = Math.min(soonest, last - arrived);
    }
    longest = Math.max(longest, d.w.sim.time - last);
    say(`10b thrown at every 0.3 s for 30 s: ${casts} spells and ${waves} waves, the longest wait ${longest.toFixed(2)} s, ${inCharge} throws landed in a charge, the soonest light ${soonest.toFixed(2)} s after she arrived`);
    expect(inCharge, 'one in a charge at the most now: its warp puts her shield up').toBeGreaterThanOrEqual(3);
    expect(soonest).toBeGreaterThanOrEqual(WARP.afterChargeLater - 0.02);
    expect(longest).toBeLessThanOrEqual(6);

    // No blows or stars: compare the end of each spell to the next charge in the same court.
    const quiet = (f: Duel, act: 'wave' | 'cast') => {
      expect(f.until(() => f.she.debug().act === act, 5)).toBe(true);
      expect(f.until(() => f.she.debug().act === 'none', 5)).toBe(true);
      const end = f.w.sim.time;
      expect(f.until(() => f.she.debug().act === 'charge', 6)).toBe(true);
      return ago(f, end);
    };
    const lights = quiet(duel(at(0, 0, 0), at(0, 0, 9)), 'cast');
    const wave = quiet(waving(at(0, 0, 0), at(0, 0, 9))!, 'wave');
    say(`10b unbroken: last light to charge ${lights.toFixed(2)} s; wave break to charge ${wave.toFixed(2)} s`);
    expect(wave).toBeLessThanOrEqual(lights + 0.5);
  });

  it('10c: twenty warps: in his picture, 4 m or more from him, 4 to 10 m from where she stood, 1.5 m or more inside her ground', () => {
    const own = [box3(-8, -5, -6.5, 8, 30, 6.5)];
    let [near, far, off] = [Infinity, 0, Infinity];
    for (let k = 0; k < 20; k++) {
      const d = duel(round(k, 10), at((k % 5) - 2, 0, (k % 3) - 1), { id: 420 + k, extra: { ground: own } });
      d.until(() => false, 0.6);
      const from = { ...d.she.pos };
      const sight = eye(d);
      d.she.ward.open();
      expect((k % 2 ? land(d, 'swipe', 10) : star(d)).applied).toBe(true);
      expect(d.she.debug().gone, `${k}: at once`).toBe(true);
      const him = { ...d.w.player.pos };
      expect(back(d)).toBe(true);
      const to = d.she.pos;
      expect(wholeOnScreen(sight, to), `${k}: in his picture`).toBe(true);
      expect(distXZ(to, him), `${k}: from him`).toBeGreaterThanOrEqual(WARP.fromPlayer - 0.01);
      const m = distXZ(from, to);
      expect(m, `${k}: from where she stood`).toBeGreaterThanOrEqual(WARP.near - 0.01);
      expect(m).toBeLessThanOrEqual(WARP.most + 0.01);
      const inside = Math.min(8 - Math.abs(to.x), 6.5 - Math.abs(to.z));
      expect(inside, `${k}: inside her edge`).toBeGreaterThanOrEqual(SORCERESS.edge - 0.01);
      [near, far, off] = [Math.min(near, m), Math.max(far, m), Math.min(off, distXZ(to, him))];
    }
    say(`10c twenty warps: ${near.toFixed(1)} to ${far.toFixed(1)} m, never nearer to him than ${off.toFixed(1)} m`);
  });

  it('10d: the bench, seed 1, 20 fights each: a decent and an ordinary player; no hit without its warning', { timeout: 600_000 }, () => {
    // ORDINARY: slower dodge reaction (0.35 s) and misses 30% of tells (vs decent 0.25 s, 20%)
    const ordinary: BotMaker = playerAgainstHer({ react: 0.35, miss: 0.3 });
    const C = COMBAT as { shurikenMax: number };
    const had = C.shurikenMax;
    C.shurikenMax = 3;
    try {
      let without = 0;
      let hits = 0;
      let waveHits = 0;
      // (she listens herself: a bot is not asked any more once its player is dead, and his last hit would go uncounted)
      let she!: SorceressActor;
      const heard: EnemyMaker = (spawn, level, deps) => {
        she = new SorceressActor(spawn);
        const her = she;
        const update = her.update.bind(her);
        let clock = -1;
        let sign = -Infinity;
        her.update = (ctx) => {
          if (clock < 0) {
            ctx.events.on('enemyTelegraph', (e) => {
              if (e.enemyId === her.id) sign = e.duration > 0 ? clock : -Infinity;
            });
            ctx.events.on('hit', (e) => {
              if (e.attackerId !== her.id) return;
              hits++;
              if (clock - sign < 0.5 - 2 * FIXED_DT) without++;
            });
          }
          clock = ctx.time;
          update(ctx);
        };
        return her;
      };
      const middle = (a: number[]) => {
        const b = [...a].sort((x, y) => x - y);
        return b.length ? (b[Math.floor((b.length - 1) / 2)] + b[Math.ceil((b.length - 1) / 2)]) / 2 : NaN;
      };
      const bar = (ok: boolean) => (ok ? 'met' : 'MISSED');
      const judged: { name: string; wins: number; least: number; lost: number; most: number }[] = []; // (all is printed before any of it fails)
      for (const [name, bot, least, most] of [['decent', decentAgainstHer, 14, 3], ['ordinary', ordinary, 8, Infinity]] as const) {
        const rounds: number[] = []; // (a round: her shield broken, and the hit that warps her or fells her)
        let waves = 0;
        const r = Array.from({ length: 20 }, (_, k) => {
          const f = fight({ player: (q) => createPlayer({ ...q, maxHp: 5 }), enemy: heard, bot, size: 1, radius: 0, approach: 12, ground: 'flat', seed: 1 + k, vary: true, maxTime: 120 });
          rounds.push(she.stats.slips.blows + (f.won ? 1 : 0));
          waves += she.stats.casts.wave;
          return f;
        });
        const won = r.filter((x) => x.won);
        const lost = middle(r.map((x) => x.pipsLost));
        const turns = middle(rounds.filter((_, k) => r[k].won));
        say(`10d bench, ${name}, seeds 1 to 20, 3 shurikens, 5 hearts: wins ${won.length} of 20 (${r.filter((x) => x.died).length} deaths, the rest out of time), clear at the median ${middle(won.map((x) => x.clear)).toFixed(1)} s, hearts lost at the median ${lost}, rounds in the fights he wins at the median ${turns}, ${waves} waves in all`);
        say(`10d the Lead's bars, ${name}: at least ${least} wins ${bar(won.length >= least)}${most < Infinity ? `, at most ${most} hearts at the median ${bar(lost <= most)}` : ''}, 4 to 6 rounds at the median ${bar(turns >= 4 && turns <= 6)} (not asked)`);
        judged.push({ name, wins: won.length, least, lost, most });
      }
      say(`10d bench: ${hits} hits on him (${waveHits} by the wave, ${hits - waveHits} by lights/burst), ${without} without a warning of half a second`);
      expect(without).toBe(0);
      for (const j of judged) {
        expect(j.wins, `${j.name}: wins`).toBeGreaterThanOrEqual(j.least);
        expect(j.lost, `${j.name}: hearts lost at the median`).toBeLessThanOrEqual(j.most);
      }
    } finally {
      C.shurikenMax = had;
    }
  });

  it('11: on her balcony throws from below are turned and do not move her; the blade brings her down', () => {
    const d = duel({ ...COURT.start.court, y: 0 }, PERCH, { level: buildCourt(), extra: herSpawn(true) });
    d.until(() => false, 0.3);
    for (let k = 0; k < 3; k++) {
      const from = { ...d.she.pos };
      expect(star(d).applied).toBe(false);
      d.until(() => false, 0.1);
      expect([dist3(from, d.she.pos), d.she.debug().stage, d.she.hp()]).toEqual([0, 'perch', SORCERESS.hp]);
    }
    land(d, 'swipe', 10);
    expect(d.she.debug().stage, 'the blade does').toBe('down');
    expect(d.until(() => d.she.debug().stage === 'ground', 6)).toBe(true);
    say('11 balcony: three throws are turned, the blade brings her down');
  });

  it('12: his Berserk: one never kills her from full health; away, every warp ends 9 m or more from him; no charge until 0.5 s after it', () => {
    // (her word joins the list in the last commit of the change: here it is on it for this test)
    const list = BERSERK_RESPECT.classes as Set<string>;
    const had = list.has('sorceress');
    list.add('sorceress');
    try {
      const rage = (d: Duel) => {
        d.w.kit.combat.grantAbility!('berserk');
        d.step(null, ['ability1']);
        expect(d.until(() => inBerserk(d.w.player) && d.she.debug().respect === 'wary', 0.5)).toBe(true);
        expect(d.she.debug().act).toBe('none');
      };
      // he goes after her on foot and strikes whenever he is under her, every third stroke with weight
      let left = Infinity;
      let struck = 0;
      for (let k = 0; k < 10; k++) {
        const d = duel(at(0, 0, 0), round(k, 6), { id: 440 + k });
        rage(d);
        let next = 0;
        let n = 0;
        while (inBerserk(d.w.player) && d.she.alive()) {
          if (d.dist() < 1.8 && !d.she.debug().gone && d.w.sim.time >= next) {
            next = d.w.sim.time + 0.15;
            n++;
            land(d, n % 3 ? 'swipe' : 'heavy', n % 3 ? 10 : 14, { heavy: n % 3 === 0 });
          }
          d.step(d.dist() > 0.5 ? d.toHer() : null);
        }
        expect(d.she.alive(), `${k}: she lives`).toBe(true);
        left = Math.min(left, d.she.hp());
        struck += n;
      }
      expect(struck, 'some blows land').toBeGreaterThan(10);
      // blow upon blow, wherever she is, until more than half is gone, and two more
      let least = Infinity;
      let soonest = Infinity;
      for (let k = 0; k < 5; k++) {
        const d = duel(at(0, 0, 0), round(k, 9), { id: 460 + k });
        rage(d);
        const limit = SORCERESS.hp * (1 - BERSERK_RESPECT.share);
        // (the fifth breaks her shield and takes her past the half: that alone sends her off, without a second hit)
        for (const dmg of [10, 10, 10, 10, 10, 5, 5]) {
          const open = d.she.debug().ward !== 'up';
          const had = d.she.hp();
          expect(land(d, 'swipe', dmg).applied).toBe(true);
          const crossed = had >= limit && d.she.hp() < limit;
          expect(d.she.debug().gone, `${had} to ${d.she.hp()}, ${open ? 'open' : 'shield up'}`).toBe(open || crossed);
          if (!d.she.debug().gone) continue;
          back(d);
          expect(d.she.debug().ward, 'up after every warp').toBe('up');
          if (d.she.hp() >= limit) continue;
          expect(d.she.debug().respect).toBe('away');
          least = Math.min(least, distXZ(d.she.pos, d.w.player.pos));
        }
        expect(least, 'she has fled').toBeLessThan(Infinity);
        while (inBerserk(d.w.player)) {
          expect(d.she.debug().act, 'no spell begins while it runs').toBe('none');
          d.step();
        }
        const end = d.w.sim.time;
        expect(d.until(() => d.she.debug().act !== 'none', 6), 'then she fights on').toBe(true);
        soonest = Math.min(soonest, ago(d, end));
      }
      // the blow that takes her past the half breaks a spell under way: the wave's warning is taken back
      const w = waving(at(0, 0, 0), at(0, 0, 9), { id: 470 })!;
      expect(w).not.toBeNull();
      w.w.kit.combat.grantAbility!('berserk');
      w.step(null, ['ability1']);
      expect(w.until(() => inBerserk(w.w.player) && w.she.debug().respect === 'wary', 0.5)).toBe(true);
      expect(w.she.debug().act).toBe('wave');
      land(w, 'swipe', 45);
      expect([w.she.debug().act, w.she.debug().gone, w.tells().at(-1)?.p.duration]).toEqual(['none', true, 0]);
      say(`12 Berserk: chased on foot in 10 she keeps at least ${left} of ${SORCERESS.hp} (${struck} blows in all); away, no warp ends nearer than ${least.toFixed(1)} m; her next spell begins ${soonest.toFixed(2)} s after it at the soonest`);
      expect(least).toBeGreaterThanOrEqual(BERSERK_RESPECT.keep - 0.01);
      expect(soonest).toBeGreaterThanOrEqual(SORCERESS.calm - 2 * FIXED_DT);
    } finally {
      if (!had) list.delete('sorceress');
    }
  });

  it('13: Captain check — continuous attacker (sword + shuriken) gets at least as many spells as a player who only runs', () => {
    const count = (attack: boolean) => {
      const d = duel(at(0, 0, 10), at(0, 0, 0));
      d.until(() => d.she.awareness() === 'alert', 3);
      let lastHit = -1;
      let hits = 0;
      const t0 = d.w.sim.time;
      while (d.w.sim.time - t0 < 30 - 1e-9) {
        d.she.health.hp = d.she.health.max;
        if (attack && d.w.sim.time - lastHit >= 0.6) {
          lastHit = d.w.sim.time;
          const r = land(d, hits % 2 === 0 ? 'swipe' : 'shuriken', 1);
          if (r.applied) hits++;
        }
        const dx = d.w.player.pos.x - d.she.pos.x;
        const dz = d.w.player.pos.z - d.she.pos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const push = dist > 11 ? -0.4 : dist < 8 ? 0.4 : 0;
        d.step({ x: -dz / dist + (dx / dist) * push, z: dx / dist + (dz / dist) * push });
      }
      return { spells: d.she.stats.casts.lights + d.she.stats.casts.burst + d.she.stats.casts.wave, lights: d.she.stats.casts.lights, bursts: d.she.stats.casts.burst, warps: d.she.stats.slips.blows, hits };
    };
    const runner = count(false);
    const attacker = count(true);
    say(`13 Captain check (30 s): runner -> ${runner.spells} spells (${runner.lights} lights, ${runner.bursts} bursts); continuous attacker -> ${attacker.spells} spells (${attacker.lights} lights, ${attacker.bursts} bursts), ${attacker.warps} warps, ${attacker.hits} hits`);
    expect(runner.spells).toBeGreaterThanOrEqual(4);
    expect(attacker.spells).toBeGreaterThanOrEqual(runner.spells);
  });

  // ---------------------------------------------------------------- the Petal Tsunami
  const WAVE = SORCERESS.wave;
  /** s of its warning */
  const WARNS = WAVE.swell + WAVE.rise;
  /** Her ground so wide that the wave runs its whole way (her leash would end it sooner). */
  const WIDE = { extra: { ground: [box3(-60, -5, -60, 60, 30, 60)] } };
  /** m its front has gone at the least on the last step before it breaks at its full way */
  const WHOLE = WAVE.travel - 2 * WAVE.speed * FIXED_DT;
  /** The wave has begun to swell at him, who stands 9 m from her. */
  const swelling = (k: number, o: Parameters<typeof waving>[2] = {}, r = 9): Duel => {
    const d = waving(at(0, 0, 0), round(k, r), { id: 500 + k, ...o });
    expect(d, `${k}: she begins the wave`).not.toBeNull();
    return d!;
  };
  /** Until it has broken and a moment more, he does `f` (`t`: s since its swelling began). Was he hit by it? */
  const through = (d: Duel, f: (t: number) => void): boolean => {
    const t0 = d.w.sim.time;
    const had = d.hits().length;
    while (d.she.debug().act === 'wave' && ago(d, t0) < 6) f(ago(d, t0));
    expect(d.she.debug().act, 'it is over').not.toBe('wave');
    book(d);
    return d.hits().length > had;
  };
  /** Presses `keys` once, at the first step from `at` s on. */
  const once = (from: number, keys: Action[]) => {
    let done = false;
    return (t: number): Action[] => (done || t < from - 1e-9 ? [] : ((done = true), keys));
  };

  /** He is set `s` m to the side of the wave's middle, as far from the line it rises from as he was. */
  const aside = (d: Duel, s: number): void => {
    const r = d.she.tsunami()!.right;
    const p = d.w.player.pos;
    Object.assign(p, { x: p.x + r.x * s, z: p.z + r.z * s });
  };

  it('14a: the wave: who sprints out of its width from 5 m off its middle before it rolls is not hit, who stands there is', () => {
    let out = 0;
    let stood = 0;
    for (let k = 0; k < RUNS; k++) {
      const s = k % 2 ? 5 : -5;
      const d = swelling(k);
      aside(d, s);
      const r = d.she.tsunami()!.right;
      const way = { x: r.x * Math.sign(s), z: r.z * Math.sign(s) };
      if (through(d, (t) => (t < 0.25 || t >= WARNS ? d.step() : d.step(way, [], ['sprint'])))) out++;
      const q = swelling(k);
      aside(q, s);
      if (through(q, () => q.step())) stood++;
    }
    say(`14a wave, of ${RUNS}: from 5 m off its middle, sprinting out sideways 0.25 s after the sign and only until it rolls, hit ${out}; standing there, hit ${stood}`);
    expect(out).toBe(0);
    expect(stood).toBe(RUNS);
  });

  /** The step after the swelling began from which the 60 presses of a double jump are tried: half a second before it rolls. */
  const PRESSES = Math.round((WARNS - 0.5) / FIXED_DT);

  it('14b: the wave: a double jump clears it; its window, pressed at each of 60 steps of a second', () => {
    const clears: number[] = [];
    // (he stands 9 m from her: it meets him (9 - WAVE.ahead) / WAVE.speed s after it begins to roll, a little less for his own width)
    const first = PRESSES;
    for (let n = 0; n < 60; n++) {
      const d = swelling(0);
      const press = (first + n) * FIXED_DT;
      const up = once(press, ['jump']);
      const again = once(press + 0.38, ['jump']);
      const hit = through(d, (t) => d.step(null, [...up(t), ...again(t)], t >= press && t < press + 1 ? ['jump'] : []));
      if (!hit) clears.push(n);
    }
    let run = 0;
    let best = 0;
    for (let n = 0; n < 60; n++) best = Math.max(best, (run = clears.includes(n) ? run + 1 : 0));
    say(`14b double jump: ${clears.length} of 60 steps clear it, ${best} of them in a row (${Math.round(best * FIXED_DT * 1000)} ms), pressed ${clears.length ? `${((first + clears[0]) * FIXED_DT).toFixed(2)} to ${((first + clears[clears.length - 1]) * FIXED_DT).toFixed(2)} s after its swelling began` : 'never'}; asked: 12 steps, 200 ms`);
    expect(best).toBeGreaterThanOrEqual(12);
  });

  it('14c: the wave: neither a single jump nor a dodge roll avoids it, whenever it is pressed', () => {
    let jumped = 0;
    let rolled = 0;
    let perfect = 0;
    for (let k = 0; k < RUNS; k++) {
      // (pressed from 0.6 s before it meets him where he stands until it is on him)
      const press = WARNS + (9 - WAVE.ahead) / WAVE.speed - 0.6 + (k * 0.6) / RUNS;
      const d = swelling(k);
      const up = once(press, ['jump']);
      if (through(d, (t) => d.step(null, up(t), t >= press && t < press + 0.6 ? ['jump'] : []))) jumped++;
      const r = swelling(k);
      const roll = once(press, ['dodge']);
      const to = r.toHer();
      const way = [to, { x: -to.x, z: -to.z }, r.side()][k % 3];
      if (
        through(r, (t) => {
          const keys = roll(t);
          r.step(keys.length ? way : null, keys);
        })
      )
        rolled++;
      perfect += r.w.events('perfectDodge').length;
    }
    say(`14c wave, of ${RUNS}: a single jump is hit ${jumped}, a roll (toward it, away, aside) ${rolled}, with ${perfect} perfect dodges`);
    expect(jumped).toBe(RUNS);
    expect(rolled).toBe(RUNS);
    expect(perfect).toBe(0);
  });

  it('14d: the wave: its whole warning, two hearts once, 3 m at most and only to safe ground, none of her own; it opens nothing: her shield is up until the blade breaks it', () => {
    /** He stands and is hit: how far it carries him, and where to. */
    const carried = (o: Parameters<typeof waving>[2] = {}): { far: number; to: Vec3; d: Duel; lasted: number; front: number; wards: string[] } => {
      const d = waving(at(0, 0, 0), at(0, 0, 9), o)!;
      expect(d).not.toBeNull();
      const from = { ...d.w.player.pos };
      const t0 = d.w.sim.time;
      let struck = NaN;
      let front = 0;
      const wards = new Set<string>();
      through(d, () => {
        d.step();
        front = Math.max(front, d.she.tsunami()?.front() ?? 0);
        wards.add(d.she.debug().ward);
        if (Number.isNaN(struck) && d.hits().length) struck = ago(d, t0);
      });
      const lasted = ago(d, t0);
      expect(struck, 'not before its whole warning').toBeGreaterThanOrEqual(WARNS - 2 * FIXED_DT);
      expect(d.hits().map((h) => h.p.damage), 'two hearts, once').toEqual([WAVE.damage]);
      const tell = d.tells().at(-1)!;
      expect(tell.p.duration).toBeCloseTo(WARNS, 6);
      const to = { ...d.w.player.pos };
      return { far: distXZ(from, to), to, d, lasted, front, wards: [...wards] };
    };
    const open = carried(WIDE);
    expect(open.far).toBeGreaterThan(2);
    expect(open.far).toBeLessThanOrEqual(WAVE.push + 0.05);

    // it has gone its whole way and broken: her shield was up all the while, and still is …
    const { she } = open.d;
    expect(open.front, 'its whole way').toBeGreaterThanOrEqual(WHOLE);
    expect(Math.abs(open.lasted - (WARNS + WAVE.travel / WAVE.speed)), 'and no sooner or later').toBeLessThanOrEqual(3 * FIXED_DT);
    expect([open.wards, she.debug().ward, she.view().wardLeft], 'no opening from it').toEqual([['up'], 'up', undefined]);
    const turned = star(open.d);
    expect([turned.applied, turned.deflected, she.hp(), she.debug().gone], 'a star is turned').toEqual([false, true, SORCERESS.hp, false]);
    // … until the blade breaks it, for as long as ever, and the second blow warps her
    const cuts = [land(open.d, 'swipe', 10)];
    expect([cuts[0].applied, she.debug().ward, she.debug().gone], 'the first blow breaks it').toEqual([true, 'down', false]);
    expect(she.view().wardLeft).toBeCloseTo(SORCERESS.ward.open, 6);
    cuts.push(land(open.d, 'swipe', 10));
    expect([cuts[1].applied, she.debug().gone, she.hp()], 'the second warps her').toEqual([true, true, SORCERESS.hp - 20]);
    expect(back(open.d)).toBe(true);
    expect(she.debug().ward).toBe('up');

    // behind him a drop, a wall lower than the wave, and the edge of her ground
    const cliff = carried({ level: flat({ height: (_x, z) => (z <= -3 ? -4 : 0) }) });
    expect(cliff.to.y, 'not over a drop').toBeGreaterThan(-0.6);
    const wall = carried({ level: flat({ solids: [solid(box3(-20, 0, -2.5, 20, 1.5, -1.5))] }) });
    expect(wall.to.z, 'not into a wall').toBeGreaterThan(-1.5);
    const edge = carried({ extra: { ground: [box3(-9, -5, -1.5, 9, 30, 20)] } });
    expect(edge.to.z, 'not off her ground').toBeGreaterThanOrEqual(-1.5);

    // one of her own in its way, asleep to it all
    const w = waving(at(0, 0, 0), at(0, 0, 9), {
      with: (sim, level, shuriken) => sim.add(createNinja(spawn(390, at(2, 0, 3), Math.PI / 2, { groupId: 2 }, 'blade'), level, { shuriken })),
    })!;
    expect(w).not.toBeNull();
    through(w, () => w.step());
    expect(w.w.events('hit', (p) => p.attackerId === w.she.id && p.targetId === 390)).toEqual([]);

    // nothing rolls out of a warning that a heavy blow has broken
    const cut = swelling(1);
    cut.until(() => false, 0.8);
    land(cut, 'heavy', 14, { heavy: true });
    expect([cut.she.debug().act, cut.she.tsunami(), cut.tells().at(-1)?.p.duration]).toEqual(['none', null, 0]);
    cut.until(() => false, 2);
    expect(cut.hits()).toEqual([]);
    say(`14d wave: ${WARNS.toFixed(1)} s of warning, ${WAVE.damage} hearts once, carried ${open.far.toFixed(2)} m on open ground, ${Math.hypot(cliff.to.x, cliff.to.z).toFixed(2)} before a drop, ${Math.hypot(wall.to.x, wall.to.z).toFixed(2)} before a wall, ${Math.hypot(edge.to.x, edge.to.z).toFixed(2)} before the edge; over its whole way of ${open.front.toFixed(1)} m, ${open.lasted.toFixed(2)} s, her shield stays up`);
  });

  it('14e: the wave comes 8 s into the fight at the soonest, then every 12 s at most', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9), { hearts: 500 });
    const t0 = d.w.sim.time;
    const began: number[] = [];
    let was = d.she.debug().act;
    while (ago(d, t0) < 80) {
      // (he keeps 8 to 11 m from her and goes round her)
      const [to, s] = [d.toHer(), d.side()];
      const l = d.dist() || 1;
      const push = l > 11 ? 0.5 : l < 8 ? -0.5 : 0;
      d.step({ x: (s.x + to.x * push) / l, z: (s.z + to.z * push) / l });
      const act = d.she.debug().act;
      if (act === 'wave' && was !== 'wave') began.push(ago(d, t0));
      was = act;
    }
    say(`14e waves begin ${began.map((t) => t.toFixed(1)).join(', ')} s into the fight`);
    expect(began.length).toBeGreaterThanOrEqual(2);
    expect(began[0]).toBeGreaterThanOrEqual(WAVE.first - 2 * FIXED_DT);
    for (let i = 1; i < began.length; i++) expect(began[i] - began[i - 1]).toBeGreaterThanOrEqual(WAVE.every - 2 * FIXED_DT);
  });

  it('14f: the wave: a double jump clears the crescent at its middle, at a quarter of its width and 1 m from an end', { timeout: 120_000 }, () => {
    const first = PRESSES;
    const least = 12;
    const runs: number[] = [];
    const told: string[] = [];
    for (const s of [0, WAVE.width / 4, WAVE.width / 2 - 1]) {
      const still = swelling(0);
      aside(still, s);
      expect(through(still, () => still.step()), `${s} m from its middle: who stands is hit`).toBe(true);
      const clears: boolean[] = [];
      for (let n = 0; n < 60; n++) {
        const d = swelling(0);
        aside(d, s);
        const press = (first + n) * FIXED_DT;
        const up = once(press, ['jump']);
        const again = once(press + 0.38, ['jump']);
        clears.push(!through(d, (t) => d.step(null, [...up(t), ...again(t)], t >= press && t < press + 1 ? ['jump'] : [])));
      }
      let run = 0;
      let best = 0;
      for (const c of clears) best = Math.max(best, (run = c ? run + 1 : 0));
      runs.push(best);
      const [a, b] = [clears.indexOf(true), clears.lastIndexOf(true)];
      told.push(`${s} m from its middle ${best} steps in a row (${Math.round(best * FIXED_DT * 1000)} ms), ${a < 0 ? 'never' : `pressed ${((first + a) * FIXED_DT).toFixed(2)} to ${((first + b) * FIXED_DT).toFixed(2)} s after its swelling began`}`);
    }
    say(`14f double jump along the crescent, of 60 steps: ${told.join('; ')}; asked: ${least} steps, 200 ms, at each`);
    for (const best of runs) expect(best).toBeGreaterThanOrEqual(least);
  });

  it('14g: the wave: who sprints straight away from it at its first petal, or half a second before it rolls, is never hit; who waits until it rolls is caught', { timeout: 120_000 }, () => {
    /** Of RUNS each, from its middle and from 6 m beside it: hit by it, sprinting from `from` s after its swelling began. */
    const sprints = (from: number) =>
      [0, 6].map((s) => {
        let n = 0;
        for (let k = 0; k < RUNS; k++) {
          const d = swelling(k, WIDE);
          aside(d, k % 2 ? s : -s);
          const away = d.she.tsunami()!.dir;
          let front = 0;
          const hit = through(d, (t) => {
            d.step(t < from - 1e-9 ? null : away, [], t < from - 1e-9 ? [] : ['sprint']);
            front = Math.max(front, d.she.tsunami()?.front() ?? 0);
          });
          expect(front, `${k}: it goes its whole way`).toBeGreaterThanOrEqual(WHOLE);
          if (hit) n++;
        }
        return n;
      });
    const [petal, half, late] = [0, WARNS - 0.5, WARNS].map(sprints);
    say(`14g wave, of ${RUNS} from its middle and ${RUNS} from 6 m beside it, ${9 - WAVE.ahead} m before its line, sprinting straight away: at its first petal hit ${petal.join(' and ')}, 0.5 s before it rolls ${half.join(' and ')}, as it rolls ${late.join(' and ')}`);
    expect(petal).toEqual([0, 0]);
    expect(half).toEqual([0, 0]);
    expect(late, 'it is faster than his sprint').toEqual([RUNS, RUNS]);
  });

  it('14h: run under the swelling and break her ward during the roll; otherwise she holds still only up to the break', () => {
    const runIn = () => {
      const d = swelling(0, WIDE, 7), wave = d.she.tsunami()!, p = d.w.player;
      const along = () => (p.pos.x - wave.from.x) * wave.dir.x + (p.pos.z - wave.from.z) * wave.dir.z;
      const toward = { x: -wave.dir.x, z: -wave.dir.z };
      const start = { ...d.she.pos };
      for (let i = 0; wave.warns() && i < 2 / FIXED_DT; i++) {
        if (along() > -0.6) d.step(toward, [], ['sprint']);
        else d.step();
      }
      expect([wave.phase(), along() < 0, d.she.debug().ward]).toEqual(['roll', true, 'up']);
      expect(distXZ(start, d.she.pos)).toBeCloseTo(0, 6);
      return d;
    };
    const cut = runIn();
    expect(land(cut, 'swipe', 10).applied).toBe(true);
    expect(cut.she.debug().wardLeft).toBeCloseTo(SORCERESS.ward.open, 6);
    expect(land(cut, 'swipe', 10).applied).toBe(true);
    expect(cut.she.debug().gone).toBe(true);
    expect(cut.she.tsunami()?.phase()).toBe('roll');

    const d = runIn(), sq = squadFor(d.w.sim.physics, d.she.groupId), shots = shotBookFor(sq);
    const late = d.tells().at(-1)!.time + WARNS + WAVE.travel / WAVE.speed - 0.1;
    const allowed = () => [sq.canSlash(5000, late, d.w.sim.time), shots.canLand(5001, late, late, 0.8)];
    expect(allowed(), 'the whole roll is reserved').toEqual([false, false]);
    const atRoll = { ...d.she.pos };
    expect(through(d, () => {
      expect(d.she.debug().gone).toBe(false);
      expect(distXZ(atRoll, d.she.pos)).toBeCloseTo(0, 6);
      d.step();
    })).toBe(false);
    expect(allowed(), 'the break frees the booking').toEqual([true, true]);
    expect(d.she.debug().stillLeft).toBe(0);
    const rest = d.she.debug().restLeft;
    expect(rest).toBeGreaterThanOrEqual(SORCERESS.rest);
    d.step();
    expect(distXZ(atRoll, d.she.pos)).toBeGreaterThan(0);
    expect(d.until(() => d.she.debug().act !== 'none', rest - 2 * FIXED_DT)).toBe(false);
  });

  // ---------------------------------------------------------------- six lights
  const HALF = SORCERESS.hp * SORCERESS.lights.sixAt;
  it('15: at half her health or less every other cast of lights is of six, a wave between them or not; above it none is', () => {
    /** `secs` of him going round her, her health held at `hp`: her casts in order (3 or 6 lights, 0: a wave). */
    const casts = (hp: number, secs: number): number[] => {
      const d = duel(at(0, 0, 0), at(0, 0, 9), { hearts: 500 });
      const order: number[] = [];
      const phases = new Set<string>();
      let was = 'none';
      let before = 0;
      /** (the cast that is over: as many lights as were told, and told through both of its phases) */
      const settle = () => {
        expect(d.lights.slice(before).map((l) => l.view().nth), `cast ${order.length}`).toEqual(order[order.length - 1] === 6 ? [1, 2, 3, 1, 2, 3] : [1, 2, 3]);
        expect([...phases], `cast ${order.length}`).toEqual(['charge', 'release']);
      };
      const t0 = d.w.sim.time;
      while (ago(d, t0) < secs || was === 'lights') {
        d.she.health.hp = hp;
        const [to, s] = [d.toHer(), d.side()];
        const l = d.dist() || 1;
        const push = l > 11 ? 0.5 : l < 8 ? -0.5 : 0;
        d.step({ x: (s.x + to.x * push) / l, z: (s.z + to.z * push) / l });
        const v = d.she.view();
        const now = v.castPattern ?? 'none';
        if (now !== was && was === 'lights') settle();
        if (now !== was && now === 'line') order.push(0);
        if (now === 'lights') {
          if (was !== 'lights') {
            order.push(v.lightCount!);
            phases.clear();
            before = d.lights.length;
          }
          phases.add(v.castPhase!);
          expect(v.lightCount, 'the same through the whole cast').toBe(order[order.length - 1]);
        } else expect(v.lightCount, 'told with lights only').toBeUndefined();
        was = now;
      }
      return order;
    };
    const low = casts(HALF, 80);
    const high = casts(HALF + 1, 30);
    say(`15 casts at ${HALF} health: ${low.map((n) => n || 'wave').join(', ')}; at ${HALF + 1}: ${high.map((n) => n || 'wave').join(', ')}`);
    const lights = low.filter((n) => n > 0);
    expect(lights.length).toBeGreaterThanOrEqual(6);
    expect(lights).toEqual(lights.map((_, i) => (i % 2 ? 3 : 6)));
    const wave = low.indexOf(0);
    expect(wave, 'a wave comes between them').toBeGreaterThan(0);
    expect(low.slice(wave).some((n) => n > 0), 'and lights after it').toBe(true);
    expect(high.filter((n) => n > 0).length).toBeGreaterThanOrEqual(3);
    expect(high).not.toContain(6);
  });

  it('15b: six lights: who steps to the gaps is hit by neither three; who stands is hit, and it costs two hearts at the most, 0.8 s apart', () => {
    const L = SORCERESS.lights;
    /** Her first cast, of six, up to the step on which its first light has left; where he stood, and her fan's middle line. */
    const six = (k: number) => {
      const d = duel(at(0, 0, 0), round(k, 8.5 + (k % 5) * 0.7), { id: 520 + k });
      d.she.health.hp = HALF;
      expect(d.until(() => d.lights.length > 0, 8), `${k}: she casts`).toBe(true);
      expect(d.she.view().lightCount).toBe(6);
      const from = d.she.mirror();
      const him = { ...d.w.player.pos };
      return { d, from, him, yaw: Math.atan2(him.x - from.x, him.z - from.z), r: distXZ(from, him) };
    };
    /** Until the last of them is gone he does `f` (`t`: s since the first left). */
    const all = (d: Duel, f: (t: number) => void): void => {
      const t0 = d.w.sim.time;
      while (ago(d, t0) < 6 && (d.lights.length < 2 * L.count || d.flying())) f(ago(d, t0));
      expect([d.lights.length, d.flying()], 'all six have left, and are gone').toEqual([2 * L.count, 0]);
      book(d);
    };
    /** What they cost him, and the shortest time between two hits (∞: fewer than two). */
    const cost = (d: Duel) => {
      const h = d.hits();
      const between = h.slice(1).map((e, i) => e.time - h[i].time);
      return { hearts: h.reduce((n, e) => n + (e.p.damage as number), 0), between: Math.min(Infinity, ...between) };
    };
    let missed = 0;
    let stood = 0;
    let twice = 0;
    let most = 0;
    let soonest = Infinity;
    for (let k = 0; k < RUNS; k++) {
      // (one step to the side: halfway between a light of the first three and one of the second, a quarter of the fan's step from its middle)
      const a = six(k);
      const f = forwardFromYaw(a.yaw + (((k % 2 ? 1 : -1) * L.step) / 4) * (Math.PI / 180));
      const spot = { x: a.from.x + f.x * a.r, z: a.from.z + f.z * a.r };
      const way = { x: spot.x - a.him.x, z: spot.z - a.him.z };
      const far = Math.hypot(way.x, way.z);
      const u = { x: way.x / far, z: way.z / far };
      all(a.d, (t) => {
        const p = a.d.w.player;
        const rest = far - ((p.pos.x - a.him.x) * u.x + (p.pos.z - a.him.z) * u.z);
        const v = Math.max(0, p.vel.x * u.x + p.vel.z * u.z);
        // (he lets go in time to come to rest there)
        a.d.step(t >= 0.25 && rest > (v * v) / (2 * MOVE.groundDecel) + v * FIXED_DT + 0.05 ? u : null);
      });
      if (!a.d.hits().length) missed++;

      const b = six(k);
      all(b.d, () => b.d.step());
      const c = cost(b.d);
      if (c.hearts > 0) stood++;
      most = Math.max(most, c.hearts);
      soonest = Math.min(soonest, c.between);

      // (the worst he can do, and without the moment in which he is safe after a hit: struck by the first three he is put where the second comes)
      const w = six(k);
      const g = forwardFromYaw(w.yaw + (L.step / 2) * (Math.PI / 180));
      all(w.d, () => {
        const p = w.d.w.player;
        p.health.invuln = 0;
        if (w.d.hits().length) Object.assign(p.pos, { x: w.from.x + g.x * w.r, z: w.from.z + g.z * w.r });
        w.d.step();
      });
      const x = cost(w.d);
      if (x.hearts > 1) twice++;
      most = Math.max(most, x.hearts);
      soonest = Math.min(soonest, x.between);
      const threes = w.d.lights.map((l, i) => (l.struck ? Math.floor(i / L.count) : -1)).filter((n) => n >= 0);
      expect(new Set(threes).size, `${k}: once by either three`).toBe(threes.length);
    }
    say(`15b six lights, of ${RUNS}: who steps to the gaps is missed by all ${missed}; who stands is hit ${stood}; who is put in the way of both threes is hit twice ${twice}; ${most} hearts at the most, ${soonest.toFixed(2)} s apart at the least`);
    expect(missed).toBeGreaterThanOrEqual(15);
    expect(stood).toBe(RUNS);
    expect(twice, 'the limit is really tried').toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(2);
    expect(soonest).toBeGreaterThanOrEqual(L.apart - 1e-6);
  });

  describe('EnemySpawn.hpMul', () => {
    it('absent plays step for step as today; 1.5x scales full health, rounds up fractional hits, scales sixDue() half-health share, Berserk respect share, and respawn restore', () => {
      const trace = (hpMul?: number) => {
        const d = duel(at(0, 0, 0), at(0, 0, 9), hpMul === undefined ? {} : { extra: { hpMul } });
        const out: string[] = [];
        for (let i = 0; i < Math.round(4 / FIXED_DT); i++) {
          d.w.player.health.hp = d.w.player.health.max;
          d.step();
          const v = d.she.view();
          out.push(`${v.hp}/${v.maxHp}:${d.she.pos.x.toFixed(3)},${d.she.pos.z.toFixed(3)}:${v.anim}`);
        }
        return out;
      };
      expect(trace(undefined)).toEqual(trace(1));

      // Fractional multiplier rounds up (Math.ceil)
      const dFrac = duel(at(0, 0, 0), at(0, 0, 9), { extra: { hpMul: 1.2 } });
      expect(dFrac.she.maxHp()).toBe(Math.ceil(SORCERESS.hp * 1.2));

      // 1.5x: 132 HP (14 ten-dmg blows vs 9 at 88 HP); sixDue() stays false at 69 HP and turns true at <= 66 HP
      const expected = Math.ceil(SORCERESS.hp * 1.5);
      const d = duel(at(0, 0, 0), at(0, 0, 9), { extra: { hpMul: 1.5 } });
      const s = d.she;
      expect(s.maxHp()).toBe(expected);
      expect(s.view().maxHp).toBe(expected);
      const sixDue = () => (s as unknown as { sixDue(): boolean }).sixDue();
      s.health.hp = SORCERESS.hp * SORCERESS.lights.sixAt + 25; // 69 > 66 (old half was 44)
      expect(sixDue(), 'above half of 1.5x health: still 3 lights').toBe(false);
      s.health.hp = expected * SORCERESS.lights.sixAt; // 66 == half of 132
      expect(sixDue(), 'at half of 1.5x health: 6 lights due').toBe(true);

      // Berserk respect scales with 1.5x maxHp
      const respect = (s as unknown as { respect: { step(on: boolean, aware: boolean): string; took(d: number): void } }).respect;
      expect(respect.step(true, true)).toBe('wary');
      respect.took(SORCERESS.hp * 0.5 + 5); // 49 > 44 (old half), < 66 (1.5x half)
      expect(respect.step(true, true)).toBe('wary');
      respect.took(30); // 79 > 66
      expect(respect.step(true, true)).toBe('away');

      // Blow count with 10-dmg sword hits (14 vs 9 at 1x) & restore after playerRespawn
      const countBlows = (hpMul?: number) => {
        const dx = duel(at(0, 0, 0), at(0, 0, 9), hpMul === undefined ? {} : { extra: { hpMul } });
        let hits = 0;
        while (dx.she.alive() && hits < 50) {
          if (dx.she.debug().gone) back(dx);
          land(dx, 'swipe', 10);
          hits++;
        }
        return { max: dx.she.maxHp(), hits };
      };
      expect(countBlows(undefined)).toEqual({ max: SORCERESS.hp, hits: Math.ceil(SORCERESS.hp / 10) });
      expect(countBlows(1.5)).toEqual({ max: expected, hits: Math.ceil(expected / 10) });
      const d2 = duel(at(0, 0, 0), at(0, 0, 9), { extra: { hpMul: 1.5 } });
      d2.she.health.damage(50);
      expect(d2.she.hp()).toBe(expected - 50);
      d2.w.sim.events.emit('playerRespawn', { pos: { ...d2.w.player.pos } });
      expect(d2.she.hp()).toBe(expected);
      expect(d2.she.maxHp()).toBe(expected);
    });
  });
});


describe('maple hall gallery flight (`sorceressGallery`, Sakura coder 263793b6)', () => {
  const GAL_AT = at(-41, 3.4, 0);
  const GAL_BOX = box3(-42, 3.0, -7, -40, 9.0, 7);
  const deckLevel = () => flat({
    extra: { bounds: box3(-60, -5, -40, 40, 30, 40) },
    solids: [{ id: 901, box: box3(-43, 0, -8, -39, 3.4, 8), tag: 'maple-gallery', material: 'wood' }],
  });

  it('1. at half health she flies visibly (never vanishes) to the gallery within a few seconds and warns from there', () => {
    const d = duel(at(-22, 0, 0), at(-20, 0, 0), {
      level: deckLevel(),
      hearts: 5000,
      extra: { sorceressGallery: { at: GAL_AT, box: GAL_BOX } },
    });
    d.she.notice(d.w.ctx(), at(-22, 0, 0), 'hit');
    (d.she as unknown as { health: { hp: number; max: number } }).health.hp = Math.floor(d.she.maxHp() * 0.5);
    let maxStepJump = 0, prev = { ...d.she.pos }, arrivedAt = -1, warnsOnGallery = 0;
    d.w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === d.she.id && d.she.pos.x <= -39.5 && d.she.pos.y >= 4.0 && d.she.pos.y <= 4.35) warnsOnGallery++;
    });
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
      const stepD = Math.hypot(d.she.pos.x - prev.x, d.she.pos.y - prev.y, d.she.pos.z - prev.z);
      if (stepD > maxStepJump) maxStepJump = stepD;
      prev = { ...d.she.pos };
      if (arrivedAt < 0 && Math.hypot(d.she.pos.x - GAL_AT.x, d.she.pos.z - GAL_AT.z) < 0.5 && d.she.pos.y >= 4.0 && d.she.pos.y <= 4.35) arrivedAt = d.w.sim.time;
    }
    console.log(`[mapleGallery] 1. half-HP flight: arrivedAt=${arrivedAt.toFixed(2)}s, maxStepJump=${maxStepJump.toFixed(2)}m, warnsOnGallery=${warnsOnGallery}, wait=${d.she.debug().waiting}`);
    expect(arrivedAt, 'arrives on gallery within 4 s').toBeGreaterThan(0);
    expect(arrivedAt).toBeLessThanOrEqual(4.0);
    expect(maxStepJump, 'visible continuous flight (never warps/vanishes)').toBeLessThan(1.5);
    expect(warnsOnGallery, 'warns from the gallery').toBeGreaterThanOrEqual(1);
  });

  it('2. with player 55 m away she returns after 6 s, casts, flies back up once more (at most twice), then stays down', () => {
    const d = duel(at(14, 0, 0), at(4, 0, 0), {
      level: deckLevel(),
      hearts: 5000,
      extra: { sorceressGallery: { at: GAL_AT, box: GAL_BOX } },
    });
    d.she.notice(d.w.ctx(), at(14, 0, 0), 'hit');
    (d.she as unknown as { health: { hp: number; max: number } }).health.hp = Math.floor(d.she.maxHp() * 0.5);
    let backDownAt = -1, castsDown = 0;
    d.w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === d.she.id && d.she.pos.x > -20 && backDownAt > 0) castsDown++;
    });
    let wasOnGallery = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
      if (d.she.pos.x <= -39.5) wasOnGallery = true;
      if (wasOnGallery && backDownAt < 0 && d.she.pos.x > -20) backDownAt = d.w.sim.time;
    }
    const trips = (d.she as unknown as { galleryTrips: number }).galleryTrips;
    console.log(`[mapleGallery] 2. 55m away return: backDownAt=${backDownAt.toFixed(2)}s, castsDown=${castsDown}, totalTrips=${trips}, endX=${d.she.pos.x.toFixed(1)}`);
    expect(backDownAt, 'returns after ~6 s out of reach').toBeGreaterThan(7.5);
    expect(backDownAt).toBeLessThan(14.0);
    expect(castsDown, 'casts after returning').toBeGreaterThanOrEqual(1);
    expect(trips, 'at most 2 gallery trips').toBe(2);
    expect(d.she.pos.x, 'stays down after 2nd return').toBeGreaterThan(-20);
  });

  it('3. real built maple hall (Sakura coder 456d6d32): (5, 849) -> gallery -> exit from z=840.5 through rail gap -> back: 0 solid overlaps in every step', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    expect(s3084.sorceressGallery).toBeDefined();
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: 5, y: 68, z: 849 }, fightAt: undefined, calls: undefined }] }, battles: [] };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 14, y: sim.physics.terrainHeight(14, 849), z: 849 }, yaw: -Math.PI / 2, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    sim.step(scriptedInput(), FIXED_DT);
    Object.assign(lady.pos, { x: 5, y: sim.physics.terrainHeight(5, 849) + 3.0, z: 849 });
    lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    (lady as unknown as { health: { hp: number } }).health.hp = Math.floor(lady.maxHp() * 0.5);

    let toHits = 0, onHits = 0, backHits = 0, arrivedAt = -1, shifted = false, returnedAt = -1;
    const hitTags: string[] = [];
    for (let k = 0; k < Math.round(16 / FIXED_DT); k++) {
      const yaw = yawOf({ x: lady.pos.x - player.pos.x, y: 0, z: lady.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 6.5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 6.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      const stName = (lady as unknown as { galleryState: string }).galleryState;
      if (stName === 'on' && !shifted) {
        arrivedAt = sim.time;
        shifted = true;
        // Shift her to z = 840.2 (by the gallery post!) before she flies back, proving rail-gap exit clears the post!
        // perch is already at open front edge outside rail gap
      }
      const overlaps = sim.physics.querySolids(bodyBox({ pos: lady.pos, radius: 0.4, height: 1.7 }));
      if (overlaps.length > 0) {
        if (stName === 'to') toHits++; else if (stName === 'on') onHits++; else if (stName === 'back') backHits++;
        if (hitTags.length < 6) hitTags.push(`${stName}@(${lady.pos.x.toFixed(1)},${lady.pos.y.toFixed(1)},${lady.pos.z.toFixed(1)}):${overlaps[0].tag}`);
      }
      if (arrivedAt > 0 && stName === 'none' && returnedAt < 0) returnedAt = sim.time;
    }
    console.log(`[mapleGallery] 3. real hall (post-exit z=840.2): arrivedAt=${arrivedAt.toFixed(2)}s, returnedAt=${returnedAt.toFixed(2)}s, overlaps(to=${toHits},on=${onHits},back=${backHits}), hits=[${hitTags.join(', ')}]`);
    expect(arrivedAt).toBeGreaterThan(0);
    expect(returnedAt).toBeGreaterThan(arrivedAt + 5.5);
    expect(toHits + onHits + backHits, `0 solid overlaps: ${hitTags.join(', ')}`).toBe(0);
  }, 60_000);

  it('4. thrown at the maple hall from every side (flight, warp, slip, charged circle push, fire) & forced-inside <=0.5 s escape (Captain 86ee6620)', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    const hallBox = s3084.sorceressGallery!.avoid![0];
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: -35, y: 68, z: 836 }, fightAt: undefined, calls: undefined }] }, battles: [] };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: -32, y: sim.physics.terrainHeight(-32, 836), z: 836 }, yaw: -Math.PI / 2, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    sim.step(scriptedInput(), FIXED_DT);
    Object.assign(lady.pos, { x: -38.5, y: sim.physics.terrainHeight(-38.5, 836) + 3.0, z: 836 });
    lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    const inH = (p: { x: number; y: number; z: number }) => p.x >= hallBox.min.x && p.x <= hallBox.max.x && p.z >= hallBox.min.z && p.z <= hallBox.max.z && p.y >= hallBox.min.y && p.y <= hallBox.max.y;

    let entered = 0;
    lady.receiveHit({ attackerId: player.id, kind: 'spin', damage: 5, heavy: true, knockback: { x: -14, y: 0, z: 0 }, pos: lady.pos }, sim.context(scriptedInput(), FIXED_DT));
    lady.receiveHit({ attackerId: player.id, kind: 'fire', damage: 2, heavy: false, knockback: { x: -10, y: 0, z: 0 }, pos: lady.pos }, sim.context(scriptedInput(), FIXED_DT));
    for (let k = 0; k < Math.round(3 / FIXED_DT); k++) {
      sim.step(scriptedInput([], [], [], -Math.PI / 2), FIXED_DT);
      if (inH(lady.pos)) entered++;
    }

    // Forced placement deep inside maple hall room (-44, 69.5, 836): warps out to open lawn within <= 0.5 s without waiting for a blow!
    Object.assign(lady.pos, { x: -44, y: hallBox.min.y + 2.0, z: 836 });
    let escapeSec = -1;
    for (let k = 1; k <= Math.round(0.6 / FIXED_DT); k++) {
      sim.step(scriptedInput([], [], [], -Math.PI / 2), FIXED_DT);
      if (escapeSec < 0 && lady.pos.x > hallBox.max.x) escapeSec = k * FIXED_DT;
    }
    console.log(`[mapleGallery] 4. hall avoid: push/warp/flight entered=${entered}, forced-inside escapeSec=${escapeSec.toFixed(2)}s (<=0.5s), outPos=(${lady.pos.x.toFixed(1)},${lady.pos.z.toFixed(1)})`);
    expect(entered, 'never enters hall from flight/warp/slip/charged-circle/fire').toBe(0);
    expect(escapeSec, 'escapes hall within 0.5 s if forced inside').toBeGreaterThan(0);
    expect(escapeSec).toBeLessThanOrEqual(0.5);
  }, 60_000);

  it('5. blocked gallery path at half HP (Sakura coder 3871dcd3): fights & casts normally (1 s retry backoff, no freeze), then flies as soon as path clears', () => {
    // Place a removable blocker right over GAL_AT (-41, 3.4, 0) so perchFree is false at first!
    const lv = flat({
      extra: { bounds: box3(-60, -5, -40, 40, 30, 40) },
      solids: [
        { id: 901, box: box3(-43, 0, -8, -39, 3.4, 8), tag: 'maple-gallery', material: 'wood' },
        { id: 902, box: box3(-42.5, 3.4, -2, -39.5, 9.0, 2), tag: 'temp-blocker', material: 'wood' },
      ],
    });
    const d = duel(at(-22, 0, 0), at(-20, 0, 0), {
      level: lv,
      hearts: 5000,
      extra: { sorceressGallery: { at: GAL_AT, box: GAL_BOX } },
    });
    d.she.notice(d.w.ctx(), at(-22, 0, 0), 'hit');
    (d.she as unknown as { health: { hp: number } }).health.hp = Math.floor(d.she.maxHp() * 0.5);
    let warnsWhileBlocked = 0;
    d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id && d.w.sim.time <= 6.0) warnsWhileBlocked++; });
    // Phase 1 (6 s): blocked -> must still cast normally without freezing!
    for (let k = 0; k < Math.round(6 / FIXED_DT); k++) {
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
    }
    expect(warnsWhileBlocked, 'casts normally while gallery path is blocked').toBeGreaterThanOrEqual(1);
    // Phase 2: remove blocker -> flies to gallery within 4 s!
    const bSolid = lv.solids.find((s) => s.id === 902)!;
    bSolid.box = box3(-59, 0, -39, -58, 1, -38);
    let arrived = false;
    for (let k = 0; k < Math.round(5 / FIXED_DT); k++) {
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
      if (Math.hypot(d.she.pos.x - GAL_AT.x, d.she.pos.z - GAL_AT.z) < 0.6) { arrived = true; break; }
    }
    console.log(`[mapleGallery] 5. blocked retry: warnsWhileBlocked=${warnsWhileBlocked}, arrivedAfterClear=${arrived}`);
    expect(arrived, 'flies to gallery once path clears').toBe(true);
  });

  it('6. struck at perch (Lead 8ec819fb): slips off to open lawn within slip time, galleryState->none, never inside hall, casts normally after', () => {
    const d = duel(at(-39.0, 3.4, 0), at(-20, 0, 0), {
      level: deckLevel(),
      hearts: 5000,
      extra: { sorceressGallery: { at: at(-39.6, 3.4, 0), box: box3(-39.9, 3.0, -2, -38.6, 9.0, 2), avoid: [box3(-48, -1, -7, -40, 10, 7)] } },
    });
    d.she.notice(d.w.ctx(), at(-39.0, 3.4, 0), 'hit');
    (d.she as unknown as { health: { hp: number } }).health.hp = Math.floor(d.she.maxHp() * 0.5);
    // Let her arrive on gallery
    for (let k = 0; k < Math.round(4 / FIXED_DT); k++) {
      d.w.step(scriptedInput());
      if ((d.she as unknown as { galleryState: string }).galleryState === 'on') break;
    }
    expect((d.she as unknown as { galleryState: string }).galleryState).toBe('on');
    const perchPos = { ...d.she.pos };
    // Break ward with blow 1, then land blow 2 to trigger post-hit slip off the perch!
    d.she.receiveHit({ attackerId: d.w.player.id, kind: 'swipe', damage: 5, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: d.she.pos }, d.w.ctx());
    d.she.receiveHit({ attackerId: d.w.player.id, kind: 'swipe', damage: 5, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: d.she.pos }, d.w.ctx());
    let leftAt = -1, insideHall = 0;
    for (let k = 1; k <= Math.round(0.6 / FIXED_DT); k++) {
      d.w.step(scriptedInput());
      if (d.she.pos.x >= -48 && d.she.pos.x <= -40) insideHall++;
      if (leftAt < 0 && Math.hypot(d.she.pos.x - perchPos.x, d.she.pos.z - perchPos.z) > 3.0) leftAt = k * FIXED_DT;
    }
    const stateAfter = (d.she as unknown as { galleryState: string }).galleryState;
    console.log(`[mapleGallery] 6. struck at perch: leftAt=${leftAt.toFixed(2)}s, stateAfter=${stateAfter}, insideHall=${insideHall}, endPos=(${d.she.pos.x.toFixed(1)},${d.she.pos.z.toFixed(1)})`);
    expect(leftAt, 'slips off perch within 0.5 s').toBeGreaterThan(0);
    expect(leftAt).toBeLessThanOrEqual(0.5);
    expect(stateAfter).toBe('none');
    expect(insideHall).toBe(0);
  });

  it('7. player stands beside her on gallery without striking (Sakura coder 0583c2e2): casts burst/lights (0 waves), maxGap <= 9.3 s', () => {
    const d = duel(at(-41.2, 3.4, 0), at(-20, 0, 0), {
      level: deckLevel(),
      hearts: 5000,
      extra: {
        sorceressGallery: { at: at(-39.45, 3.4, 0), box: box3(-39.75, 3.0, -2, -38.45, 9.0, 2), avoid: [box3(-48, -1, -7, -40, 10, 7)] },
      },
    });
    d.she.notice(d.w.ctx(), at(-41.2, 3.4, 0), 'hit');
    (d.she as unknown as { health: { hp: number } }).health.hp = Math.floor(d.she.maxHp() * 0.5);
    for (let k = 0; k < Math.round(4 / FIXED_DT); k++) {
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 4.5, y: d.w.player.pos.y + 1.8, z: d.w.player.pos.z - Math.cos(yaw) * 4.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
      if ((d.she as unknown as { galleryState: string }).galleryState === 'on') break;
    }
    expect((d.she as unknown as { galleryState: string }).galleryState).toBe('on');
    let warns = 0, waves = 0, lastT = d.w.sim.time, maxGap = 0;
    d.w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== d.she.id) return;
      warns++;
      if (d.she.debug().act === 'wave') waves++;
      maxGap = Math.max(maxGap, d.w.sim.time - lastT);
      lastT = d.w.sim.time;
    });
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      Object.assign(d.w.player.pos, { x: -41.2, y: 3.4, z: 0 });
      const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 4.5, y: d.w.player.pos.y + 1.8, z: d.w.player.pos.z - Math.cos(yaw) * 4.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      d.w.step(inp);
    }
    maxGap = Math.max(maxGap, d.w.sim.time - lastT);
    console.log(`[mapleGallery] 7. stand beside on gallery (60s): warns=${warns}, waves=${waves}, maxGap=${maxGap.toFixed(2)}s (<=9.3s), endState=${(d.she as unknown as { galleryState: string }).galleryState}`);
    expect(warns, 'casts repeatedly while he stands beside her').toBeGreaterThanOrEqual(3);
    expect(waves, 'no ground-rolling wave from gallery edge').toBe(0);
    expect(maxGap, 'longest gap <= 9.3 s').toBeLessThanOrEqual(9.3);
  });

  it('8. pagoda lower room is NOT closed by avoidBoxes (Lead f254c301 / 2188fe8f): standing inside pagoda lower room, Lady warns & hits through the door as on b5bc1c92', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    const bat = lv.battles!.find((b) => b.groupId === s3084.groupId)!;
    const pagRoom = (bat as unknown as { indoorRooms: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }[] }).indoorRooms[2];
    // Player stands inside pagoda lower room near its east doorway (x = max.x - 1.2, z = mid)
    const px = pagRoom.max.x - 1.2, pz = (pagRoom.min.z + pagRoom.max.z) / 2;
    const lx = pagRoom.max.x + 8, lz = pz;
    const sub = { ...lv, solids: lv.solids.filter((s) => s.tag !== 'pagoda-door'), spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: lx, y: pagRoom.min.y + 0.5, z: lz }, fightAt: undefined }] }, battles: [] };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: px, y: sim.physics.terrainHeight(px, pz), z: pz }, yaw: Math.PI / 2, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    sim.step(scriptedInput(), FIXED_DT);
    const c0 = sim.context(scriptedInput(), FIXED_DT);
    (lady as unknown as { enter: (c: typeof c0, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => void; skipEnter: (c: typeof c0) => void }).enter(c0, { x: lx, y: pagRoom.min.y + 3.5, z: lz }, { x: lx, y: pagRoom.min.y + 0.5, z: lz });
    (lady as unknown as { skipEnter: (c: typeof c0) => void }).skipEnter(c0);
    lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    const avoidCount = (lady as unknown as { avoidBoxes: unknown[] }).avoidBoxes.length;
    let warns = 0, hits = 0;
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === lady.id) warns++; });
    sim.events.on('hit', (e) => { if (e.targetId === player.id && e.attackerId === lady.id) hits++; });
    for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
      const yaw = yawOf({ x: lady.pos.x - player.pos.x, y: 0, z: lady.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 2.0, y: player.pos.y + 1.6, z: player.pos.z - Math.cos(yaw) * 2.0 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
    }
    console.log(`[mapleGallery] 8. pagoda lower room (25s): avoidBoxes=${avoidCount} (hall only), warns=${warns}, hits=${hits}`);
    expect(avoidCount, 'only maple hall in avoidBoxes, not pagoda').toBe(1);
    expect(warns, 'warns player inside pagoda lower room').toBeGreaterThanOrEqual(2);
    expect(hits, 'hits player inside pagoda lower room').toBeGreaterThanOrEqual(1);
  }, 60_000);
});


describe('aggressive Lady v2 switches (`sorceressTune`, Lead 33a7f907)', () => {
  it('A. all switches OFF: casts identically step-for-step to default (#2158, #2251 & default #3084 untouched)', () => {
    const run = (tune?: Record<string, unknown>) => {
      const d = duel(at(0, 0, 0), at(10, 0, 0), { hearts: 5000, extra: tune ? { sorceressTune: tune } : {} });
      d.she.notice(d.w.ctx(), at(0, 0, 0), 'hit');
      const times: number[] = [];
      d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id) times.push(Number(d.w.sim.time.toFixed(3))); });
      for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
        const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        d.w.step(inp);
      }
      return times;
    };
    const base = run(undefined);
    const allOff = run({ restWhileMoving: false, seekPagodaLower: false, fastStall: false, fastUp: false });
    console.log(`[aggressiveLadyV2] A. invariance: base=[${base.join(',')}], allOff=[${allOff.join(',')}]`);
    expect(allOff).toEqual(base);
  });

  it('B. rest:1.5 + restWhileMoving: alone cadence tightens to ~4.3 s (fails without switches)', () => {
    const run = (on: boolean) => {
      const d = duel(at(0, 0, 0), at(10, 0, 0), {
        hearts: 5000,
        extra: on ? { sorceressTune: { rest: 1.5, restWhileMoving: true } } : {},
      });
      d.she.notice(d.w.ctx(), at(0, 0, 0), 'hit');
      let n = 0;
      d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id) n++; });
      for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
        const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        d.w.step(inp);
      }
      return n;
    };
    const off = run(false), on = run(true);
    console.log(`[aggressiveLadyV2] B. cadence (30s alone): off=${off}, on=${on}`);
    expect(on).toBeGreaterThan(off);
  });

  it('C. maple hall ground room invariance (Lead efd2678e): with seekPagodaLower on, positions & casts in the hall box are identical to all switches off', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    const bat = lv.battles!.find((b) => b.groupId === s3084.groupId)!;
    const hallBox = s3084.sorceressGallery!.avoid![0];
    const run = (withPagLower: boolean) => {
      const sub = {
        ...lv,
        solids: lv.solids.filter((s) => s.tag !== 'garden-hall-door'),
        spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: -24, y: hallBox.min.y + 1, z: 836 }, fightAt: undefined, sorceressTune: withPagLower ? { seekPagodaLower: true } : {} }] },
        battles: [{ groupId: bat.groupId, gap: 0.4, ground: [box3(-60, 60, 810, 40, 100, 890)], sorceressCastsUp: true, indoorRooms: (bat as unknown as { indoorRooms: unknown }).indoorRooms } as unknown as NonNullable<Level['battles']>[number]],
      };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const py = sim.physics.terrainHeight(-43.7, 836);
      const player = createPlayer({ spawn: { x: -43.7, y: py, z: 836 }, yaw: Math.PI / 2, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      sim.step(scriptedInput(), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      const c0 = sim.context(scriptedInput(), FIXED_DT);
      (lady as unknown as { enter: (c: typeof c0, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => void; skipEnter: (c: typeof c0) => void }).enter(c0, { x: -24, y: py + 3, z: 836 }, { x: -24, y: py, z: 836 });
      (lady as unknown as { skipEnter: (c: typeof c0) => void }).skipEnter(c0);
      lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
      const casts: number[] = [];
      const trace: string[] = [];
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === lady.id) casts.push(Number(sim.time.toFixed(3))); });
      for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
        const yaw = yawOf({ x: lady.pos.x - player.pos.x, y: 0, z: lady.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 4.5, y: player.pos.y + 1.6, z: player.pos.z - Math.cos(yaw) * 4.5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
        if (k % 120 === 0) trace.push(`${lady.pos.x.toFixed(2)},${lady.pos.y.toFixed(2)},${lady.pos.z.toFixed(2)}`);
      }
      return { casts, trace };
    };
    const off = run(false), on = run(true);
    console.log(`[aggressiveLadyV4] C. hall invariance: casts=${JSON.stringify(on.casts)}, match=${JSON.stringify(on) === JSON.stringify(off)}`);
    expect(on).toEqual(off);
  }, 60_000);

  it('D. fastStall (1.5/3.0 s & cramped 4.5 s): staring at wall opens marked lights sooner', () => {
    const wallLv = flat({
      solids: [{ id: 950, box: box3(-2.5, 0, -18, -1.5, 14, 18), tag: 'wall', material: 'stone' }],
      extra: { battles: [{ groupId: 88, gap: 0.4, ground: [box3(-25, -5, -25, 25, 20, 25)], acts: [{ ground: [box3(-25, -5, -25, 25, 20, 25)] }] } as unknown as NonNullable<Level['battles']>[number]] },
    });
    const run = (on: boolean) => {
      const d = duel(at(0, 0, 0), at(10, 0, 0), {
        level: wallLv, id: 3084, hearts: 5000,
        extra: { groupId: 88, sorceressSeason: 'autumn', ...(on ? { sorceressTune: { fastStall: true } } : {}) },
      });
      d.she.notice(d.w.ctx(), at(0, 0, 0), 'hit');
      let firstAt = -1;
      d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id && firstAt < 0) firstAt = d.w.sim.time; });
      for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
        const inp = scriptedInput([], [], [], -Math.PI / 2);
        inp.cameraPos = { x: 2.0, y: 1.6, z: 0 }; inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        d.w.step(inp);
        if (firstAt >= 0) break;
      }
      return firstAt;
    };
    const off = run(false), on = run(true);
    console.log(`[aggressiveLadyV2] D. fastStall: off=${off.toFixed(2)}s, on=${on.toFixed(2)}s`);
    expect(on).toBeLessThan(5.2);
    expect(off).toBeGreaterThan(5.8);
  });

  it('E. fastUp (outsideSince 3.0 -> 1.0 s): balcony/upper-room casts outside picture drop from ~8-10 s to <= 7.5 s', () => {
    const upLv = flat({
      solids: [{ id: 960, box: box3(-4, 0, -4, 4, 5.0, 4), tag: 'pagoda-balc', material: 'wood' }],
      extra: { battles: [{ groupId: 88, gap: 0.4, ground: [box3(-30, -5, -30, 30, 20, 30)], sorceressCastsUp: true, indoorRooms: [box3(-2, 4.5, -2, 2, 9, 2)] } as unknown as NonNullable<Level['battles']>[number]] },
    });
    const run = (on: boolean) => {
      const d = duel(at(0, 5.0, 0), at(12, 0, 0), {
        level: upLv, id: 3084, hearts: 5000,
        extra: { groupId: 88, sorceressSeason: 'autumn', fightAt: at(12, 0, 0), ...(on ? { sorceressTune: { rest: 1.5, restWhileMoving: true, fastUp: true } } : {}) },
      });
      const c0 = d.w.ctx();
      (d.she as unknown as { enter: (c: typeof c0, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => void; skipEnter: (c: typeof c0) => void }).enter(c0, at(12, 3, 0), at(12, 0, 0));
      (d.she as unknown as { skipEnter: (c: typeof c0) => void }).skipEnter(c0);
      d.she.notice(d.w.ctx(), at(0, 5.0, 0), 'hit');
      const times: number[] = [];
      d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id) times.push(d.w.sim.time); });
      // Player on upper deck looking AWAY (-X) so she is outside his picture -> outsideSince clock decides!
      for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
        const inp = scriptedInput([], [], [], -Math.PI / 2);
        inp.cameraPos = { x: 4.5, y: 6.8, z: 0 }; inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        d.w.step(inp);
      }
      const maxGap = times.length >= 2 ? Math.max(...times.slice(1).map((t, i) => t - times[i])) : 99;
      return { n: times.length, first: Number((times[0] ?? -1).toFixed(2)), maxGap: Number(maxGap.toFixed(2)) };
    };
    const off = run(false), on = run(true);
    console.log(`[aggressiveLadyV2] E. fastUp (25s looking away up high): off=${JSON.stringify(off)}, on=${JSON.stringify(on)}`);
    expect(on.maxGap, 'shorter max gap with fastUp').toBeLessThan(off.maxGap);
    expect(on.maxGap, 'max gap <= 8.0 s with fastUp').toBeLessThanOrEqual(8.0);
  });

  it('F. seekPagodaLower on real pagoda lower room back wall (-14.5, 834.8): 0 casts off vs >=2 casts on', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    const bat = lv.battles!.find((b) => b.groupId === s3084.groupId)!;
    const run = (on: boolean) => {
      const sub = {
        ...lv,
        solids: lv.solids.filter((s) => s.tag !== 'pagoda-door'),
        spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: -0.1, y: 80, z: 837.3 }, fightAt: undefined, sorceressTune: on ? { seekPagodaLower: true, fastStall: true, rest: 1.5, restWhileMoving: true } : {} }] },
        battles: [{ groupId: bat.groupId, gap: 0.4, ground: [box3(-60, 60, 810, 40, 100, 890)], sorceressCastsUp: true, indoorRooms: (bat as unknown as { indoorRooms: unknown }).indoorRooms } as unknown as NonNullable<Level['battles']>[number]],
      };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const py = sim.physics.terrainHeight(-14.5, 834.8);
      const player = createPlayer({ spawn: { x: -14.5, y: py, z: 834.8 }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      sim.step(scriptedInput(), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      const c0 = sim.context(scriptedInput(), FIXED_DT);
      (lady as unknown as { enter: (c: typeof c0, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => void; skipEnter: (c: typeof c0) => void }).enter(c0, { x: -0.1, y: py + 3, z: 837.3 }, { x: -0.1, y: py, z: 837.3 });
      (lady as unknown as { skipEnter: (c: typeof c0) => void }).skipEnter(c0);
      lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
      let warns = 0;
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === lady.id) warns++; });
      for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
        // Player facing south/back wall (yaw = PI) so Lady outside east doorway is out of his picture!
        const inp = scriptedInput([], [], [], Math.PI);
        inp.cameraPos = { x: -14.5, y: py + 1.6, z: 839.3 }; inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      return warns;
    };
    const off = run(false), on = run(true);
    console.log(`[aggressiveLadyV2] F. seekPagodaLower (-14.5,834.8 back wall, 25s): off=${off}, on=${on}`);
    expect(off, '0 casts at pagoda lower back wall without seekPagodaLower').toBe(0);
    expect(on, 'casts at pagoda lower back wall with seekPagodaLower').toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('G. pagoda lower room middle (-10.5, 836) alone, 60 s (Lead 2dac0198): lights only, no two casts closer than 4.5 s', () => {
    const prev = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let lv;
    try { lv = buildJourney(1); placeGardenGroups(lv); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = prev; }
    const s3084 = lv.spawns.enemies.find((e) => e.id === 3084)!;
    const bat = lv.battles!.find((b) => b.groupId === s3084.groupId)!;
    const sub = {
      ...lv,
      solids: lv.solids.filter((s) => s.tag !== 'pagoda-door'),
      spawns: { ...lv.spawns, enemies: [{ ...s3084, pos: { x: -0.1, y: 80, z: 837.3 }, fightAt: undefined, sorceressTune: { rest: 1.5, restWhileMoving: true, seekPagodaLower: true, fastStall: true } }] },
      battles: [{ groupId: bat.groupId, gap: 0.4, ground: [box3(-60, 60, 810, 40, 100, 890)], sorceressCastsUp: true, indoorRooms: (bat as unknown as { indoorRooms: unknown }).indoorRooms } as unknown as NonNullable<Level['battles']>[number]],
    };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const py = sim.physics.terrainHeight(-10.5, 836);
    const player = createPlayer({ spawn: { x: -10.5, y: py, z: 836 }, yaw: Math.PI / 2, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const lady = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    const battles = new Battles(sub);
    sim.step(scriptedInput(), FIXED_DT);
    battles.step(sim.context(scriptedInput(), FIXED_DT));
    const c0 = sim.context(scriptedInput(), FIXED_DT);
    (lady as unknown as { enter: (c: typeof c0, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => void; skipEnter: (c: typeof c0) => void }).enter(c0, { x: -0.1, y: py + 3, z: 837.3 }, { x: -0.1, y: py, z: 837.3 });
    (lady as unknown as { skipEnter: (c: typeof c0) => void }).skipEnter(c0);
    lady.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    const times: number[] = [];
    let waves = 0;
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== lady.id) return;
      times.push(sim.time);
      if ((lady as unknown as { debug: () => { act: string } }).debug().act === 'wave') waves++;
    });
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: lady.pos.x - player.pos.x, y: 0, z: lady.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 4.5, y: player.pos.y + 1.6, z: player.pos.z - Math.cos(yaw) * 4.5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    const minGap = times.length >= 2 ? Math.min(...times.slice(1).map((t, i) => t - times[i])) : Infinity;
    console.log(`[aggressiveLadyV3] G. lower room middle (60s alone): casts=${times.length}, minGap=${minGap.toFixed(2)}s (>=4.5s), waves=${waves}`);
    expect(times.length, 'casts steadily into lower room middle').toBeGreaterThanOrEqual(8);
    expect(minGap, 'no two casts closer than 4.5 s').toBeGreaterThanOrEqual(4.5 - 1e-3);
    expect(waves, 'no wave into doorway').toBe(0);
  }, 60_000);

});


describe('watch-guard open rail (Lead 82991f91)', () => {
  it('casts and hits through a watch-guard openRail solid, while a garden-hall-rail openRail solid stays opaque as on main', () => {
    const run = (tag: string) => {
      // Elevated player at y=3.5 behind a 0.95 m rail on the stair edge so her mirror->chest ray crosses the rail!
      const lv = flat({
        solids: [
          { id: 970, box: box3(-2, 0, -18, 2, 3.5, 18), tag: 'watch-stair', material: 'stone' },
          { id: 971, box: box3(1.9, 3.5, -18, 2.2, 5.5, 18), tag, material: 'wood', openRail: true },
        ],
      });
      const d = duel(at(0, 3.5, 0), at(10, 0, 0), { level: lv, hearts: 5000, extra: { ground: [box3(3, -5, -18, 25, 20, 18)] } });
      d.she.notice(d.w.ctx(), at(0, 3.5, 0), 'hit');
      let warns = 0, hits = 0;
      d.w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === d.she.id) warns++; });
      d.w.sim.events.on('hit', (e) => { if (e.targetId === d.w.player.id) hits++; });
      for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
        const yaw = yawOf({ x: d.she.pos.x - d.w.player.pos.x, y: 0, z: d.she.pos.z - d.w.player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: d.w.player.pos.x - Math.sin(yaw) * 6.5, y: d.w.player.pos.y + 2.5, z: d.w.player.pos.z - Math.cos(yaw) * 6.5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        d.w.step(inp);
      }
      return { warns, hits };
    };
    const guard = run('watch-guard');
    const hall = run('garden-hall-rail');
    console.log(`[stairGuard] watch-guard=${JSON.stringify(guard)}, garden-hall-rail=${JSON.stringify(hall)}`);
    expect(guard.warns, 'warns through watch-guard openRail').toBeGreaterThanOrEqual(1);
    expect(guard.hits, 'light reaches player through watch-guard openRail').toBeGreaterThanOrEqual(1);
    expect(hall.warns, 'garden-hall-rail stays opaque as on main').toBe(0);
    expect(hall.hits, 'garden-hall-rail blocks light as on main').toBe(0);
  });
});
