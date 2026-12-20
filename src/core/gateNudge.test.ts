import { describe, expect, it } from 'vitest';
import type { Actor, GameEvents, Level } from './contract';
import { GATE_HOLD_S, GATE_SWING_S, GATE_NUDGE_AXES, GATE_NUDGE_HOLD_S, GATE_NUDGE_PROGRESS_S, GATE_NUDGE_SPEED, GateController, clearAlong, clearLine, nudgeAxis, sweepHits } from './gates';
import { box3 } from './math';
import { Sim } from './sim';
import { makeTestLevel } from './testLevel';

// The door-line rule: a player cannot hold a fort's gate / ward open by standing on its line.
function levelWithGate(wards?: ReturnType<typeof box3>[]): Level {
  const l = makeTestLevel();
  const f = l.forts[0];
  return {
    ...l,
    forts: [{ ...f, gate: box3(-2, 0, 150, 2, 4, 151), courtyard: box3(-10, 0, 150.5, 10, 10, 170), wards, sealInside: undefined }, ...l.forts.slice(1)],
  };
}
type Body = Actor & { box: ReturnType<typeof box3> };
const body = (id: number, faction: string, b: ReturnType<typeof box3>): Body => {
  const a = { id, box: b, alive: () => true, update() {}, faction } as unknown as Body;
  (a as { bounds: () => unknown }).bounds = () => a.box;
  return a;
};
/** A player whose box starts at z (0.6 m deep, 0.6 m wide around x). */
const playerAt = (z: number, x = 0) => body(1, 'player', box3(x - 0.3, 0, z, x + 0.3, 1.8, z + 0.6));

function setup(wards?: ReturnType<typeof box3>[], camera?: () => { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } } | null) {
  const level = levelWithGate(wards);
  const sim = new Sim(level);
  const gates = new GateController(sim, { swing: true, camera });
  const fortId = level.forts[0].id;
  const nudges: GameEvents['gateNudge'][] = [];
  sim.events.on('gateNudge', (e) => nudges.push(e));
  const run = (seconds: number, dt = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      sim.time += dt;
      gates.step();
    }
  };
  return { level, sim, gates, fortId, nudges, run };
}

describe('door-line nudge (GateController, swing)', () => {
  it('a player on the gate line with his centre inside is nudged inward only after GATE_NUDGE_HOLD_S', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(150.4); // body over the gate (z 150–151), centre at 150.7: inside the courtyard (≥ 150.5)
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges).toEqual([]);
    run(0.1);
    expect(nudges.length).toBeGreaterThan(0);
    const n = nudges.at(-1)!;
    expect(n.fortId).toBe(fortId);
    expect(n.actorId).toBe(1);
    expect(n.dir).toEqual({ x: 0, y: 0, z: 1 }); // inward (the shortest way off that keeps him inside)
    expect(n.minClear).toBeCloseTo(151 - 150.4 + 0.05, 6);
  });

  it('the swing runs behind him once he is off the line: no nudge after, and the gate goes solid', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.1);
    expect(nudges.length).toBeGreaterThan(0);
    pl.box = box3(-0.3, 0, 151.1, 0.3, 1.8, 151.7); // the motor walked him off the line (still within GATE_CLEAR_M)
    const count = nudges.length;
    expect(sim.time).toBeLessThan(GATE_HOLD_S); // before the clearance hold would have let the swing start
    run(GATE_SWING_S + 0.05); // a nudge cleared him: the swing starts at once and completes, not after GATE_HOLD_S
    expect(nudges.length).toBe(count);
    expect(gates.isClosed(fortId)).toBe(true);
  });

  it('an enemy on the line still holds it: no nudge', () => {
    const { sim, fortId, nudges, run } = setup();
    sim.add(playerAt(150.4, 1));
    sim.add(body(7, 'enemy', box3(-1.3, 0, 150.2, -0.7, 1.8, 150.8)));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(5);
    expect(nudges).toEqual([]);
  });

  it('no nudge while his centre is outside the fort (his leash covers that)', () => {
    const { sim, fortId, nudges, run } = setup();
    sim.add(playerAt(149.8)); // over the gate, centre at 150.1: outside the courtyard
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(5);
    expect(nudges).toEqual([]);
  });

  it('the hold counts the condition, not time since engage: a late re-entry waits the full hold again', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(155); // well inside, off the line
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    // keep the gate from closing: an enemy lingers in the doorway first, then leaves
    const guard = body(7, 'enemy', box3(-1.9, 0, 150.2, -1.3, 1.8, 150.8));
    sim.add(guard);
    run(5);
    sim.actors = sim.actors.filter((a) => a !== guard);
    pl.box = box3(-0.3, 0, 150.4, 0.3, 1.8, 151.0); // he steps back onto the line
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges).toEqual([]);
    run(0.1);
    expect(nudges.length).toBeGreaterThan(0);
    // Lead's ruling, no second grace: he steps off and straight back on, and is nudged THE STEP he touches the line
    pl.box = box3(-0.3, 0, 152, 0.3, 1.8, 152.6);
    sim.add(guard); // keep the gate open so he can re-enter
    run(0.2);
    sim.actors = sim.actors.filter((a) => a !== guard);
    pl.box = box3(-0.3, 0, 150.4, 0.3, 1.8, 151.0);
    const count = nudges.length;
    run(1 / 60);
    expect(nudges.length).toBe(count + 1);
  });

  it('a fresh engagement starts with a fresh hold (the no-second-grace flag clears when the fort opens)', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.length).toBeGreaterThan(0);
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId });
    const count = nudges.length;
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges.length).toBe(count);
  });

  it('a ward strip counts as the line too; its nudge carries him off the strip to the inside', () => {
    const ward = box3(-10, 0, 150.5, -9, 6, 170); // the west strip, inside the courtyard's west edge
    const { sim, fortId, nudges, run } = setup([ward]);
    const pl = body(1, 'player', box3(-9.7, 0, 160, -9.1, 1.8, 160.6)); // on the strip, centre inside
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.1);
    const n = nudges.at(-1)!;
    expect(n.dir).toEqual({ x: 1, y: 0, z: 0 });
    expect(n.minClear).toBeCloseTo(-9 - -9.7 + 0.05, 6);
  });

  it('an axis that makes no progress in GATE_NUDGE_PROGRESS_S is abandoned for the next clear inward one; none left = no nudge', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 });
    run(GATE_NUDGE_PROGRESS_S + 0.05); // he does not move (blocked)
    const second = nudges.at(-1)!.dir;
    expect(second).not.toEqual({ x: 0, y: 0, z: 1 });
    expect(second.z).toBe(0); // a sideways axis whose end point keeps him inside
    run(2 * GATE_NUDGE_PROGRESS_S + 0.1); // both sideways axes fail too; -z would put his centre outside
    // then the inward diagonals (last resort) get their window each, and fail the same way
    run(4 * GATE_NUDGE_PROGRESS_S + 0.2);
    const count = nudges.length;
    run(1);
    expect(nudges.length).toBe(count);
  });

  it('never nudges without `swing` (tests and preview pages keep the legacy close)', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const nudges: unknown[] = [];
    sim.events.on('gateNudge', (e) => nudges.push(e));
    sim.add(playerAt(150.4));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: level.forts[0].id, name: 'Shogun' });
    for (let i = 0; i < 300; i++) {
      sim.time += 1 / 60;
      gates.step();
    }
    expect(nudges).toEqual([]);
  });

  it('clearAlong: the distance off every overlapped box along an axis, plus 5 cm', () => {
    const b = box3(-0.3, 0, 150.4, 0.3, 1.8, 151);
    const gate = box3(-2, 0, 150, 2, 4, 151);
    expect(clearAlong(b, [gate], 0, 1)).toBeCloseTo(0.65, 6);
    expect(clearAlong(b, [gate], 1, 0)).toBeCloseTo(2.35, 6);
    expect(clearAlong(b, [box3(5, 0, 0, 6, 1, 1)], 1, 0)).toBe(0);
  });

  it('review: the active axis is re-checked every step (what he overlaps changes as he moves)', () => {
    // a ward strip along the courtyard's south edge, east of the gate; he starts on the strip only
    const ward = box3(2, 0, 150.5, 9, 6, 151.5);
    const { sim, fortId, nudges, run } = setup([ward]);
    const pl = body(1, 'player', box3(2.2, 0, 150.9, 2.8, 1.8, 151.5));
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 });
    // he drifts west onto the gate as well: +z still clears both, the endpoint stays inside
    pl.box = box3(1.7, 0, 150.9, 2.3, 1.8, 151.5);
    run(0.05);
    const n = nudges.at(-1)!;
    expect(n.dir).toEqual({ x: 0, y: 0, z: 1 });
    expect(n.minClear).toBeCloseTo(151.5 - 150.9 + 0.05, 6);
  });

  it('review: minClear clears neighbouring boxes on the same axis too (clearLine)', () => {
    const b = box3(-0.3, 0, 0, 0.3, 1.8, 0.6);
    const a = box3(-1, 0, -1, 1, 3, 0.5);
    const next = box3(-1, 0, 0.5, 1, 3, 1.5); // butt-joined behind the first
    expect(clearAlong(b, [a, next], 0, 1)).toBeCloseTo(1.5 + 0.05, 6); // it already overlaps both
    const c = box3(-1, 0, 0.62, 1, 3, 2); // just past his body: clearing `a` would land him in `c`
    expect(clearAlong(b, [a, c], 0, 1)).toBeCloseTo(0.55, 6);
    expect(clearLine(b, [a, c], 0, 1)).toBeCloseTo(2 - 0.0 + 0.05, 6);
  });

  it('review: before GATE_HOLD_S, the hold does not count while the camera rig or another body near the doorway also holds the close', () => {
    const seg = { from: { x: 0, y: 1.5, z: 150.7 }, to: { x: 0, y: 2.5, z: 146 } }; // eye outside, across the gate
    const { sim, fortId, nudges, run } = setup(undefined, () => seg);
    sim.add(playerAt(150.4));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_HOLD_S - 0.1);
    expect(nudges).toEqual([]); // the camera holds it too: not solely his body
    run(GATE_NUDGE_HOLD_S + 0.2); // past GATE_HOLD_S the camera no longer holds the close: now it is his body alone
    expect(nudges.length).toBeGreaterThan(0);
    const s2 = setup();
    s2.sim.add(playerAt(150.4, 1));
    s2.sim.add(body(7, 'enemy', box3(-1.5, 0, 152, -0.9, 1.8, 152.6))); // near the doorway, not on the line
    s2.sim.events.emit('bossEngaged', { enemyId: 950, fortId: s2.fortId, name: 'Shogun' });
    s2.run(GATE_HOLD_S - 0.1);
    expect(s2.nudges).toEqual([]);
    s2.run(GATE_NUDGE_HOLD_S + 0.2);
    expect(s2.nudges.length).toBeGreaterThan(0);
  });

  it('review: a large sim.time jump neither satisfies the hold at once nor discards the active axis', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    sim.add(playerAt(150.4));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    sim.time += 5;
    gates.step();
    expect(nudges).toEqual([]); // the hold is capped per step
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 });
    sim.time += 5;
    gates.step();
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 }); // progress time is capped too: the axis survives
  });

  it('review r2: a corner leg may not cross a strip he is not on (the swept leg, not just its end)', () => {
    const level = levelWithGate();
    const f = level.forts[0];
    const a = box3(0, 0, 160, 1, 6, 161); // he is on this one
    const thin = box3(1.5, 0, 160, 1.6, 6, 161); // a thin strip just past it along +x
    const b = box3(0.4, 0, 160.2, 1.0, 1.8, 160.8);
    const out = { d: 0 };
    const i = nudgeAxis(f, b, [a, thin], 0, out);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(GATE_NUDGE_AXES[i]).not.toEqual([1, 0]); // +x would sweep through the thin strip
  });

  it('review r2: with a motor following each nudge at GATE_NUDGE_SPEED, a corner never oscillates: he leaves the line or the nudges stop', () => {
    // a corner of two strips (west and north), the Ronin-court shape
    const west = box3(-10, 0, 150.5, -9, 6, 170);
    const north = box3(-10, 0, 169, 10, 6, 170);
    const { sim, fortId, nudges, run } = setup([west, north]);
    const pl = body(1, 'player', box3(-9.7, 0, 169.2, -9.1, 1.8, 169.8));
    sim.add(pl);
    sim.events.on('gateNudge', (e) => {
      const step = GATE_NUDGE_SPEED / 60;
      pl.box = box3(pl.box.min.x + e.dir.x * step, 0, pl.box.min.z + e.dir.z * step, pl.box.max.x + e.dir.x * step, 1.8, pl.box.max.z + e.dir.z * step);
    });
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 3);
    const onLine = [west, north].some((w) => pl.box.min.x < w.max.x && pl.box.max.x > w.min.x && pl.box.min.z < w.max.z && pl.box.max.z > w.min.z);
    expect(onLine).toBe(false);
    const count = nudges.length;
    run(1);
    expect(nudges.length).toBe(count); // off the line: no more nudges
  });

  it('review r3: a corner leg that would sweep through a thin strip (the 360-tick oscillation fixture) now leaves the line', () => {
    // west strip, north strip, and a thin strip at the west strip's inner edge: clearing the west strip along +x sweeps
    // through the thin one (its end point does not touch it), then -x off the thin one sends him back: on cfeb70a2 the
    // two alternate without either being masked
    const west = box3(-10, 0, 150.5, -9, 6, 170);
    const north = box3(-10, 0, 169.0, 10, 6, 170);
    const thin = box3(-9.08, 0, 168.0, -9.0, 6, 170); // a thin strip at the west strip's inner edge, past his body
    const { sim, gates, fortId, nudges, run } = setup([west, north, thin]);
    const pl = body(1, 'player', box3(-9.7, 0, 169.2, -9.1, 1.8, 169.8));
    sim.add(pl);
    sim.events.on('gateNudge', (e) => {
      const step = GATE_NUDGE_SPEED / 60;
      pl.box = box3(pl.box.min.x + e.dir.x * step, 0, pl.box.min.z + e.dir.z * step, pl.box.max.x + e.dir.x * step, 1.8, pl.box.max.z + e.dir.z * step);
    });
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 360 / 60);
    const onLine = [west, north, thin].some((w) => pl.box.min.x < w.max.x && pl.box.max.x > w.min.x && pl.box.min.z < w.max.z && pl.box.max.z > w.min.z);
    expect(onLine).toBe(false);
    run(3.5);
    expect(gates.isClosed(fortId)).toBe(true);
    void nudges;
  });

  it('review r3: a nudge making exactly GATE_NUDGE_MIN_PROGRESS per window is never masked', () => {
    // a deep strip along +z: the only clear inward axis is +z (2.95 m); -z ends outside, ±x are too long
    const strip = box3(-9.5, 0, 150.5, 9.5, 6, 153.5);
    const { sim, fortId, nudges, run } = setup([strip]);
    const pl = body(1, 'player', box3(-0.3, 0, 150.6, 0.3, 1.8, 151.2));
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    while (nudges.length === 0) run(1 / 60); // stop on the first nudge's tick: the window starts here
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 });
    const perTick = 0.3 / (GATE_NUDGE_PROGRESS_S * 60); // exactly the minimum, per window
    // the motor moves him only on ticks after a nudge, so each window's travel is exactly 60 × perTick
    let moving = nudges.length > 0;
    for (let i = 0; i < 4 * 60; i++) {
      if (moving) pl.box = box3(-0.3, 0, pl.box.min.z + perTick, 0.3, 1.8, pl.box.max.z + perTick);
      const before = nudges.length;
      run(1 / 60);
      moving = nudges.length > before;
    }
    expect(nudges.length).toBeGreaterThan(200);
    expect(nudges.every((n) => n.dir.z === 1 && n.dir.x === 0)).toBe(true);
  });

  it("Lead's ruling: at a corner where no straight axis is left, the diagonal (the sum of the two strips' inward normals) is used", () => {
    const level = levelWithGate();
    const f = level.forts[0];
    const west = box3(-10, 0, 150.5, -9.3, 6, 170);
    const south = box3(-10, 0, 150.5, 10, 6, 151.2);
    const b = box3(-9.7, 0, 150.7, -9.1, 1.8, 151.3);
    const out = { d: 0 };
    // straight axes unavailable (masked as they would be by blocked solids at the Empress's NE corner)
    const i = nudgeAxis(f, b, [west, south], 0b1111, out);
    expect(i).toBeGreaterThanOrEqual(4);
    const [ax, az] = GATE_NUDGE_AXES[i];
    expect(ax).toBeGreaterThan(0);
    expect(az).toBeGreaterThan(0);
    // the diagonal clears both strips
    const m = box3(b.min.x + ax * out.d, 0, b.min.z + az * out.d, b.max.x + ax * out.d, 1.8, b.max.z + az * out.d);
    for (const w of [west, south]) expect(m.min.x >= w.max.x || m.max.x <= w.min.x || m.min.z >= w.max.z || m.max.z <= w.min.z).toBe(true);
  });

  it('review r4: stepping back onto the line DURING the swing is nudged at once (no second grace mid-swing)', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    pl.box = box3(-0.3, 0, 151.1, 0.3, 1.8, 151.7); // walked off
    run(2 / 60); // the swing starts
    expect(gates.isClosing(fortId)).toBe(true);
    const count = nudges.length;
    pl.box = box3(-0.3, 0, 150.4, 0.3, 1.8, 151.0); // back on, mid-swing
    run(1 / 60);
    expect(nudges.length).toBe(count + 1);
  });

  it('review r4: once nudged, the camera rig or a boss near the doorway no longer suppresses the nudge', () => {
    let seg: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } } | null = null;
    const { sim, fortId, nudges, run } = setup(undefined, () => seg);
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.length).toBeGreaterThan(0);
    seg = { from: { x: 0, y: 1.5, z: 150.7 }, to: { x: 0, y: 2.5, z: 146 } }; // camera now across the gate
    sim.add(body(7, 'enemy', box3(-1.5, 0, 152, -0.9, 1.8, 152.6))); // and the boss near the doorway
    const count = nudges.length;
    run(1 / 60);
    expect(sim.time).toBeLessThan(GATE_HOLD_S);
    expect(nudges.length).toBe(count + 1);
  });

  it('review r4: sweepHits is a true swept-AABB test (an enclosing rectangle would wrongly reject this diagonal)', () => {
    const b = box3(0, 0, 0, 1, 1.8, 1);
    // moving +x+z by (3, 3): a box sitting in the enclosing rectangle's corner (+x, low z) is never touched
    expect(sweepHits(b, 3, 3, box3(3.2, 0, -0.5, 4, 2, 0.5))).toBe(false);
    // a box on the diagonal path is hit
    expect(sweepHits(b, 3, 3, box3(1.8, 0, 1.8, 2.2, 2, 2.2))).toBe(true);
    // straight +x along a strip it starts beside: not touching
    expect(sweepHits(b, 3, 0, box3(0, 0, 1.2, 5, 2, 2))).toBe(false);
    // different height: never
    expect(sweepHits(b, 3, 3, box3(1.8, 5, 1.8, 2.2, 6, 2.2))).toBe(false);
  });

  it('movement gap 1: walked back onto the line during the swing, the swing holds at its end (no abort) and seals the step he is clear', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    pl.box = box3(-0.3, 0, 151.1, 0.3, 1.8, 151.7); // carried clear
    run(2 / 60); // the swing starts
    const swings = events.filter((e) => e.closeIn !== undefined).length;
    pl.box = box3(-0.3, 0, 150.5, 0.3, 1.8, 151.1); // straight back on
    run(GATE_SWING_S + 0.2); // the swing's end passes with him on the line
    expect(events.filter((e) => e.closed === false && e.closeIn === undefined)).toEqual([]); // never aborted
    expect(gates.isClosed(fortId)).toBe(false);
    expect(nudges.length).toBeGreaterThan(0);
    pl.box = box3(-0.3, 0, 151.15, 0.3, 1.8, 151.75); // clear again
    run(1 / 60);
    expect(gates.isClosed(fortId)).toBe(true);
    expect(events.filter((e) => e.closeIn !== undefined).length).toBe(swings); // one swing, held, then sealed
  });

  it('movement gap 2: rolling across the line both ways — the first player-caused abort engages the rule; a swing he blocks ON the line holds at its end, and seals when he is back inside and clear', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    const pl = playerAt(155); // inside, clear: the swing starts at once
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(2 / 60); // nobody near the doorway: the swing starts at once
    expect(events.at(-1)?.closeIn).toBeDefined();
    const swings = () => events.filter((e) => e.closeIn !== undefined).length;
    const s0 = swings();
    pl.box = box3(-0.3, 0, 148, 0.3, 1.8, 148.6); // he rolled out before the end
    run(GATE_SWING_S + 0.2);
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined }); // outside: the swing goes back open (a shut-looking door is never passable)
    expect(gates.isClosed(fortId)).toBe(false);
    pl.box = box3(-0.3, 0, 150.5, 0.3, 1.8, 151.1); // rolls back across, onto the line: the rule is engaged, so nudged at once (no hold)
    const n0 = nudges.length;
    run(1 / 60);
    expect(nudges.length).toBe(n0 + 1);
    pl.box = box3(-0.3, 0, 151.2, 0.3, 1.8, 151.8); // carried clear: the next swing starts at once
    run(1 / 60);
    expect(swings()).toBe(s0 + 1);
    pl.box = box3(-0.3, 0, 150.5, 0.3, 1.8, 151.1); // back ON the line before its end
    run(GATE_SWING_S + 0.1);
    expect(events.at(-1)?.closeIn).toBeDefined(); // on the line: held at its end, not aborted
    expect(gates.isClosed(fortId)).toBe(false);
    pl.box = box3(-0.3, 0, 151.2, 0.3, 1.8, 151.8); // back inside and clear
    run(1 / 60);
    expect(gates.isClosed(fortId)).toBe(true);
  });

  it('Sol r5: the camera across the doorway at the swing end does not engage the rule (never seals across the camera before GATE_HOLD_S)', () => {
    let seg: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } } | null = null;
    const { sim, gates, fortId, run } = setup(undefined, () => seg);
    const pl = playerAt(155); // inside, clear: the swing starts at once
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(2 / 60);
    pl.box = box3(-0.3, 0, 150.5, 0.3, 1.8, 151.1); // on the line at the swing's end…
    seg = { from: { x: 0, y: 1.5, z: 152 }, to: { x: 0, y: 2, z: 146 } }; // …and the camera rig across the doorway
    run(GATE_SWING_S);
    pl.box = box3(-0.3, 0, 152, 0.3, 1.8, 152.6); // he steps clear, but the camera still crosses
    run(0.2);
    expect(gates.isClosed(fortId)).toBe(false);
    expect(sim.time).toBeLessThan(GATE_HOLD_S);
  });

  it('Sol r5: centre OUTSIDE with the body still on the line at the swing end: the swing reopens (no held, passable shut door)', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    const pl = playerAt(155);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(2 / 60);
    pl.box = box3(-0.3, 0, 149.9, 0.3, 1.8, 150.5); // centre 150.2: outside, body over the gate box (150–151)
    run(GATE_SWING_S + 0.05);
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined });
    expect(gates.isClosed(fortId)).toBe(false);
    expect(nudges).toEqual([]);
  });

  it('movement battery: stepping on and off the line in spells shorter than the hold still fills it (the hold accumulates over the engagement)', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const pl = playerAt(155);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    const on = () => (pl.box = box3(-0.3, 0, 150.5, 0.3, 1.8, 151.1)); // on the line, centre inside
    const off = () => (pl.box = box3(-0.3, 0, 151.3, 0.3, 1.8, 151.9)); // off the line, inside, within the clearance
    let t = 0;
    while (!nudges.length && t < 3) {
      on();
      run(0.3);
      off();
      run(0.3);
      t += 0.6;
    }
    expect(nudges.length).toBeGreaterThan(0); // 4 spells of 0.3 s on the line pass GATE_NUDGE_HOLD_S
    expect(t).toBeLessThanOrEqual(2.4 + 1e-9);
    // with the rule engaged he is clear and inside: it seals within the bound
    run(GATE_SWING_S + 0.1);
    expect(gates.isClosed(fortId)).toBe(true);
    expect(sim.time).toBeLessThanOrEqual(4.0);
  });
});

