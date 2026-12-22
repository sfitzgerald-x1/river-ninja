// CORPSE HOLD (shared/corpse.ts) on the blade: a settled corpse in an unchanged world is skipped by the Sim at any
// distance, its own dead step advancing its clocks. Every case runs the same world THREE times — full rate (no
// activation), activation with corpse holding OFF, activation with it ON — and every blade's whole state (view()
// included: its death clock and animation clock) must be identical on every tick in all three. The player stands 30 m
// off (core's full-rate radius), so the activated control is itself the full-rate run.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { CORPSE_HOLD_SWITCH } from '../shared/corpse';
import { NinjaActor } from './index';
import type { World } from './testkit';
import { at, flatLevel, setup, setupActivated, spawn, wideFlat } from './testkit';

const PI = Math.PI;

function snap(n: NinjaActor): string {
  const r = n as unknown as Record<string, unknown>;
  return JSON.stringify([n.id, n.pos, n.vel, n.alive(), n.debug().awareness, n.debug().action, r['deadTime'], r['meter'], r['sinceSeen'], r['throwCooldown'], (r['health'] as { invuln: number }).invuln, n.corpseExpired(), n.view()]);
}

type Mode = 'full' | 'off' | 'held';
interface Run {
  rows: Record<Mode, string[][]>;
  held: number;
}
const heldOf = (w: World) => w.ninjas.reduce((s, n) => s + (n as unknown as { corpse: { heldSteps: number } }).corpse.heldSteps, 0);

function runThree(make: () => { spawns: EnemySpawn[]; level: Level; player: Vec3 }, steps: number, script: (i: number, w: World) => void, dt: (i: number) => number = () => FIXED_DT): Run {
  const out: Run = { rows: { full: [], off: [], held: [] }, held: 0 };
  for (const mode of ['full', 'off', 'held'] as Mode[]) {
    CORPSE_HOLD_SWITCH.on = mode === 'held';
    try {
      const m = make();
      const w = mode === 'full' ? setup(m.spawns, m.player, m.level) : setupActivated(m.spawns, m.player, m.level);
      for (let i = 0; i < steps; i++) {
        w.player.health.invuln = 5;
        script(i, w);
        w.sim.step(emptyInput(), dt(i));
        out.rows[mode].push(w.ninjas.map(snap));
      }
      if (mode === 'held') out.held = heldOf(w);
    } finally {
      CORPSE_HOLD_SWITCH.on = true;
    }
  }
  return out;
}

function expectSame(r: Run, requireHeld = true) {
  if (requireHeld) expect(r.held, 'a corpse was actually held').toBeGreaterThan(0);
  for (let i = 0; i < r.rows.full.length; i++) {
    const f = r.rows.full[i].join('|');
    if (r.rows.off[i].join('|') !== f) expect(r.rows.off[i], `tick ${i}: activation (corpse hold off) vs full rate`).toEqual(r.rows.full[i]);
    if (r.rows.held[i].join('|') !== f) expect(r.rows.held[i], `tick ${i}: corpse held vs full rate`).toEqual(r.rows.full[i]);
  }
}

const kill = (w: World, id: number, kind: string, knockback = 0) => {
  const n = w.ninjas.find((q) => q.id === id)!;
  deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: kind as never, damage: 999, knockback }));
};

describe('CORPSE HOLD: a held corpse is exactly the corpse that updated every step', () => {
  for (const kind of ['swipe', 'shuriken', 'assassination', 'fire'])
    it(`killed by ${kind}: every tick identical, its mate's reaction included`, () => {
      const make = () => ({ spawns: [spawn(4601, at(0, 0, 0), PI, { groupId: 330 }), spawn(4602, at(6, 0, 0), PI, { groupId: 330 })], level: wideFlat(), player: at(0, 0, 30) });
      const r = runThree(make, Math.round(12 / FIXED_DT), (i, w) => {
        if (i === 30) kill(w, 4601, kind);
      });
      expectSame(r);
    });

  it('killed on a 3 m ledge with knockback: it FALLS, settles below, and is held only then', () => {
    const ledge: Solid = { id: 9931, box: box3(-2, 0, -2, 2, 3, 2), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4611, at(1.6, 3, 0), PI, { groupId: 331 })], level: wideFlat([ledge]), player: at(0, 0, 30) });
    const r = runThree(make, Math.round(10 / FIXED_DT), (i, w) => {
      if (i === 30) kill(w, 4611, 'swipe', 8);
    });
    expectSame(r);
  });

  it('a corpse DISCOVERED LATE by a patrolling mate (its fresh-body window): the discovery on the same tick', () => {
    const make = () => ({
      spawns: [spawn(4621, at(0, 0, 0), PI, { groupId: 332 }), spawn(4622, at(-25, 0, 3), 0, { groupId: 332, patrol: [at(-25, 0, 3), at(25, 0, 3)] })],
      level: wideFlat(),
      player: at(0, 0, 40),
    });
    const r = runThree(make, Math.round(14 / FIXED_DT), (i, w) => {
      if (i === Math.round(2.5 / FIXED_DT)) kill(w, 4621, 'assassination');
    });
    expectSame(r);
  });

  it('50 corpses in one place: every tick identical', () => {
    const make = () => ({
      spawns: Array.from({ length: 50 }, (_, k) => spawn(4700 + k, at((k % 10) * 1.2, 0, Math.floor(k / 10) * 1.2), PI, { groupId: 333 + Math.floor(k / 5) })),
      level: wideFlat(),
      player: at(5, 0, 35),
    });
    const r = runThree(make, Math.round(8 / FIXED_DT), (i, w) => {
      if (i >= 10 && i < 60) kill(w, 4700 + (i - 10), 'swipe');
    });
    expectSame(r);
  });

  it('held corpses through hit-stop steps (0.1×, a fractional step, 0.5×): every clock identical', () => {
    const make = () => ({ spawns: [spawn(4631, at(0, 0, 0), PI, { groupId: 345 }), spawn(4632, at(5, 0, 0), PI, { groupId: 345 })], level: wideFlat(), player: at(0, 0, 30) });
    const scale = (i: number) => (i >= 200 && i < 230 ? 0.1 : i === 230 ? 0.37 : i > 230 && i < 280 ? 0.5 : 1);
    const r = runThree(make, 500, (i, w) => {
      if (i === 20) kill(w, 4631, 'swipe');
      if (i === 21) kill(w, 4632, 'swipe');
    }, (i) => FIXED_DT * scale(i));
    expectSame(r);
  });

  it('a corpse on a DYNAMIC slab that is removed falls on the same tick as both controls', () => {
    const slab: Solid = { id: 9932, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4641, at(0, 4, 0), PI, { groupId: 346 })], level: wideFlat(), player: at(0, 0, 30) });
    const cut = Math.round(6 / FIXED_DT);
    const r = runThree(make, Math.round(9 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab]);
      if (i === 20) kill(w, 4641, 'swipe');
      if (i === cut) w.sim.physics.setDynamicSolids([]);
    });
    expectSame(r);
    const y = (k: number) => (JSON.parse(r.rows.held[k][0]) as [number, Vec3])[1].y;
    expect(y(cut - 1)).toBeGreaterThan(3.9);
    expect(y(cut + 60)).toBeLessThan(0.5);
  });

  // A CORPSE IS HELD OR FULLY UPDATED (the Lead's ruling on the reviewer's read): no distance tier for a dead body
  it('a corpse settled on a DYNAMIC slab with him 130 m off: the slab removed, it falls on the same tick in all three modes', () => {
    const slab: Solid = { id: 9933, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4661, at(0, 4, 0), PI, { groupId: 348 })], level: wideFlat(), player: at(0, 0, 130) });
    const r = runThree(make, 330, (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab]);
      if (i === 1) kill(w, 4661, 'swipe'); // (killed at once: a LIVING blade 130 m off is the distance tiers' — this is the corpse's case)
      if (i === 235) w.sim.physics.setDynamicSolids([]);
    });
    expectSame(r);
    const y = (k: number) => (JSON.parse(r.rows.off[k][0]) as [number, Vec3])[1].y;
    expect(y(234)).toBeGreaterThan(3.9);
    expect(y(300), 'it fell (activation, hold off)').toBeLessThan(0.5);
  });

  it('killed by a shuriken from 30 m, then he sprints away: every frame of the corpse identical in all three modes', () => {
    const make = () => ({ spawns: [spawn(4671, at(0, 0, 0), PI, { groupId: 352 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 700, (i, w) => {
      if (i === 20) kill(w, 4671, 'shuriken');
      if (i > 20) w.player.pos = at(0, 0, Math.min(190, 30 + (i - 20) * (12.5 / 60)));
    });
    expectSame(r);
  });

  it('a corpse falling off a 3 m ledge with him 100 m away: it lands on the same tick in all three modes', () => {
    const ledge: Solid = { id: 9934, box: box3(-2, 0, -2, 2, 3, 2), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4681, at(1.6, 3, 0), PI, { groupId: 353 })], level: wideFlat([ledge]), player: at(0, 0, 100) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 30) kill(w, 4681, 'swipe', 8);
    });
    expectSame(r);
  });

  it('the player dies and resumes at a shrine while corpses are held: every tick identical', () => {
    const make = () => ({ spawns: [spawn(4651, at(0, 0, 0), PI, { groupId: 347 }), spawn(4652, at(5, 0, 0), PI, { groupId: 347 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, Math.round(10 / FIXED_DT), (i, w) => {
      if (i === 20) kill(w, 4651, 'swipe');
      if (i === 300) w.sim.events.emit('playerDied', { pos: { ...w.player.pos } } as never);
      if (i === 360) w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as never);
    });
    expectSame(r);
  });
});

describe('RULE 1 for a CORPSE: settled only when wholly carried by static ground', () => {
  it('a corpse lying half over a 4 m static slab\'s lip: never held, identical in all three modes', () => {
    const slab: Solid = { id: 9951, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4751, at(3.0, 4, 0), PI, { groupId: 365 })], level: wideFlat([slab]), player: at(0, 0, 30) });
    const r = runThree(make, 300, (i, w) => {
      if (i === 5) kill(w, 4751, 'swipe');
    });
    expect(r.held, 'never held').toBe(0);
    expectSame(r, false);
  });
  it('a corpse with 1 cm of its footprint over air (0.34 m from the edge): never held, identical in all three modes', () => {
    const slab: Solid = { id: 9953, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4753, at(2.66, 4, 0), PI, { groupId: 367 })], level: wideFlat([slab]), player: at(0, 0, 30) });
    const r = runThree(make, 300, (i, w) => {
      if (i === 5) kill(w, 4753, 'swipe');
    });
    expect(r.held, 'never held').toBe(0);
    expectSame(r, false);
  });
  it('a corpse over a 10 cm gap between two slabs: never held, identical in all three modes', () => {
    const a: Solid = { id: 9954, box: box3(-3, 0, -3, 0.1, 4, 3), material: 'stone' } as Solid;
    const b: Solid = { id: 9955, box: box3(0.2, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4754, at(0, 4, 0), PI, { groupId: 368 })], level: wideFlat([a, b]), player: at(0, 0, 30) });
    const r = runThree(make, 300, (i, w) => {
      if (i === 5) kill(w, 4754, 'swipe');
    });
    expect(r.held, 'never held').toBe(0);
    expectSame(r, false);
  });
  it('a still corpse on a 49° terrain slope: held once still (no slope arithmetic), identical in all three modes', () => {
    const k = Math.tan((49 * Math.PI) / 180);
    const make = () => ({ spawns: [spawn(4755, at(0, 0, 0), PI, { groupId: 369 })], level: flatLevel([], [], (x) => k * x), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 5) kill(w, 4755, 'swipe');
    });
    const still = r.rows.full.length - 1;
    void still;
    expect(r.held, 'held once still').toBeGreaterThan(0);
    expectSame(r);
  });
  it('a corpse wholly on the slab (its whole square covered): held, identical in all three modes', () => {
    const slab: Solid = { id: 9952, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(4752, at(0, 4, 0), PI, { groupId: 366 })], level: wideFlat([slab]), player: at(0, 0, 30) });
    const r = runThree(make, 400, (i, w) => {
      if (i === 5) kill(w, 4752, 'swipe');
    });
    expect(r.held, 'held once settled').toBeGreaterThan(100);
    expectSame(r);
  });
});

describe('the reviewer\'s read of 94fe7cf8: a corpse on a 0.60 / 0.36 cylinder', () => {
  it('is never held (physics\' radius is 0.36), identical in all three modes', () => {
    const cyl = { id: 9974, box: box3(-0.6, 0, -0.36, 0.6, 4, 0.36), material: 'wood', shape: 'cylinder' } as unknown as Solid;
    const make = () => ({ spawns: [spawn(4777, at(0, 4, 0), PI, { groupId: 394 })], level: wideFlat([cyl]), player: at(0, 0, 30) });
    const r = runThree(make, 300, (i, w) => {
      if (i === 5) kill(w, 4777, 'swipe');
    });
    expect(r.held).toBe(0);
    expectSame(r, false);
  });
});
