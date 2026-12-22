// THE SNARE (on as shipped, HUNT_SNARE.on; the Mechanics Lead's design for the user's "punish simply running through the bamboo"):
// against a sprinter OFF the trails a striker due a telegraph strings a chain across his committed line; crossing it taut
// at sprint pace on the ground, not rolling, feet below knee height, trips him (no damage); a jump, a roll, a stop or a
// slower pace answers it; never on a trail; one a wave; the cut after a landed trip lands no sooner than 1.4 s after it.
// Real player, the fixture field.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Action } from '../../core/contract';
import { HUNT_SNARE, HuntGround } from './hunt';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 300_000;
const S0 = { ...HUNT_SNARE };
afterEach(() => Object.assign(HUNT_SNARE, S0));

type Bot = 'nododge' | 'jump' | 'run' | 'roll';
interface Out { staged?: number; snareHits: number; snares: number; trips: number; tripAt: number[]; litAt: number[]; tellAt: number[]; pips: number; died: boolean; cutAfterTrip: number[]; violations: number }

/** A straight sprint north along x = `x` (off the trail at x 0 when |x| > 2.5), the given answer to each chain. */
function sprint(bot: Bot, x: number, seed: number, opt: { mercyBefore?: boolean; recross?: boolean } = {}): Out {
  const f = huntField();
  const w = huntWorldReal(f.level, at(x + (seed - 2) * 0.4, 0, -95), 0, { activation: true }) as B;
  const p = w.player as B;
  const hp0 = p.hp();
  const o: Out = { snareHits: 0, snares: 0, trips: 0, tripAt: [], litAt: [], tellAt: [], pips: 0, died: false, cutAfterTrip: [], violations: 0 };
  const chains = new Map<string, { t0: number; danger: number }>(); // ownerId/tellId → its tell
  const answers: { at: number; what: 'jump' | 'dodge' | 'slow'; until?: number }[] = [];
  w.sim.events.on('groundTell', (e: B) => {
    if (e.kind !== 'chain') return;
    chains.set(`${e.ownerId}/${e.tellId}`, { t0: w.sim.time, danger: e.dangerStart });
    o.tellAt.push(w.sim.time);
    const taut = w.sim.time + e.dangerStart;
    if (bot === 'jump') answers.push({ at: taut - 0.2, what: 'jump' });
    if (bot === 'roll') answers.push({ at: taut - 0.25, what: 'dodge' });
    if (bot === 'run') answers.push({ at: w.sim.time, what: 'slow', until: taut + HUNT_SNARE.litFor + 0.1 });
    if (opt.mercyBefore) mercyAt = taut - 0.5; // (0.5 s before he crosses: his mercy frames, 0.8 s, cover the crossing)
  });
  let mercyAt = -1;
  w.sim.events.on('groundTellLit', (e: B) => {
    const c = chains.get(`${e.ownerId}/${e.tellId}`);
    if (c) o.litAt.push(w.sim.time);
  });
  const snarers = new Set<number>();
  w.sim.events.on('groundTell', (e: B) => e.kind === 'chain' && snarers.add(e.ownerId));
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId !== p.id || !(e.damage > 0)) return;
    if (snarers.has(e.attackerId) && Math.abs(w.sim.time - (o.litAt[o.litAt.length - 1] ?? -99)) < HUNT_SNARE.litFor + 0.05) {
      o.snareHits++; // (C1: the trip is a hit — counted apart from the cuts after it)
      return;
    }
    const tr = o.tripAt[o.tripAt.length - 1];
    if (tr !== undefined && w.sim.time - tr < 3) o.cutAfterTrip.push(w.sim.time - tr);
  });
  let trips0 = 0, recrossed = false;
  for (let n = 0; n < Math.round(30 / FIXED_DT) && p.alive() && p.pos.z < 95; n++) {
    const t = w.sim.time;
    const down: Action[] = ['forward'];
    const pressed: Action[] = [];
    const slow = answers.some((a) => a.what === 'slow' && t >= a.at && t <= (a.until ?? a.at));
    if (!slow) down.push('sprint');
    const ai = answers.findIndex((a) => a.what !== 'slow' && a.at <= t && a.at > t - 0.05);
    if (ai >= 0) {
      pressed.push(answers[ai].what as Action);
      if (answers[ai].what === 'jump') down.push('jump');
      answers.splice(ai, 1);
    }
    if (mercyAt > 0 && t >= mercyAt) {
      // his MERCY FRAMES as a landed cut leaves them (PLAYER.hurtInvuln, 0.8 s) — set directly, so he keeps his sprint (a
      // real cut's stagger would itself stop him below sprint pace and hide what is tested)
      mercyAt = -1;
      p.health.invuln = 0.8;
      o.staged = 1;
    }
    w.step(scriptedInput(down, pressed, [], 0));
    const c = w.ctl();
    // (at most once) tripped: he is carried back over the still-taut chain twice more — no second trip, no second hit
    if (opt.recross && c && c.stats.trips === 1 && !recrossed) {
      recrossed = true;
      for (let k = 0; k < 4; k++) {
        p.pos.z += k % 2 ? 1.2 : -1.2;
        w.step(scriptedInput(['forward', 'sprint'], [], [], 0));
      }
    }
    if (c && c.stats.trips > trips0) {
      trips0 = c.stats.trips;
      o.tripAt.push(w.sim.time);
      // a trip without its full warning: no chain lit at or before it, or lit less than the cut's warning after its tell
      const lit = o.litAt[o.litAt.length - 1], tell = o.tellAt[o.tellAt.length - 1];
      if (lit === undefined || tell === undefined || lit - tell < 0.8 - 1e-6) o.violations++;
    }
  }
  const c = w.ctl();
  o.snares = c?.stats.snares ?? 0;
  o.trips = c?.stats.trips ?? 0;
  o.pips = hp0 - p.hp();
  o.died = !p.alive();
  return o;
}

describe('THE SNARE: the chain may cross a trail only at ≥ 30° to it (the Lead\'s ruling (b))', () => {
  it('on the fixture\'s trail (x 0, running north): along it refused, at 20° refused, at 45° and 90° allowed; in the clearing refused; off it allowed', () => {
    const f = huntField();
    const g = new HuntGround(f.level, f.hunt);
    const dir = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180), z: Math.cos((deg * Math.PI) / 180) });
    const ok = (x: number, z: number, deg: number) => g.crossingOk(x, z, dir(deg).x, dir(deg).z, HUNT_SNARE.crossDeg);
    expect(ok(0, -40, 0)).toBe(false);
    expect(ok(0, -40, 20)).toBe(false);
    expect(ok(0, -40, 45)).toBe(true);
    expect(ok(0, -40, 90)).toBe(true);
    expect(ok(0, 0, 90)).toBe(false); // (the clearing)
    expect(ok(20, -40, 0)).toBe(true);
  });
});

describe('THE CHAIN: strung only against a sprinter off the trails; tripped only if unanswered; never without its warning', () => {
  for (const bot of ['nododge', 'jump', 'run', 'roll'] as Bot[])
    it(`a sprint off the trail (x 20), ${bot === 'nododge' ? 'never answering' : `answering each chain by ${bot === 'run' ? 'dropping to a run' : `a ${bot}`}`}: chains strung, ${bot === 'nododge' ? 'tripped' : 'never tripped'}; 0 violations`, () => {
      HUNT_SNARE.on = true;
      const outs = [1, 2, 3].map((s) => sprint(bot, 20, s));
      for (const o of outs) console.log(`[snare ${bot}] snares ${o.snares}, trips ${o.trips}, pips ${o.pips}${o.died ? ' DIED' : ''}, cuts after a trip ${o.cutAfterTrip.map((x) => x.toFixed(2)).join(' ') || '-'}, violations ${o.violations}`);
      expect(outs.reduce((s, o) => s + o.snares, 0)).toBeGreaterThan(0);
      for (const o of outs) expect(o.violations).toBe(0);
      for (const o of outs) for (const d of o.cutAfterTrip) expect(d).toBeGreaterThanOrEqual(1.4 - FIXED_DT - 1e-9);
      if (bot === 'nododge') {
        expect(outs.reduce((s, o) => s + o.trips, 0)).toBeGreaterThan(0);
        for (const o of outs) expect(o.snareHits).toBe(o.trips); // (C1: every trip is a 1-pip hit)
      }
      else expect(outs.reduce((s, o) => s + o.trips, 0)).toBe(0);
    }, BACKSTOP);
  it('(#479) a player in his MERCY frames is not floored by a chain: inside his 0.8 s mercy frames (as a landed cut leaves them) he crosses the taut chain at a sprint — its hit is refused, no knock-down', () => {
    HUNT_SNARE.on = true;
    const outs = [1, 2, 3].map((s) => sprint('nododge', 20, s, { mercyBefore: true }));
    for (const o of outs) console.log(`[snare mercy] staged cut applied ${o.staged ?? 0}, chains ${o.snares}, chain hits ${o.snareHits}, trips ${o.trips}`);
    expect(outs.some((o) => (o.staged ?? 0) > 0)).toBe(true);
    for (const o of outs) if (o.staged) {
      expect(o.snareHits).toBe(0);
      expect(o.trips).toBe(0);
    }
  }, BACKSTOP);
  it('(#479) a chain trips him AT MOST ONCE: carried back across it while it is still taut, no second trip and no second hit', () => {
    HUNT_SNARE.on = true;
    const outs = [1, 2, 3].map((s) => sprint('nododge', 20, s, { recross: true }));
    for (const o of outs) console.log(`[snare once] chains ${o.snares}, chain hits ${o.snareHits}, trips ${o.trips}`);
    expect(outs.reduce((s, o) => s + o.trips, 0)).toBeGreaterThan(0);
    for (const o of outs) {
      expect(o.trips).toBeLessThanOrEqual(o.snares);
      expect(o.snareHits).toBe(o.trips);
    }
  }, BACKSTOP);
  it('the re-arm cap (rearm 30): no second chain within 30 s whatever the wave; off (0): one a wave', () => {
    const f = huntField();
    const w = huntWorldReal(f.level, at(20, 0, -80), 0, { activation: true }) as B;
    for (let n = 0; n < 5; n++) w.step(scriptedInput());
    const c = w.ctl() as B;
    HUNT_SNARE.on = true;
    c.active = true;
    c.phase = 'wave';
    c.clock = 100;
    for (const rearm of [0, 30]) {
      HUNT_SNARE.rearm = rearm;
      c.snareAt = -Infinity;
      c.snareWave = -1;
      c.clock = 100;
      expect(c.snareOk()).toBe(true);
      c.noteSnare();
      expect(c.snareOk()).toBe(false);
      c.stats.waves++; // (the next wave)
      c.clock = 129.9;
      expect(c.snareOk()).toBe(rearm === 0);
      c.clock = 130;
      expect(c.snareOk()).toBe(true);
    }
  }, BACKSTOP);
  it('a sprint ON the trail (x 0): no chain is ever strung', () => {
    HUNT_SNARE.on = true;
    const o = sprint('nododge', 0, 2);
    console.log(`[snare trail] snares ${o.snares}, trips ${o.trips}`);
    expect(o.snares).toBe(0);
  }, BACKSTOP);
  it('AS SHIPPED, nothing set: on, at 1 pip, one a wave — a sprinter off the trails meets a chain', () => {
    expect({ on: HUNT_SNARE.on, damage: HUNT_SNARE.damage, rearm: HUNT_SNARE.rearm }).toEqual({ on: true, damage: 1, rearm: 0 });
    const o = sprint('nododge', 20, 2);
    console.log(`[snare shipped] snares ${o.snares}, trips ${o.trips}, pips ${o.pips}`);
    expect(o.snares).toBeGreaterThan(0);
  }, BACKSTOP);

  it('A LEVEL WITH NO HUNT is unchanged by it: the same assassins as ordinary ambushers, every view and event identical with it on and off, no chain', () => {
    const run = (on: boolean) => {
      HUNT_SNARE.on = on;
      const f = huntField();
      delete f.level.hunts;
      const w = huntWorldReal(f.level, at(20, 0, -95), 0, { activation: true }) as B;
      w.player.health.hp = w.player.health.max = 1e6;
      const frames: string[] = [];
      for (let n = 0; n < 1200; n++) {
        w.step(scriptedInput(['forward', 'sprint'], [], [], w.player.pos.z > 90 ? Math.PI : w.player.pos.z < -90 ? 0 : w.player.vel.z < 0 ? Math.PI : 0));
        frames.push(traceOf(w.hunters));
      }
      const count = (t: string, q: (e: B) => boolean = () => true) => w.log.filter((e: B) => e.type === t && q(e.p)).length;
      return { frames, log: JSON.stringify(w.log), chains: count('groundTell', (e) => e.kind === 'chain'), tells: count('enemyTelegraph'), hunts: count('hunt') };
    };
    const on = run(true), off = run(false);
    console.log(`[snare no hunt] tells ${on.tells}, chains ${on.chains}, hunt events ${on.hunts}`);
    expect(on.tells).toBeGreaterThan(0); // (the assassins did act)
    expect(on.hunts).toBe(0);
    expect(on.chains).toBe(0);
    expect(on.frames).toEqual(off.frames);
    expect(on.log).toBe(off.log);
  }, BACKSTOP);

  it('switched off (HUNT_SNARE.on false): no chain, no trip (the hunt without it)', () => {
    HUNT_SNARE.on = false;
    const o = sprint('nododge', 20, 2);
    console.log(`[snare off] snares ${o.snares}, trips ${o.trips}, pips ${o.pips}`);
    expect(o.snares).toBe(0);
    expect(o.trips).toBe(0);
  }, BACKSTOP);
});

export type { Vec3 };
