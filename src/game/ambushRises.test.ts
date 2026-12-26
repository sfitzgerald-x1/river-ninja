// WHOEVER HIDES IN A COURT RISES WHEN THE PLAYER IS IN IT (journey, seed 1, the real enemies). The line at a gate says how many are left
// and marks nobody in hiding (gateKeepers.ts), so a court's hidden members have to show themselves. What raises them, by class:
//  - a white (src/mechanics/phantom): his feet within `ambush.radius` of `ambush.at` (3 m of height) and over the group's `leash`, once
//    nobody of the `armAfter` groups holds the court any more. If the group's first step finds him inside already, that is a reload
//    there and they wait until he has moved: so here he always comes from outside, as in play;
//  - a blade (src/mechanics/enemies): the same circle, without the court. The level's check allows none at a barred gate.
// One he has FOUND (within 2 m of him, kept within 3 m) stays down while he stands there: "near" is therefore 4 m off.
import { describe, expect, it } from 'vitest';
import { BarredGates, courtFloorOf, memberIds } from '../core/barredGates';
import type { Actor, BarredGate, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Box3, Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { NORTH_LIFT } from '../world/northLift';
import { GateKeepers, HIDDEN_S } from './gateKeepers';
import { components } from './registry';

const T = { timeout: 1_800_000 };
/** s from his first step in the court within which each has to rise (or he would be marked while still down), and how much of that he stands in each of the first two places. */
const RISE_S = HIDDEN_S, STAND_S = 3;
const BUILT = buildJourney(1);
/** m by which the new valley raises the palace: its places below are written at the heights it is built at. */
const LIFT = NORTH_LIFT.on ? NORTH_LIFT.dy : 0;
/** Every court whose gates wait for all its enemies, with those gates' ids (some open two). */
const COURTS = (() => {
  const m = new Map<string, { g: BarredGate; ids: number[] }>();
  for (const g of BUILT.barredGates ?? []) {
    if (g.keepers) continue;
    const k = JSON.stringify([g.court, [...g.groups].sort((a, b) => a - b), g.only ?? null]), c = m.get(k);
    if (c) c.ids.push(g.id);
    else m.set(k, { g, ids: [g.id] });
  }
  return [...m.values()];
})();

const hides = (a: Actor): boolean => !!(a as Actor & { inAmbush?(): boolean }).inAmbush?.();
const rose = (a: Actor): boolean => !hides(a) && a.awareness() !== 'unaware'; // (one he has found is no longer in ambush, but has not risen)
const over = (p: Vec3, c: Box3): boolean => p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z;
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const show = (p: Vec3): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

/** Only the enemies `ids`; he starts at the level's start, far outside every court, and then stands wherever `run` holds him. */
function start(ids: ReadonlySet<number>, opened?: number[]) {
  const L = structuredClone(BUILT) as Level;
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L);
  const gates = new BarredGates(sim, { opened, warn: () => undefined, error: () => undefined });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => ids.has(e.id)));
  const keepers = new GateKeepers(gates.facts(), () => sim.actors, sim.physics);
  const run = (seconds: number, at?: Vec3, until?: () => boolean): void => {
    for (let i = Math.max(1, Math.round(seconds / FIXED_DT)); i > 0 && !until?.(); i--) {
      if (at) { Object.assign(player.pos, at); Object.assign(player.vel, { x: 0, y: 0, z: 0 }); }
      player.restore?.(sim.step(emptyInput(), FIXED_DT)); // he survives: this is about them
      if (at) Object.assign(player.pos, at);
      gates.step();
      keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
    }
  };
  const by = (id: number): Actor => sim.actors.find((a) => a.id === id)!;
  const kill = (id: number): void => {
    const a = by(id);
    a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
    expect(a.hp(), `enemy ${id}`).toBe(0);
  };
  return { sim, player, gates, keepers, run, by, kill };
}

/** Where he can stand on the court's floor (its largest connected part), 0.6 m apart. */
function standing(ph: PhysicsWorld, c: Box3): Vec3[] {
  const floor = courtFloorOf(ph, c), parts = new Map<number, Vec3[]>();
  for (let x = c.min.x + 0.6; x < c.max.x - 0.5; x += 0.6)
    for (let z = c.min.z + 0.6; z < c.max.z - 0.5; z += 0.6) {
      const p = { x, y: ph.groundHeight(x, z, c.max.y - 0.2).y + 0.01, z };
      if (!(p.y > c.min.y) || !ph.isFree({ min: { x: x - 0.4, y: p.y + 0.15, z: z - 0.4 }, max: { x: x + 0.4, y: p.y + 1.75, z: z + 0.4 } })) continue;
      for (const k of floor(p)) {
        const part = parts.get(k);
        if (part) part.push(p);
        else parts.set(k, [p]);
      }
    }
  return [...parts.values()].reduce((a, b) => (b.length > a.length ? b : a), []);
}
const least = (ps: readonly Vec3[], f: (p: Vec3) => number): Vec3 => ps.reduce((a, b) => (f(b) < f(a) ? b : a));

describe('everybody who hides in a barred court rises with the player in it', () => {
  it(`each of them, the last one left, within ${RISE_S} s of his coming in`, T, () => {
    expect(COURTS.length).toBeGreaterThan(0);
    const all = start(new Set(COURTS.flatMap(({ g }) => [...memberIds(BUILT, g)])));
    const tell: string[] = [], down: string[] = [];
    let hidden = 0;
    for (const { g, ids } of COURTS) {
      const name = `gate ${ids.join(' + ')}`, them = [...memberIds(BUILT, g)].filter((id) => hides(all.by(id)));
      if (!them.length) { tell.push(`${name}: skipped, nobody hides there`); continue; }
      hidden += them.length;
      const c = g.court, bar = g.bar[0], floor = standing(all.sim.physics, c);
      expect(floor.length, `${name}: no floor for him`).toBeGreaterThan(0);
      const mid = { x: (c.min.x + c.max.x) / 2, y: 0, z: (c.min.z + c.max.z) / 2 };
      const edge = floor.filter((p) => Math.min(p.x - c.min.x, c.max.x - p.x, p.z - c.min.z, c.max.z - p.z) < 2);
      for (const id of them) {
        const r = start(new Set([id])), a = r.by(id), post = { ...a.pos };
        // (just inside: at the edge farthest from the gate he has to open, since he comes in at the other end)
        const places: [string, Vec3, number][] = [
          ['just inside', least(edge.length ? edge : floor, (p) => -flat(p, bar.min)), STAND_S],
          ['in the middle', least(floor, (p) => flat(p, mid)), STAND_S],
          ['near him', least(floor, (p) => (flat(p, post) < 3.2 ? 100 : 0) + Math.abs(flat(p, post) - 4)), RISE_S - 2 * STAND_S],
        ];
        r.run(0.5);
        expect([over(r.player.pos, c), hides(a)], `${name}: ${id} before he comes in`).toEqual([false, true]);
        const t0 = r.sim.time;
        let how = '';
        for (const [where, at, s] of places) {
          r.run(s, at, () => rose(a));
          if (!rose(a)) continue;
          how = `rose with him ${where} at ${show(at)}, ${(r.sim.time - t0).toFixed(2)} s after he came in`;
          break;
        }
        tell.push(`${name}: ${id} ${how || `STILL DOWN after ${(r.sim.time - t0).toFixed(1)} s`}`);
        if (!how) down.push(tell[tell.length - 1]);
      }
    }
    for (const t of tell) console.log(`[ambush] ${t}`);
    expect(hidden, 'nobody hides in any court: this test proves nothing').toBeGreaterThan(0);
    expect(down).toEqual([]);
  });
});

// (these two were the old garden's, gate 4, until the Garden of the Four Seasons took its place, 26 Dec: the drill yard has the same company, three in sight and two in hiding)
describe('the drill yard (gates 2 and 13): its three in sight killed, its two whites still in hiding', () => {
  const YARD_GATES = [2, 13], yard = BUILT.barredGates!.find((g) => g.id === 2)!;
  /** The steps before the sanmon, south of the court: the whites stay down with him there. */
  const STEPS = { x: 28, y: 67.1 + LIFT, z: 784 };
  /** The yard's south wall-walk (W1). It lies over the court's footprint and the whites' leash. */
  const WALK = { x: 10, y: 70.5 + LIFT, z: 789.25 };
  const come = (to: Vec3) => {
    const r = start(memberIds(BUILT, yard), [1, 3, 11, 12]); // (the way he came is open)
    const at = { x: to.x, y: r.sim.physics.groundHeight(to.x, to.z, to.y + 1).y + 0.01, z: to.z };
    expect(Math.abs(at.y - to.y), `the ground at ${show(to)}`).toBeLessThan(1.2);
    r.run(0.5);
    r.run(0.5, at);
    const ids = [...memberIds(BUILT, yard)], whites = ids.filter((id) => hides(r.by(id))), seen = ids.filter((id) => !whites.includes(id));
    expect([seen.length, whites.length]).toEqual([3, 2]);
    return { ...r, at, whites: whites.map(r.by), seen };
  };

  it('from outside the court: the number in the step in which the third falls, no mark, the gate not reached; both rise once he is in the court', T, () => {
    const r = come(STEPS);
    expect(over(r.at, yard.court)).toBe(false);
    for (const [i, id] of r.seen.entries()) {
      expect(r.keepers.view([]), `${i} of the three dead`).toBeNull();
      r.kill(id);
      r.run(FIXED_DT, r.at);
    }
    const v = r.keepers.view([]);
    // (its two gates wait for the same five: the line is the nearer one's)
    expect(YARD_GATES).toContain(v?.gateId);
    expect(v).toMatchObject({ says: { kind: 'all', left: 2, court: 'the drill yard' }, living: [], open: false });
    r.run(3, r.at);
    expect([r.keepers.view([])?.gateId, r.whites.map(hides), r.keepers.reachedIds()]).toEqual([v?.gateId, [true, true], []]);
    const c = yard.court, mid = { x: (c.min.x + c.max.x) / 2, y: 0, z: (c.min.z + c.max.z) / 2 };
    const inside = least(standing(r.sim.physics, c), (p) => flat(p, mid)), t0 = r.sim.time;
    r.run(FIXED_DT, inside);
    expect(r.keepers.view([])).toBeNull();
    r.run(RISE_S, inside, () => r.whites.every(rose));
    console.log(`[ambush] the drill yard, three killed from ${show(r.at)}: both whites up ${(r.sim.time - t0).toFixed(2)} s after he is at ${show(inside)}`);
    expect(r.whites.map(rose)).toEqual([true, true]);
  });

  it('from the wall-walk over its south side he is in the court already: both rise in that very step, so there is no number to tell', T, () => {
    const r = come(WALK);
    expect(over(r.at, yard.court)).toBe(true);
    for (const id of r.seen) {
      expect(r.whites.map(hides)).toEqual([true, true]);
      r.kill(id);
      r.run(FIXED_DT, r.at);
    }
    expect([r.whites.map(rose), r.keepers.view([])]).toEqual([[true, true], null]);
  });
});
