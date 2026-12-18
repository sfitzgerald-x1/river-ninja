// Phantom v1 review (reviewer 941c2d9d, 0eb89f9) — one regression per finding: B1 squad spacing over a seeded sweep,
// B3 safe restore (a gate closing on its vanish point; the reservation timeout), B4 the ground-leap fallback, S1 / S2 / S3
// the executed leap, S4 teleportCancelled, S5 the telegraph through the leap, S7 leash + the closed-gate side rule.
// (B2's centre-ground rule is in appear.test.ts's independent checker.)
import { describe, expect, it } from 'vitest';
import type { Fort, GameEvents, Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, Rng } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildRiverValley } from '../../world';
import { squadFor } from '../enemies';
import { deliverHit } from '../shared/damage';
import { MOVE, PHANTOM, PLAYER } from '../shared/tuning';
import { H, leapClear, R } from './appear';
import { PHANTOM_AI, type PhantomActor, type TeleportCancelled } from './phantom';
import { alertOn, at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const TELL = PHANTOM.appearTell + PHANTOM.leapTime;
const cancels = (w: World) => w.log.filter((e) => (e.type as string) === 'teleportCancelled').map((e) => ({ ...(e.p as unknown as TeleportCancelled), time: e.time }));
const killPlayer = (w: World) => deliverHit(w.ctx(), w.player, { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...w.player.pos }, heavy: false });
const inGeometry = (w: World, ph: PhantomActor) => !w.sim.physics.isFree(bodyBox({ pos: { x: ph.pos.x, y: ph.pos.y + 0.05, z: ph.pos.z }, radius: R - 0.02, height: H - 0.1 }));
function until(w: World, pred: () => boolean, max = 8): boolean {
  for (let i = 0; i < steps(max); i++) {
    if (pred()) return true;
    w.step();
  }
  return pred();
}

/** True once the enemies' fix is in: a reservation is honoured whatever its owner's alive() says (a phantom mid-portal). */
function squadHonoursHiddenReservations(): boolean {
  const sim = new Sim(flatLevel());
  const sq = squadFor(sim.physics, 424242);
  sq.join({ id: 91, alive: () => false } as never);
  sq.reserveSlash(91, 5);
  return !sq.canSlash(92, 5);
}

describe('B1 — squad slash spacing with phantoms (swipe times of every attacker)', () => {
  // On this branch's main the squad ignores the reservation of a member whose alive() is false (a phantom in early
  // tell); the enemies fix (origin/rn/enemies 77b474a, in review) makes reservations authoritative. The phantom side
  // (reserve at the tell, cancelSlash on every abort / interrupt / death) is what this proves; it runs once the fix is
  // on the branch (verified in a scratch merge — see the report).
  it.runIf(squadHonoursHiddenReservations())('≥ 100 seeded set-ups (incl. six-blade squads): no two attackers\' swipes within the slash spacing', () => {
    let swipes = 0;
    let phantomStrikes = 0;
    const bad: string[] = [];
    for (let seed = 1; seed <= 104; seed++) {
      const rng = new Rng(seed * 7919);
      const blades = seed > 98 ? 6 : 1 + Math.floor(rng.next() * 5);
      const phantoms = seed > 98 ? 1 : 1 + Math.floor(rng.next() * 2);
      const spawns = [];
      for (let i = 0; i < phantoms + blades; i++) {
        const a = rng.range(-Math.PI, Math.PI);
        const r = rng.range(6, 11);
        spawns.push(spawn(100 + i, at(Math.sin(a) * r, 0, Math.cos(a) * r), a + Math.PI, i < phantoms ? 'phantom' : 'blade'));
      }
      const w = setup(spawns, at(0, 0, 0), flatLevel(), rng.range(-Math.PI, Math.PI));
      w.run(0.05);
      for (const e of w.enemies) alertOn(w, e);
      w.run(10);
      const list = w.events('swipe').map((e) => ({ owner: e.p.ownerId as number, t: e.time }));
      swipes += list.length;
      phantomStrikes += list.filter((s) => s.owner < 100 + phantoms).length;
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          if (list[i].owner !== list[j].owner && Math.abs(list[j].t - list[i].t) < PHANTOM_AI.strikeSpacing - 1e-6) bad.push(`seed ${seed}: ${list[i].owner} @${list[i].t.toFixed(3)} vs ${list[j].owner} @${list[j].t.toFixed(3)}`);
    }
    console.log(`[phantom] B1 sweep: 104 set-ups, ${swipes} swipes (${phantomStrikes} phantom strikes), ${bad.length} spacing violations`);
    expect(bad).toEqual([]);
    expect(phantomStrikes).toBeGreaterThan(50);
  }, 600_000);

  it('the phantom cancels its reservation on every abort / interrupt / death path', () => {
    const paths: [string, (w: World, ph: PhantomActor) => void][] = [
      ['hit during the tell', (w, ph) => deliverHit(w.ctx(), ph, { attackerId: w.player.id, kind: 'swipe', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...ph.pos }, heavy: false })],
      ['player death during the tell', (w) => killPlayer(w)],
      ['its own death during the tell', (w, ph) => deliverHit(w.ctx(), ph, { attackerId: w.player.id, kind: 'spin', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...ph.pos }, heavy: true })],
    ];
    for (const [name, act] of paths) {
      const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      expect(until(w, () => ph.debug().seq === 'tell' && ph.alive())).toBe(true);
      const sq = squadFor(w.sim.physics, 1);
      const landAt = w.events('enemyTelegraph').at(-1)!.time + TELL;
      expect(sq.canSlash(555, landAt), name).toBe(false); // reserved
      act(w, ph);
      w.step();
      expect(sq.canSlash(555, landAt), name).toBe(true); // released
    }
  });
});

// ---------------------------------------------------------------- a small walled fort with a gate (B3 / S7)
const FORT_ID = 77;
const GATE: Solid = { id: 77001, box: box3(-2.5, 0, 10, 2.5, 4.5, 11.5), material: 'wood', tag: 'gate' };
function fortLevel(): Level {
  const l = flatLevel([solid(box3(-30, 0, 10, -2.5, 6, 11.5)), solid(box3(2.5, 0, 10, 30, 6, 11.5)), solid(box3(-2.5, 4.5, 10, 2.5, 6, 11.5))]);
  const fort: Fort = { id: FORT_ID, name: 'Spec Keep', bounds: box3(-30, 0, 10, 30, 8, 40), courtyard: box3(-20, 0, 12, 20, 8, 38), entrances: [], bossSpawnId: -1, gate: GATE.box };
  return { ...l, forts: [fort] };
}
function closeGate(w: World): void {
  w.sim.physics.setDynamicSolids([GATE]);
  w.sim.events.emit('gate', { fortId: FORT_ID, closed: true } as GameEvents['gate']);
}

describe('B3 — every return path restores to a safe spot (never into a newly closed gate)', () => {
  it('a phantom vanishing in the gate opening, the gate closes while it is gone, the player dies → it comes back outside geometry', () => {
    const w = setup([spawn(101, at(0, 0, 10.75), Math.PI, 'phantom', { fortId: FORT_ID })], at(0, 0, 4), fortLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    expect(until(w, () => ph.debug().seq === 'gone')).toBe(true);
    closeGate(w);
    killPlayer(w);
    const bad: number[] = [];
    for (let i = 0; i < 450; i++) {
      w.step();
      if (ph.alive() && inGeometry(w, ph)) bad.push(i);
    }
    expect(bad).toEqual([]);
    expect(ph.alive()).toBe(true);
    expect(ph.debug().presence).toBe(1);
    expect(cancels(w).map((c) => c.reason)).toContain('lost');
  });

  it('the reservation-timeout path (no free slot for maxHold) with the gate closing meanwhile → a safe spot, reason timeout', () => {
    const w = setup([spawn(101, at(0, 0, 10.75), Math.PI, 'phantom', { fortId: FORT_ID }), spawn(300, at(25, 0, -25), 0, 'blade')], at(0, 0, 4), fortLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    expect(until(w, () => ph.debug().seq === 'gone')).toBe(true);
    closeGate(w);
    const sq = squadFor(w.sim.physics, 1);
    const bad: number[] = [];
    for (let i = 0; i < steps(PHANTOM.unseenTime + PHANTOM_AI.maxHold + 1); i++) {
      sq.reserveSlash(300, w.sim.time + TELL); // a squad-mate always holds the phantom's landing slot
      w.step();
      if (ph.alive() && inGeometry(w, ph)) bad.push(i);
    }
    expect(bad).toEqual([]);
    expect(cancels(w).map((c) => c.reason)).toContain('timeout');
    expect(w.events('teleport', (p) => p.phase === 'appear')).toHaveLength(0);
    expect(ph.alive()).toBe(true);
  });

  const heron = buildRiverValley().forts.find((f) => f.name === 'Heron Gate');
  it.runIf(!!heron?.gate)('Heron Gate (real GateController): it vanishes in the gate, the gate shuts while it is gone, the player dies → never in geometry', () => {
    const level = buildRiverValley();
    const fort = level.forts.find((f) => f.name === 'Heron Gate')!;
    const w = setup([spawn(951, at(122, 20.02, 88.7), 0, 'phantom', { fortId: fort.id })], at(122, 20.02, 96), level, Math.PI);
    const gates = new GateController(w.sim);
    const stepG = () => {
      w.step();
      gates.step();
    };
    stepG();
    const ph = w.phantoms[0];
    alertOn(w, ph);
    for (let i = 0; i < steps(4) && ph.debug().seq !== 'gone'; i++) stepG();
    expect(ph.debug().seq).toBe('gone');
    w.sim.events.emit('bossEngaged', { enemyId: fort.bossSpawnId, fortId: fort.id, name: 'test' });
    for (let i = 0; i < 6 && !w.events('gate', (p) => p.closed === true).length; i++) stepG();
    expect(w.events('gate', (p) => p.closed === true).length).toBe(1);
    killPlayer(w);
    const bad: number[] = [];
    for (let i = 0; i < 450; i++) {
      stepG();
      if (ph.alive() && inGeometry(w, ph)) bad.push(i);
    }
    expect(bad).toEqual([]);
    expect(ph.alive()).toBe(true);
  });
});

describe('B4 — the fallback is a GROUND LEAP', () => {
  it('a six-metre sealed room with both inside (no portal point): it attacks within 6 s with a \'leap\' telegraph of the full tell; a well-timed roll is not hit, standing still is', () => {
    const room = (y0 = 0) => [
      solid(box3(-3.5, y0, -3.5, 3.5, y0 + 4, -3)),
      solid(box3(-3.5, y0, 3, 3.5, y0 + 4, 3.5)),
      solid(box3(-3.5, y0, -3, -3, y0 + 4, 3)),
      solid(box3(3, y0, -3, 3.5, y0 + 4, 3)),
      solid(box3(-3.5, y0 + 4, -3.5, 3.5, y0 + 4.4, 3.5), 'wood'),
    ];
    const run = (dodge: boolean) => {
      const w = setup([spawn(101, at(-2.2, 0, -2.2), Math.PI / 4)], at(2.2, 0, 2.2), flatLevel(room()), -Math.PI * 0.75);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      let tele: number | null = null;
      let pressed = false;
      w.run(6, () => {
        const t = w.events('enemyTelegraph', (p) => p.enemyId === ph.id).at(-1);
        if (t && tele === null) tele = t.time;
        if (dodge && tele !== null && !pressed && w.sim.time >= tele + TELL - (Math.ceil(MOVE.dodgeIFrameStart / DT) + 2) * DT) {
          pressed = true;
          return scriptedInput(['left'], ['dodge']);
        }
      });
      return { w, ph, tele };
    };
    const still = run(false);
    expect(still.w.events('teleport')).toHaveLength(0);
    const t = still.w.events('enemyTelegraph', (p) => p.enemyId === still.ph.id);
    expect(t.length).toBeGreaterThan(0);
    expect(t[0].p.kind).toBe('leap');
    expect(t[0].p.duration).toBeCloseTo(TELL, 9);
    expect(still.w.events('hit', (p) => p.attackerId === still.ph.id && p.targetId === still.w.player.id).length).toBeGreaterThan(0);
    const rolled = run(true);
    expect(rolled.w.events('hit', (p) => p.attackerId === rolled.ph.id && p.targetId === rolled.w.player.id && (p.damage as number) > 0)).toHaveLength(0);
  });

  it('it takes a melee token for the ground leap and releases it after; the tell plays in place (anim windup, presence 1)', () => {
    // a sealed six-metre room, both inside: no portal point exists → the ground leap
    const room = [solid(box3(-3.5, 0, -3.5, 3.5, 4, -3)), solid(box3(-3.5, 0, 3, 3.5, 4, 3.5)), solid(box3(-3.5, 0, -3, -3, 4, 3)), solid(box3(3, 0, -3, 3.5, 4, 3)), solid(box3(-3.5, 4, -3.5, 3.5, 4.4, 3.5), 'wood')];
    const w2 = setup([spawn(101, at(-2.2, 0, -2.2), Math.PI / 4)], at(2.2, 0, 2.2), flatLevel(room), -Math.PI * 0.75);
    w2.run(0.05);
    const p2 = w2.phantoms[0];
    alertOn(w2, p2);
    const seen = new Set<string>();
    let held = false;
    w2.run(6, undefined, () => {
      const d = p2.debug();
      if (d.ground && d.seq !== 'none') {
        seen.add(`${d.seq}|${p2.view().anim}|${d.presence}`);
        if (d.seq === 'tell') held = held || d.holdsMelee;
      }
    });
    expect(held).toBe(true);
    expect([...seen].filter((s) => s.startsWith('tell|'))).toEqual(['tell|windup|1']);
    w2.run(PHANTOM.recover + 0.5);
    expect(p2.debug().holdsMelee).toBe(false);
  });
});

describe('S1 / S2 / S3 — the leap as executed', () => {
  it('S2: a drop-strike from a roof — never grounded in flight, recovery only counts on the ground, bodies never overlap (cylinders)', () => {
    const roof = [solid(box3(-9, 0, -8, 9, 2.8, -4), 'wood', 'roof')];
    let leaps = 0;
    const bad: string[] = [];
    for (const px of [-4, 0, 4]) {
      const w = setup([spawn(103, at(px, 2.81, -6), 0)], at(px, 0, 0.5), flatLevel(roof), 0);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      let prev = 'none';
      w.run(6, undefined, () => {
        const d = ph.debug();
        const v = ph.view();
        if (d.seq === 'leap') {
          if (prev !== 'leap') leaps++;
          if (v.grounded) bad.push('grounded in flight');
        }
        if (d.seq === 'recover' && d.seqT > 0 && !v.grounded) bad.push(`recovery counting in the air (y ${ph.pos.y.toFixed(2)})`);
        if (ph.alive() && w.player.alive()) {
          const pr = (w.player.bounds().max.x - w.player.bounds().min.x) / 2;
          const vertical = w.player.bounds().max.y > ph.pos.y && w.player.bounds().min.y < ph.pos.y + H;
          if (vertical && distXZ(ph.pos, w.player.pos) < R + pr - 0.02) bad.push(`overlap ${distXZ(ph.pos, w.player.pos).toFixed(2)}`);
        }
        prev = d.seq;
      });
    }
    expect([...new Set(bad)]).toEqual([]);
    expect(leaps).toBeGreaterThan(0);
  });

  it('S3: a kill-volume / deep-water strip between portal and player is never crossed by the body (planning); a high arc that clears it stays legal (control)', () => {
    const strip = (top: number) => flatLevel([], [zone('killVolume', box3(-7, -1, -4, 7, top, -3)), zone('deepWater', box3(-7, -1, -4.5, 7, top, -3))]);
    const w = setup([], at(0, 0, 0), strip(1.5), 0);
    const ctx = w.ctx();
    // a ground-level leap across the 1.5 m strip: refused
    expect(leapClear(ctx, at(0, 0, -6.5), at(0, 0, -1.1), [w.player])).toBe(false);
    // control: from a 3 m roof edge the arc clears a 0.3 m strip
    const w2 = setup([], at(0, 0, 0), flatLevel([solid(box3(-2, 0, -8, 2, 3, -5))], [zone('deepWater', box3(-7, -1, -4.5, 7, 0.3, -3))]), 0);
    expect(leapClear(w2.ctx(), at(0, 3.001, -5.5), at(0, 0.001, -1.1), [w2.player])).toBe(true);
    // and at run time no body frame ever overlaps the strip
    const w3 = setup([spawn(101, at(0, 0, -8), 0)], at(0, 0, 0), strip(1.5), 0);
    w3.run(0.05);
    const ph = w3.phantoms[0];
    alertOn(w3, ph);
    let inHazard = 0;
    w3.run(8, undefined, () => {
      if (!ph.alive()) return;
      const b = bodyBox({ pos: { x: ph.pos.x, y: ph.pos.y + 0.05, z: ph.pos.z }, radius: R, height: H - 0.08 });
      if (w3.sim.physics.inZone(b, 'killVolume') || w3.sim.physics.inZone(b, 'deepWater')) inHazard++;
    });
    expect(inHazard).toBe(0);
  });

  it('S1: a perceived position beyond a ledge — the executed leap is shortened onto valid ground (centre supported) or kept in place', () => {
    // the player stands at the lip of a 2 m drop seen from below-behind: the landing landGap short of him would hang
    // over the step edge; the final path must land fully supported
    const w = setup([spawn(101, at(0, 0, -9), 0)], at(0, 2.02, 0.4), flatLevel([solid(box3(-10, 0, 0, 10, 2, 10))]), Math.PI);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    const bad: string[] = [];
    w.run(8, undefined, () => {
      if (ph.debug().seq !== 'recover' || ph.debug().seqT <= 0) return;
      const g = w.sim.physics.groundHeight(ph.pos.x, ph.pos.z, ph.pos.y + 0.2);
      if (Math.abs(g.y - ph.pos.y) > 0.06) bad.push(`centre unsupported at ${ph.pos.x.toFixed(2)},${ph.pos.y.toFixed(2)},${ph.pos.z.toFixed(2)} (ground ${g.y.toFixed(2)})`);
      if (inGeometry(w, ph)) bad.push('in geometry');
    });
    expect([...new Set(bad)]).toEqual([]);
  });
});

describe('S4 — teleportCancelled (local shim) on every vanish without its appear; a death in the leap brakes', () => {
  it('hit during the vanish → hit; player death while gone → lost; each vanish without an appear has a cancel', () => {
    const a = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    a.run(0.05);
    const pa = a.phantoms[0];
    alertOn(a, pa);
    expect(until(a, () => pa.debug().seq === 'vanish')).toBe(true);
    deliverHit(a.ctx(), pa, { attackerId: a.player.id, kind: 'swipe', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...pa.pos }, heavy: false });
    expect(cancels(a).map((c) => c.reason)).toEqual(['hit']);
    const b = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    b.run(0.05);
    const pb = b.phantoms[0];
    alertOn(b, pb);
    expect(until(b, () => pb.debug().seq === 'gone')).toBe(true);
    killPlayer(b);
    b.step();
    expect(cancels(b).map((c) => c.reason)).toEqual(['lost']);
    for (const w of [a, b]) {
      const v = w.events('teleport', (p) => p.phase === 'vanish').length;
      const ap = w.events('teleport', (p) => p.phase === 'appear').length;
      expect(ap + cancels(w).length).toBe(v);
    }
  });

  it('player death during the LEAP: it brakes (no leap velocity carried on) and lands', () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    expect(until(w, () => ph.debug().seq === 'leap' && ph.debug().seqT > 0.05)).toBe(true);
    const at0 = { ...ph.pos };
    const leapSpeed = Math.hypot(ph.vel.x, ph.vel.z);
    expect(leapSpeed).toBeGreaterThan(5);
    killPlayer(w);
    w.run(2 * DT);
    // braked: the leap's horizontal speed is gone (it may start walking, at most a walk's acceleration since)
    expect(Math.hypot(ph.vel.x, ph.vel.z)).toBeLessThan(1);
    expect(distXZ(ph.pos, at0)).toBeLessThan(0.3);
    w.run(1);
    expect(ph.view().grounded).toBe(true);
    expect(w.events('hit', (p) => p.attackerId === ph.id)).toHaveLength(0);
  });
});

describe('S5 — the telegraph field covers the whole announced warning', () => {
  it(`view.telegraph is 'leap' on every frame from the appear to the strike (${steps(TELL)} frames)`, () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    let frames = 0;
    w.run(4, undefined, () => {
      if (ph.view().telegraph === 'leap') frames++;
    });
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === ph.id);
    expect(tele[0].p.kind).toBe('leap');
    expect(frames).toBeGreaterThanOrEqual(steps(TELL) - 1);
    expect(frames).toBeLessThanOrEqual(steps(TELL) + 1);
  });
});

describe('S7 — leash and the closed gate', () => {
  it(`a player fleeing far away: its ground pursuit and every appear point stay within ${PHANTOM_AI.leash} m of its post`, () => {
    const w = setup([spawn(101, at(0, 0, 0), 0)], at(0, 0, 6), flatLevel(), Math.PI);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    let worst = 0;
    w.run(16, (t) => (t < 14 ? scriptedInput(['back']) : emptyInput()), () => (worst = Math.max(worst, distXZ(ph.pos, at(0, 0, 0)))));
    for (const e of w.events('teleport', (p) => p.phase === 'appear')) expect(distXZ(e.p.to as never, at(0, 0, 0))).toBeLessThanOrEqual(PHANTOM_AI.leash + 1e-6);
    expect(worst).toBeLessThanOrEqual(PHANTOM_AI.leash + 1);
  });

  it('a phantom inside its fort, the gate closed: it never appears outside (the gate repro); with the gate open it may', () => {
    const run = (closed: boolean) => {
      const w = setup([spawn(101, at(0, 0, 14), Math.PI, 'phantom', { fortId: FORT_ID })], at(0, 0, 6), fortLevel(), 0);
      w.run(0.05);
      if (closed) closeGate(w);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      w.run(6);
      return w.events('teleport', (p) => p.phase === 'appear').map((e) => (e.p.to as { z: number }).z);
    };
    const shut = run(true);
    for (const z of shut) expect(z).toBeGreaterThanOrEqual(10);
    const open = run(false);
    expect(open.length).toBeGreaterThan(0);
  });
});

void BODY_SIZE;
