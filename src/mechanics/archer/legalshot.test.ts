// THE LEGAL-SHOT RULE (#467; the lead's final ruling): MOVEMENT IS MAIN's, EXACTLY; the rule may only ADD A DRAW — through
// the one path (tryShoot → tryDraw, every gate unchanged) — at THREE decision points, and main resumes from wherever it stands:
//   (i)   at any step of a retreat whose current point has NO line of fire to him (one started draw per retreat; `seen`
//         replaced by knowsHim — it turns to aim): the alley's east-end hang;
//   (ii)  cornered, beyond its jab's own reach (cornered.test);
//   (iii) a lookout that sees him again in its watch dwell (and the village watchtower's policy pin);
// (A retreat blocked by another body stands as main does: a stated limit, pinned identical to main below.)
// LEGAL_SHOT.on = false IS MAIN (proved here against main 02b1f6aa's recorded table, fixture by fixture), so every named case
// and every fuzz fixture is run both ways in the same test: the rule against main.
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import MAIN_FUZZ from './legalshot.fuzz.main.json';
import { components } from '../../game/registry';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, ARCHER_SHARED, LEGAL_SHOT } from './archer';
import { SHOTS_SHARED } from './shots';
/** the archer module's own sources (for the shared-state enumeration) */
const SOURCES = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
import { PRESSURE, PRESSURE_SHARED, READ_ONLY, slotHolders, turnsInUse } from './pressure';
import { box3 } from '../../core/math';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid } from './testkit';

type A = { id: number; role: string; shot: string; pos: Vec3 };
type Legal = { legalDraws: { beforeRetreat: number; cornered: number; dwell: number } };
/** Hold the (stub) player at `p` every step (a body hanging from a ledge does not move). */
const holdAt = (w: ReturnType<typeof arena>, p: Vec3) => {
  Object.assign(w.player.pos, p);
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
};
let JOURNEY1: Level | null = null;
const journey1 = (): Level => (JOURNEY1 ??= buildJourney(1));
afterEach(() => {
  LEGAL_SHOT.on = true;
  PRESSURE.k = K0;
});
const K0 = PRESSURE.k;
/** THE FULL SERIALIZED STATE of an archer: every own field (sorted), plain data in full (objects, arrays, Maps, Sets, to
 *  depth 4), class instances by name; not compared: the step's shared context, the shared dependencies, the rule's own
 *  meter (legalDraws), listener handles and test-installed wrappers. A refused attempt must leave it exactly main's. */
const STATE_SKIP = new Set(['lastCtx', 'deps', 'legalDraws', 'unlisten', 'planRetreat']);
function serState(v: unknown, d = 0): string {
  if (v === null || v === undefined || typeof v !== 'object') return typeof v === 'number' ? String(v) : JSON.stringify(v) ?? 'undefined';
  if (d > 4) return '…';
  if (Array.isArray(v)) return `[${v.map((x) => serState(x, d + 1)).join(',')}]`;
  if (v instanceof Map) return `Map[${[...v].map(([k, x]) => `${serState(k, d + 1)}:${serState(x, d + 1)}`).join(',')}]`;
  if (v instanceof Set) return `Set[${[...v].map((x) => serState(x, d + 1)).join(',')}]`;
  if (Object.getPrototypeOf(v) !== Object.prototype) {
    const id = (v as { id?: unknown }).id;
    return typeof id === 'number' ? `#${id}` : `<${(v as object).constructor?.name}>`;
  }
  return `{${Object.keys(v).sort().map((k) => `${k}:${serState((v as Record<string, unknown>)[k], d + 1)}`).join(',')}}`;
}
function archerState(x: unknown): string {
  const o = x as Record<string, unknown>;
  return Object.keys(o).sort().filter((k) => !STATE_SKIP.has(k) && typeof o[k] !== 'function').map((k) => `${k}=${serState(o[k])}`).join(';');
}
/** NOT COMPARED, BY NAME (core's, not the archer module's): PhysicsWorld's per-query scratch — the ray scratch `bRay`,
 *  `hit`, `hitBest`, `raySolid` (castInto writes each before returning; raycast / lineOfSight read only what that call
 *  wrote), `under` (groundUnder's result, written by each call), and `zoneOut` / `zoneMarks` / `zoneStamp`
 *  (zoneCandidates: a fresh stamp per call, marks compared against it, `zoneOut`'s first n entries written before they are
 *  read). None is read across calls, so a refused attempt's queries cannot change a later answer.
 *  EVERY MODULE-LEVEL STRUCTURE of the archer module (its non-test, non-kit sources), found in the sources themselves so a
 *  new one cannot be forgotten, and how each is held to main's: COMPARED (serialized below, per world), or EXEMPT by name
 *  with the reason. legalshot's 'the shared state is enumerated' test fails on any declaration not in this table. */
const SHARED_TABLE: Record<string, string> = {
  // compared, every step, with main's
  AUTHORED_TRIGGERS: 'compared', VOLLEYS: 'compared', GROUP_READ: 'compared', LIVE_ARCHERS: 'compared', loggedDuplicates: 'compared',
  ARROWS: 'compared', ACTORS: 'compared', books: 'compared', READ_ONLY: 'compared',
  // never written at run time (constants / tuning / the test switches)
  SUPPORTED: 'exempt: a constant set, never written', TRUNK_FOOT: 'exempt: a constant footprint, never written',
  ARCHER_AI: 'exempt: tuning, never written by the archer', LEGAL_SHOT: 'exempt: the switch under test', ARROW: 'exempt: tuning, never written',
  PRESSURE: 'exempt: tuning (tests set k)', PRESSURE_SWITCH: 'exempt: a test switch, never written by the archer',
  ARCHER_SHARED: 'exempt: this registry itself', PRESSURE_SHARED: 'exempt: this registry itself', SHOTS_SHARED: 'exempt: this registry itself',
  // scratch, overwritten by every query and never read across calls
  WALK_GT: 'exempt: groundTop\'s scratch result — walkLen writes it by each sample\'s groundTop call and reads it at once, before the next sample; nothing reads it across calls',
};
function sharedState(w: ReturnType<typeof arena>): string {
  const phys = w.sim.physics as unknown as object;
  const A = ARCHER_SHARED as Record<string, WeakMap<object, unknown>>;
  const recs = (PRESSURE_SHARED.ARROWS.get(w.sim.physics) ?? []).map((r) => `${r.target}:${serState(r.shooter)}:${r.proj.alive()}:${r.proj.isStuck?.() ?? false}`);
  const actorsSeen = (PRESSURE_SHARED.ACTORS.get(w.sim.physics) ?? []).map((a) => (a as { id: number }).id);
  const ctx0 = (w.archers[0] as unknown as { lastCtx?: object }).lastCtx;
  const gr = ctx0 ? A.GROUP_READ.get(ctx0) as { time: number; groups: Map<number, boolean> } | undefined : undefined;
  const squads = new Set(w.archers.map((x) => (x as unknown as { squad: object | null }).squad).filter((x): x is object => !!x));
  const own = (o: unknown) => (o && typeof o === 'object' ? `{${Object.keys(o).sort().map((k) => `${k}:${serState((o as Record<string, unknown>)[k], 1)}`).join(',')}}` : String(o));
  return [
    `ARROWS=[${recs.join(',')}]`,
    `ACTORS=[${actorsSeen.join(',')}]`,
    `VOLLEYS=${serState(A.VOLLEYS.get(phys))}`,
    `GROUP_READ=${gr ? `${gr.time}:${serState(gr.groups)}` : '-'}`,
    `LIVE_ARCHERS=${serState(A.LIVE_ARCHERS.get(phys))}`,
    `loggedDuplicates=${serState(A.loggedDuplicates.get(phys))}`,
    `AUTHORED_TRIGGERS=${serState((A.AUTHORED_TRIGGERS.get(w.ctx().level as unknown as object) as unknown[] | undefined)?.length)}`,
    `books=${[...squads].map((q) => own(SHOTS_SHARED.books.get(q as never))).join('|')}`,
    `squads=${[...squads].map((q) => own(q)).join('|')}`,
    `READ_ONLY=${READ_ONLY.on}`,
  ].join(';');
}
/** the first field two serialized states differ in (for the failure message) */
function stateDiff(x: string, y: string): string {
  const a = x.split(/[;|]/), b = y.split(/[;|]/);
  const out: string[] = [];
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < 4; i++) if (a[i] !== b[i]) out.push(`${a[i]?.slice(0, 140)} · main ${b[i]?.slice(0, 140)}`);
  return out.join(' ‖ ');
}

describe("(i) the alley: #124 and a player hanging from the east wall's south end — it draws before its blind retreat", () => {
  for (const x of [-35.9, -35.8, -35.7, -35.6, -35.5])
    it(x > -35.55
      ? `hang at x ${x} (feet 17.68, z −92.41; journey seed 1): head only, no line of fire to his chest from its post — a STATED LIMIT: no arrow, exactly main`
      : `hang at x ${x} (feet 17.68, z −92.41; journey seed 1): an arrow within 2 s (main: none — it retreats out of sight)`, { timeout: 120_000 }, () => {
      const run = (rule: boolean) => {
        LEGAL_SHOT.on = rule;
        const L = journey1(); // (built once per file: each run's Sim reads it; nothing here writes it)
        const s124 = L.spawns.enemies.find((e) => e.id === 124)!;
        const hang = { x, y: 17.68, z: -92.41 };
        const w = arena([{ ...s124 }], { ...hang }, { level: L, player: 'stub' });
        const a = w.archers[0] as unknown as A & Legal;
        holdAt(w, hang);
        w.step();
        w.alertAll();
        const t0 = w.sim.time;
        w.run(4, w.input(), () => holdAt(w, hang));
        return { rel: w.releases(124).map((e) => e.time - t0), legal: a.legalDraws.beforeRetreat };
      };
      const on = run(true), off = run(false);
      console.log(`[legalshot] (i) hang x ${x}: releases +${on.rel.map((t) => t.toFixed(2)).join(', +') || '—'} (draws before a blind retreat ${on.legal}); main +${off.rel.map((t) => t.toFixed(2)).join(', +') || '—'}`);
      if (x > -35.55) {
        expect(on.legal, 'no legal shot: head only').toBe(0);
        expect(on.rel, 'exactly main').toEqual(off.rel);
        return;
      }
      expect(on.rel.length, 'an arrow').toBeGreaterThan(0);
      expect(on.rel[0], 'within 2 s').toBeLessThanOrEqual(2.0);
    });
});

describe('a stated limit, pinned IDENTICAL TO MAIN: a retreat blocked by another body stands as main does', () => {
  it('a 1.1 m corridor, a sentry of another group standing in it behind the archer, him 5 m in front: it stands in its blocked retreat (≈ 2.3 s) until the body moves — no draw, exactly main', { timeout: 120_000 }, () => {
    const run = (rule: boolean) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel([solid(box3(-0.75, 0, -12, -0.55, 3, 2)), solid(box3(0.55, 0, -12, 0.75, 3, 2))]);
      const w = arena([archerSpawn(10, at(0, 0, 0), 0), bladeSpawn(20, at(0, 0, -1.2), 0, { groupId: 9 })], at(0, 0, 5), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A & Legal & { notice(c: unknown, p: Vec3, r: string): void };
      w.run(0.05);
      a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (the archer alone: the sentry stays unaware at its post)
      const trace: string[] = [];
      let stillRetreat = 0, worstStill = 0;
      let anchor = { ...a.pos };
      w.run(4, w.input(), () => {
        holdAt(w, { x: 0, y: 0, z: 5 });
        trace.push(`${a.role}/${a.shot}@${a.pos.x.toFixed(4)},${a.pos.z.toFixed(4)}`);
        if (a.role !== 'retreat' || Math.hypot(a.pos.x - anchor.x, a.pos.z - anchor.z) > 0.25) {
          anchor = { ...a.pos };
          stillRetreat = 0;
        } else stillRetreat += 1 / 60;
        worstStill = Math.max(worstStill, stillRetreat);
      });
      return { trace: trace.join(';'), worstStill, rel: w.releases(10).length };
    };
    const on = run(true), off = run(false);
    console.log(`[legalshot] blocked retreat (a stated limit): stands ${on.worstStill.toFixed(2)} s in its blocked retreat, ${on.rel} releases · main ${off.worstStill.toFixed(2)} s, ${off.rel}; identical to main ${on.trace === off.trace}`);
    expect(off.worstStill, '(the fixture: main stands in a blocked retreat)').toBeGreaterThan(1);
    expect(on.trace, 'per step identical to main').toBe(off.trace);
  });
});

describe("knowsHim rests on the archer's OWN sight, never on a relay (the archer reviewer's blocker on 20b76d2c)", () => {
  type R = A & Legal & { notice(c: unknown, p: Vec3, r: string): void; seen: boolean };
  /** every draw it starts: the time since ITS OWN last sighting of him (Infinity: never seen) */
  const watchDraws = (w: ReturnType<typeof arena>, a: R) => {
    let lastOwn = -Infinity;
    const draws: { t: number; sinceOwn: number }[] = [];
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === a.id && e.kind === 'shoot') draws.push({ t: w.sim.time, sinceOwn: a.seen ? 0 : w.sim.time - lastOwn });
    });
    return { draws, step: () => { if (a.seen) lastOwn = w.sim.time; } };
  };
  const perch = () => flatLevel([solid(box3(-2.1, 0, -12.5, 2.1, 1.9, 1.6)), solid(box3(-0.45, 1.9, -2.5, 1.6, 4.5, -2.35)), solid(box3(-0.7, 1.9, 0.6, -0.55, 4.5, 3.5))]);
  for (const relayAt of [0.4, 0.5, 1])
    it(`the perch, facing away, a silent real player at (0.45, 0, 4.5) it has never seen: an old relay ahead, then a corrected relay of him at +${relayAt} s — no draw at a player it never saw`, { timeout: 120_000 }, () => {
      const w = arena([archerSpawn(10, at(0, 1.9, 0), Math.PI)], at(0.45, 0.001, 4.5), { level: perch(), player: 'real' });
      const a = w.archers[0] as unknown as R;
      const m = watchDraws(w, a);
      w.step();
      m.step();
      a.notice(w.ctx(), at(0, 0, -25), 'group');
      const t0 = w.sim.time;
      let relayed = false, everSeen = a.seen;
      w.run(6, w.input(), () => {
        if (!relayed && w.sim.time - t0 >= relayAt - 1e-9) {
          a.notice(w.ctx(), { ...w.player.pos }, 'group');
          relayed = true;
        }
        m.step();
        everSeen ||= a.seen;
        (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
      });
      const unseen = m.draws.filter((d) => d.sinceOwn > ARCHER_AI.knowsHimFor + 1e-9);
      console.log(`[legalshot] relay at +${relayAt} s: draws ${m.draws.length} (${m.draws.map((d) => `${d.t.toFixed(2)}:${d.sinceOwn === Infinity ? 'never seen' : d.sinceOwn.toFixed(2)}`).join(', ')}), ever seen ${everSeen}, legal ${JSON.stringify(a.legalDraws)}`);
      expect(unseen, 'no draw without its own sight within knowsHimFor').toEqual([]);
    });
  it('the perch, facing away: it sees him on its top ahead, he drops behind it (its own sight ends), cooldown held 0.6 s; then a relay of him on EVERY step for 1 s: no draw resting on a relay', { timeout: 120_000 }, () => {
    const ahead = { x: -1.2, y: 1.901, z: -5 }, behind = { x: 0.45, y: 0.001, z: 4.5 };
    const w = arena([archerSpawn(10, at(0, 1.9, 0), Math.PI)], at(ahead.x, ahead.y, ahead.z), { level: perch(), player: 'stub' });
    const a = w.archers[0] as unknown as R & { cooldown: number; role: string; knowsHim(c: unknown): boolean };
    const m = watchDraws(w, a);
    let lastOwn = -Infinity, knowsOnRelay = 0, relaySteps = 0;
    w.step();
    w.alertAll();
    w.run(0.3, w.input(), () => { holdAt(w, ahead); m.step(); if (a.seen) lastOwn = w.sim.time; });
    const sawIt = lastOwn > -Infinity;
    const tBehind = w.sim.time;
    let relayFrom = -1;
    const roles: string[] = [];
    w.run(3, w.input(), () => {
      holdAt(w, behind);
      m.step();
      if (a.seen) lastOwn = w.sim.time;
      if (relayFrom < 0) {
        a.cooldown = Math.max(a.cooldown, 0.2);
        if (w.sim.time - lastOwn >= 0.6) relayFrom = w.sim.time;
      } else if (w.sim.time - relayFrom <= 1) {
        a.notice(w.ctx(), { ...behind }, 'group');
        if (roles[roles.length - 1] !== a.role) roles.push(a.role);
        // the precondition itself, read right after the relay: it may hold only on its own sight within knowsHimFor
        if (w.sim.time - lastOwn > ARCHER_AI.knowsHimFor + 1e-9) {
          relaySteps++;
          if (a.knowsHim(w.ctx())) knowsOnRelay++;
        }
      }
    });
    const onRelay = m.draws.filter((d) => relayFrom >= 0 && d.t >= relayFrom && d.t <= relayFrom + 1 && d.sinceOwn > ARCHER_AI.knowsHimFor + 1e-9);
    console.log(`[legalshot] relays every step once its own sight is 0.6 s old: saw him first ${sawIt}; behind at ${tBehind.toFixed(2)} s, relays from ${relayFrom.toFixed(2)} s (roles ${roles.join(' → ')}); knowsHim true on ${knowsOnRelay} of ${relaySteps} relay steps with its own sight stale; draws ${m.draws.map((d) => `${d.t.toFixed(2)}:${d.sinceOwn === Infinity ? 'never' : d.sinceOwn.toFixed(2)}`).join(', ') || 'none'}`);
    expect(sawIt, '(the fixture: it saw him first)').toBe(true);
    expect(relayFrom, '(the fixture: its own sight went 0.6 s stale)').toBeGreaterThan(0);
    expect(relaySteps, '(the fixture: relays land while its own sight is stale)').toBeGreaterThan(0);
    expect(knowsOnRelay, 'a relay never makes knowsHim hold').toBe(0);
    expect(onRelay, 'no draw resting on a relay').toEqual([]);
  });
});

/** an engaged boss of fort 7 that never attacks: the fort's volley is live */
class EngagedFort {
  id = 990; kind = 'shogun' as const; faction = 'enemy' as const; pos = at(60, 0, 60); vel = at(0, 0, 0); yaw = 0;
  alive() { return true; } hp() { return 100; } maxHp() { return 100; } awareness() { return 'alert' as const; }
  receiveHit() { return NO_HIT; } update() {} notice() {}
  bossInfo() { return { name: 'External fort engagement', fortId: 7, engaged: true, phase: 1, boss: 'banditKing' as const }; }
  holdsAllies() { return false; } bounds() { return box3(59.5, 0, 59.5, 60.5, 2.4, 60.5); }
  view() { return { id: this.id, kind: this.kind, pos: { ...this.pos }, vel: { ...this.vel }, yaw: 0, anim: 'idle', hp: 100, maxHp: 100, grounded: true, height: 2.4 }; }
}

describe('the clause acts ONLY on a draw that has actually started, and a refused attempt leaves NO trace (the archer reviewer\'s fort-bid blocker on 20b76d2c; Sol\'s stale-bid finding on dc027563)', () => {
  type F = A & Legal & { fleeDrew: boolean; retreatTo: Vec3 | null; retire(c: unknown): void; cooldown: number };
  /** the reviewer's fixture: post 10 of fort 7 on the third-freeze perch (its fort's volley live: an engaged boss that never
   *  attacks), two field bows of other groups (2, 3: taking the budget's two turns), him still at (0.45, 0, 4.5).
   *  `sol`: Sol's repro on dc027563 — field bow 4 (group 4) at (0, 0, 22), its cooldown 25.5/60 s; after 25 steps bow 3
   *  is retired and he moves to (0.45, 0, 9). Per step: every archer's role / shot / position and the turns in use. */
  const run = (rule: boolean, sol: boolean, freeAt = -1) => {
    LEGAL_SHOT.on = rule;
    const L = flatLevel([solid(box3(-2.1, 0, -12.5, 2.1, 1.9, 1.6)), solid(box3(-0.45, 1.9, -2.5, 1.6, 4.5, -2.35)), solid(box3(-0.7, 1.9, 0.6, -0.55, 4.5, 3.5))]);
    const spawns = [archerSpawn(10, at(0, 1.9, 0), Math.atan2(0.45, 4.5), { fortId: 7 }), archerSpawn(2, at(-18, 0, 14), Math.atan2(18.45, -9.5), { groupId: 2 }), archerSpawn(3, at(18, 0, 14), Math.atan2(-17.55, -9.5), { groupId: 3 })];
    if (sol) spawns.push(archerSpawn(4, at(0, 0, 22), Math.atan2(0.45, 9 - 22), { groupId: 4 }));
    const w = arena(spawns, at(0.45, 0.001, 4.5), { level: L, player: 'real' });
    w.sim.add(new EngagedFort() as unknown as Parameters<typeof w.sim.add>[0]);
    w.step();
    w.alertAll();
    const a = w.archers.find((x) => x.id === 10) as unknown as F;
    const b3 = w.archers.find((x) => x.id === 3) as unknown as F;
    if (sol) (w.archers.find((x) => x.id === 4) as unknown as F).cooldown = 25.5 / 60;
    const trace: string[] = [], bad: string[] = [];
    let old = 0, k = 0, started = 0;
    let him = { x: 0.45, y: 0.001, z: 4.5 };
    w.run(sol ? 3 : 10, w.input(), () => {
      k++;
      if (k === freeAt || (sol && k === 25)) b3.retire(w.ctx());
      if (sol && k === 25) {
        him = { x: 0.45, y: 0.001, z: 9 };
        holdAt(w, him);
      }
      (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
      const now = a.legalDraws?.beforeRetreat ?? 0;
      if (now > old) {
        started++;
        if (a.shot !== 'draw') bad.push(`${w.sim.time.toFixed(3)} counted with shot ${a.shot}, role ${a.role}`);
      }
      old = now;
      const all = w.archers.map((x) => `${x.id}:${(x as unknown as A).role}/${(x as unknown as A).shot}@${x.pos.x.toFixed(4)},${x.pos.y.toFixed(4)},${x.pos.z.toFixed(4)}`).join(' ');
      trace.push(`${w.sim.time.toFixed(3)} [${observe(w, () => slotHolders(w.ctx().physics, w.player.id)).sort((p, q) => p - q).join(',')}] ${all}`);
    });
    return { trace, bad, started, rel: w.releases(10).length };
  };
  const firstDiff = (x: string[], y: string[]) => x.findIndex((t, i) => t !== y[i]);
  it('the reviewer\'s fixture, its fort\'s volley live: the post does not use the clause — every archer and the turns in use per step IDENTICAL TO MAIN', { timeout: 120_000 }, () => {
    const on = run(true, false), off = run(false, false);
    const d = firstDiff(on.trace, off.trace);
    console.log(`[legalshot] fort post, volley live: counted ${on.started}, releases ${on.rel} (main ${off.rel}); first step differing from main ${d}${d >= 0 ? `: ${on.trace[d]} · main ${off.trace[d]}` : ''}`);
    expect(on.bad, 'counted only on a started draw').toEqual([]);
    expect(d, 'per step identical to main').toBe(-1);
  });
  it('the same with a turn freed at step 25 (bow 3 retired): still IDENTICAL TO MAIN per step — the post keeps its fort\'s order', { timeout: 120_000 }, () => {
    const on = run(true, false, 25), off = run(false, false, 25);
    const d = firstDiff(on.trace, off.trace);
    console.log(`[legalshot] fort post, a turn freed: counted ${on.started}, releases ${on.rel} (main ${off.rel}); first step differing from main ${d}`);
    expect(on.bad, 'counted only on a started draw').toEqual([]);
    expect(d, 'per step identical to main').toBe(-1);
  });
  it("Sol's repro on dc027563: field bow 4 added; after 25 steps bow 3 retired and he moves to (0.45, 0, 9) — bow 4 takes the free turn as on main: the turns in use and every archer's role per step IDENTICAL TO MAIN", { timeout: 120_000 }, () => {
    const on = run(true, true), off = run(false, true);
    const d = firstDiff(on.trace, off.trace);
    console.log(`[legalshot] Sol's stale bid: first step differing from main ${d}${d >= 0 ? `: ${on.trace[d]} · main ${off.trace[d]}` : ''}; at 0.450 s: ${on.trace.find((t) => t.startsWith('0.450')) ?? '—'}`);
    expect(d, 'per step identical to main (turns in use, every role)').toBe(-1);
  });
});

describe("a refused attempt leaves NO trace: the archer's FULL state equals main's (Sol on #467 @ 2dc9b271)", () => {
  /** cornered.test's tower: the archer on a 1.2 × 1.2 m top 3 m high, him on a platform of the same height `D` m away */
  const tower = (D: number, shrine: boolean) => {
    const solids = [solid(box3(-0.6, 0, -0.6, 0.6, 3, 0.6)), solid(box3(-1.5, 0, D - 0.5, 1.5, 3, D + 0.5))];
    const L: Level = flatLevel(solids);
    if (shrine) L.checkpoints = [{ id: 1, pos: { x: 0, y: 3, z: D }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    return L;
  };
  /** the same script on the switch on and off; every step's full state compared until a draw of the rule's own starts */
  const lockstep = (script: (rule: boolean) => { w: ReturnType<typeof arena>; steps: (k: number) => boolean }) => {
    const states: string[][] = [[], []];
    for (const rule of [false, true]) {
      LEGAL_SHOT.on = rule;
      const { w, steps } = script(rule);
      for (let k = 0; steps(k); k++) {
        LEGAL_SHOT.on = rule;
        w.step();
        if (rule && w.archers.some((x) => { const l = (x as unknown as Legal).legalDraws; return l.beforeRetreat + l.cornered + l.dwell > 0; })) break;
        states[rule ? 1 : 0].push(`${w.sim.time.toFixed(3)} ${w.archers.map((x) => archerState(x)).join('|')}||${sharedState(w)}`);
      }
      PRESSURE.k = K0;
    }
    const d = states[1].findIndex((st, i) => st !== states[0][i]);
    return { d, n: states[1].length, diff: d >= 0 ? stateDiff(states[1][d], states[0][d]) : '', ledger: states[0].some((st) => st.includes('ledger-990')) };
  };
  it("the 3 m shrine: a 1-damage shuriken lands, its cooldown held past the 3 s answer window, then cleared: the refused draw leaves answerHits and zones as main's", { timeout: 120_000 }, () => {
    const r = lockstep(() => {
      const w = arena([archerSpawn(10, at(0, 3, 0), 0)], at(0, 3, 3), { level: tower(3, true), player: 'stub' });
      const a = w.archers[0] as unknown as { cooldown: number };
      w.run(0.05);
      w.alertAll();
      deliverHit(w.ctx(), w.archers[0], makeHit(w.player, w.archers[0], { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
      return {
        w,
        steps: (k) => {
          holdAt(w, { x: 0, y: 3, z: 3 });
          if (k < 190) a.cooldown = Math.max(a.cooldown, 0.5); // (held past the 3 s answer window, then cleared)
          else if (k === 190) a.cooldown = 0;
          return k < 260;
        },
      };
    });
    console.log(`[legalshot] Sol's shrine refusal: ${r.n} steps compared, first differing ${r.d}${r.diff ? ` — ${r.diff}` : ''}`);
    expect(r.d, 'full state equals main').toBe(-1);
  });
  it("a PEER's state (the archer reviewer on 3ee3f9af): two archers on separate narrow 3 m tops shoot normally; after their landings expire their cooldowns are held, then released together, he steps onto the near platform and the budget is 0 — each refused read must leave the OTHER's slotTurn (and everything) as main's", { timeout: 120_000 }, () => {
    const r = lockstep(() => {
      const L = flatLevel([solid(box3(-0.6, 0, -0.6, 0.6, 3, 0.6)), solid(box3(2.4, 0, -0.6, 3.6, 3, 0.6)), solid(box3(-1, 0, 2.5, 4, 3, 3.5))]);
      const w = arena([archerSpawn(10, at(0, 3, 0), 0), archerSpawn(20, at(3, 3, 0), 0)], at(1.5, 0.001, 20), { level: L, player: 'real' });
      const as = w.archers as unknown as { shot: string; cooldown: number; book: { arrivals: Map<number, { to: number }> } | null }[];
      w.run(0.05);
      w.alertAll();
      let phase = 0;
      // (its landing reservations: every arrival booked in its squad's shot book is over)
      const booked = () => as.some((x) => [...(x.book?.arrivals?.values() ?? [])].some((r) => (r as { to: number }).to > w.sim.time));
      return {
        w,
        steps: (k) => {
          (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
          if (phase === 0) {
            holdAt(w, { x: 1.5, y: 0.001, z: 20 });
            if (w.releases(10).length > 0 && w.releases(20).length > 0) phase = 1;
          }
          if (phase === 1) {
            // both have shot: cooldowns held ≥ 0.5 s until their landings are over and the time passes 5 s
            holdAt(w, { x: 1.5, y: 0.001, z: 20 });
            for (const x of as) x.cooldown = Math.max(x.cooldown, 0.5);
            if (!booked() && w.sim.time > 5 && as.every((x) => x.shot === 'none')) {
              phase = 2;
              for (const x of as) x.cooldown = 0;
              PRESSURE.k = 0;
              holdAt(w, { x: 1.5, y: 3, z: 3 });
            }
          } else if (phase === 2) holdAt(w, { x: 1.5, y: 3, z: 3 });
          return k < 900;
        },
      };
    });
    console.log(`[legalshot] a peer's slotTurn: ${r.n} steps compared, first differing ${r.d}${r.diff ? ` — ${r.diff}` : ''}`);
    expect(r.n, '(the fixture ran)').toBeGreaterThan(100);
    expect(r.d, 'full state (both archers and the shared records) equals main').toBe(-1);
  });
  for (const ledger of [false, true])
    it(ledger
      ? "Sol on 3ee3f9af (2): the same towers; just before the refused step a live member of #10's squad holds an interval, then dies — the squad's ledger is not pruned by the refused attempt (main leaves it)"
      : "Sol on 3ee3f9af (1): #10 and #11 on 3 m towers 14 m apart, a wall between; once #11 has loosed and is cooling he steps onto #10's platform and the budget is 0 — #11's slotTurn (and everything) as main's", { timeout: 120_000 }, () => {
      const r = lockstep(() => {
        const L = flatLevel([solid(box3(-0.6, 0, -0.6, 0.6, 3, 0.6)), solid(box3(13.4, 0, -0.6, 14.6, 3, 0.6)), solid(box3(6.5, 0, -3, 7.5, 6, 3)), solid(box3(-1.5, 0, 2.5, 1.5, 3, 3.5))]);
        const w = arena([archerSpawn(10, at(0, 3, 0), 0), archerSpawn(11, at(14, 3, 0), 0)], at(14, 0.001, 20), { level: L, player: 'real' });
        const a11 = w.archers.find((x) => x.id === 11) as unknown as { shot: string; cooldown: number };
        const a10 = w.archers.find((x) => x.id === 10) as unknown as { squad: { join(m: unknown): void; reserveInterval(k: string, o: number, f: number, t: number): void } | null };
        w.run(0.05);
        w.alertAll();
        let phase = 0, live = true;
        return {
          w,
          steps: (k) => {
            (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
            if (phase === 0) {
              holdAt(w, { x: 14, y: 0.001, z: 20 });
              if (w.releases(11).length > 0 && a11.shot === 'none' && a11.cooldown > 0) {
                phase = 1;
                const sq = a10.squad;
                if (ledger && sq) {
                  sq.join({ id: 990, pos: { x: 0, y: 0, z: -5 }, alive: () => live });
                  sq.reserveInterval('ledger-990', 990, w.sim.time + 0.5, w.sim.time + 1.5);
                  live = false; // (it dies: only a query's pruning would delete its interval)
                }
                PRESSURE.k = 0;
              }
            }
            if (phase === 1) holdAt(w, { x: 0, y: 3, z: 3 });
            return k < 900;
          },
        };
      });
      console.log(`[legalshot] Sol's 3ee3f9af ${ledger ? 'squad ledger' : 'peer slotTurn'}: ${r.n} steps compared, first differing ${r.d}${r.diff ? ` — ${r.diff}` : ''}`);
      expect(r.n, '(the fixture ran)').toBeGreaterThan(100);
      if (ledger) expect(r.ledger, '(the fixture: the dead member\'s interval was booked)').toBe(true);
      expect(r.d, 'full state (both archers and the shared records, the squad ledger included) equals main').toBe(-1);
    });
  it('the same tower, no shrine: it fires at him 20 m away; in its cooldown he moves to the 3 m platform and the budget is 0 (a forced refusal): when the cooldown ends, slotTurn and every field as main', { timeout: 120_000 }, () => {
    const r = lockstep(() => {
      const L = flatLevel([solid(box3(-0.6, 0, -0.6, 0.6, 3, 0.6)), solid(box3(-1.5, 0, 2.5, 1.5, 3, 3.5))]);
      const w = arena([archerSpawn(10, at(0, 3, 0), 0)], at(0, 0.001, 20), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as { shot: string; cooldown: number };
      w.run(0.05);
      w.alertAll();
      let fired = false;
      return {
        w,
        steps: (k) => {
          (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
          if (!fired) {
            holdAt(w, { x: 0, y: 0.001, z: 20 });
            if (w.releases(10).length > 0 && a.shot === 'none' && a.cooldown > 0) {
              fired = true;
              PRESSURE.k = 0;
            }
          } else holdAt(w, { x: 0, y: 3, z: 3 });
          return k < 600;
        },
      };
    });
    console.log(`[legalshot] Sol's budget refusal: ${r.n} steps compared, first differing ${r.d}${r.diff ? ` — ${r.diff}` : ''}`);
    expect(r.d, 'full state equals main').toBe(-1);
  });
});

describe('the shared state is enumerated from the archer module itself', () => {
  it('every module-level structure of its sources is in the full-state table (compared, or exempt by name with the reason)', { timeout: 30_000 }, () => {
    const found: string[] = [];
    for (const [f, src] of Object.entries(SOURCES)) {
      if (f.endsWith('.test.ts') || /kit/.test(f)) continue;
      for (const m of src.matchAll(/^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(new |\[|\{)/gm)) found.push(m[1]);
    }
    const missing = found.filter((n) => !(n in SHARED_TABLE));
    console.log(`[legalshot] module-level structures: ${found.join(', ')}`);
    expect(missing, 'a module-level structure not in the full-state table').toEqual([]);
  });
});

describe('the relaxed precondition (a): it never draws at a player it has NOT perceived', () => {
  it('alerted by a squad call to a point far ahead; he stands silent 4 m behind it, never seen: no draw in 6 s', { timeout: 120_000 }, () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, -4), { level: flatLevel(), player: 'stub' });
    const a = w.archers[0] as unknown as A & Legal & { notice(c: unknown, p: Vec3, r: string): void; sinceSeen: number };
    w.run(0.05);
    a.notice(w.ctx(), at(0, 0, 25), 'group');
    let draws = 0;
    w.run(6, w.input(), () => {
      holdAt(w, { x: 0, y: 0, z: -4 });
      if (a.shot === 'draw') draws++;
    });
    console.log(`[legalshot] (a) never perceived: draws ${draws}, legal draws ${JSON.stringify(a.legalDraws)}, sinceSeen ${a.sinceSeen}`);
    expect(draws, 'no draw').toBe(0);
  });
});

describe("(iii) a lookout's watch dwell is for a target it has LOST: one it sees again is drawn on", () => {
  it('after two draws lost to sight, the player in plain view 15 m away: a draw within 1 s (main: none in the 12 s dwell)', { timeout: 120_000 }, () => {
    const run = (rule: boolean) => {
      LEGAL_SHOT.on = rule;
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 15), { level: flatLevel(), player: 'stub' });
      const a = w.archers[0] as unknown as A & { setWatch(p: Vec3[]): void; sightAborts: number };
      a.setWatch([at(0, 0, 20)]);
      w.run(0.05);
      w.alertAll();
      a.sightAborts = 2;
      const t0 = w.sim.time;
      let drawAt = -1;
      w.run(3, w.input(), () => {
        holdAt(w, { x: 0, y: 0, z: 15 });
        if (drawAt < 0 && a.shot === 'draw') drawAt = w.sim.time - t0;
      });
      return drawAt;
    };
    const on = run(true), off = run(false);
    console.log(`[legalshot] (iii) watch dwell (${ARCHER.watchDwell} s): first draw +${on.toFixed(2)} s (main ${off.toFixed(2)})`);
    expect(on, 'a draw').toBeGreaterThanOrEqual(0);
    expect(on, 'within 1 s').toBeLessThanOrEqual(1.0);
  });
});

describe("(iii) on the road: the village watchtower's lookout #2209 (journey g263) — a policy regression pin (the archer reviewer's approach policy, run closed-loop: its inputs are regenerated from the live player each step, so this is NOT its retained-input paired replay)", () => {
  it('the policy (17 m from it toward the nearest checkpoint, aiming at it, a shuriken every 3 s, strafing, dodging; seed 1): in its watch dwell it sees him again and draws — a full tell — where main idles out the dwell', { timeout: 300_000 }, () => {
    const original = journey1(); // (built once per file; read only)
    const mines = original.spawns.enemies.filter((s) => s.groupId === 263 && s.class === 'archer');
    const c = { x: mines[0].pos.x, y: mines[0].pos.y, z: mines[0].pos.z };
    const nearby = original.spawns.enemies.filter((s) => s.groupId === 263 || Math.hypot(s.pos.x - c.x, s.pos.z - c.z) < 42);
    const L = { ...original, spawns: { ...original.spawns, enemies: nearby } };
    const sim = new Sim(L);
    const gates = new GateController(sim, { swing: true } as never);
    const player = components.createPlayer(sim, L) as unknown as { pos: Vec3; respawn(p: Vec3, c: unknown): void; autoRespawn: boolean; health: { heal(n: number): void } };
    components.spawnEnemies(sim, L);
    for (let k = 0; k < 8; k++) {
      sim.step(emptyInput(), 1 / 60);
      gates.step();
    }
    const cp = original.checkpoints.map((p) => p.pos).filter((p) => Math.hypot(p.x - c.x, p.z - c.z) > 12).sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))[0];
    const d = Math.hypot(cp.x - c.x, cp.z - c.z);
    const P = { x: c.x + ((cp.x - c.x) / d) * 17, y: 0, z: c.z + ((cp.z - c.z) / d) * 17 };
    P.y = sim.physics.groundHeight(P.x, P.z, Math.max(c.y, cp.y) + 4).y + 0.001;
    player.respawn(P, sim.context(emptyInput(), 1 / 60));
    player.autoRespawn = false;
    const a = sim.actors.find((x) => x.id === 2209) as unknown as { shot: string; watchLastUntil: number };
    const draws: { t: number; dwell: boolean }[] = [];
    const rel: number[] = [];
    sim.events.on('enemyTelegraph', (e) => {
      const x = e as { enemyId: number; kind: string };
      if (x.enemyId === 2209 && x.kind === 'shoot') draws.push({ t: sim.time, dwell: a.watchLastUntil > sim.time });
    });
    sim.events.on('throw', (e) => {
      const x = e as { ownerId: number; kind: string };
      if (x.ownerId === 2209 && x.kind === 'arrow') rel.push(sim.time);
    });
    for (let k = 0; k < 1800; k++) {
      const p = player.pos;
      const from = { x: p.x, y: p.y + 1, z: p.z };
      const dl = { x: c.x - from.x, y: c.y + 1 - from.y, z: c.z - from.z };
      const len = Math.hypot(dl.x, dl.y, dl.z) || 1;
      const u = { x: dl.x / len, y: dl.y / len, z: dl.z / len };
      const down = k < 360 ? [] : k % 360 < 180 ? ['right'] : ['left'];
      const inp = scriptedInput(down as never, (k % 240 === 200 ? ['dodge'] : k % 180 === 150 ? ['throw'] : []) as never, [], yawOf(u));
      inp.aimDir = u;
      inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
      sim.step(inp, 1 / 60);
      gates.step();
      player.health.heal(100);
    }
    const inDwell = draws.filter((x) => x.dwell);
    // each release paired with the LATEST draw at or before it (a same-tick release is never skipped)
    const tells = rel.map((r) => {
      const d = draws.filter((x) => x.t <= r + 1e-9).at(-1);
      return d ? r - d.t : -Infinity;
    });
    console.log(`[legalshot] (3) the watchtower policy pin: ${draws.length} draws (${inDwell.length} in its watch dwell, first at ${inDwell[0]?.t.toFixed(2)} s), shortest tell ${Math.min(...tells.filter(Number.isFinite)).toFixed(3)} s`);
    expect(inDwell.length, 'a draw in its watch dwell (main: none — it idles out the dwell)').toBeGreaterThan(0);
    for (const t of tells) expect(t, 'every release after its draw\'s full tell').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
  });
});


// ---------------------------------------------------------------------------------------------------------------------
// THE NAMED CASES AGAINST MAIN (Sol's reads of #467: three freezes; the captain's two of the fourth read join when sent):
// each run with the rule and without it (main), asserting: never idler than main (longest idle stretch ≤ max(main's, 2 s))
// and never fewer releases than main − 1. IDLE: alert, still, no draw of its own under way, its cooldown done.
function idleRun(w: ReturnType<typeof arena>, a: A & { cooldown: number; aware?: string }, secs: number, each: () => void = () => {}) {
  let run = 0, worst = 0;
  let last = { ...a.pos };
  w.run(secs, () => w.input(), () => {
    each();
    const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) * 60;
    last = { ...a.pos };
    if ((a.aware ?? 'alert') === 'alert' && a.shot === 'none' && a.cooldown <= 0 && v < 0.1) run += 1 / 60;
    else run = 0;
    worst = Math.max(worst, run);
  });
  return { worst, rel: w.releases(a.id).length, end: { ...a.pos }, role: a.role };
}
const NAMED: { name: string; run: (rule: boolean) => ReturnType<typeof idleRun> }[] = [
  {
    name: "Sol's first: a shrine at (0, 0, −16), he runs 1.5 s into its disc, then stands",
    run: (rule) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel();
      L.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: -16 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 6.5), { level: L });
      const a = w.archers[0] as unknown as A & { cooldown: number };
      w.step();
      w.alertAll();
      w.setCamera(Math.PI);
      w.run(1.5, () => w.input(['forward']));
      return idleRun(w, a, 30);
    },
  },
  ...(['shrine', 'ambush'] as const).map((zone) => ({
    name: `Sol's second (${zone}): him at (0, 0, 3) in the zone, three thin solids about the archer`,
    run: (rule: boolean) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel([solid(box3(-0.3, 0, -1.2, 0.3, 3, -1.1)), solid(box3(0.65, 0, 1.0, 0.85, 3, 3.0)), solid(box3(-0.85, 0, 1.0, -0.65, 3, 3.0))]);
      if (zone === 'shrine') L.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: 3 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      else L.spawns.enemies = [bladeSpawn(50, at(30, 0, 30), 0, { groupId: 7, ambush: { at: at(0, 0, 3), radius: 2 } })];
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 3), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A & { cooldown: number };
      w.step();
      w.alertAll();
      return idleRun(w, a, 12, () => holdAt(w, { x: 0, y: 0, z: 3 }));
    },
  })),
  {
    name: "Sol's third: a 1.9 m block, two walls hugging its top, him still at a shrine below (0.45, 0, 4.5)",
    run: (rule) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel([solid(box3(-2.1, 0, -12.5, 2.1, 1.9, 1.6)), solid(box3(-0.45, 1.9, -2.5, 1.6, 4.5, -2.35)), solid(box3(-0.7, 1.9, 0.6, -0.55, 4.5, 3.5))]);
      L.checkpoints = [{ id: 1, pos: { x: 0.45, y: 0, z: 4.5 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      const w = arena([archerSpawn(10, at(0, 1.9, 0), Math.atan2(0.45, 4.5))], at(0.45, 0, 4.5), { level: L });
      const a = w.archers[0] as unknown as A & { cooldown: number };
      w.step();
      w.alertAll();
      return idleRun(w, a, 12);
    },
  },
  {
    name: "Sol's fourth read (b): a 1.8 m-wide block, walls hugging its top, him (real) still at a shrine below (0.7, 0, 4.5)",
    run: (rule) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel([solid(box3(-1.8, 0, -12.5, 1.8, 1.9, 1.35)), solid(box3(0.05, 1.9, -2.5, 1.95, 4.5, -2.35)), solid(box3(-0.7, 1.9, 0.6, -0.55, 4.5, 3.5))]);
      L.checkpoints = [{ id: 1, pos: { x: 0.7, y: 0, z: 4.5 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      const w = arena([archerSpawn(10, at(0, 1.9, 0), Math.atan2(0.7, 4.5))], at(0.7, 0, 4.5), { level: L });
      const a = w.archers[0] as unknown as A & { cooldown: number };
      w.step();
      w.alertAll();
      return idleRun(w, a, 12);
    },
  },
  {
    name: "Sol's fourth read (c): a 0.8 m block, a wall and a ledge on it, him walking left from (−0.84, 0, 4.7) to x −3.4 (40 s)",
    run: (rule) => {
      LEGAL_SHOT.on = rule;
      const L = flatLevel([solid(box3(-2.195, 0, -12.611, 2.195, 0.815, 2.609)), solid(box3(-1.024, 0.815, -1.385, -0.694, 2.42, 1.966)), solid(box3(-0.444, 0.815, 0.832, 3.962, 3.745, 1.111))]);
      const w = arena([archerSpawn(10, at(0, 0.815, 0), Math.atan2(-0.839, 4.715))], at(-0.839, 0, 4.715), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A & { cooldown: number };
      w.step();
      w.alertAll();
      const t0 = w.sim.time;
      return idleRun(w, a, 40, () => holdAt(w, { x: Math.max(-3.4, -0.839 - 2 * Math.max(0, w.sim.time - t0 - 1)), y: 0, z: 4.715 }));
    },
  },
];
describe('the named cases against main: never idler, never fewer releases than main − 1', () => {
  for (const c of NAMED)
    it(c.name, { timeout: 120_000 }, () => {
      const on = c.run(true), off = c.run(false);
      console.log(`[legalshot] named — ${c.name}: rule longest idle ${on.worst.toFixed(2)} s, ${on.rel} releases, ends ${on.role} (${on.end.x.toFixed(2)}, ${on.end.y.toFixed(2)}, ${on.end.z.toFixed(2)}) · main ${off.worst.toFixed(2)} s, ${off.rel} releases, ends ${off.role} (${off.end.x.toFixed(2)}, ${off.end.y.toFixed(2)}, ${off.end.z.toFixed(2)})`);
      expect(on.worst, 'never idler than main').toBeLessThanOrEqual(Math.max(off.worst, 2) + 1e-6);
      expect(on.rel, 'never fewer releases than main − 1').toBeGreaterThanOrEqual(off.rel - 1);
    });
});

// ---------------------------------------------------------------------------------------------------------------------
// THE DIFFERENTIAL FUZZ AGAINST MAIN. 600 seeded fixtures (400 flat, 200 PERCH), 30 s each, every one run with the rule
// and without it (LEGAL_SHOT.on false = main — and that it IS main is asserted: its per-fixture numbers equal the table
// recorded on main 02b1f6aa's own archer, legalshot.fuzz.main.json; FUZZ_RECORD=1 prints a new one).
//   FLAT (seeds 1–400): one archer at the origin (a random facing); the stub player 3–25 m away standing, walking past, or
//   closing to 2 m; 0–2 no-draw discs about his path; 0–4 thin walls within 6 m; a full budget in a third.
//   PERCH (401–600; Sol's third freeze): the archer 0.5–3 m up on a block, 0–3 thin walls hugging its top, the player
//   standing still below, a no-draw zone AT HIS FEET in 70 %, a full budget in a quarter.
// THE GENERATOR's WEIGHTING IS LOAD-BEARING: a first, unweighted generator (the player anywhere 3–25 m, zones anywhere
// along his path, walls anywhere within 6 m) MISSED THE FIRST TWO FREEZES; it caught them only with half the fixtures
// putting him INSIDE THE RETREAT DISTANCE (3–9 m), half the zones covering WHERE HE ENDS UP and half the walls CROWDING THE
// ARCHER (0.6–3.5 m); the third took the perch fixtures. Keep those weights when changing it.
// 30 s each. Asserted per fixture: IDLE (alert, still, no draw of its own, its cooldown done; holding — not in retreat or
// cornered — at a target in a no-draw zone or under a full budget excepted: no legal shot) — STRETCH BY STRETCH, the final
// one counted like any other: the rule's longest ≤ max(main's longest, 2 s); RELEASES, per archer of the fixture (#10 and
// the budget's two others): (a) every archer looses wherever main's does, its longest gap between its own releases ≤ main's
// + one rotation of the budget (⌈n / K⌉ × (draw + 0.5 s flight + the longest cooldown)); (b) the fixture's total ≥ main's
// − 1 (a silent archer is the worst outcome); (c) listed, not failed: an archer silent on main that looses with the rule;
// a quarter of the fixtures make #10 a post of an engaged fort under a full budget (its bids refused: the per-step checks
// below must see a bid that is not a started draw); per step: the rule acts ONLY by starting a draw (every step its decision points fire, a draw of its own
// starts that step), and on every retreating step not drawing its movement goal IS the value main's planRetreat returned
// (recorded as it returns — compared directly).
const FUZZ_ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
/** per archer of the fixture: its releases, its longest gap between its own releases (s), and the clause counts of the rule */
type FuzzArcher = { id: number; n: number; gap: number; legal?: { beforeRetreat: number; cornered: number; dwell: number } };
type FuzzRow = { seed: number; longest: number; releases: number; archers: FuzzArcher[]; ruleWithoutDraw?: number; goalNotMain?: number };
/** the switch-off run's full archer states, step by step, for the switch-on run to compare against (until a draw of the
 *  rule's own starts: from then on the two runs legitimately differ) */
type StateRec = { states: string[]; compared: number; firstDiff: string | null };
/** one full rotation of the budget for a fixture of n archers: ⌈n / K⌉ turns of a draw, its flight and the longest cooldown */
const rotation = (n: number) => Math.ceil(n / PRESSURE.k) * (ARCHER.drawTelegraph + 0.5 + ARCHER.cooldownMax);
/** Run a test-side read, then put back everything it can write: each archer's cached zones and spent-turn flag, the
 *  budget's arrow records and actor list for this world. */
function observe<T>(w: ReturnType<typeof arena>, read: () => T): T {
  const archers = w.archers as unknown as { zones: unknown; slotTurn: boolean }[];
  const keep = archers.map((x) => [x.zones, x.slotTurn] as const);
  const recs = PRESSURE_SHARED.ARROWS.get(w.sim.physics);
  const recsCopy = recs ? recs.slice() : undefined;
  const hadActors = PRESSURE_SHARED.ACTORS.has(w.sim.physics), actors = PRESSURE_SHARED.ACTORS.get(w.sim.physics);
  const out = read();
  archers.forEach((x, i) => {
    x.zones = keep[i][0];
    x.slotTurn = keep[i][1];
  });
  if (recs && recsCopy) recs.splice(0, recs.length, ...recsCopy);
  if (hadActors) PRESSURE_SHARED.ACTORS.set(w.sim.physics, actors!);
  else PRESSURE_SHARED.ACTORS.delete(w.sim.physics);
  return out;
}
/** THE STARTED-DRAW TWIN (the lead's test): two identical worlds stepped in lockstep with the rule on; on a step where an
 *  archer of the first starts a draw of the rule's own, that archer in the second starts it by main's tryShoot called
 *  directly (the switch off, at the decision point's relaxed facing). Every step, both worlds' full state — every archer
 *  and every shared structure — must be identical (the rule's bookkeeping, legalDraws, is not compared). */
type TwinRec = { drawSteps: number; steps: number; firstDiff: string | null };
/** THE CI SAMPLE AND THE FULL RUN (the lead's ruling for CI, whose runner is 2.2–2.6× slower than this machine): by default
 *  a fixed, seeded subset — the fuzz: every 25th original / perch scene (1–600: flat scenes, perches, forts, shrines,
 *  zones, second archers, early hits, budget scenes), every 4th refusal scene (602, 606 … 698) and 418, 488, 546 (perch
 *  and budget scenes that leaked on both old heads): 52 scenes; the twin: the six scenes 115, 407, 418, 496, 501, 518
 *  (draws by clauses (i) and (ii), one with eight). LEFT OUT by the sample: the other 648 fuzz scenes and the other 694
 *  twin scenes — and with them most of the rule's 41 started draws and most of the refusal-leak scenes. THE SAMPLE STILL
 *  FAILS: the fuzz on 2dc9b271 in 15 of its 52 scenes and on 3ee3f9af in 9; the twin on d2840e76 in all 6. LEGALSHOT=full
 *  runs all 700 of both (what proves the property; ~18 min the fuzz, ~13 min the twin here). */
const FULL = FUZZ_ENV.LEGALSHOT === 'full';
const FUZZ_SAMPLE = [...Array.from({ length: 24 }, (_, i) => 25 * (i + 1)), ...Array.from({ length: 25 }, (_, i) => 602 + 4 * i), 418, 488, 546].sort((x, y) => x - y);
const TWIN_SAMPLE = [115, 407, 418, 496, 501, 518];
const seedsOf = (sample: number[]) => {
  if (!FULL) return sample;
  const N = Number(FUZZ_ENV.FUZZ_N ?? 700), S0 = Number(FUZZ_ENV.FUZZ_FROM ?? 1); // (FUZZ_FROM / FUZZ_N: debugging aids)
  return Array.from({ length: N - S0 + 1 }, (_, i) => S0 + i);
};
function fuzzFixture(seed: number, rule: boolean, rec?: StateRec, twin?: TwinRec): FuzzRow {
  LEGAL_SHOT.on = rule;
  const r = new Rng(seed * 7919 + 17);
  const solids: ReturnType<typeof solid>[] = [];
  // (half the fixtures crowd the archer: thin walls 0.6–3.5 m from it, where they cut its retreats and its lines)
  const crowd = r.next() < 0.5;
  const nSolid = Math.floor(r.range(0, 5));
  for (let i = 0; i < nSolid; i++) {
    const sr = crowd ? r.range(0.6, 3.5) : r.range(1.2, 6), sb = r.range(-Math.PI, Math.PI);
    const cx = Math.sin(sb) * sr, cz = Math.cos(sb) * sr, len = r.range(1, 4), along = r.next() < 0.5;
    if (Math.hypot(cx, cz) < 1.2) continue; // (not through the archer)
    solids.push(along ? solid(box3(cx - 0.1, 0, cz - len / 2, cx + 0.1, 3, cz + len / 2)) : solid(box3(cx - len / 2, 0, cz - 0.1, cx + len / 2, 3, cz + 0.1)));
  }
  const L = flatLevel(solids);
  const yaw = r.range(-Math.PI, Math.PI);
  const kind = ['stand', 'past', 'close'][Math.floor(r.range(0, 3))];
  // (half the fixtures put him inside its retreat distance: 3–9 m)
  const bearing = r.range(-Math.PI, Math.PI), dist = r.next() < 0.5 ? r.range(3, 9) : r.range(3, 25);
  const start = { x: Math.sin(bearing) * dist, y: 0, z: Math.cos(bearing) * dist };
  // walking past: along the tangent at 1.5 m/s; closing: toward the archer at 1.5 m/s to 2 m
  const tang = { x: Math.cos(bearing), z: -Math.sin(bearing) };
  const at_ = (t: number) => {
    if (kind === 'stand') return { ...start };
    if (kind === 'past') return { x: start.x + tang.x * 1.5 * (t - 10), y: 0, z: start.z + tang.z * 1.5 * (t - 10) };
    const k = Math.max(2, dist - 1.5 * t) / dist;
    return { x: start.x * k, y: 0, z: start.z * k };
  };
  const nZone = Math.floor(r.range(0, 3));
  const enemiesInLevel: EnemySpawn[] = [];
  for (let i = 0; i < nZone; i++) {
    // (half the zones cover him where he ends up: a target the archer may not draw at, inside its retreat distance)
    const p = r.next() < 0.5 ? at_(20) : at_(r.range(0, 20));
    const c = { x: p.x + r.range(-2, 2), y: 0, z: p.z + r.range(-2, 2) };
    if (r.next() < 0.5) (L.checkpoints = L.checkpoints ?? []).push({ id: 100 + i, pos: c, shrine: true, name: 'shrine' } as Level['checkpoints'][number]);
    else enemiesInLevel.push(bladeSpawn(60 + i, at(70, 0, 70), 0, { groupId: 30 + i, ambush: { at: c, radius: r.range(2, 4) } }));
  }
  L.spawns.enemies = enemiesInLevel;
  const budget = r.next() < 1 / 3;
  const spawns: EnemySpawn[] = [archerSpawn(10, at(0, 0, 0), yaw)];
  if (budget) {
    const p0 = at_(0);
    spawns.push(archerSpawn(20, at(p0.x + 18, 0, p0.z), -Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(p0.x - 18, 0, p0.z), Math.PI / 2, { groupId: 8 }));
  }
  // PERCH FIXTURES (seeds > 400; Sol's third freeze): the archer on a raised block 0.5–3 m high, 0–3 thin walls hugging it
  // on the block's top, the player standing still on the ground below 0.5–4 m out from the block's edge, in 70 % of them
  // a no-draw zone (a shrine's or another group's ambush ground) AT HIS FEET; a full budget in a quarter
  let Lx = L, spawnsX = spawns, atX = at_;
  if (seed > 400) {
    const q = new Rng(seed * 104729 + 3);
    const h = q.range(0.5, 3), bx = q.range(1, 3), bz = q.range(1, 3);
    const ps = [solid(box3(-bx, 0, -bz, bx, h, bz))];
    const nw = Math.floor(q.range(0, 4));
    for (let i = 0; i < nw; i++) {
      const sb = q.range(-Math.PI, Math.PI), sr = q.range(0.6, 1.6), len = q.range(1, 3), along = q.next() < 0.5;
      const cx = Math.sin(sb) * sr, cz = Math.cos(sb) * sr;
      ps.push(along ? solid(box3(cx - 0.08, h, cz - len / 2, cx + 0.08, h + 2.6, cz + len / 2)) : solid(box3(cx - len / 2, h, cz - 0.08, cx + len / 2, h + 2.6, cz + 0.08)));
    }
    Lx = flatLevel(ps);
    const pb = q.range(-Math.PI, Math.PI), pd = Math.max(bx, bz) + q.range(0.5, 4);
    const P = { x: Math.sin(pb) * pd, y: 0, z: Math.cos(pb) * pd };
    if (q.next() < 0.7) {
      const c = { x: P.x + q.range(-0.5, 0.5), y: 0, z: P.z + q.range(-0.5, 0.5) };
      if (q.next() < 0.5) Lx.checkpoints = [{ id: 100, pos: c, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      else Lx.spawns.enemies = [bladeSpawn(60, at(70, 0, 70), 0, { groupId: 30, ambush: { at: c, radius: q.range(1, 3) } })];
    }
    spawnsX = [archerSpawn(10, at(0, h, 0), q.range(-Math.PI, Math.PI))];
    if (q.next() < 0.25) spawnsX.push(archerSpawn(20, at(P.x + 18, 0, P.z), -Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(P.x - 18, 0, P.z), Math.PI / 2, { groupId: 8 }));
    atX = () => ({ ...P });
  }
  // FORT FIXTURES (a quarter, by their own stream so the rest of each fixture is unchanged): #10 a post of fort 7 whose
  // volley is live (an engaged boss that never attacks) under a full budget (two field bows of other groups)
  // REFUSAL FIXTURES (seeds > 600): cornered.test's tower (a 1.2 m top 2.5–3.5 m high), a platform of its height 2.6–5 m
  // off on a random bearing, in 40 % a shrine on it, in half a second archer (another group) on its own tower 3 m aside;
  // he stands 20 m out until #10 has loosed (real arrows, stuck; real spent turns), then the budget goes to 0 and he
  // steps onto the platform — in the shrine scenes with a 1-damage shuriken landed on #10 as he steps (its answer window,
  // expiring 3 s later): every decision-point attempt from then on is refused (the leaks Sol and the archer reviewer
  // found on 2dc9b271 and 3ee3f9af: answers, spent turns — its own and a peer's — and the budget's arrow records)
  let famFar: Vec3 | null = null, famNear: Vec3 | null = null, famHit = false;
  if (seed > 600) {
    const q = new Rng(seed * 7907 + 5);
    const h = q.range(2.5, 3.5), D = q.range(2.6, 5), b = q.range(-Math.PI, Math.PI);
    const tx = Math.sin(b) * D, tz = Math.cos(b) * D;
    const sol = [solid(box3(-0.6, 0, -0.6, 0.6, h, 0.6)), solid(box3(tx - 1.2, 0, tz - 1.2, tx + 1.2, h, tz + 1.2))];
    const peer = q.next() < 0.5, shrine = q.next() < 0.4;
    const px = Math.sin(b + Math.PI / 2) * 3, pz = Math.cos(b + Math.PI / 2) * 3;
    if (peer) sol.push(solid(box3(px - 0.6, 0, pz - 0.6, px + 0.6, h, pz + 0.6)));
    Lx = flatLevel(sol);
    if (shrine) Lx.checkpoints = [{ id: 100, pos: { x: tx, y: h, z: tz }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    spawnsX = [archerSpawn(10, at(0, h, 0), b)];
    if (peer) spawnsX.push(archerSpawn(11, at(px, h, pz), b, { groupId: 2 }));
    famFar = { x: Math.sin(b) * 20, y: 0, z: Math.cos(b) * 20 };
    famNear = { x: tx, y: h, z: tz };
    famHit = shrine;
    atX = () => ({ ...famFar! });
  }
  const fortQ = seed <= 600 && new Rng(seed * 6007 + 11).next() < 0.25;
  // TRIGGERS of a refused attempt's side effects (Sol on 2dc9b271 / 3ee3f9af), by their own stream: a quarter of the
  // fixtures land a 1-damage shuriken on #10 at a random time (its answer window), a fifth force the budget to 0 from a
  // random time (every draw refused by the budget: a full budget)
  const trig = new Rng(seed * 4241 + 29);
  // (EARLY — before the rule's first draw ends the full-state comparison: a refusal must happen while it still runs)
  const hitAt = trig.next() < 0.25 ? trig.range(0.1, 2) : Infinity;
  // the budget scenes: he stands 15 m off (on his bearing, beyond its retreat distance) until #10 has loosed — real arrows
  // in the air and stuck, real spent turns — then the budget goes to 0 and he steps 4 m from it (inside its retreat
  // distance: its decision points run, and every draw they try is refused by the budget)
  const zeroQ = trig.next() < 0.2 || seed > 600;
  if (fortQ) {
    spawnsX = spawnsX.map((sp) => (sp.id === 10 ? { ...sp, fortId: 7 } : sp));
    if (!spawnsX.some((sp) => sp.id === 20)) {
      const p0 = atX(0);
      spawnsX = [...spawnsX, archerSpawn(20, at(p0.x + 18, 0, p0.z), -Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(p0.x - 18, 0, p0.z), Math.PI / 2, { groupId: 8 })];
    }
  }
  const w = arena(spawnsX, atX(0), { level: Lx, player: 'stub' });
  if (fortQ) w.sim.add(new EngagedFort() as unknown as Parameters<typeof w.sim.add>[0]);
  const a = w.archers.find((x) => x.id === 10) as unknown as A & { cooldown: number; aware: string };
  w.step();
  w.alertAll();
  // (the twin: the same world again)
  const w2 = twin ? arena(spawnsX, atX(0), { level: Lx, player: 'stub' }) : null;
  if (w2 && fortQ) w2.sim.add(new EngagedFort() as unknown as Parameters<typeof w2.sim.add>[0]);
  const a2 = w2 ? (w2.archers.find((x) => x.id === 10) as unknown as A) : null;
  if (w2) {
    w2.step();
    w2.alertAll();
  }
  let run = 0, longest = 0, ruleWithoutDraw = 0, goalNotMain = 0;
  let last = { ...a.pos };
  const legal = (a as unknown as Legal).legalDraws;
  let legalSum = 0;
  let step = 0, ruleDrew = false;
  // MAIN's OWN FUNCTION, compared directly: every retreat plan the archer makes comes from main's planRetreat — recorded as
  // it returns — and on every step it is retreating, not drawing, its movement goal IS that value
  const ax = a as unknown as { planRetreat(c: unknown, p: Vec3): { to: Vec3 | null; reach: number }; retreatTo: Vec3 | null };
  let lastPlan: { to: Vec3 | null; reach: number } | null = null;
  const orig = ax.planRetreat.bind(ax);
  ax.planRetreat = (c: unknown, p: Vec3) => (lastPlan = orig(c, p));
  const p00 = atX(0), d00 = Math.hypot(p00.x, p00.z) || 1;
  const far = famFar ?? { x: (p00.x / d00) * 15, y: 0, z: (p00.z / d00) * 15 };
  const near = famNear ?? (seed > 400 ? p00 : { x: (p00.x / d00) * 4, y: 0, z: (p00.z / d00) * 4 });
  /** the fixture's script for one world, run after each of its steps (its own clock, its own #10); `k` is the budget it
   *  sets for its next step */
  const driver = (W: ReturnType<typeof arena>, A0: unknown) => {
    let hitDone = false, zeroFrom = Infinity;
    const d = { k: K0, run: () => {} };
    d.run = () => {
      if (zeroQ && zeroFrom === Infinity && W.releases(10).length > 0) {
        zeroFrom = W.sim.time;
        if (famHit) deliverHit(W.ctx(), A0 as never, makeHit(W.player, A0 as never, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
      }
      holdAt(W, zeroQ ? (zeroFrom === Infinity ? far : near) : atX(W.sim.time));
      if (!hitDone && W.sim.time >= hitAt) {
        hitDone = true;
        deliverHit(W.ctx(), A0 as never, makeHit(W.player, A0 as never, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
      }
      d.k = PRESSURE.k = W.sim.time >= zeroFrom ? 0 : K0;
    };
    return d;
  };
  const drive = driver(w, a);
  const drive2 = w2 ? driver(w2, a2) : null;
  const legalOf = (x: unknown) => { const l = (x as Legal).legalDraws; return l.beforeRetreat + l.cornered + l.dwell; };
  const each = () => {
    drive.run();
    const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) * 60;
    last = { ...a.pos };
    // (THE OBSERVER WRITES NOTHING: these two reads cache an archer's zones, prune the budget's arrow records, note its
    // actor list and clear spent turns — on whichever build is under test — so everything they can touch is put back as
    // it was; otherwise the observer would mask exactly the side effects the full-state comparison looks for)
    const { inZone, turns } = observe(w, () => ({
      inZone: (a as unknown as { inNoDrawZone(c: unknown, p: unknown): boolean }).inNoDrawZone(w.ctx(), w.player.pos),
      turns: turnsInUse(w.sim.physics, w.sim.actors, w.player.id),
    }));
    const budgetFull = turns.length >= PRESSURE.k && !turns.includes(10);
    const held = (inZone || budgetFull) && a.role !== 'retreat' && a.role !== 'cornered';
    const idle = a.aware === 'alert' && v < 0.1 && a.shot === 'none' && a.cooldown <= 0 && !held;
    // (every stretch counts, the one still running at 30 s too: no exemption for the final hold)
    run = idle ? run + 1 / 60 : 0;
    longest = Math.max(longest, run);
    if (a.role === 'retreat' && a.shot === 'none' && lastPlan) {
      const p0 = lastPlan as { to: Vec3 | null; reach: number };
      const mainGoal = p0.to && p0.reach >= 1 ? p0.to : null;
      if (!ax.retreatTo || !mainGoal || Math.hypot(ax.retreatTo.x - mainGoal.x, ax.retreatTo.z - mainGoal.z) > 1e-9) goalNotMain++;
    }
    // the rule acts only by starting a draw
    const sum = legal ? legal.beforeRetreat + legal.cornered + legal.dwell : 0;
    if (sum !== legalSum && a.shot !== 'draw') ruleWithoutDraw++;
    if (legal && sum !== legalSum && FUZZ_ENV.FUZZ_WHO) console.log(`WHO seed ${seed} t ${w.sim.time.toFixed(2)} ${JSON.stringify(legal)}`);
    legalSum = sum;
    // THE FULL STATE against main's, after every step on which no draw of the rule's own has started yet (any archer's)
    if (rec) {
      const st = w.archers.map((x) => archerState(x)).join('|') + '||' + sharedState(w);
      if (!rule) rec.states.push(st);
      else {
        if (!ruleDrew) ruleDrew = w.archers.some((x) => { const l = (x as unknown as Legal).legalDraws; return l.beforeRetreat + l.cornered + l.dwell > 0; });
        if (!ruleDrew) {
          rec.compared++;
          if (rec.firstDiff === null && st !== rec.states[step]) rec.firstDiff = `seed ${seed} t ${w.sim.time.toFixed(3)}: ${stateDiff(st, rec.states[step] ?? '')}`;
        }
      }
    }
    step++;
  };
  if (!w2) w.run(30, () => w.input(), each);
  else {
    // THE TWIN, in lockstep: world 1 steps (the rule as built); the archers that started a draw of the rule's own on it
    // start theirs in world 2 by main's tryShoot directly, the switch off, at the decision point's facing
    for (let i = 0, n = Math.round(30 / FIXED_DT); i < n; i++) {
      const before = new Map(w.archers.map((x) => [x.id, legalOf(x)]));
      PRESSURE.k = drive.k;
      w.step(w.input());
      each();
      const drew = new Set(w.archers.filter((x) => legalOf(x) > before.get(x.id)!).map((x) => x.id));
      const patched: Record<string, unknown>[] = [];
      for (const x of w2!.archers) {
        if (!drew.has(x.id)) continue;
        const o = x as unknown as Record<string, unknown> & { fortVolleyLive(c: unknown): boolean; tryShoot(c: unknown, p: Vec3, l: boolean): boolean; shot: string; fleeDrew: boolean; legalDraws: Record<string, number> };
        o.clauseShoot = function (c: unknown, P: Vec3, l: boolean, kind: string): boolean {
          if (o.fortVolleyLive(c)) return false;
          const ok = o.tryShoot(c, P, l) && o.shot === 'draw';
          if (ok) {
            o.legalDraws[kind]++;
            if (kind === 'beforeRetreat') o.fleeDrew = true;
          }
          return ok;
        };
        patched.push(o);
      }
      PRESSURE.k = drive2!.k;
      w2!.step(w2!.input());
      drive2!.run();
      for (const o of patched) delete o.clauseShoot;
      if (drew.size) twin!.drawSteps++;
      twin!.steps++;
      if (twin!.firstDiff === null) {
        const s1 = w.archers.map((x) => archerState(x)).join('|') + '||' + sharedState(w);
        const s2 = w2!.archers.map((x) => archerState(x)).join('|') + '||' + sharedState(w2!);
        if (s1 !== s2) twin!.firstDiff = `seed ${seed} t ${w.sim.time.toFixed(3)}${drew.size ? ` (a rule's draw by #${[...drew].join(', #')})` : ''}: ${stateDiff(s1, s2)}`;
      }
    }
  }
  LEGAL_SHOT.on = true;
  PRESSURE.k = K0;
  const archers: FuzzArcher[] = w.archers.map((x) => {
    const t = w.releases(x.id).map((e) => e.time);
    let gap = 0;
    for (let i = 1; i < t.length; i++) gap = Math.max(gap, t[i] - t[i - 1]);
    const lg = (x as unknown as Legal).legalDraws;
    return { id: x.id, n: t.length, gap: +gap.toFixed(3), ...(rule ? { legal: { ...lg } } : {}) };
  });
  return { seed, longest: +longest.toFixed(3), releases: archers.reduce((s2, x) => s2 + x.n, 0), archers, ruleWithoutDraw, goalNotMain };
}
describe("a draw the rule starts IS main's draw from the same state (the lead's ruling on d2840e76: decide read-only, commit through main's own path)", () => {
  it(`${FULL ? 'every fuzz fixture (700)' : 'the CI sample (6 fixtures; LEGALSHOT=full: all 700)'}, twin worlds in lockstep: where the rule starts a draw, the twin starts it by main\'s tryShoot directly at the relaxed facing — full state of every archer and every shared structure identical on every step`, { timeout: FULL ? 3_600_000 : 120_000 }, () => {
    const t: TwinRec = { drawSteps: 0, steps: 0, firstDiff: null };
    const diffs: string[] = [];
    for (const s2 of seedsOf(TWIN_SAMPLE)) {
      t.firstDiff = null;
      const d0 = t.drawSteps;
      fuzzFixture(s2, true, undefined, t);
      if (t.firstDiff) diffs.push(t.firstDiff);
      if (FUZZ_ENV.FUZZ_LIST) console.log(`TWINLIST seed ${s2} draws ${t.drawSteps - d0} diff ${t.firstDiff ? 1 : 0}`);
    }
    console.log(`[legalshot] started-draw twin: ${t.steps} steps, ${t.drawSteps} with a draw of the rule's own; fixtures differing ${diffs.length}${diffs.length ? ` (${diffs[0]})` : ''}; READ_ONLY left on ${READ_ONLY.on}`);
    expect(t.drawSteps, '(the fixtures start draws of the rule\'s own)').toBeGreaterThan(0);
    expect(diffs, "a draw the rule starts is main's draw: every archer's and every shared structure's state identical").toEqual([]);
    expect(READ_ONLY.on, 'READ_ONLY off after every attempt').toBe(false);
  });
});

describe('the differential fuzz against main: never idler, never silenter, the rule acts only by a draw', () => {
  it(`${FULL ? 'all 700 seeded fixtures' : 'the CI sample of 52 seeded fixtures (LEGALSHOT=full: all 700)'} (400 flat, 200 perches, 100 refusal fixtures), 30 s each, with the rule and without it (main)`, { timeout: FULL ? 3_600_000 : 300_000 }, () => {
    const SEEDS = FUZZ_ENV.FUZZ_RECORD ? seedsOf(Array.from({ length: 700 }, (_, i) => i + 1)) : seedsOf(FUZZ_SAMPLE);
    const N = SEEDS.length;
    const offRows: FuzzRow[] = [], onRows: FuzzRow[] = [];
    if (FUZZ_ENV.FUZZ_RECORD) {
      for (const s of SEEDS) offRows.push(fuzzFixture(s, false));
      console.log(`FUZZTABLE ${JSON.stringify(offRows.map(({ ruleWithoutDraw: _r, goalNotMain: _g, ...x }) => ({ ...x, archers: x.archers.map(({ legal: _l, ...y }) => y) })))}`);
      return;
    }
    // (each fixture: main's run — the switch off — records every archer's full state per step; the rule's run is compared
    // to it)
    let compared = 0;
    const stateDiffs: string[] = [];
    for (const s of SEEDS) {
      const rec: StateRec = { states: [], compared: 0, firstDiff: null };
      offRows.push(fuzzFixture(s, false, rec));
      onRows.push(fuzzFixture(s, true, rec));
      compared += rec.compared;
      if (rec.firstDiff) stateDiffs.push(rec.firstDiff);
      if (FUZZ_ENV.FUZZ_LIST) console.log(`FUZZLIST seed ${s} draws ${JSON.stringify(onRows[onRows.length - 1].archers.map((x) => x.legal))} diff ${rec.firstDiff ? 1 : 0}`);
    }
    // the switch off IS main: its numbers, fixture by fixture, are main's recorded ones
    const main = new Map((MAIN_FUZZ as unknown as FuzzRow[]).map((m) => [m.seed, m]));
    const notMain = offRows.filter((r) => { const m = main.get(r.seed)!; return !m || m.longest !== r.longest || m.releases !== r.releases || JSON.stringify(m.archers) !== JSON.stringify(r.archers.map(({ legal: _l, ...y }) => y)); });
    let worst = { seed: 0, over: -Infinity }, silent = { seed: 0, short: -Infinity }, actedWithoutDraw = 0, goalNotMain = 0;
    const silenced: string[] = [], gapOver: string[] = [], newlyLoosing: string[] = [];
    let worstGap = { seed: 0, id: 0, over: -Infinity };
    for (let i = 0; i < onRows.length; i++) {
      const r = onRows[i], m = offRows[i];
      // stretch by stretch: the rule's longest idle stretch (the final one included) against main's longest, or 2 s
      const over = r.longest - Math.max(m.longest, 2);
      if (over > worst.over) worst = { seed: r.seed, over };
      // (b) the fixture's TOTAL releases ≥ main's − 1 per 30 s
      const short = m.releases - 1 - r.releases;
      if (short > silent.short) silent = { seed: r.seed, short };
      // (a) EVERY archer: releases > 0 wherever main's > 0; its longest gap ≤ main's + one rotation of the budget
      for (const ma of m.archers) {
        const ra = r.archers.find((x) => x.id === ma.id)!;
        if (ma.n > 0 && ra.n === 0) silenced.push(`seed ${r.seed} #${ma.id} (main ${ma.n})`);
        if (ma.n > 0 && ra.n > 0) {
          const over = ra.gap - (ma.gap + rotation(m.archers.length));
          if (over > worstGap.over) worstGap = { seed: r.seed, id: ma.id, over };
          if (over > 1e-9) gapOver.push(`seed ${r.seed} #${ma.id} gap ${ra.gap} vs main ${ma.gap}`);
        }
        // (c) listed, not failed: an archer silent on main that looses with the rule, and the clause that fired
        if (ma.n === 0 && ra.n > 0) newlyLoosing.push(`seed ${r.seed} #${ma.id} ${ra.n} (${Object.entries(ra.legal ?? {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ') || 'no clause: main\'s own draw'})`);
      }
      actedWithoutDraw += r.ruleWithoutDraw ?? 0;
      goalNotMain += (r.goalNotMain ?? 0) + (m.goalNotMain ?? 0);
    }
    const relOn = onRows.reduce((s, r) => s + r.releases, 0), relOff = offRows.reduce((s, r) => s + r.releases, 0);
    console.log(`[legalshot] fuzz ${N} fixtures: the switch off differs from main's table in ${notMain.length}${notMain.length ? ` (seed ${notMain[0].seed})` : ''}; worst idle margin ${worst.over.toFixed(2)} s (seed ${worst.seed}); worst release shortfall ${silent.short} (seed ${silent.seed}); releases ${relOn} with the rule against ${relOff} (main); archers silenced ${silenced.length}; worst own-gap margin over main + one rotation ${worstGap.over.toFixed(2)} s (seed ${worstGap.seed} #${worstGap.id}); archers silent on main that loose with the rule ${newlyLoosing.length}${newlyLoosing.length ? `: ${newlyLoosing.slice(0, 12).join(' · ')}` : ''}; full archer states compared with main's on ${compared} steps with no draw of the rule's started, differing in ${stateDiffs.length} fixtures${stateDiffs.length ? ` (${stateDiffs[0]})` : ''}; steps the rule acted without a draw ${actedWithoutDraw}; retreating steps whose goal is not main's planRetreat value ${goalNotMain}`);
    expect(notMain.length, `the switch off is main (seed ${notMain[0]?.seed})`).toBe(0);
    expect(worst.over, `never idler than main: worst seed ${worst.seed}`).toBeLessThanOrEqual(1e-9);
    expect(silent.short, `(b) the fixture's total releases ≥ main's − 1: worst seed ${silent.seed}`).toBeLessThanOrEqual(0);
    expect(silenced, '(a) no archer silenced where main looses').toEqual([]);
    expect(gapOver, "(a) no archer's longest gap beyond main's + one rotation of the budget").toEqual([]);
    expect(actedWithoutDraw, 'the rule acts only by starting a draw').toBe(0);
    expect(stateDiffs, "every archer's full state is main's on every step with no draw of the rule's started").toEqual([]);
    expect(goalNotMain, "every retreating step's goal is main's planRetreat value").toBe(0);
  });
});
