// THE SHARED FIGHTER (fighter.ts): the real player with the game's camera against one real white assassin on open ground.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { alertOn, at, flatLevel, setupReal, solid, spawn } from '../phantom/testkit';
import { decentBot, hintFor } from './bench';
import { beforeBlow, EYE_GUARD, everyStrike, fighterBot, GameEye, onLaunch, onSeenLeap, senseFor, viewOf, type Notice, type StrikeLog, type StrikeNow } from './fighter';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Enclosed ±18 m arena keeping `decentBot` inside the white's 24 m leash (Captain 09038429; #894 leash-stretch). */
const arenaLevel = () =>
  flatLevel([
    { ...solid(box3(-19, -1, -19, -18, 5, 19)), climbable: false },
    { ...solid(box3(18, -1, -19, 19, 5, 19)), climbable: false },
    { ...solid(box3(-19, -1, -19, 19, 5, -18)), climbable: false },
    { ...solid(box3(-19, -1, 18, 19, 5, 19)), climbable: false },
  ]);

function fight(seed: number, o: { notice?: Notice; miss?: number; old?: boolean; seconds?: number }) {
  const a = seed * 2.399963;
  const w = setupReal([spawn(921, at(Math.sin(a) * 9, 0, Math.cos(a) * 9), a + Math.PI, 'phantom', { groupId: 9 })], at(0, 0.01, 0), o.old ? arenaLevel() : flatLevel()) as B;
  const p = w.player, q = w.phantoms[0];
  p.health.max = p.health.hp = 999;
  q.health.max = q.health.hp = 9999; // (it goes on striking)
  w.run(0.2);
  alertOn(w, q);
  const eye = new GameEye(w.sim.physics, p, 0);
  const bot = fighterBot({ eye, seed, physics: w.sim.physics, view: viewOf(w.phantoms), ...(o.notice ? { notice: o.notice } : {}), miss: o.miss ?? 0 });
  const old = decentBot(hintFor())(new Rng(seed));
  let seen = w.log.length, hits = 0;
  const portals: number[] = [], rolls: number[] = [];
  for (let n = 0; n < (o.seconds ?? 30) / FIXED_DT; n++) {
    const events = w.log.slice(seen);
    seen = w.log.length;
    for (const e of events) {
      if (e.type === 'dodge' && e.p.id === p.id) rolls.push(e.time);
      if (e.type === 'teleport' && e.p.phase === 'appear') portals.push(e.time);
      if (e.type === 'hit' && e.p.targetId === p.id && e.p.damage > 0) hits++;
    }
    const s = senseFor(w.sim, p, w.phantoms, events);
    const inp: InputState = o.old ? old(s) : eye.see(bot.decide(s));
    w.step(inp);
  }
  return { strikes: bot.strikes as StrikeLog[], portals, rolls, hits, far: eye.farthest };
}
const SEEDS = [1, 2, 3, 4, 5, 6];
const landed = (seeds: number[], notice: Notice) => { const all = seeds.flatMap((seed) => fight(seed, { notice }).strikes.filter((k) => k.kind === 'portal')); return { n: all.length, hit: all.filter((k) => k.hitAt !== null).length, all }; };

describe('the shared fighter', () => {
  it('answers every strike out of a portal 0.25 s ± 0.04 after its warning, with the camera at its own distance', () => {
    let n = 0;
    for (const seed of SEEDS) {
      const r = fight(seed, {});
      const p = r.strikes.filter((k) => k.kind === 'portal');
      n += p.length;
      for (const k of p.slice(0, -1)) {
        expect(k.askedAt).not.toBeNull();
        expect(k.askedAt! - k.shownAt).toBeGreaterThanOrEqual(0.21 - 1e-6);
        expect(k.askedAt! - k.shownAt).toBeLessThanOrEqual(0.29 + 2 * FIXED_DT);
      }
      expect(r.far).toBeGreaterThan(4);
      expect(r.far).toBeLessThanOrEqual(EYE_GUARD);
    }
    expect(n).toBeGreaterThan(10);
  });

  it('decentBot never answers one (why this file exists)', () => {
    for (const seed of SEEDS) {
      const r = fight(seed, { old: true });
      expect(r.portals.length).toBeGreaterThan(1);
      for (const t of r.portals) expect(r.rolls.filter((x) => x > t && x < t + 0.8)).toEqual([]);
    }
  });

  it('`miss` is the share he never answers; the dice are the same whatever model runs', () => {
    expect(fight(3, { miss: 1 }).strikes.every((k) => k.askedAt === null)).toBe(true);
    const us = (notice: Notice) => { const out: number[] = []; let last = -1; fight(2, { notice: (s) => { if (s.shownAt !== last) { last = s.shownAt; out.push(s.u); } return notice(s); } }); return out; };
    const a = us(everyStrike), b = us(() => null);
    const n = Math.min(a.length, b.length);
    expect(n).toBeGreaterThan(1);
    expect(a.slice(0, n)).toEqual(b.slice(0, n));
  });

  it('asks the model on every step a strike is open, and tells it when the leap launches and the cut lands', () => {
    const calls = new Map<number, StrikeNow[]>();
    const r = fight(4, { notice: (s) => { calls.set(s.shownAt, [...(calls.get(s.shownAt) ?? []), s]); return null; } });
    const one = [...calls.values()].find((c) => c[0].kind === 'portal')!;
    expect(one.length).toBeGreaterThan(40); // (0.8 s of steps)
    expect(one[0].launchesAt! - one[0].shownAt).toBeCloseTo(0.5, 5);
    expect(one[0].landsAt - one[0].shownAt).toBeCloseTo(0.8, 5);
    expect(one[0].arrival).not.toBeNull();
    expect(one[one.length - 1].enemy.presence).toBeGreaterThan(one[0].enemy.presence); // (the body fades in)
    // each strike that lands on him says why
    for (const k of r.strikes.filter((q) => q.hitAt !== null)) expect(k.why).toBe('no roll');
    expect(r.strikes.some((q) => q.hitAt !== null)).toBe(true);
  });

  it('a roll 0.25 s after the warning is too early for a portal strike; 0.25 s after the leap it saves him more often than not', () => {
    const early = landed(SEEDS, everyStrike), late = landed(SEEDS, onLaunch);
    expect(early.hit / early.n).toBeGreaterThan(0.6);
    expect(new Set(early.all.filter((k) => k.why).map((k) => k.why))).toEqual(new Set(['too early']));
    expect(late.hit / late.n).toBeLessThan(0.5);
  });

  it('onSeenLeap: seen at once he answers as onLaunch does, never before the leap; unseen, never', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const all = fight(seed, { notice: onSeenLeap(() => true) }).strikes.filter((k) => k.kind === 'portal' && k.askedAt !== null);
      expect(all.length).toBeGreaterThan(0);
      for (const k of all) { expect(k.askedAt! - k.shownAt).toBeGreaterThanOrEqual(0.5 + 0.21 - 1e-6); expect(k.askedAt! - k.shownAt).toBeLessThanOrEqual(0.5 + 0.29 + 2 * FIXED_DT); }
      expect(fight(seed, { notice: onSeenLeap(() => false) }).strikes.every((k) => k.askedAt === null)).toBe(true);
    }
    // (comes into view 0.1 s after the leap: the clock runs from there)
    const late = onSeenLeap((q) => q.t >= q.launchesAt! + 0.1), q = { id: 1, kind: 'portal', shownAt: 0, launchesAt: 0.5, landsAt: 0.8, u: 0.5 } as StrikeNow;
    expect(late({ ...q, t: 0.55 })).toBeNull();
    expect(late({ ...q, t: 0.6 })!.at).toBeCloseTo(0.85, 6);
    expect(late({ ...q, t: 0.7 })!.at).toBeCloseTo(0.85, 6);
  });

  it('beforeBlow: he waits, and against a lone white hardly a portal strike lands', () => {
    const r = landed(SEEDS, beforeBlow());
    expect(r.n).toBeGreaterThan(10);
    expect(r.hit / r.n).toBeLessThan(0.15);
    for (const k of r.all) if (k.askedAt !== null) expect(k.askedAt - k.shownAt).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });

  it('a wind-up from afar is answered when `windupWithin` takes it in, and `blowAt` says when it arrives', () => {
    const w = setupReal([], at(0, 0.01, 0), flatLevel()) as B;
    const far = { ...w.player.view(), id: 77, kind: 'ninja', anim: 'idle', pos: at(0, 0, 8) } as B;
    const go = (o: object) => {
      const seen: StrikeNow[] = [];
      const bot = fighterBot({ eye: new GameEye(w.sim.physics, w.player, 0), seed: 1, miss: 0, physics: w.sim.physics, view: () => far, notice: (s) => { seen.push(s); return null; }, ...o });
      for (let k = 0; k < 6; k++) {
        const s = { ...senseFor(w.sim, w.player, [], k === 2 ? [{ type: 'enemyTelegraph', p: { enemyId: 77, duration: 0.75, kind: 'rush' }, time: 1 + k / 60 }] as B : []), t: 1 + k / 60 };
        bot.decide({ ...s, enemies: [{ ...far, anim: k < 2 ? 'idle' : 'windup' }] });
      }
      return seen;
    };
    expect(go({})).toEqual([]);
    expect(go({ windupWithin: (v: B) => (v.id === 78 ? 12 : 3.2) })).toEqual([]);
    const s = go({ windupWithin: (v: B) => (v.id === 77 ? 12 : 3.2) });
    expect(s.length).toBe(4);
    expect(s[0].landsAt - s[0].shownAt).toBeCloseTo(0.75, 5);
    const c = go({ windupWithin: 12, blowAt: (q: B) => q.shownAt + q.duration + (q.distance - 1) / 26 });
    expect(c[0].landsAt - c[0].shownAt).toBeCloseTo(0.75 + 7 / 26, 5);
  });

  it('a camera left behind fails the run', () => {
    const w = setupReal([], at(0, 0.01, 0), flatLevel()) as B;
    const eye = new GameEye(w.sim.physics, w.player, 0);
    eye.see(null);
    Object.assign(w.player.pos, at(50, 0.01, 0));
    if (w.player.body?.pos) Object.assign(w.player.body.pos, at(50, 0.01, 0));
    expect(w.player.pos.x).toBe(50);
    expect(() => eye.see(emptyInput())).toThrow('CAMERA GUARD');
  });

  it('(report) what the reaction buys against portal strikes', () => {
    const tally = (notice: Notice | undefined, miss: number) => {
      const all = SEEDS.flatMap((seed) => fight(seed, { ...(notice ? { notice } : {}), miss }).strikes.filter((k) => k.kind === 'portal'));
      const why: Record<string, number> = {};
      for (const k of all) if (k.why) why[k.why] = (why[k.why] ?? 0) + 1;
      return `${all.filter((k) => k.hitAt !== null).length} of ${all.length} landed ${JSON.stringify(why)}`;
    };
    console.log(`FIGHTER 0.25 s after the warning, none missed: ${tally(undefined, 0)}`);
    console.log(`FIGHTER 0.25 s after the warning, one in five missed: ${tally(undefined, 0.2)}`);
    console.log(`FIGHTER 0.25 s after the LAUNCH's own cue (0.5 s in): ${tally(onLaunch, 0)}`);
    console.log(`FIGHTER timed, 0.15 s before it lands: ${tally((s) => ({ at: s.landsAt - 0.15, way: 'in' }), 0)}`);
    console.log(`FIGHTER no roll at all: ${tally(() => null, 0)}`);
  });
});
