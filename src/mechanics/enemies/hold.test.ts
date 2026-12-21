// SQUAD HOLD (Squad.holdNow, Actor.canSleep 'hold'): a held cell is skipped by the Sim at any distance, and the member
// that wakes is the member that had updated every step. Every case runs the SAME scripted player twice — the full-rate
// Sim (no activation) and the activated Sim with squads held — and compares every blade's whole state on every tick.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { createNinja, NinjaActor } from './index';
import { stubShuriken } from '../shared/testing/stubs';
import type { World } from './testkit';
import { at, setup, setupActivated, spawn, trackUpdates, wideFlat } from './testkit';
import { HOLD_SWITCH, inBox, segmentHitsBox, squadFor } from './squad';

const PI = Math.PI;

/** Everything of a blade that its next update reads, or the player / renderers see. */
function snap(n: NinjaActor): string {
  const r = n as unknown as Record<string, unknown>;
  return JSON.stringify([
    n.id,
    n.pos,
    n.vel,
    n.debug().yaw,
    n.debug().awareness,
    n.debug().action,
    r['meter'],
    r['throwCooldown'],
    r['meleeRearm'],
    r['backstepCd'],
    r['flinchImmunity'],
    r['downImmunity'],
    r['sinceSeen'],
    r['seated'],
    r['lurking'],
    n.view(),
  ]);
}

/** A scripted player: returns where he stands at step i (and an optional act on the world that step). */
type Script = (i: number, w: World) => Vec3;

function runPair(spawns: EnemySpawn[], start: Vec3, steps: number, script: Script, mid?: (i: number, w: World) => void) {
  const out: { full: string[][]; held: string[][]; heldSteps: number; wHeld: World } = { full: [], held: [], heldSteps: 0, wHeld: null as unknown as World };
  for (const mode of ['full', 'held'] as const) {
    const w = mode === 'full' ? setup(spawns, start, wideFlat()) : setupActivated(spawns, start, wideFlat());
    const rows: string[][] = [];
    for (let i = 0; i < steps; i++) {
      w.player.pos = script(i, w);
      w.player.vel = { x: 0, y: 0, z: 0 };
      w.player.health.invuln = 5;
      mid?.(i, w);
      w.step(emptyInput());
      rows.push(w.ninjas.map(snap));
    }
    out[mode] = rows;
    if (mode === 'held') {
      out.wHeld = w;
      const seen = new Set<number>();
      for (const n of w.ninjas) {
        const g = (n as unknown as { groupId: number }).groupId;
        if (seen.has(g)) continue;
        seen.add(g);
        out.heldSteps += squadFor(w.sim.physics, g).heldSteps;
      }
    }
  }
  return out;
}

function expectIdentical(r: ReturnType<typeof runPair>) {
  expect(r.heldSteps, 'the cell was actually held').toBeGreaterThan(0);
  for (let i = 0; i < r.full.length; i++) if (r.full[i].join('|') !== r.held[i].join('|')) expect(r.held[i], `tick ${i}`).toEqual(r.full[i]);
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

describe('SQUAD HOLD: the member that wakes is the member that updated every step', () => {
  // a cell of three: a standing guard, a seated rester, and a lurker on a road trigger
  const road = { at: at(0, 0, -12), radius: 3 };
  const cell = (g: number): EnemySpawn[] => [
    spawn(4001, at(0, 0, 0), PI, { groupId: g }),
    spawn(4002, at(4, 0, 1), PI * 0.8, { groupId: g, rest: 'sit' }),
    spawn(4003, at(-5, 0, -2), PI, { groupId: g, ambush: road }),
  ];
  for (const [tier, d] of [
    ['dormant tier (150 m)', 150],
    ['thin tier (90 m)', 90],
    ['full tier (40 m, outside the wake box)', 40],
  ] as const)
    it(`held in the ${tier} for 12 s, then he walks in and stands beside them: every tick identical`, () => {
      const far = at(0, 0, d);
      const near = at(1, 0, 3);
      const r = runPair(cell(301), far, 20 / FIXED_DT, (i) => (i < 12 / FIXED_DT ? far : lerp(far, near, Math.min(1, (i - 12 / FIXED_DT) / (6 / FIXED_DT)))));
      expectIdentical(r);
    });

  it('he walks onto the ambush trigger from outside the wake box: the spring and the rise are identical', () => {
    const far = at(0, 0, -60);
    const r = runPair(cell(302), far, 16 / FIXED_DT, (i) => lerp(far, road.at, Math.min(1, i / (10 / FIXED_DT))));
    expectIdentical(r);
  });

  it('a STEALTH KILL on a member held until he came close: its view, the kill and the mates\' reaction are identical', () => {
    const far = at(0, 0, 60);
    const behind = at(0, 0, 1.2); // the guard faces −z (yaw π): behind it is +z
    let killed = false;
    const r = runPair(
      cell(303),
      far,
      18 / FIXED_DT,
      (i) => lerp(far, behind, Math.min(1, i / (12 / FIXED_DT))),
      (i, w) => {
        if (i === Math.round(13 / FIXED_DT)) {
          const n = w.ninjas.find((q) => q.id === 4001)!;
          deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: 999, knockback: 0 }));
          killed = true;
        }
      },
    );
    expect(killed).toBe(true);
    expectIdentical(r);
  });

  it('a player shuriken landing inside the wake box (the distraction) wakes the cell: every tick identical', () => {
    const stand = at(0, 0, 40);
    const r = runPair(cell(304), stand, 10 / FIXED_DT, () => stand, (i, w) => {
      if (i === Math.round(4 / FIXED_DT)) {
        w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 77001, pos: { x: 0, y: 1.4, z: 39 }, vel: { x: 0, y: 0, z: -18 } });
        w.sim.events.emit('projectileImpact', { projectileId: 77001, pos: { x: 1, y: 0.2, z: 3 }, onEntity: false } as never);
      }
    });
    expectIdentical(r);
  });
});

describe('SQUAD HOLD: the wake test', () => {
  it('a held cell wakes the step the player enters its box, and EVERY living member is updated that same step', () => {
    HOLD_SWITCH.on = true;
    const w = setupActivated([spawn(4101, at(0, 0, 0), PI, { groupId: 311 }), spawn(4102, at(3, 0, 0), PI, { groupId: 311 }), spawn(4103, at(-3, 0, 1), PI, { groupId: 311 })], at(0, 0, 80), wideFlat());
    const act = trackUpdates(w);
    w.run(3);
    const sq = squadFor(w.sim.physics, 311);
    expect(sq.wakeBox).not.toBeNull();
    const box = sq.wakeBox!;
    // walk in along +z until inside
    let z = 80;
    let k = -1;
    for (let i = 0; i < 2000 && k < 0; i++) {
      z -= 0.1;
      w.player.pos = at(0, 0, z);
      const inside = inBox(w.player.pos, box, 0);
      w.step(emptyInput());
      if (inside) k = act.get(4101)!.updated.length - 1;
    }
    expect(k).toBeGreaterThan(0);
    for (const id of [4101, 4102, 4103]) {
      expect(act.get(id)!.updated[k], `member ${id} updated on the wake step`).toBe(true);
      expect(act.get(id)!.updated[k - 1], `member ${id} held the step before`).toBe(false);
    }
  });

  it('a player projectile whose flight line crosses the box wakes the cell at the throw; one thrown away does not', () => {
    const w = setupActivated([spawn(4201, at(0, 0, 0), PI, { groupId: 312 })], at(0, 0, 60), wideFlat());
    w.run(3);
    const sq = squadFor(w.sim.physics, 312);
    expect(sq.holdNow(w.ctx())).toBe(true);
    w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 77101, pos: { x: 0, y: 1.4, z: 60 }, vel: { x: 0, y: 0, z: 20 } });
    w.step(emptyInput());
    expect(sq.holdNow(w.ctx()), 'thrown away from it: still held').toBe(true);
    w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 77102, pos: { x: 0, y: 1.4, z: 60 }, vel: { x: 0, y: 0, z: -20 } });
    w.step(emptyInput());
    expect(sq.holdNow(w.ctx()), 'thrown at it: awake').toBe(false);
  });

  it('a member joining a held cell grows its wake box to cover the newcomer', () => {
    const w = setupActivated([spawn(4401, at(0, 0, 0), PI, { groupId: 314 })], at(0, 0, 90), wideFlat());
    w.run(3);
    const sq = squadFor(w.sim.physics, 314);
    expect(sq.holdNow(w.ctx())).toBe(true);
    const before = sq.wakeBox!.max.x;
    const extra = createNinja(spawn(4402, at(40, 0, 0), PI, { groupId: 314 }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
    w.sim.add(extra);
    w.run(3);
    expect(sq.wakeBox).not.toBeNull();
    expect(sq.wakeBox!.max.x).toBeGreaterThan(before + 30);
  });

  it('a hit on a member wakes its cell', () => {
    const w = setupActivated([spawn(4301, at(0, 0, 0), PI, { groupId: 313 }), spawn(4302, at(3, 0, 0), PI, { groupId: 313 })], at(0, 0, 60), wideFlat());
    w.run(3);
    const sq = squadFor(w.sim.physics, 313);
    expect(sq.holdNow(w.ctx())).toBe(true);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 }));
    w.step(emptyInput());
    expect(sq.wakeBox).toBeNull();
  });

  it('the flight test: a straight segment against a box (slab test)', () => {
    const b = { min: at(-1, 0, -1), max: at(1, 2, 1) };
    expect(segmentHitsBox(at(0, 1, 10), at(0, 0, -5), 3, b, 0)).toBe(true);
    expect(segmentHitsBox(at(0, 1, 10), at(0, 0, -5), 1, b, 0)).toBe(false); // too short
    expect(segmentHitsBox(at(0, 1, 10), at(0, 0, 5), 3, b, 0)).toBe(false); // away
    expect(segmentHitsBox(at(0, 5, 10), at(0, 0, -5), 3, b, 0)).toBe(false); // over it
    expect(segmentHitsBox(at(0, 5, 10), at(0, 0, -5), 3, b, 4)).toBe(true); // over it, but it can fall 4 m: the ROOF is raised
    expect(segmentHitsBox(at(0, 5, 10), at(0, 0, -5), 3, b, 2)).toBe(false); // over it by more than it can fall
    expect(segmentHitsBox(at(0, -1, 10), at(0, 0, -5), 3, b, 4)).toBe(false); // under it: a falling path never rises
  });
});
