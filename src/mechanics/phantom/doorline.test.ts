// THE DOOR LINE FOR ESCORTS (the Lead's rule; the movement coder's trace: the Ronin's escort #129 recovered ON his gate
// line and held his fort open from 4 s to 11 s). While a boss's fort's close is pending (the boss engaged, the gate not
// yet solid) none of his escorts comes to REST in the gate box or a ward strip's footprint: ring slots, landings and
// recoveries there are moved inward (boss/shared/doorline.ts). The real shrine (journey seed 1, the Hollow Ronin's fort),
// his three escort phantoms, the game's gate controller with its swing, a stub player held in place for 15 s.
import { describe, expect, it } from 'vitest';
import type { BossId, Fort, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createShogunMaster, createShogun } from '../boss';
import { inDoorway } from '../boss/shared/doorline';
import { createHollowRonin } from '../ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../shared/enemy';
import { StubPlayer } from '../shared/testing/stubs';
import { createPhantom } from './index';
import { createNinja } from '../enemies';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal as setupRonin } from '../ronin/testkit';
import { scriptedInput } from '../../core/input';
import { R } from './appear';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

/** The Ronin's court: the stub player held at `on` for `onFor` s (the gate cannot shut on him), then at `inside`. Returns
 *  the seconds any escort's body touched the gate / a ward box while he stood at `on`, the escorts' telegraphs there, and
 *  when the gate became solid after he moved inside (s; Infinity if never within `insideFor`). */
function hold(on: { x: number; z: number }, inside: { x: number; z: number }, onFor = 10, insideFor = 6) {
  const level: Level = buildJourney(1);
  const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const fort = level.forts.find((f) => f.id === boss.fortId)! as Fort;
  level.spawns.enemies = level.spawns.enemies.filter((e) => e === boss || e.groupId === boss.groupId);
  const sim = new Sim(level);
  const ground = (q: { x: number; z: number }) => sim.physics.groundHeight(q.x, q.z, boss.pos.y + 2).y;
  const player = new StubPlayer({ spawn: { x: on.x, y: ground(on) + 0.01, z: on.z }, yaw: Math.PI });
  sim.add(player as never);
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, phantom: createPhantom }), shogun: byBoss({ hollowRonin: createHollowRonin, shogun: createShogunMaster }, createShogun) }, { shuriken: () => null as never }, (a) => sim.add(a));
  const gates = new GateController(sim, { swing: true });
  const ronin = (sim.actors as B[]).find((a) => a.id === boss.id);
  const escorts = (sim.actors as B[]).filter((a) => a.id !== boss.id && a.groupId === boss.groupId);
  let at = on;
  const step = () => {
    (player as B).health.hp = (player as B).health.max;
    Object.assign(player.pos, { x: at.x, z: at.z });
    sim.step(emptyInput(), FIXED_DT);
    gates.step();
  };
  step();
  const ctx = sim.context(emptyInput(), FIXED_DT);
  ronin.notice(ctx, { ...player.pos }, 'hit');
  for (const e of escorts) e.notice(ctx, { ...player.pos }, 'group');
  const t0 = sim.time;
  let onLine = 0;
  const per = new Map<number, number>();
  const tells = new Map<number, number>();
  const off = sim.events.on('enemyTelegraph', (e: B) => { if (escorts.some((x) => x.id === e.enemyId)) tells.set(e.enemyId, (tells.get(e.enemyId) ?? 0) + 1); });
  let pendingFor = 0;
  let disengagedAt = Infinity;
  for (let i = 0; i < Math.round(onFor / FIXED_DT); i++) {
    step();
    // the rule holds only while the close is PENDING (he engaged, the gate not yet solid): his leash may reset him while
    // the player stands outside his court, and then nothing is pending
    const pending = ronin.bossInfo().engaged && !gates.isClosed(fort.id);
    if (!ronin.bossInfo().engaged && disengagedAt === Infinity) disengagedAt = sim.time - t0;
    if (!pending) continue;
    pendingFor += FIXED_DT;
    for (const e of escorts) {
      if (!e.alive()) continue;
      // the body (its radius) touching the gate box or a ward box
      if (inDoorway(fort, e.pos, (e.radius ?? 0.35) - 0.1)) {
        onLine += FIXED_DT;
        per.set(e.id, (per.get(e.id) ?? 0) + FIXED_DT);
      }
    }
  }
  off();
  at = inside;
  step();
  // he steps in and strikes: engaged again if the leash had reset him
  if (!ronin.bossInfo().engaged) ronin.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'hit');
  const t1 = sim.time;
  let solidAt = Infinity;
  for (let i = 0; i < Math.round(insideFor / FIXED_DT) && solidAt === Infinity; i++) {
    step();
    if (gates.isClosed(fort.id)) solidAt = sim.time - t1;
  }
  return {
    onLine,
    solidAt,
    per: [...per].map(([id, s]) => `#${id} ${s.toFixed(2)} s`).join(' ') || '-',
    tells: escorts.map((e) => `#${e.id} ${tells.get(e.id) ?? 0}`).join(' '),
    engaged: ronin.bossInfo().engaged,
    pendingFor,
    disengagedAt,
  };
}

describe('the door line: a boss’s escorts never rest in his gate or ward footprint while his close is pending', () => {
  it('the movement coder’s case: the player held ON the gate line 10 s (the gate cannot shut on him) — no escort rests on the line (≤ 0.3 s in all, a flight); then 0.8 m inside, the fort is solid within 4.0 s', () => {
    // the Ronin's gate: x 39–43, z 489–489.6 (the court on its +z side)
    const r = hold({ x: 41, z: 489.3 }, { x: 41, z: 490.4 });
    console.log(`[doorline] on the gate line: escorts on the line ${r.onLine.toFixed(2)} s (${r.per}); their telegraphs ${r.tells}; solid ${r.solidAt.toFixed(2)} s after he stepped inside; close pending ${r.pendingFor.toFixed(2)} s of the 10 (his leash reset him at ${r.disengagedAt.toFixed(2)} s)`);
    expect(r.pendingFor).toBeGreaterThan(2);
    expect(r.onLine).toBeLessThanOrEqual(0.3);
    expect(r.solidAt).toBeLessThanOrEqual(4.0);
  }, 300_000);

  it('the player in a wall-gap nook (in the footprint of the ward that fills the west wall’s gap) 10 s — no escort rests in a ward footprint; then 1 m inward, solid within 4.0 s', () => {
    const r = hold({ x: 30.3, z: 501.5 }, { x: 31.6, z: 501.5 });
    console.log(`[doorline] wall-gap nook: escorts on a ward ${r.onLine.toFixed(2)} s (${r.per}); their telegraphs ${r.tells}; solid ${r.solidAt.toFixed(2)} s after he stepped inside; close pending ${r.pendingFor.toFixed(2)} s of the 10 (his leash reset him at ${r.disengagedAt.toFixed(2)} s)`);
    expect(r.pendingFor).toBeGreaterThan(2);
    expect(r.onLine).toBeLessThanOrEqual(0.3);
    expect(r.solidAt).toBeLessThanOrEqual(4.0);
  }, 300_000);

  // THE SETTLE CHECK (the boss reviewer's reads of 602281b and 53d05e0): the player held on a WALL TOP, attacking every 2 s,
  // 30 s — no escort's BODY overlaps a ward's or the gate's box (a leap's flight excluded) for more than 0.3 s; a relocation
  // appears ≥ 3 m from him; then he steps inside and the gate and every ward are solid within 4.0 s — on main up to 7.95 s on the east wall (escorts walking out through the
  // wall's gap and searching on the ground outside it, or held on a wall top)
  for (const [name, x, z] of [['east wall top', 61.7, 495], ['low west wall top', 30.3, 505], ['front (south) wall top', 48, 489.3]] as const) {
    it(`the player on the ${name}, attacking every 2 s, 30 s: no escort rests in a ward or the gate box more than 0.3 s`, () => {
      const level: Level = buildJourney(1, { arenas: ['A3'] });
      const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
      const fort = level.forts.find((f) => f.id === boss.fortId)! as Fort;
      const w = setupRonin(level.spawns.enemies.filter((e) => e.groupId === boss.groupId), { x, y: 59, z }, level, Math.PI) as B;
      const s = w.sim;
      const gates = new GateController(s, { swing: true });
      const p = w.player;
      const b = w.ronin;
      const es = w.phantoms as B[];
      const b0 = { ...p.pos, y: s.physics.groundHeight(x, z, 59).y + 0.002 };
      const step = (input = emptyInput()) => {
        s.step(input, FIXED_DT);
        gates.step();
      };
      step();
      b.notice(w.ctx(), { ...p.pos }, 'hit');
      for (const e of es) e.notice(w.ctx(), { ...p.pos }, 'group');
      const rest = new Map<number, number>();
      const tells = new Map<number, number>();
      s.events.on('enemyTelegraph', (e: B) => tells.set(e.enemyId, (tells.get(e.enemyId) ?? 0) + 1));
      const boxes = [fort.gate!, ...(fort.wards ?? [])];
      const overlap = (a: B, c: B) => a.min.x < c.max.x - 1e-6 && a.max.x > c.min.x + 1e-6 && a.min.y < c.max.y - 1e-6 && a.max.y > c.min.y + 1e-6 && a.min.z < c.max.z - 1e-6 && a.max.z > c.min.z + 1e-6;
      for (let i = 0; i < 1800; i++) {
        Object.assign(p.pos, b0);
        if (p.health.hp < 3) p.health.hp = p.health.max;
        step(scriptedInput([], i % 120 === 18 ? ['attack'] : [], [], Math.PI));
        if (!b.bossInfo().engaged || gates.isClosed(fort.id)) continue;
        for (const e of es) {
          if (!e.alive() || e.noBodyContact || (e.seq === 'leap' && !e.leapStopped)) continue;
          if (!inDoorway(fort, e.pos, R)) continue;
          if (boxes.some((c) => overlap(e.bounds(), c))) rest.set(e.id, (rest.get(e.id) ?? 0) + FIXED_DT);
        }
      }
      // THE OUTCOME (the Lead's ruling): the player then steps into the court — the gate and every ward solid within 4.0 s
      const seal = fort.sealInside ?? fort.courtyard;
      const inside = { x: (seal.min.x + seal.max.x) / 2, y: 0, z: (seal.min.z + seal.max.z) / 2 };
      inside.y = s.physics.groundHeight(inside.x, inside.z, b0.y + 2).y + 0.002;
      if (!b.bossInfo().engaged) b.notice(w.ctx(), { ...inside }, 'hit');
      let solidAt = Infinity;
      for (let i = 0; i < 300 && solidAt === Infinity; i++) {
        Object.assign(p.pos, inside);
        if (p.health.hp < 3) p.health.hp = p.health.max;
        step(scriptedInput([], [], [], Math.PI));
        if (gates.isClosed(fort.id) && gates.isWarded(fort.id)) solidAt = (i + 1) * FIXED_DT;
      }
      const line = es.map((e) => `#${e.id} ${(rest.get(e.id) ?? 0).toFixed(2)} s, ${tells.get(e.id) ?? 0} tells, waited out ${e.waits}`).join(' · ');
      console.log(`[doorline] ${name}: body in a ward / the gate — ${line}; then inside: gate + wards solid in ${solidAt.toFixed(2)} s`);
      for (const e of es) expect(rest.get(e.id) ?? 0).toBeLessThanOrEqual(0.3);
      expect(solidAt).toBeLessThanOrEqual(4.0);
    }, 300_000);
  }

  // #407 (the Lead's ruling after Sol's two reviews): an escort that cannot walk clear of a gate / ward box does an
  // ORDINARY VANISH and WAITS OUT THE CLOSE; when the court seals it comes back by its ordinary appear INSIDE the court
  // (Sol's P1: a fort-tagged escort caught outside the east ward stayed invisible for the rest of the fight); no
  // destination search of its own, so no retry storm (Sol's P2); a player chasing its marks gets only the ordinary
  // appear rate.
  for (const chase of [false, true] as const)
    it(`(#407) ${chase ? 'a player CHASING every mark: no more than the ordinary appear rate; ' : ''}an escort waiting out the close on the east wall reappears INSIDE the court within 2 s of the seal, by an ordinary appear`, () => {
      const level: Level = buildJourney(1, { arenas: ['A3'] });
      const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
      const fort = level.forts.find((f) => f.id === boss.fortId)! as Fort;
      const w = setupRonin(level.spawns.enemies.filter((e) => e.groupId === boss.groupId), { x: 61.7, y: 59, z: 495 }, level, Math.PI) as B;
      const s = w.sim;
      const gates = new GateController(s, { swing: true });
      const p = w.player;
      const b = w.ronin;
      const es = w.phantoms as B[];
      const step = (input = emptyInput()) => {
        s.step(input, FIXED_DT);
        gates.step();
      };
      step();
      b.notice(w.ctx(), { ...p.pos }, 'hit');
      for (const e of es) e.notice(w.ctx(), { ...p.pos }, 'group');
      const seal = fort.sealInside ?? fort.courtyard;
      const inSeal = (q: B) => q.x >= seal.min.x && q.x <= seal.max.x && q.z >= seal.min.z && q.z <= seal.max.z;
      let held = { ...p.pos, y: s.physics.groundHeight(61.7, 495, 59).y + 0.002 };
      const appears: { t: number; id: number; to: B }[] = [];
      s.events.on('teleport', (e: B) => {
        if (e.phase !== 'appear' || !es.some((q) => q.id === e.actorId)) return;
        appears.push({ t: s.time, id: e.actorId, to: e.to });
        if (chase) held = { x: e.to.x + 1, y: s.physics.groundHeight(e.to.x + 1, e.to.z, e.to.y + 2).y + 0.002, z: e.to.z };
      });
      // 20 s on the east wall top (or chasing every mark): some escort waits out the close
      let beats = 0;
      for (let i = 0; i < 1200; i++) {
        Object.assign(p.pos, held);
        if (p.health.hp < 3) p.health.hp = p.health.max;
        step(scriptedInput([], i % 120 === 18 ? ['attack'] : [], [], Math.PI));
        // (Sol r3 P2) the Ronin's half-health beat interrupts his squad's phantoms: one waiting out a PENDING close stays
        // gone (nothing brings it back before the seal)
        if (i % 30 === 0)
          for (const e of es.filter((q) => q.waitingClose && !q.dead && q.doorFortNow(w.ctx()))) {
            e.interruptForSequencer(w.ctx());
            expect(e.waitingClose).toBe(true);
            expect(['vanish', 'gone']).toContain(e.seq); // (still fading out, or gone: never restored)
            beats++;
          }
      }
      expect(beats).toBeGreaterThan(0);
      const waited = es.filter((e) => e.waits > 0);
      // he steps into the court: it seals; every escort waiting out the close reappears inside it within 2 s
      const inside = { x: (seal.min.x + seal.max.x) / 2, y: 0, z: (seal.min.z + seal.max.z) / 2 };
      inside.y = s.physics.groundHeight(inside.x, inside.z, held.y + 2).y + 0.002;
      if (!b.bossInfo().engaged) b.notice(w.ctx(), { ...inside }, 'hit');
      let sealedAt = Infinity;
      let waitingAtSeal: B[] = [];
      for (let i = 0; i < 60 * 8; i++) {
        Object.assign(p.pos, inside);
        if (p.health.hp < 3) p.health.hp = p.health.max;
        step(scriptedInput([], [], [], Math.PI));
        if (sealedAt === Infinity && gates.isClosed(fort.id) && gates.isWarded(fort.id)) {
          sealedAt = s.time;
          waitingAtSeal = es.filter((e) => e.waitingClose && !e.dead);
        }
      }
      const back = es.filter((e) => !e.dead).map((e) => ({ id: e.id, waiting: e.waitingClose, present: e.presence >= 0.5, inCourt: inSeal(e.pos), ret: appears.find((a) => a.id === e.id && a.t >= sealedAt) }));
      const perEscort = es.map((e) => appears.filter((a) => a.id === e.id && a.t < sealedAt).length);
      console.log(`[doorline] #407 ${chase ? 'chase' : 'wall top'}: waited out the close ${waited.map((e) => `#${e.id} ×${e.waits}`).join(' ') || '-'}; appears before the seal ${perEscort.join('/')} (20 s); sealed at ${(sealedAt - 20).toFixed(2)} s after he stepped in; after it: ${back.map((x) => `#${x.id} ${x.waiting ? 'STILL WAITING' : x.inCourt ? 'in court' : 'OUTSIDE'}${x.ret ? ` (appear +${(x.ret.t - sealedAt).toFixed(2)} s)` : ''}`).join(' · ')}`);
      expect(sealedAt).toBeLessThan(Infinity);
      for (const x of back) {
        expect(x.waiting).toBe(false);
        expect(x.inCourt).toBe(true);
      }
      // (Sol r3) EVERY return is a mark — inside the court, at the ordinary distance (≥ 4.5 m) from him when marked and
      // when it turns physical; every escort still waiting at the seal is marked within 2 s of it
      const marks = es.flatMap((e) => e.returnMarks.map((m: B) => ({ id: e.id, ...m })));
      console.log(`[doorline] #407 ${chase ? 'chase' : 'wall top'} returns: ${marks.map((m: B) => `#${m.id} in court ${m.inCourt} mark ${m.markDist.toFixed(2)} m phys ${m.physDist === null ? '-' : m.physDist.toFixed(2)} m${m.cancelled ? ' (withdrawn)' : ''}`).join(' · ') || '-'}; waiting at the seal ${waitingAtSeal.map((e) => '#' + e.id).join(' ') || '-'}`);
      for (const m of marks) {
        expect(m.inCourt).toBe(true);
        expect(m.markDist).toBeGreaterThanOrEqual(4.5 - 1e-6);
        if (!m.cancelled && m.physDist !== null) expect(m.physDist).toBeGreaterThanOrEqual(4.5 - 1e-6);
      }
      for (const e of waitingAtSeal) {
        const r = appears.find((a) => a.id === e.id && a.t >= sealedAt);
        expect(r).toBeTruthy();
        expect(r!.t - sealedAt).toBeLessThanOrEqual(2.0);
        expect(inSeal(r!.to)).toBe(true);
        expect(e.returnMarks.length).toBeGreaterThan(0);
      }
      // the ordinary appear rate: at most one appear per vanish + unseen + tell + leap + recovery + cooldown (≈ 3 s)
      for (const n of perEscort) expect(n).toBeLessThanOrEqual(8);
    }, 300_000);
});

// #407 ROUND 4 (Sol): the waiting escort's return never depends on a viable leap (a NON-ATTACK reposition: a marked appear
// at a valid point inside the court ≥ 4.5 m from him, no strike); the Ronin's half-health beat WITHDRAWS a return mark
// that is not yet physical (it never materialises it); an ABANDONED close (his leash-out) sends it down the ordinary path
// of a phantom whose fight is gone (the ordinary abort, then home) — within 2 s.
function waitRig() {
  const level: Level = buildJourney(1, { arenas: ['A3'] });
  const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const fort = level.forts.find((f) => f.id === boss.fortId)! as Fort;
  const w = setupRonin(level.spawns.enemies.filter((e) => e.groupId === boss.groupId), { x: 61.7, y: 59, z: 495 }, level, Math.PI) as B;
  const s = w.sim;
  const gates = new GateController(s, { swing: true });
  const p = w.player;
  const b = w.ronin;
  const es = w.phantoms as B[];
  const step = (input = emptyInput()) => {
    s.step(input, FIXED_DT);
    gates.step();
  };
  step();
  b.notice(w.ctx(), { ...p.pos }, 'hit');
  for (const e of es) e.notice(w.ctx(), { ...p.pos }, 'group');
  const held = { ...p.pos, y: s.physics.groundHeight(61.7, 495, 59).y + 0.002 };
  // the east wall top until an escort is waiting out the close (≤ 20 s)
  for (let i = 0; i < 1200 && !es.some((e) => e.waitingClose); i++) {
    Object.assign(p.pos, held);
    if (p.health.hp < 3) p.health.hp = p.health.max;
    step(scriptedInput([], i % 120 === 18 ? ['attack'] : [], [], Math.PI));
  }
  const waiter = es.find((e) => e.waitingClose)!;
  const seal = fort.sealInside ?? fort.courtyard;
  const inSeal = (q: B) => q.x >= seal.min.x && q.x <= seal.max.x && q.z >= seal.min.z && q.z <= seal.max.z;
  return { w, s, gates, p, b, es, step, fort, waiter, inSeal, held };
}
const groundAt = (s: B, x: number, z: number, top: number) => ({ x, y: s.physics.groundHeight(x, z, top).y + 0.002, z });

describe('#407 round 4: the return after waiting out the close', () => {
  it('(P1) him on the south KICK DECK through the seal: no leap needed — it returns within 2 s by a marked appear inside the court, ≥ 4.5 m from him', () => {
    const { w, s, gates, p, b, es, step, fort, waiter, inSeal } = waitRig();
    expect(waiter).toBeTruthy();
    const deck = groundAt(s, 52.5, 501.6, 58);
    if ((globalThis as B).process?.env?.DL_DBG) { s.events.on('teleportCancelled', (e: B) => { if (e.actorId === waiter.id) console.log(`DLC t ${s.time.toFixed(3)} cancelled ${e.reason}`); }); s.events.on('hit', (e: B) => { if (e.targetId === waiter.id) console.log(`DLH t ${s.time.toFixed(3)} hit by ${e.attackerId} dmg ${e.damage}`); }); console.log(`DL0 t ${s.time.toFixed(3)} ${waiter.seq} wait ${waiter.waitingClose ? 1 : 0}`); }
    if (!b.bossInfo().engaged) b.notice(w.ctx(), { ...deck }, 'hit');
    let sealedAt = Infinity;
    for (let i = 0; i < 60 * 10; i++) {
      Object.assign(p.pos, deck);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      step(scriptedInput([], [], [], Math.PI));
      if (sealedAt === Infinity && gates.isClosed(fort.id) && gates.isWarded(fort.id)) sealedAt = s.time;
      if ((globalThis as B).process?.env?.DL_DBG && i < 40) console.log(`DLT ${i} t ${s.time.toFixed(3)} ${waiter.seq} ${waiter.seqT.toFixed(2)} wait ${waiter.waitingClose ? 1 : 0} df ${waiter.doorFortNow(w.ctx()) ? 1 : 0} wf ${waiter.waitFort ? 1 : 0} eng ${waiter.bossEngaged(w.ctx()) ? 1 : 0} pres ${waiter.presence.toFixed(2)} po ${waiter.phaseOut ? 1 : 0}`);
      if ((globalThis as B).process?.env?.DL_DBG && i % 30 === 0) console.log(`DL t ${s.time.toFixed(2)} sealed ${sealedAt < Infinity ? 1 : 0} #${waiter.id} ${waiter.seq} wait ${waiter.waitingClose ? 1 : 0} perch ${waiter.perchWait ? 1 : 0} pret ${waiter.perchReturn ? 1 : 0} ret ${waiter.returnFort ? 1 : 0} pres ${waiter.presence.toFixed(2)} eng ${b.bossInfo().engaged ? 1 : 0} perchOuts ${waiter.perchOuts} waits ${waiter.waits} at (${waiter.pos.x.toFixed(1)}, ${waiter.pos.y.toFixed(1)}, ${waiter.pos.z.toFixed(1)})`);
      if (sealedAt < Infinity && s.time - sealedAt > 4) break;
    }
    const marks = waiter.returnMarks;
    console.log(`[doorline] r4 kick deck: sealed ${sealedAt < Infinity}; #${waiter.id} marks ${marks.map((m: B) => `in court ${m.inCourt} ${m.markDist.toFixed(2)} m phys ${m.physDist === null ? '-' : m.physDist.toFixed(2)}${m.cancelled ? ' (withdrawn)' : ''}`).join(' · ')}; waiting ${waiter.waitingClose}; present ${waiter.presence.toFixed(2)}; deck y ${deck.y.toFixed(2)}`);
    expect(sealedAt).toBeLessThan(Infinity);
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      expect(m.inCourt).toBe(true);
      expect(m.markDist).toBeGreaterThanOrEqual(4.5 - 1e-6);
    }
    expect(waiter.waitingClose).toBe(false);
    expect(waiter.presence).toBe(1);
    expect(inSeal(waiter.pos)).toBe(true);
    void es;
  }, 300_000);

  it('(P1) the return mark CHASED and the half-health beat fired while it is non-physical: it is withdrawn, never physical < 4.5 m from him', () => {
    const { w, s, gates, p, b, es, step, fort, waiter } = waitRig();
    const c = fort.sealInside ?? fort.courtyard;
    // he RUNS (never teleports: a jump of his position reads as a respawn) — into the court, then onto every return mark
    let goal = groundAt(s, (c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2, 60);
    const pos = { ...p.pos };
    const run = () => {
      const dx = goal.x - pos.x, dz = goal.z - pos.z, d = Math.hypot(dx, dz);
      const k = d > 12.5 / 60 ? 12.5 / 60 / d : 1; // (a sprint: 12.5 m/s)
      pos.x += dx * k; pos.z += dz * k;
      pos.y = s.physics.groundHeight(pos.x, pos.z, Math.max(pos.y, goal.y) + 1.5).y + 0.002;
    };
    if (!b.bossInfo().engaged) b.notice(w.ctx(), { ...goal }, 'hit');
    let beats = 0, closest = Infinity, sealedAt = Infinity, backAt = Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      if (sealedAt === Infinity && gates.isClosed(fort.id) && gates.isWarded(fort.id)) sealedAt = s.time;
      if (backAt === Infinity && sealedAt < Infinity && !waiter.waitingClose && !waiter.returnFort && waiter.presence >= 0.5) {
        backAt = s.time;
        closest = Math.hypot(waiter.pos.x - p.pos.x, waiter.pos.z - p.pos.z); // (where its return completed)
      }
      // he runs onto every return mark it opens; while it is still non-physical the beat fires
      if (waiter.seq === 'tell' && waiter.returnFort) {
        goal = groundAt(s, waiter.pos.x + 1, waiter.pos.z, waiter.pos.y + 2);
        if (!waiter.bodyPresent() && beats < 2 && i % 7 === 0) {
          waiter.interruptForSequencer(w.ctx());
          beats++;
        }
      }
      run();
      Object.assign(p.pos, pos);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      step(scriptedInput([], [], [], Math.PI));

    }
    const marks = waiter.returnMarks;
    const physical = marks.filter((m: B) => !m.cancelled && m.physDist !== null);
    console.log(`[doorline] r4 chased + beat: ${beats} beats on a non-physical return mark; marks ${marks.length} (${marks.filter((m: B) => m.cancelled).length} withdrawn); physical at ${physical.map((m: B) => m.physDist.toFixed(2)).join(', ') || '-'} m; its return completed ${closest.toFixed(2)} m from him`);
    console.log(`[doorline] r5 chased: sealed ${sealedAt < Infinity}; back (a completed return) ${backAt < Infinity ? `${(backAt - sealedAt).toFixed(2)} s after the seal` : 'NEVER'}`);
    expect(marks.length).toBeGreaterThan(0);
    expect(closest).toBeGreaterThanOrEqual(4.5 - 1e-6); // (its return completes ≥ 4.5 m from him)
    // (Sol r5 P1) after two interceptions it returns to the FARTHEST valid point: a return completes ≤ 6 s after the seal
    expect(sealedAt).toBeLessThan(Infinity);
    expect(backAt - sealedAt).toBeLessThanOrEqual(6.0);
    expect(beats).toBeGreaterThan(0);
    for (const m of physical) expect(m.physDist).toBeGreaterThanOrEqual(4.5 - 1e-6);
    void gates; void es;
  }, 300_000);

  it('(P2) an ABANDONED close (his leash-out): within 2 s it leaves the wait by the ordinary path (no longer gone / waiting)', () => {
    const { s, p, b, step, waiter, held } = waitRig();
    // he stays on the wall top: the Ronin's leash lets go
    let discAt = -1, outAt = -1;
    s.events.on('bossDisengaged', () => { if (discAt < 0) discAt = s.time; });
    for (let i = 0; i < 60 * 14; i++) {
      Object.assign(p.pos, held);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      step(scriptedInput([], [], [], Math.PI));
      if (discAt >= 0 && outAt < 0 && !waiter.waitingClose && waiter.seq !== 'gone' && waiter.seq !== 'vanish') outAt = s.time;
      if (outAt >= 0 && s.time - outAt > 0.5) break;
    }
    console.log(`[doorline] r4 abandon: disengaged ${discAt >= 0}; left the wait ${outAt >= 0 ? `${(outAt - discAt).toFixed(2)} s after` : 'NEVER'}; seq ${waiter.seq} presence ${waiter.presence.toFixed(2)} engaged ${b.bossInfo().engaged}`);
    expect(discAt).toBeGreaterThanOrEqual(0);
    expect(outAt).toBeGreaterThanOrEqual(0);
    expect(outAt - discAt).toBeLessThanOrEqual(2.0);
  }, 300_000);

  it('(Sol r5 P2) a return mark open when its SEAL ENDS (the Ronin reset just after it opened; he re-engages) is withdrawn at once and never goes physical while the new close is pending', () => {
    const { w, s, gates, p, b, step, fort, waiter } = waitRig();
    const c = fort.sealInside ?? fort.courtyard;
    const goal = groundAt(s, (c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2, 60);
    const pos = { ...p.pos };
    if (!b.bossInfo().engaged) b.notice(w.ctx(), { ...goal }, 'hit');
    let cancels = 0, reset = -1, physPending = 0;
    s.events.on('teleportCancelled', (e: B) => { if (e.actorId === waiter.id && reset >= 0) cancels++; });
    if ((globalThis as B).process?.env?.DL_DBG) { s.events.on('teleportCancelled', (e: B) => { if (e.actorId === waiter.id) console.log(`DLRC t ${s.time.toFixed(3)} cancel ${e.reason}`); }); s.events.on('teleport', (e: B) => { if (e.actorId === waiter.id) console.log(`DLRT t ${s.time.toFixed(3)} ${e.phase}`); }); }
    for (let i = 0; i < 60 * 12; i++) {
      const dx = goal.x - pos.x, dz = goal.z - pos.z, d = Math.hypot(dx, dz), k = d > 0.2 ? 0.2 / d : 1;
      pos.x += dx * k; pos.z += dz * k;
      pos.y = s.physics.groundHeight(pos.x, pos.z, Math.max(pos.y, goal.y) + 1.5).y + 0.002;
      Object.assign(p.pos, pos);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      // the moment its return mark has opened: reset the Ronin (his doors open), and he re-engages on the next step
      if (reset < 0 && waiter.seq === 'tell' && waiter.returnFort && !waiter.bodyPresent()) {
        reset = s.time;
        b.disengage(w.ctx());
        step(scriptedInput([], [], [], Math.PI));
        b.notice(w.ctx(), { ...p.pos }, 'hit');
      }
      step(scriptedInput([], [], [], Math.PI));
      if (reset >= 0 && waiter.doorFortNow(w.ctx()) && waiter.presence >= 0.5) physPending++;
      if ((globalThis as B).process?.env?.DL_DBG && reset >= 0 && s.time - reset < 0.6) console.log(`DLR t ${(s.time - reset).toFixed(3)} ${waiter.seq} ${waiter.seqT.toFixed(2)} wait ${waiter.waitingClose ? 1 : 0} ret ${waiter.returnFort ? 1 : 0} plain ${waiter.returnPlain ? 1 : 0} df ${waiter.doorFortNow(w.ctx()) ? 1 : 0} eng ${waiter.bossEngaged(w.ctx()) ? 1 : 0} pres ${waiter.presence.toFixed(2)} po ${waiter.phaseOut ? 1 : 0} perch ${waiter.perchWait ? 1 : 0}`);
      if (reset >= 0 && s.time - reset > 4) break;
    }
    console.log(`[doorline] r5 reset: reset at a mark ${reset >= 0}; teleportCancelled after it ${cancels}; physical while the new close was pending ${physPending} ticks; waiting ${waiter.waitingClose}; doors ${gates.isClosed(fort.id) ? 'shut' : 'open'}`);
    expect(reset).toBeGreaterThanOrEqual(0);
    expect(cancels).toBeGreaterThan(0);
    expect(physPending).toBe(0);
  }, 300_000);
});
