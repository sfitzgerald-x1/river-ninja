// THE SORCERESS: her own rules only. The real player and combat kit, the game's camera on her. One printed line a test, tagged [sorceress].
import { describe, expect, it } from 'vitest';
import type { HitKind, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, dist3, distXZ } from '../../core/math';
import { buildCourt, COURT, herSpawn, PERCH } from '../../poc/sorceress/level';
import { fight, type BotMaker, type EnemyMaker } from '../combat/bench';
import { squadFor } from '../enemies';
import { createPlayer } from '../player';
import { onGround } from '../shared/battle';
import { BERSERK_RESPECT, inBerserk } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { SORCERER } from '../sorcerer';
import { wholeOnScreen } from '../sorcerer/spells';
import { solid } from '../sorcerer/testkit';
import { WARP } from '../sorcerer/warp';
import { createSorceress } from './index';
import { SORCERESS } from './spells';
import { at, decentAgainstHer, playerAgainstHer, duel, flat, unsigned, type Duel } from './testkit';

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
  it('1: her ward is down at first, stands after two throws in a row until the sword strikes her; the sword lands always, and only it kills her', () => {
    expect([SORCERESS.hp, SORCERESS.bladeOnly]).toEqual([SORCERER.hp * 2, 24]);
    const three = duel(at(0, 0, 0), at(0, 0, 9));
    expect(three.she.debug().ward).toBe('down');
    const a = [0, 1, 2].map(() => {
      const r = star(three);
      const gone = three.she.debug().gone;
      expect(back(three)).toBe(true);
      return { ...r, gone };
    });
    expect(a.map((r) => r.applied)).toEqual([true, true, false]);
    expect(a.map((r) => r.gone), 'a throw that lands warps her at once, one that is turned does not').toEqual([true, true, false]);
    expect([a[2].deflected, a[2].swordOnly, a[2].damage]).toEqual([true, true, 0]);
    expect([three.she.hp(), three.she.debug().ward]).toEqual([SORCERESS.hp - 16, 'up']);

    // up it stays, without a clock; Ink Fire is turned too
    three.until(() => false, 5);
    expect(three.she.debug().ward).toBe('up');
    expect(land(three, 'fire', 6, { thrown: true }).applied).toBe(false);
    // the sword: up, down, and with its light in her mirror
    const up = land(three, 'swipe', 10);
    expect(three.she.debug().ward).not.toBe('up');
    back(three);
    const down = land(three, 'swipe', 10);
    back(three);
    expect(star(three).applied, 'open to throws again').toBe(true);
    // a sword blow between two throws: the count begins anew
    const mixed = duel(at(0, 0, 0), at(0, 0, 9));
    for (const kind of ['shuriken', 'swipe', 'shuriken'] as const) {
      expect(land(mixed, kind, 8).applied).toBe(true);
      back(mixed);
    }
    expect(mixed.she.debug().ward).not.toBe('up');
    const drawn = duel(at(0, 0, 0), at(0, 0, 9));
    expect(drawn.until(() => drawn.she.debug().act === 'charge' && drawn.she.debug().ward === 'drawn', 8)).toBe(true);
    expect(star(drawn).applied).toBe(true);
    back(drawn);
    const cut = land(drawn, 'swipe', 10);
    expect([up, down, cut].map((r) => r.applied)).toEqual([true, true, true]);
    expect(drawn.she.debug().act, 'a light blow does not break her charge').toBe('charge');
    back(drawn);
    land(drawn, 'heavy', 14, { heavy: true });
    expect(drawn.she.debug().act, 'one with weight does').toBe('none');

    // never below 24 by what is thrown or by Ink Fire
    const low = duel(at(0, 0, 0), at(0, 0, 9));
    for (let k = 0; k < 60; k++) {
      low.she.ward.lower();
      if (k % 3 === 0) land(low, 'fire', 48, { thrown: true });
      else if (k % 3 === 1) star(low);
      else land(low, 'fire', 6);
      expect(low.she.hp()).toBeGreaterThanOrEqual(SORCERESS.bladeOnly);
      back(low);
    }
    expect(low.she.hp()).toBe(SORCERESS.bladeOnly);
    let blows = 0;
    while (low.she.alive() && blows < 10) {
      expect(land(low, 'swipe', 10).applied).toBe(true);
      blows++;
      back(low);
    }
    expect(blows).toBe(3);
    say(`1 ward: three throws ${a.map((r) => (r.applied ? 'lands' : 'is turned')).join(', ')}; the sword lowers it; thrown things stop at ${SORCERESS.bladeOnly}, then ${blows} blows of 10 kill her`);
  });

  it('2: before she has noticed him a throw lands and wakes her, and a stealth strike does not kill', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 12), { alert: false });
    expect(d.she.awareness()).toBe('unaware');
    const r = land(d, 'shuriken', 16);
    expect([r.applied, d.she.hp(), d.she.awareness(), d.she.debug().gone]).toEqual([true, SORCERESS.hp - 16, 'alert', true]);
    const q = duel(at(0, 0, 0), at(0, 0, 12), { alert: false });
    expect(q.she.canBeAssassinatedBy()).toBe(false);
    const s = land(q, 'assassination', 9999, { heavy: true });
    expect([s.applied, s.killed, q.she.alive(), q.she.awareness(), q.she.debug().ward]).toEqual([true, false, true, 'alert', 'down']);
    const l = duel(at(0, 0, 0), at(0, 0, 12), { alert: false });
    const v = land(l, 'swipe', 10);
    expect([v.killed, v.damage]).toEqual([false, SORCERESS.stealth]);
    say(`2 unaware: the throw lands, wakes her and warps her; a stealth strike takes ${s.damage}, a blow from hiding ${v.damage}, she lives`);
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
      let taken = false; // (her warning, taken back by that blow; her next spell begins as soon as she has warped away)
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
  it('6: the second sword blow in her opening warps her, a hider brings her to him, and she never leaves her ground', () => {
    let slips = 0;
    let far = 0;
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, 0), round(k, 9), { id: 360 + k });
      expect(d.until(() => d.she.debug().stillLeft > 0 && d.she.debug().act === 'none', 10)).toBe(true);
      expect(star(d).applied, 'a throw in her opening lands').toBe(true);
      expect(d.she.debug().gone, '… and does not move her').toBe(false);
      for (let n = 1; n < WARP.openingBlows; n++) {
        land(d, 'swipe', 10);
        d.until(() => false, 0.25);
        expect(d.she.debug().gone, 'not before the last').toBe(false);
      }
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

    // a light blow in her charge warps her, the charge runs on, and he still gets his opening
    let opened = 0;
    for (let k = 0; k < RUNS; k++) {
      const d = duel(at(0, 0, 0), round(k, 9), { id: 380 + k });
      expect(d.until(() => d.she.debug().act === 'charge' && d.she.debug().actT > 0.3, 10)).toBe(true);
      const casts = d.she.stats.casts.lights;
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
      expect(d.she.debug().ward, 'no throw, no ward').not.toBe('up');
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
    say(`6 warp: after ${WARP.openingBlows} blows in her opening ${slips} of ${RUNS}, ${(far / Math.max(1, slips)).toFixed(1)} m on average; to a hider ${hidden} of 5, never nearer than ${nearest.toFixed(1)} m, the soonest spell ${quiet.toFixed(2)} s after it; steps off her ground under heavy blows ${out}`);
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
        expect(d.she.view().telegraph, `${name}: a warning left`).toBeUndefined();
        const tells = d.tells().map((e) => e.p.duration as number);
        const back = tells.filter((s) => s === 0).length;
        if (warned) expect([tells[tells.length - 1], back], `${name}: taken back once`).toEqual([0, 1]);
        else expect(back, `${name}: nothing to take back`).toBe(0);
        expect(sq.turn!.current(), `${name}: the turn is free`).toBeNull();
        n++;
      }
    say(`8 ends: ${n} of 16 (${Object.keys(IN).join(', ')}; ${Object.keys(END).join(', ')}) leave nothing of hers`);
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
  it('10a: twenty throws in a row cost her 16 and no more; the next sword blow opens her to throws again', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9));
    let landed = 0;
    for (let k = 0; k < 20; k++) {
      const was = { ...d.she.pos };
      const r = star(d);
      if (r.applied) landed++;
      else expect([r.deflected, r.swordOnly, d.she.debug().gone, distXZ(was, d.she.pos)], `throw ${k + 1} is turned and does not move her`).toEqual([true, true, false, 0]);
      expect(d.she.hp()).toBeGreaterThanOrEqual(SORCERESS.bladeOnly);
      back(d);
      d.until(() => false, 0.1);
    }
    expect([landed, d.she.hp(), arrivals(d).length, d.she.debug().ward]).toEqual([2, SORCERESS.hp - 16, 2, 'up']);
    expect(land(d, 'swipe', 10).applied).toBe(true);
    expect(d.she.debug().ward).not.toBe('up');
    back(d);
    expect([star(d).applied, d.she.hp()]).toEqual([true, SORCERESS.hp - 34]);
    say(`10a twenty throws in a row: ${landed} land, ${SORCERESS.hp} to ${SORCERESS.hp - 16}, ${arrivals(d).length} warps with the blow and the throw after it`);
  });

  it('10b: thrown at every 0.3 s for 30 s she still gets a spell off at least every 6 s, and nothing leaves her within 0.5 s of arriving', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9));
    const t0 = d.w.sim.time;
    let next = 0;
    let last = t0;
    let longest = 0;
    let soonest = Infinity;
    let arrived = -Infinity;
    let inCharge = 0;
    let was = d.she.debug();
    let casts = d.she.stats.casts.lights + d.she.stats.casts.burst;
    while (ago(d, t0) < 30) {
      d.she.health.hp = d.she.health.max; // (the count is of her spells, not of her health)
      const now = d.she.debug();
      // (her ward is lowered, as his sword would, when a charge begins and when an opening is over: so throws keep landing in every charge)
      if ((now.act === 'charge' && was.act !== 'charge') || (now.act === 'none' && was.stillLeft > 0 && now.stillLeft <= 0)) d.she.ward.lower();
      if (ago(d, t0) >= next - 1e-9) {
        next += 0.3;
        if (star(d).applied && now.act === 'charge') inCharge++;
      }
      was = now;
      const gone = d.she.debug().gone;
      d.step();
      if (gone && !d.she.debug().gone) arrived = d.w.sim.time;
      const n = d.she.stats.casts.lights + d.she.stats.casts.burst;
      if (n === casts) continue;
      casts = n;
      longest = Math.max(longest, d.w.sim.time - last);
      last = d.w.sim.time;
      soonest = Math.min(soonest, last - arrived);
    }
    longest = Math.max(longest, d.w.sim.time - last);
    say(`10b thrown at every 0.3 s for 30 s: ${casts} spells, the longest wait ${longest.toFixed(2)} s, ${inCharge} throws landed in a charge, the soonest light ${soonest.toFixed(2)} s after she arrived`);
    expect(inCharge).toBeGreaterThan(4);
    expect(soonest).toBeGreaterThanOrEqual(WARP.afterChargeLater - 0.02);
    expect(longest).toBeLessThanOrEqual(6);
  });

  it('10c: twenty warps: in his picture, 4 m or more from him, 4 to 10 m from where she stood, 1.5 m or more inside her ground', () => {
    const own = [box3(-8, -5, -6.5, 8, 30, 6.5)];
    let [near, far, off] = [Infinity, 0, Infinity];
    for (let k = 0; k < 20; k++) {
      const d = duel(round(k, 10), at((k % 5) - 2, 0, (k % 3) - 1), { id: 420 + k, extra: { ground: own } });
      d.until(() => false, 0.6);
      const from = { ...d.she.pos };
      const sight = eye(d);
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
      // (she listens herself: a bot is not asked any more once its player is dead, and his last hit would go uncounted)
      const heard: EnemyMaker = (spawn, level, deps) => {
        const she = createSorceress(spawn, level, deps);
        const update = she.update.bind(she);
        let clock = -1;
        let sign = -Infinity;
        she.update = (ctx) => {
          if (clock < 0) {
            ctx.events.on('enemyTelegraph', (e) => {
              if (e.enemyId === she.id) sign = e.duration > 0 ? clock : -Infinity;
            });
            ctx.events.on('hit', (e) => {
              if (e.attackerId !== she.id) return;
              hits++;
              if (clock - sign < 0.5 - 2 * FIXED_DT) without++;
            });
          }
          clock = ctx.time;
          update(ctx);
        };
        return she;
      };
      const middle = (a: number[]) => {
        const b = [...a].sort((x, y) => x - y);
        return b.length ? (b[Math.floor((b.length - 1) / 2)] + b[Math.ceil((b.length - 1) / 2)]) / 2 : NaN;
      };
      for (const [name, bot] of [['decent', decentAgainstHer], ['ordinary', ordinary]] as const) {
        const r = Array.from({ length: 20 }, (_, k) => fight({ player: (q) => createPlayer({ ...q, maxHp: 5 }), enemy: heard, bot, size: 1, radius: 0, approach: 12, ground: 'flat', seed: 1 + k, vary: true, maxTime: 120 }));
        const won = r.filter((x) => x.won);
        say(`10d bench, ${name}, seeds 1 to 20, 3 shurikens, 5 hearts: wins ${won.length} of 20 (${r.filter((x) => x.died).length} deaths, the rest out of time), clear at the median ${middle(won.map((x) => x.clear)).toFixed(1)} s, hearts lost at the median ${middle(r.map((x) => x.pipsLost))}`);
      }
      say(`10d bench: ${hits} hits on him, ${without} without a warning of half a second`);
      expect(without).toBe(0);
    } finally {
      C.shurikenMax = had;
    }
  });

  it('11: on her balcony a throw from below moves her along it and does not call her down; after two her ward stands', () => {
    const d = duel({ ...COURT.start.court, y: 0 }, PERCH, { level: buildCourt(), extra: herSpawn(true) });
    d.until(() => false, 0.3);
    const ways: number[] = [];
    for (let k = 0; k < 2; k++) {
      const from = { ...d.she.pos };
      expect(star(d).applied).toBe(true);
      expect(d.she.debug().gone, `throw ${k + 1} warps her`).toBe(true);
      back(d);
      ways.push(distXZ(from, d.she.pos));
      expect(ways[k]).toBeGreaterThanOrEqual(SORCERESS.perchWarp.near - 0.01);
      expect(Math.abs(d.she.pos.y - PERCH.y)).toBeLessThanOrEqual(SORCERESS.perchWarp.level + 0.01);
      expect(d.w.sim.physics.groundHeight(d.she.pos.x, d.she.pos.z, d.she.pos.y + 0.1).solid, 'the balcony is under her').toBeTruthy();
      expect(d.she.debug().stage).toBe('perch');
    }
    expect([star(d).applied, d.she.hp(), d.she.debug().ward, d.she.debug().stage]).toEqual([false, SORCERESS.hp - 16, 'up', 'perch']);
    land(d, 'swipe', 10);
    expect(d.she.debug().stage, 'the blade does').toBe('down');
    expect(d.until(() => d.she.debug().stage === 'ground', 6)).toBe(true);
    say(`11 balcony: two throws move her ${ways.map((m) => m.toFixed(1)).join(' and ')} m along it, the third is turned, the blade brings her down`);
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
        for (const dmg of [10, 10, 10, 10, 10, 5, 5]) {
          expect(land(d, 'swipe', dmg).applied).toBe(true);
          expect(d.she.debug().gone).toBe(true);
          back(d);
          if (SORCERESS.hp - d.she.hp() <= SORCERESS.hp * BERSERK_RESPECT.share) continue;
          expect(d.she.debug().respect).toBe('away');
          expect(d.she.debug().ward, 'her ward does not come up for it').not.toBe('up');
          least = Math.min(least, distXZ(d.she.pos, d.w.player.pos));
        }
        while (inBerserk(d.w.player)) {
          expect(d.she.debug().act, 'no spell begins while it runs').toBe('none');
          d.step();
        }
        const end = d.w.sim.time;
        expect(d.until(() => d.she.debug().act !== 'none', 6), 'then she fights on').toBe(true);
        soonest = Math.min(soonest, ago(d, end));
      }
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
      return { spells: d.she.stats.casts.lights + d.she.stats.casts.burst, lights: d.she.stats.casts.lights, bursts: d.she.stats.casts.burst, warps: d.she.stats.slips.blows, hits };
    };
    const runner = count(false);
    const attacker = count(true);
    say(`13 Captain check (30 s): runner -> ${runner.spells} spells (${runner.lights} lights, ${runner.bursts} bursts); continuous attacker -> ${attacker.spells} spells (${attacker.lights} lights, ${attacker.bursts} bursts), ${attacker.warps} warps, ${attacker.hits} hits`);
    expect(runner.spells).toBeGreaterThanOrEqual(4);
    expect(attacker.spells).toBeGreaterThanOrEqual(runner.spells);
  });
});
