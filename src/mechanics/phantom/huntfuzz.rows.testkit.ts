// THE TRUCE AND THE DEBT, BY PROPERTY: the driver and the rows of huntfuzz.test.ts (the full form: what is checked stands at its head)
// and huntfuzz.fast.test.ts (the short one), as functions that take the numbers. Test-only; nothing runs on import.
import { expect } from 'vitest';
import type { SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { at, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const STEPS = 2000;
// eight hunters in four groups round him (two pairs, a three, a single), all inside the ±90 m bounds, the glade at (0, 45)
const POSTS: [number, number, number, number][] = [
  [8, 0, 20, 0], [11, 0, 22, 0], [-9, 0, 18, 1], [-12, 0, 21, 1], [3, 0, 8, 2], [6, 0, 6, 2], [0, 0, 5, 2], [-20, 0, 30, 3],
];

interface Run {
  steps: number;
  violations: string[];
  counts: Record<string, number>;
}

function fuzz(seed: number, activation: boolean, named?: (n: number, c: SimContext, p: B, H: B[], t3: B) => void): Run {
  const rng = new Rng(seed * 2654435761 + 17);
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: POSTS.map(([x, y, z]) => at(x, y, z)) });
  const g0 = f.spawns[0].groupId;
  POSTS.forEach(([, , , g], i) => ((f.spawns[i] as B).groupId = g0 + g));
  const w = huntWorldReal(f.level, at(0, 0, 14), 0, { activation }) as B;
  const p = w.player as B;
  p.health.hp = p.health.max = 1e6;
  const H = w.hunters as B[];
  const third = { id: 99999, pos: at(40, 0, 40) } as B;
  const counts: Record<string, number> = {};
  const violations: string[] = [];
  const v = (s: string) => violations.length < 12 && violations.push(s);
  // the events, in order
  let latestUntil = -Infinity, restoredThisStep = 0, clearedThisStep = false;
  const lastTell = new Map<number, number>();
  w.sim.events.on('huntTruce' as never, (e: B) => {
    if ('held' in e) v(`'broken' carries held at ${w.sim.time.toFixed(3)}`);
    if (e.state === 'broken') latestUntil = Math.max(latestUntil, e.until);
    else restoredThisStep++;
  });
  w.sim.events.on('hunt' as never, (e: B) => {
    if (e.state === 'ended') {
      clearedThisStep = true;
      latestUntil = -Infinity;
    }
  });
  w.sim.events.on('playerDied' as never, () => {
    clearedThisStep = true;
    latestUntil = -Infinity;
  });
  w.sim.events.on('enemyTelegraph', (e: B) => lastTell.set(e.enemyId, w.sim.time));
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId !== p.id || e.damage <= 0 || e.attackerId === 99999) return; // (the driver's own 'his death')
    const t0 = lastTell.get(e.attackerId);
    if (t0 === undefined || w.sim.time - t0 < 0.8 - 1e-6) v(`a cut on him at ${w.sim.time.toFixed(3)} by #${e.attackerId} without its full telegraph`);
  });
  // THE CONTROLLER, checked at the end of each of its own steps
  let wrapped: B = null, prevBroken = false, prevOwed: B = null, prevBy: B = null, prevTold = false;
  const check = (ctl: B) => {
    const t = ctl.clock, owed = ctl.owed, broken = ctl.truceBroken(t);
    const expected = t < latestUntil - 1e-9 || !!owed;
    if (broken !== expected) v(`step ${t.toFixed(3)}: broken ${broken} but (t < until ${latestUntil.toFixed(3)} || debt ${!!owed}) is ${expected}`);
    if (restoredThisStep) {
      if (restoredThisStep > 1) v(`two 'restored' in one step at ${t.toFixed(3)}`);
      if (!prevBroken || broken) v(`'restored' at ${t.toFixed(3)} not on a broken→clear step (was ${prevBroken}, now ${broken})`);
      if (owed) v(`'restored' while a debt is outstanding at ${t.toFixed(3)}`);
      if (clearedThisStep) v(`'restored' on a step the hunt ended or he died (${t.toFixed(3)})`);
      counts.restored = (counts.restored ?? 0) + 1;
    } else if (prevBroken && !broken && !clearedThisStep) v(`the truce came back at ${t.toFixed(3)} without 'restored'`);
    // the debt's life
    if (prevOwed && owed !== prevOwed) {
      if (!clearedThisStep) {
        const holderGone = !prevBy.huntLiving() || prevBy.huntRole() === 'asleep';
        const anyAwake = H.some((h) => h.huntLiving() && h.huntRole() !== 'asleep');
        const told = prevTold || prevOwed.told, end = prevBy.huntStrikeEnd();
        if (owed) {
          // (the stricter rule) a debt moves when its holder died or slept untold, or its TOLD strike ended without its cut
          // and without his hit ('other': a third party's hit, a blocked landing, …)
          if (!holderGone && !(told && end === 'other')) v(`debt moved from #${prevBy.id} (alive, awake, strike end ${end}) at ${t.toFixed(3)}`);
          counts.transferred = (counts.transferred ?? 0) + 1;
          if (told) counts.toldPassed = (counts.toldPassed ?? 0) + 1;
        } else if (told) {
          if (end !== 'cut' && end !== 'his' && anyAwake) v(`a told debt dropped at ${t.toFixed(3)} (its strike ended '${end}') with a member awake to answer`);
          counts.discharged = (counts.discharged ?? 0) + 1;
        }
        else if (anyAwake && holderGone) v(`debt dropped at ${t.toFixed(3)} with a member still awake to answer`);
        else if (!holderGone) v(`debt dropped untold at ${t.toFixed(3)}, its holder #${prevBy.id} still awake`);
        else counts.droppedNoneLeft = (counts.droppedNoneLeft ?? 0) + 1;
      } else counts.clearedByEnd = (counts.clearedByEnd ?? 0) + 1;
    }
    if (owed && owed !== prevOwed) counts.debts = (counts.debts ?? 0) + 1;
    prevBroken = broken;
    prevOwed = owed;
    prevBy = owed ? owed.by : null;
    prevTold = owed ? owed.told : false;
    restoredThisStep = 0;
    clearedThisStep = false;
  };
  // HIS ACTIONS, inside his own update (as his blade's hits are); projectiles name a source
  let src = 1_000_000, outside = -1, n = 0;
  const keep = p.update.bind(p);
  const pick = (list: B[]) => (list.length ? list[rng.int(0, list.length - 1)] : null);
  const blow = (c: SimContext, h: B, kind: string, dmg: number, by: B = p, sourceId?: number) => {
    if (!h) return;
    const hit = makeHit(by, h, { kind: kind as never, damage: dmg, knockback: 0 }) as B;
    if (sourceId !== undefined) hit.sourceId = sourceId;
    deliverHit(c, h, hit);
    counts[kind] = (counts[kind] ?? 0) + 1;
  };
  p.update = (c: SimContext) => {
    keep(c);
    if (named) return named(n, c, p, H, third);
    if (!p.alive()) return;
    if (outside >= 0) {
      if (n - outside > 90) {
        Object.assign(p.pos, { x: 0, y: p.pos.y, z: 14 });
        outside = -1;
      }
      return;
    }
    if (rng.next() > 0.06) return;
    const living = H.filter((h) => h.huntLiving());
    const asleep = living.filter((h) => h.huntRole() === 'asleep');
    const awake = living.filter((h) => h.huntRole() !== 'asleep');
    const ctl = w.ctl() as B;
    const r = rng.int(0, 13);
    if (r <= 1) blow(c, pick(living), 'swipe', rng.int(4, 40));
    else if (r === 2) blow(c, pick(living), 'shuriken', rng.int(8, 16), p, src++);
    else if (r === 3) blow(c, pick(living), 'fire', 18, p, src++);
    else if (r === 4) {
      // a SPLASH: 1–3 sleepers on one tick, the same source (of the same or of different groups)
      const s = src++, k = rng.int(1, 3);
      for (let i = 0; i < k; i++) blow(c, pick(asleep), 'fire', rng.next() < 0.6 ? 40 : 18, p, s);
    } else if (r === 5) blow(c, pick(asleep), 'assassination', 999);
    else if (r === 6) blow(c, pick(living), 'enemyArrow', rng.int(4, 40), third);
    else if (r === 7) blow(c, pick(living.filter((h) => h.huntStandingAt(c.time))), 'swipe', rng.int(8, 40));
    else if (r === 8 && ctl?.owed && !ctl.owed.told) blow(c, ctl.owed.by, 'swipe', 999); // (the answerer, by him)
    else if (r === 9 && ctl?.owed) blow(c, ctl.owed.by, 'enemyArrow', rng.next() < 0.5 ? 999 : 6, third); // (a third party, on the answerer told or untold: killing it, or a light hit that cancels its tell)
    else if (r === 10 && rng.next() < 0.3) {
      // HIS LEAVING (the hunt ends LEFT after 1 s outside), or a WAKE FROM OUTSIDE the bounds
      Object.assign(p.pos, { x: 0, y: p.pos.y, z: 95 });
      outside = n;
      if (rng.next() < 0.5) blow(c, pick(asleep.filter((h) => Math.hypot(h.pos.x, h.pos.z - 95) < 24)), 'swipe', 8);
    } else if (r === 11 && n > STEPS * 0.8 && rng.next() < 0.05) deliverHit(c, p, makeHit(third, p, { kind: 'enemySlash' as never, damage: 2e6, knockback: 0 })); // (his death)
    else if (r >= 12) blow(c, pick(awake), 'swipe', rng.int(4, 20));
  };
  for (; n < STEPS; n++) {
    w.step(scriptedInput());
    const ctl = w.ctl() as B;
    if (ctl && !wrapped) {
      wrapped = ctl;
      const st = ctl.step.bind(ctl);
      ctl.step = (c: SimContext) => {
        st(c);
        check(ctl);
      };
    }
  }
  return { steps: n, violations, counts };
}

/** seeds 1 … `seeds`, STEPS steps each. `seen`: counts that must not be 0 (else the driver has tested nothing) */
export function driver(o: { seeds: number; activation: (seed: number) => boolean; seen?: readonly string[] }): void {
  const total: Record<string, number> = {};
  const bad: string[] = [];
  for (let s = 1; s <= o.seeds; s++) {
    const r = fuzz(s, o.activation(s));
    for (const [k, x] of Object.entries(r.counts)) total[k] = (total[k] ?? 0) + x;
    for (const x of r.violations) bad.push(`seed ${s}: ${x}`);
  }
  console.log(`[fuzz] ${o.seeds} seeds × ${STEPS} steps · ${JSON.stringify(total)} · violations ${bad.length}${bad.length ? ': ' + bad.slice(0, 8).join(' | ') : ''}`);
  expect(bad).toEqual([]);
  for (const k of o.seen ?? []) expect(total[k] ?? 0, k).toBeGreaterThan(0);
}
/** the reviewer's two splash cases */
export function splashCases(activation: boolean): void {
  const go = (sameGroup: boolean) =>
    fuzz(7, activation, (n, c, p, H, _t) => {
      if (n !== 30) return;
      // (a) H[0] and H[1] are a pair: killed together; (b) H[0] (pair 0, its mate H[1] killed first by a silent kill) and H[2]
      // (pair 1, mate H[3] alive)
      if (!sameGroup) deliverHit(c, H[1], makeHit(p, H[1], { kind: 'assassination' as never, damage: 999, knockback: 0 }));
      const s = 7_000_000;
      for (const h of sameGroup ? [H[0], H[1]] : [H[0], H[2]]) {
        const hit = makeHit(p, h, { kind: 'fire' as never, damage: 36, knockback: 0 }) as B;
        hit.sourceId = s;
        deliverHit(c, h, hit);
      }
    });
  const a = go(true), b = go(false);
  console.log(`[fuzz splash] (a) same group: ${JSON.stringify(a.counts)} · violations ${a.violations.length}${a.violations.length ? ': ' + a.violations.join(' | ') : ''} · (b) different groups: ${JSON.stringify(b.counts)} · violations ${b.violations.length}${b.violations.length ? ': ' + b.violations.join(' | ') : ''}`);
  expect(a.violations).toEqual([]);
  expect(b.violations).toEqual([]);
  expect(a.counts.debts ?? 0).toBe(0);
  expect(b.counts.debts ?? 0).toBe(1);
}
