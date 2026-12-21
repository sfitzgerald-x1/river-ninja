// SQUAD HOLD — the enemies reviewer's read of 39c08c36 (three findings). Every case runs the same scripted world THREE
// times: the full-rate Sim (no activation), the activated Sim with squad holding OFF, and the activated Sim with it ON;
// (the player stands 40 m off: inside core's full-rate radius, outside every wake box — so the activated control with
// holding off updates every step and is itself identical to the full-rate run)
// every blade's whole state (view() included: its animation clock) must be identical on every tick in all three.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Shuriken } from '../combat/shuriken';
import { NinjaActor } from './index';
import type { World } from './testkit';
import { at, setup, setupActivated, spawn, wideFlat } from './testkit';
import { HOLD_SWITCH, squadFor } from './squad';

const PI = Math.PI;

function snap(n: NinjaActor): string {
  const r = n as unknown as Record<string, unknown>;
  return JSON.stringify([n.id, n.pos, n.vel, n.debug().yaw, n.debug().awareness, n.debug().action, r['meter'], r['throwCooldown'], r['meleeRearm'], r['backstepCd'], r['flinchImmunity'], r['downImmunity'], r['sinceSeen'], r['seated'], r['lurking'], n.view()]);
}

type Mode = 'full' | 'thin' | 'held';
interface Run {
  rows: Record<Mode, string[][]>;
  heldSteps: number;
  heldBy: number[]; // per tick: steps the watched group had been held so far (the held world)
}

/** Run `steps` ticks of the same world in the three modes. `script(i, w)` acts on the world before tick i. */
function runThree(make: () => { spawns: EnemySpawn[]; level: Level; player: Vec3 }, steps: number, script: (i: number, w: World) => void, watchGroup: number): Run {
  const out: Run = { rows: { full: [], thin: [], held: [] }, heldSteps: 0, heldBy: [] };
  for (const mode of ['full', 'thin', 'held'] as Mode[]) {
    HOLD_SWITCH.on = mode === 'held';
    try {
      const m = make();
      const w = mode === 'full' ? setup(m.spawns, m.player, m.level) : setupActivated(m.spawns, m.player, m.level);
      for (let i = 0; i < steps; i++) {
        w.player.health.invuln = 5;
        script(i, w);
        w.step(emptyInput());
        out.rows[mode].push(w.ninjas.map(snap));
        if (mode === 'held') out.heldBy.push(squadFor(w.sim.physics, watchGroup).heldSteps);
      }
      if (mode === 'held') out.heldSteps = squadFor(w.sim.physics, watchGroup).heldSteps;
    } finally {
      HOLD_SWITCH.on = true;
    }
  }
  return out;
}

function expectSame(r: Run) {
  for (let i = 0; i < r.rows.full.length; i++) {
    const f = r.rows.full[i].join('|');
    if (r.rows.thin[i].join('|') !== f) expect(r.rows.thin[i], `tick ${i}: activation (hold off) vs full rate`).toEqual(r.rows.full[i]);
    if (r.rows.held[i].join('|') !== f) expect(r.rows.held[i], `tick ${i}: held vs full rate`).toEqual(r.rows.full[i]);
  }
}

describe('SQUAD HOLD review (1): a member\'s clocks advance exactly once per step, whatever the order', () => {
  for (const order of ['low id first', 'high id first'] as const)
    it(`the player-death tick (stand-down of a cell lying in wait) — ${order}: every view field identical to both controls on every tick`, () => {
      const make = () => {
        // two blades lying in wait on a road trigger (the reviewer's case: group 300 on the first road, unsprung)
        const road = { at: at(0, 0, -10), radius: 3 };
        const a = spawn(4501, at(0, 0, 0), PI, { groupId: 320, ambush: road });
        const b = spawn(4502, at(3, 0, 0), PI, { groupId: 320, ambush: road });
        return { spawns: order === 'low id first' ? [a, b] : [b, a], level: wideFlat(), player: at(0, 0, 45) };
      };
      const die = Math.round(3 / FIXED_DT);
      const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
        if (i === die) w.sim.events.emit('playerDied', { pos: { ...w.player.pos } } as never);
      }, 320);
      expect(r.heldBy[die - 1], 'held before the death').toBeGreaterThan(0);
      expect(r.heldSteps, 'held again after the stand-down').toBeGreaterThan(r.heldBy[die + 2]);
      expectSame(r);
    });

  for (const order of ['patrol first', 'patrol last'] as const)
    it(`a patrol of another group walks inside a held member's touch radius — ${order}: identical on every tick`, () => {
      const make = () => {
        const cell = [spawn(4511, at(0, 0, 0), PI, { groupId: 321 }), spawn(4512, at(4, 0, 0), PI, { groupId: 321 })];
        const patrol = spawn(4510, at(-12, 0, 1.2), 0, { groupId: 322, patrol: [at(-12, 0, 1.2), at(12, 0, 1.2)] });
        return { spawns: order === 'patrol first' ? [patrol, ...cell] : [...cell, patrol], level: wideFlat(), player: at(0, 0, 40) };
      };
      const r = runThree(make, Math.round(20 / FIXED_DT), () => {}, 321);
      expect(r.heldSteps).toBeGreaterThan(0);
      expectSame(r);
    });
});

describe('SQUAD HOLD review (2): a held member never stands on a support that can change without waking it', () => {
  it('a blade on a 4 m DYNAMIC slab that is removed falls on the same tick as both controls', () => {
    const slab: Solid = { id: 9901, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4521, at(0, 4, 0), PI, { groupId: 323 }), spawn(4522, at(10, 0, 0), PI, { groupId: 323 })], level: wideFlat(), player: at(0, 0, 40) });
    const cut = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(7 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab]);
      if (i === cut) w.sim.physics.setDynamicSolids([]);
    }, 323);
    expectSame(r);
    const y = (rows: string[][], k: number) => (JSON.parse(rows[k][0]) as [number, Vec3])[1].y;
    expect(y(r.rows.held, cut - 1)).toBeGreaterThan(3.9);
    expect(y(r.rows.held, cut + 30)).toBeLessThan(0.5); // it fell
  });

  it('a held cell BESIDE (not on) a bar that lifts stays held (nothing of it touches the bar) and identical to both controls', () => {
    const bar0: Solid = { id: 9902, box: box3(5, 0, -4, 6, 3, 4), material: 'wood' } as Solid;
    const bar1: Solid = { id: 9902, box: box3(5, 3.2, -4, 6, 6.2, 4), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(4531, at(0, 0, 0), PI, { groupId: 324 }), spawn(4532, at(2, 0, 1), PI, { groupId: 324 })], level: wideFlat(), player: at(0, 0, 40) });
    const lift = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(7 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([bar0]);
      if (i === lift) w.sim.physics.setDynamicSolids([bar1]);
    }, 324);
    expect(r.heldBy[lift - 1], 'held before the lift').toBeGreaterThan(0);
    expect(r.heldBy[lift], 'still held on the lift step: nothing of the cell touches the bar').toBeGreaterThan(r.heldBy[lift - 1]);
    expectSame(r);
  });
});

describe('SQUAD HOLD review (2b): a moving solid that touches a held member\'s body', () => {
  it('a bar that closes INTO a held member: not held that step, pushed on the same tick as both controls', () => {
    const open_: Solid = { id: 9903, box: box3(0.6, 0, -2, 1.6, 3, 2), material: 'wood' } as Solid;
    const shut: Solid = { id: 9903, box: box3(-0.2, 0, -2, 0.8, 3, 2), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(4561, at(0, 0, 0), PI, { groupId: 327 }), spawn(4562, at(-4, 0, 0), PI, { groupId: 327 })], level: wideFlat(), player: at(0, 0, 40) });
    const close = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([open_]);
      if (i === close) w.sim.physics.setDynamicSolids([shut]);
    }, 327);
    expect(r.heldBy[close - 1], 'held before').toBeGreaterThan(0);
    expectSame(r);
  });
});

describe('SQUAD HOLD review (3): a player projectile that can reach the box wakes the cell at the throw', () => {
  const throwAt = (w: World, from: Vec3, vel: Vec3) => {
    const ctx = w.ctx();
    const s = new Shuriken(ctx.nextId(), { ownerId: w.player.id, faction: 'player', pos: from, vel, damage: 1, hitKind: 'shuriken' } as never);
    ctx.spawnProjectile(s as never);
    w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: s.id, pos: { ...from }, vel: { ...vel } });
  };
  // a tall wall inside the box, 5 m in front of the blade (it faces −z: the wall is behind it, toward the thrower)
  const wall = (): Solid => ({ id: 9911, box: box3(-6, 0, 5, 6, 30, 5.6), material: 'stone' }) as Solid;

  it('a LOBBED shuriken from a 19 m shelf whose launch ray passes OVER the box but whose path falls into it: the cell wakes at the throw', () => {
    const make = () => ({ spawns: [spawn(4541, at(0, 0, 0), PI, { groupId: 325 })], level: wideFlat([wall()]), player: at(0, 18.2, 40) });
    const t = Math.round(3 / FIXED_DT);
    const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
      w.player.pos = at(0, 18.2, 40);
      if (i === t) throwAt(w, at(0, 19.0, 39), at(0, 0, -38));
    }, 325);
    expect(r.heldBy[t - 1], 'held before the throw').toBeGreaterThan(0);
    expect(r.heldBy[t], 'woken on the throw step').toBe(r.heldBy[t - 1]);
    expectSame(r);
  });

  it('a shuriken whose impact inside the box IS hearable: the blade hears it on the same tick as both controls', () => {
    const make = () => ({ spawns: [spawn(4551, at(0, 0, 0), PI, { groupId: 326 })], level: wideFlat([wall()]), player: at(0, 0, 40) });
    const t = Math.round(3 / FIXED_DT);
    const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
      if (i === t) throwAt(w, at(0, 1.4, 39), at(0, 0, -38));
    }, 326);
    expect(r.heldBy[t - 1], 'held before the throw').toBeGreaterThan(0);
    const aware = (k: number) => (JSON.parse(r.rows.held[k][0]) as unknown[])[4];
    expect(r.rows.held.some((_, k) => aware(k) === 'suspicious'), 'it heard the impact').toBe(true);
    expectSame(r);
  });
});
