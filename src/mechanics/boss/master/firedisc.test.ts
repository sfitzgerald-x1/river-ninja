// THE SHOGUN's THROWN FIRE, ANNOUNCED (the user: "a small warning flame means it will burn right there, no flame means
// safe"): his three bolts, his fan and the blind ring publish a `groundTell` 'fireDisc' for every disc they will light —
// at its centre, with its radius, due when it lands — and settle each one once (lit just before its `fireZone` and ended
// just after it, or cancelled). MASTER_AI.fireDiscs.onlyAnnounced: fire burns where it was announced or nowhere.
import { afterEach, describe, expect, it } from 'vitest';
import type { HitInfo, InputState, Level, SimContext } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import type { Box3, Vec3 } from '../../../core/math';
import { distXZ } from '../../../core/math';
import type { Player } from '../../player';
import { aimedAt } from '../../ronin/bots';
import { deliverHit, makeHit } from '../../shared/damage';
import { yawToward } from '../../shared/targeting';
import { EMPRESS, SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight } from './bots';
import { MASTER_AI, type CastPattern } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, setupReal, templeHall, type Logged, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = {
  debugSetPhase(c: SimContext, p: number): void;
  debugStartAttack(k: string, c: SimContext): boolean;
  startFire(c: SimContext): void;
  disengage(c: SimContext): void;
  die(c: SimContext): void;
  state: string;
  fireCd: number;
  casts: number;
  huntAims: Vec3[] | null;
  bolts: { p: { alive(): boolean; view(): { pos: Vec3 } } }[];
  lastCtx: SimContext;
};
const priv = (w: World) => w.master as unknown as Priv;

const knobs = MASTER_AI as unknown as { fireDiscs: { announce: boolean; onlyAnnounced: boolean }; fireCoverageCap: number; boltSpread: number };
const saved = { ...knobs.fireDiscs, cap: knobs.fireCoverageCap, spread: knobs.boltSpread };
afterEach(() => {
  knobs.fireDiscs.announce = saved.announce;
  knobs.fireDiscs.onlyAnnounced = saved.onlyAnnounced;
  knobs.fireCoverageCap = saved.cap;
  knobs.boltSpread = saved.spread;
});

function until(w: World, pred: () => boolean, s: number): boolean {
  for (let i = 0; i < steps(s) && !pred(); i++) w.step();
  return pred();
}
/** Put the player somewhere (the real one through his own teleport). */
function put(w: World, p: Vec3): void {
  const real = w.player as unknown as { teleport?(to: Vec3, c: SimContext): void };
  if (real.teleport) real.teleport(p, w.ctx());
  else Object.assign(w.player.pos, p);
}
/** Phase 2, idle; him at (0, 0, 6), the player `playerAt` (a body that refuses every hit). */
function phase2(playerAt: Vec3, o: { level?: Level; real?: boolean } = {}): World {
  const w: World = (o.real ? setupReal : setup)(at(0, 0, -4), masterSpawn(at(0, 0, 6)), o.level ?? templeHall());
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  priv(w).debugSetPhase(w.ctx(), 2);
  until(w, () => priv(w).state === 'idle', 4);
  w.master.pos = at(0, 0, 6);
  put(w, playerAt);
  return w;
}
/** No bolt touches him: his body box is elsewhere (he is still seen and aimed at where he stands). */
function untouched(w: World): void {
  const far: Box3 = { min: at(900, 0, 900), max: at(900.7, 1.7, 900.7) };
  (w.player as unknown as { bounds: () => Box3 }).bounds = () => far;
}
function cast(w: World, pattern: CastPattern): void {
  priv(w).casts = MASTER_AI.cast.patterns.indexOf(pattern);
  priv(w).fireCd = 0;
  expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
}
/** A ring cast on six open floor points. */
const RING: Vec3[] = [at(-2, 0, -1), at(0, 0, -1), at(2, 0, -1), at(-2, 0, -6), at(0, 0, -6), at(2, 0, -6)];
function forceRing(w: World): void {
  priv(w).huntAims = RING.map((p) => ({ ...p }));
  priv(w).startFire(w.ctx());
  expect(priv(w).state).toBe('levitate');
}
/** The blind ring as the hunt casts it: the real player goes invisible and walks off; stops as the cast starts. */
function blindRing(): World {
  const w = setupReal(at(0, 0, -5));
  const p = w.player as unknown as Player;
  (p as unknown as { combat: { grantAbility(id: string): void } }).combat.grantAbility('phase');
  engage(w);
  for (let i = 0; i < 6; i++) w.step(scriptedInput([], [], [], yawToward(p.pos, w.master.pos)));
  w.step(aimedAt(p, w.master, [], ['ability3']));
  const walk: InputState = scriptedInput(['forward'], [], [], Math.PI / 2);
  const ring = () => !!priv(w).huntAims?.length && priv(w).state === 'levitate';
  for (let i = 0; i < 500 && !ring(); i++) w.step(i < 105 ? walk : emptyInput());
  expect(ring()).toBe(true);
  return w;
}

interface Disc {
  i: number;
  id: number;
  t: number;
  a: Vec3;
  radius: number;
  due: number;
}
const discs = (log: Logged[]): Disc[] =>
  log.flatMap((e, i) => (e.type === 'groundTell' && e.p.ownerId === MASTER_ID && e.p.kind === 'fireDisc' ? [{ i, id: e.p.tellId as number, t: e.time, a: e.p.a as Vec3, radius: e.p.radius as number, due: e.p.dangerStart as number }] : []));
const about = (log: Logged[], type: string, id: number) => log.filter((e) => e.type === type && e.p.ownerId === MASTER_ID && e.p.tellId === id);
const lit = (log: Logged[], id: number) => about(log, 'groundTellLit', id);
const cancelled = (log: Logged[], id: number) => about(log, 'groundTellCancel', id);
const open = (w: World) => discs(w.log).filter((d) => !lit(w.log, d.id).length && !cancelled(w.log, d.id).length).length;
const thrown = (w: World) => w.events('throw', (p) => p.ownerId === MASTER_ID).length;
const zones = (w: World) => w.events('fireZone', (p) => p.ownerId === MASTER_ID);
/** Every disc settled exactly once, an end for each lit one and for no other. */
function settledOnce(w: World): void {
  for (const d of discs(w.log)) {
    const n = lit(w.log, d.id).length;
    expect(n + cancelled(w.log, d.id).length, `tell ${d.id} settled`).toBe(1);
    expect(about(w.log, 'groundTellEnd', d.id).length, `tell ${d.id} ended`).toBe(n);
  }
}
/** Every fire of his stands on its own announcement: lit, `fireZone`, ended, in a row on one tick. */
function zonesAnnounced(w: World): number {
  const all = discs(w.log);
  let n = 0;
  w.log.forEach((e, i) => {
    if (e.type !== 'fireZone' || e.p.ownerId !== MASTER_ID) return;
    n++;
    const before = w.log[i - 1];
    const after = w.log[i + 1];
    expect(before.type).toBe('groundTellLit');
    expect(after?.type).toBe('groundTellEnd');
    expect(after.p.tellId).toBe(before.p.tellId);
    expect([before.time, after.time]).toEqual([e.time, e.time]);
    const d = all.find((x) => x.id === before.p.tellId);
    expect(d, 'a tell for this fire').toBeDefined();
    if (!d) return;
    expect(d.i).toBeLessThan(i);
    expect(distXZ(d.a, e.p.pos as Vec3)).toBeLessThanOrEqual(0.35);
    expect(e.p.radius).toBe(d.radius);
    expect(e.time, 'never before the announced time').toBeGreaterThanOrEqual(d.t + d.due - 1e-6);
  });
  return n;
}

describe('the Shogun\'s thrown fire is announced where it will burn', () => {
  for (const pattern of ['bolts', 'fan'] as const)
    it(`1. ${pattern}: every fire has its tell — same centre and radius, lit just before it, ended just after, on its tick`, () => {
      const w = phase2(at(0, 0, -1));
      untouched(w);
      cast(w, pattern);
      const n = pattern === 'fan' ? EMPRESS.fan.bolts : M.fire.bolts;
      expect(until(w, () => thrown(w) === n, 3)).toBe(true);
      put(w, at(0, 0, -10.5)); // (he walks off: a patch under his feet would be refused, his way out)
      expect(until(w, () => open(w) === 0, 3)).toBe(true);
      const lights = zonesAnnounced(w);
      console.log(`[disc] ${pattern}: ${discs(w.log).length} announced of ${n} thrown, ${lights} lit`);
      expect(lights).toBeGreaterThan(0);
      for (const d of discs(w.log)) expect(d.radius).toBe(pattern === 'fan' ? EMPRESS.fan.patchRadius : M.fire.patchRadius);
      settledOnce(w);
    }, 60_000);
  it('1. the blind ring: the same', () => {
    const w = blindRing();
    untouched(w);
    const n = priv(w).huntAims!.length;
    expect(until(w, () => thrown(w) >= n && open(w) === 0, 5)).toBe(true);
    const lights = zonesAnnounced(w);
    console.log(`[disc] ring: ${discs(w.log).length} announced of ${n} thrown, ${lights} lit`);
    expect(lights).toBeGreaterThan(0);
    settledOnce(w);
  }, 60_000);

  it('2. dangerStart is within 2 steps of the real landing, for a player at 2, 4 and 8 m', () => {
    for (const pattern of ['bolts', 'fan'] as const)
      for (const d of [2, 4, 8]) {
        const w = phase2(at(0, 0, 6 - d));
        untouched(w);
        cast(w, pattern);
        const n = pattern === 'fan' ? EMPRESS.fan.bolts : M.fire.bolts;
        expect(until(w, () => thrown(w) === n && open(w) === 0, 4)).toBe(true);
        let checked = 0;
        w.log.forEach((e, i) => {
          // (a bolt's tell is published right after its `throw`)
          const g = w.log[i + 1];
          if (e.type !== 'throw' || e.p.ownerId !== MASTER_ID || g?.type !== 'groundTell') return;
          const id = g.p.tellId as number;
          const due = e.time + (g.p.dangerStart as number);
          const impact = w.log.find((x) => x.type === 'projectileImpact' && x.p.projectileId === e.p.projectileId);
          const settle = [...lit(w.log, id), ...cancelled(w.log, id)][0];
          expect(impact, 'the bolt came down').toBeDefined();
          expect(g.p.duration).toBe(g.p.dangerStart);
          expect(g.p.startTime).toBeCloseTo(e.time, 9);
          console.log(`[disc] ${pattern} at ${d} m: due +${(g.p.dangerStart as number).toFixed(3)} s, down +${(impact!.time - e.time).toFixed(3)} s, settled +${(settle.time - e.time).toFixed(3)} s`);
          expect(Math.abs(impact!.time - due)).toBeLessThanOrEqual(2 * FIXED_DT + 1e-6);
          expect(Math.abs(settle.time - due)).toBeLessThanOrEqual(2 * FIXED_DT + 1e-6);
          checked++;
        });
        expect(checked).toBeGreaterThan(0);
      }
  }, 60_000);

  it('3. the ring: all its tells stand before its first bolt is thrown, each due when its own bolt lands', () => {
    const w = blindRing();
    untouched(w);
    const n = priv(w).huntAims!.length;
    expect(until(w, () => thrown(w) >= n && open(w) === 0, 5)).toBe(true);
    const first = w.log.findIndex((e) => e.type === 'throw' && e.p.ownerId === MASTER_ID);
    const all = discs(w.log);
    expect(all.length).toBeGreaterThanOrEqual(M.fire.bolts);
    for (const d of all) {
      expect(d.i).toBeLessThan(first);
      expect(d.t).toBe(all[0].t);
      const s = [...lit(w.log, d.id), ...cancelled(w.log, d.id)][0];
      console.log(`[disc] ring: due +${d.due.toFixed(3)} s, settled +${(s.time - d.t).toFixed(3)} s`);
      expect(Math.abs(s.time - (d.t + d.due))).toBeLessThanOrEqual(2 * FIXED_DT + 1e-6);
    }
  }, 60_000);

  it('4. by a tall pillar and over water: no tell, no fire (the same throw on open floor is announced)', () => {
    const run = (level: Level, playerAt: Vec3) => {
      knobs.boltSpread = 0; // (all three to one point)
      const w = phase2(playerAt, { level });
      untouched(w);
      cast(w, 'bolts');
      expect(until(w, () => thrown(w) === M.fire.bolts, 3)).toBe(true);
      w.run(1.2);
      return { tells: discs(w.log).length, fires: zones(w).length };
    };
    const bare = templeHall();
    bare.solids = bare.solids.filter((s) => s.tag !== 'pillar');
    const wet = templeHall();
    wet.rivers = [{ points: [{ x: -30, y: -4 }, { x: 30, y: -4 }], widths: [12, 12], surfaceY: [0.3, 0.3], flow: 0 }];
    expect(run(templeHall(), at(4, 0, -2.5))).toEqual({ tells: 0, fires: 0 });
    expect(run(bare, at(4, 0, -2.5)).tells).toBe(M.fire.bolts);
    expect(run(wet, at(0, 0, -2.5))).toEqual({ tells: 0, fires: 0 });
    expect(run(templeHall(), at(0, 0, -2.5)).tells).toBe(M.fire.bolts);
  }, 60_000);

  it('5. refused as it lands (the coverage cap): cancelled, never lit', () => {
    const w = phase2(at(0, 0, -1));
    untouched(w);
    knobs.fireCoverageCap = 0;
    cast(w, 'bolts');
    expect(until(w, () => thrown(w) === M.fire.bolts, 3)).toBe(true);
    put(w, at(0, 0, -10.5));
    expect(until(w, () => open(w) === 0, 3)).toBe(true);
    const all = discs(w.log);
    expect(all.length).toBe(M.fire.bolts);
    for (const d of all) expect([lit(w.log, d.id).length, cancelled(w.log, d.id).length]).toEqual([0, 1]);
    expect(zones(w).length).toBe(0);
    settledOnce(w);
  }, 60_000);

  describe('6. the cast, the phase or the fight ends with discs open: each settled once, on that tick', () => {
    const shurikens = (w: World) => {
      for (let i = 0; i < M.fire.breakShurikens; i++) deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'shuriken' as HitInfo['kind'], damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
      expect(priv(w).state).toBe('fall');
    };
    it('a ring broken in its charge: every disc cancelled', () => {
      const w = phase2(at(0, 0, -10));
      forceRing(w);
      expect(discs(w.log).length).toBe(RING.length);
      w.run(0.4);
      expect(open(w)).toBe(RING.length);
      shurikens(w);
      expect(open(w)).toBe(0);
      w.run(1.5);
      expect(discs(w.log).length).toBe(RING.length);
      expect(zones(w).length).toBe(0);
      settledOnce(w);
    }, 60_000);
    it('a ring broken in its volley: the bolts not thrown are called off, the thrown ones settle as they land', () => {
      const w = phase2(at(0, 0, -10));
      untouched(w);
      forceRing(w);
      expect(until(w, () => thrown(w) === 2, 3)).toBe(true);
      expect(open(w)).toBe(RING.length);
      shurikens(w);
      expect(open(w)).toBe(2);
      expect(until(w, () => open(w) === 0, 2)).toBe(true);
      expect(thrown(w)).toBe(2);
      zonesAnnounced(w);
      settledOnce(w);
    }, 60_000);

    const ends = ['his death', 'the player\'s death', 'stand-down', 'retire', 'the armour break'] as const;
    for (const what of ['bolts in the air', 'a ring charging'] as const)
      for (const end of ends)
        it(`${what}: ${end}`, () => {
          const w = phase2(at(0, 0, -4));
          untouched(w);
          const seen: { ev: string; open: number }[] = [];
          for (const ev of ['bossDisengaged', 'bossDefeated'] as const) w.sim.events.on(ev, () => seen.push({ ev, open: open(w) }));
          if (what === 'a ring charging') forceRing(w);
          else cast(w, 'bolts');
          expect(until(w, () => open(w) > 0, 3)).toBe(true);
          const before = open(w);
          const t = w.sim.time;
          if (end === 'his death') priv(w).die(w.ctx());
          else if (end === 'stand-down') priv(w).disengage(w.ctx());
          else if (end === 'retire') w.master.retire(w.ctx());
          else if (end === 'the armour break') priv(w).debugSetPhase(w.ctx(), 3);
          else {
            delete (w.player as unknown as { receiveHit?: unknown }).receiveHit; // (his own again: the blow kills)
            deliverHit(w.ctx(), w.player, makeHit(w.master, w.player, { kind: 'enemySlash', damage: 99, heavy: true, knockback: 0 }));
            expect(w.player.alive()).toBe(false);
          }
          expect(open(w)).toBe(0);
          for (const d of discs(w.log)) expect(cancelled(w.log, d.id).map((e) => e.time)).toEqual([t]);
          const n = discs(w.log).length;
          w.run(0.5);
          console.log(`[disc] ${what}, ${end}: ${before} open before · ${seen.map((s) => `${s.ev}:${s.open}`).join(' ') || 'the fight goes on'}`);
          if (end !== 'the armour break') expect(seen.length).toBeGreaterThan(0);
          for (const s of seen) expect(s.open, `${s.ev} published with discs open`).toBe(0);
          expect(discs(w.log).length).toBe(n);
          expect(zones(w).length).toBe(0);
          settledOnce(w);
        }, 60_000);
  });

  it('7. onlyAnnounced off: 20 s of a fight is the same step for step with the tells on and off, over 5 seeds', () => {
    knobs.fireDiscs.onlyAnnounced = false;
    let fires = 0;
    let tells = 0;
    const fight = (seed: number, announce: boolean): string[] => {
      knobs.fireDiscs.announce = announce;
      const rows: string[] = [];
      let k = 0;
      let mine = 0;
      masterFight('decent', seed, {
        maxTime: 20,
        onStep: (m, p) => {
          const b = m as unknown as Priv;
          if (k === 0) {
            b.lastCtx.events.on('fireZone', (e) => {
              if (e.ownerId !== m.id) return;
              fires++;
              rows.push(`fire ${JSON.stringify(e)}`);
            });
            b.lastCtx.events.on('groundTell', (e) => {
              if (e.ownerId === m.id && e.kind === 'fireDisc') mine++;
            });
            b.debugSetPhase(b.lastCtx, 2); // (his fire from the start)
          }
          // (and often: a cast whenever he is free on every second second)
          if (k % 120 === 119 && b.state === 'idle') b.debugStartAttack('fire', b.lastCtx);
          k++;
          rows.push(JSON.stringify([m.pos, m.hp(), b.state, p.pos, p.hp(), p.motor.mode]));
        },
      });
      if (announce) tells += mine;
      else expect(mine).toBe(0);
      return rows;
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      const on = fight(seed, true);
      const off = fight(seed, false);
      const first = on.findIndex((r, i) => r !== off[i]);
      console.log(`[disc] identity seed ${seed}: ${on.length} rows, first difference ${first}`);
      expect(first).toBe(-1);
      expect(on.length).toBe(off.length);
    }
    expect(fires).toBeGreaterThan(0);
    expect(tells).toBeGreaterThan(0);
  }, 300_000);

  /** The first bolt of a volley meets the player's body (`answer`: what his body says to it), who then steps off. */
  function meets(real: boolean, answer: object): { w: World; first: Disc } {
    const w = phase2(at(0, 0, -1), { real });
    let met = false;
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => {
      met = true;
      return answer;
    };
    cast(w, 'bolts');
    expect(until(w, () => met, 3)).toBe(true);
    put(w, at(0, 0, -10.5)); // (off the disc before it is judged: his way out)
    const first = discs(w.log)[0];
    expect(until(w, () => lit(w.log, first.id).length + cancelled(w.log, first.id).length > 0, 2)).toBe(true);
    return { w, first };
  }
  it('8. onlyAnnounced: a bolt that hits him, or that he evades, lights the announced point', () => {
    for (const [name, real, answer] of [
      ['hit', false, { applied: true, damage: 1, killed: false }],
      ['evaded', true, { applied: false, damage: 0, killed: false, evaded: true }],
    ] as const) {
      const { w, first } = meets(real, answer);
      const i = w.log.findIndex((e) => e.type === 'groundTellLit' && e.p.tellId === first.id);
      expect(i, name).toBeGreaterThan(0);
      expect(w.log[i + 1].type).toBe('fireZone');
      expect(distXZ(w.log[i + 1].p.pos as Vec3, first.a), name).toBeLessThan(1e-6);
      zonesAnnounced(w);
    }
  }, 60_000);
  it('8. a bolt that hits him on its way: its ground waits for the announced time; his stand-down or death in that wait calls it off', () => {
    for (const end of ['nothing', 'stand-down', 'his death'] as const) {
      const w = phase2(at(0, 0, -1));
      let met = false;
      (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ((met = true), { applied: true, damage: 1, killed: false });
      cast(w, 'bolts');
      expect(until(w, () => met, 3)).toBe(true);
      const first = discs(w.log)[0], hitAt = w.sim.time, due = first.t + first.due;
      put(w, at(0, 0, -10.5));
      w.step();
      expect(due - w.sim.time, 'it hit him before its time').toBeGreaterThan(FIXED_DT);
      expect([lit(w.log, first.id).length, cancelled(w.log, first.id).length]).toEqual([0, 0]);
      if (end === 'stand-down') priv(w).disengage(w.ctx());
      if (end === 'his death') priv(w).die(w.ctx());
      if (end !== 'nothing') expect(cancelled(w.log, first.id).map((e) => e.time)).toEqual([w.sim.time]);
      w.run(1.5);
      const l = lit(w.log, first.id);
      console.log(`[disc] hit on its way ${(due - hitAt).toFixed(3)} s early, then ${end}: ${l.length ? `lit ${(l[0].time - due).toFixed(3)} s after its time` : 'never lit'}`);
      expect(l.length).toBe(end === 'nothing' ? 1 : 0);
      if (end !== 'nothing') expect(zones(w).length).toBe(0);
      zonesAnnounced(w);
      settledOnce(w);
    }
  }, 60_000);
  it('8. (onlyAnnounced off: the bolt that hits him cancels its tell and burns, unannounced, where it stopped)', () => {
    knobs.fireDiscs.onlyAnnounced = false;
    const { w, first } = meets(false, { applied: true, damage: 1, killed: false });
    expect([lit(w.log, first.id).length, cancelled(w.log, first.id).length]).toEqual([0, 1]);
    const z = zones(w);
    expect(z.length).toBeGreaterThan(0);
    expect(distXZ(z[0].p.pos as Vec3, first.a)).toBeGreaterThan(0.35);
  }, 60_000);
  it('8. onlyAnnounced: a bolt he cuts lights nothing', () => {
    const w = phase2(at(0, 0, -1), { real: true });
    cast(w, 'bolts');
    // (the blade's own call, `cutShurikens`: between two updates of the bolt)
    for (let i = 0; i < steps(3); i++) {
      w.step();
      if (i % 4 === 3) for (const b of priv(w).bolts) (b.p as unknown as { cut(): void }).cut();
      if (thrown(w) === M.fire.bolts && open(w) === 0) break;
    }
    const all = discs(w.log);
    expect(all.length).toBe(M.fire.bolts);
    for (const d of all) expect([lit(w.log, d.id).length, cancelled(w.log, d.id).length]).toEqual([0, 1]);
    expect(zones(w).length).toBe(0);
    settledOnce(w);
  }, 60_000);

  it('announce off: nothing is published, and with onlyAnnounced nothing he throws burns', () => {
    knobs.fireDiscs.announce = false;
    const w = phase2(at(0, 0, -1));
    untouched(w);
    cast(w, 'bolts');
    expect(until(w, () => thrown(w) === M.fire.bolts, 3)).toBe(true);
    put(w, at(0, 0, -10.5));
    w.run(1.2);
    expect(discs(w.log).length).toBe(0);
    expect(zones(w).length).toBe(0);
  }, 60_000);
});
