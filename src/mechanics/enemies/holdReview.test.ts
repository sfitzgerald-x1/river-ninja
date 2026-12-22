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
import { at, flatLevel, setup, setupActivated, spawn, trackUpdates, wideFlat } from './testkit';
import { buildJourney } from '../../world/ascent/journey';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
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

  it('a held cell BESIDE (not on) a bar that lifts: the change does not touch it (still supported, its box free) — it stays held, no update; identical to both controls', () => {
    const bar0: Solid = { id: 9902, box: box3(5, 0, -4, 6, 3, 4), material: 'wood' } as Solid;
    const bar1: Solid = { id: 9902, box: box3(5, 3.2, -4, 6, 6.2, 4), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(4531, at(0, 0, 0), PI, { groupId: 324 }), spawn(4532, at(2, 0, 1), PI, { groupId: 324 })], level: wideFlat(), player: at(0, 0, 40) });
    const lift = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(7 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([bar0]);
      if (i === lift) w.sim.physics.setDynamicSolids([bar1]);
    }, 324);
    expect(r.heldBy[lift - 1], 'held before the lift').toBeGreaterThan(0);
    expect(r.heldBy[lift], 'still held on the lift step: the change did not touch the cell').toBeGreaterThan(r.heldBy[lift - 1]);
    expectSame(r);
  });
});

describe('SQUAD HOLD: a cell resting on a SLOPE holds (its support is the physics footprint, not the ground under its centre)', () => {
  for (const [deg, g] of [[10, 329], [18, 349], [25, 350]] as const)
    it(`two blades at rest on a ${deg}° slope: held, and identical to both controls on every tick`, () => {
      const k = Math.tan((deg * Math.PI) / 180);
      const make = () => ({
        spawns: [spawn(4581, at(-2, 0, 0), PI, { groupId: g }), spawn(4582, at(3, 0, 1), PI, { groupId: g })],
        level: flatLevel([], [], (x, z) => k * (0.8 * x + 0.6 * z)),
        player: at(0, 0, 40),
      });
      const r = runThree(make, Math.round(8 / FIXED_DT), () => {}, g);
      expect(r.heldSteps, 'held on the slope').toBeGreaterThan(300);
      expectSame(r);
    });
  it('the journey\'s leg-1 ambushers 2300 / 2301 (a sloped cane patch) now hold while he is far', () => {
    const L = buildJourney(1);
    const sim = new Sim(L, { activation: true });
    const player = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const road = L.paths![0].points[0];
    Object.assign(player.pos, { x: road.x, y: sim.physics.groundHeight(road.x, road.z, road.y + 2).y, z: road.z });
    for (let i = 0; i < 600; i++) sim.step(emptyInput(), FIXED_DT);
    const a = sim.actors.find((q) => q.id === 2300)!;
    const b = sim.actors.find((q) => q.id === 2301)!;
    expect(Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z), 'he is far from them').toBeGreaterThan(40);
    expect(squadFor(sim.physics, 300).heldSteps, 'group 300 held').toBeGreaterThan(400);
    expect(b.alive()).toBe(true);
  });
});

describe('SQUAD HOLD: canSleep asked more than once in a step (outside the Sim) leaves every clock as one ask does', () => {
  it('asked twice before each step, activation ON and OFF: every tick identical to the run where only the Sim asks', () => {
    const rows: Record<string, string[][]> = {};
    for (const [name, act, extra] of [['sim only', true, 0], ['asked twice (on)', true, 2], ['asked twice (off)', false, 2]] as const) {
      const sp = [spawn(4591, at(0, 0, 0), PI, { groupId: 351 }), spawn(4592, at(3, 0, 0), PI, { groupId: 351 })];
      const w = act ? setupActivated(sp, at(0, 0, 40), wideFlat()) : setup(sp, at(0, 0, 40), wideFlat());
      const out: string[][] = [];
      for (let i = 0; i < 400; i++) {
        w.player.health.invuln = 5;
        const ctx = w.sim.context(emptyInput(), FIXED_DT);
        for (let k = 0; k < extra; k++) for (const n of w.ninjas) n.canSleep(ctx);
        w.step(emptyInput());
        out.push(w.ninjas.map(snap));
      }
      rows[name] = out;
    }
    expect(rows['asked twice (on)']).toEqual(rows['sim only']);
    expect(rows['asked twice (off)']).toEqual(rows['sim only']);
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

describe('SQUAD HOLD review (4): hit-stop — every clock the held tick advances matches update() on scaled steps', () => {
  // a cell held while the game slows the step (FIXED_DT × scale, as main.ts does for hit-stop / the death slow-motion),
  // including a FRACTIONAL first step, then woken by the player walking in: every private clock on every tick, and the
  // tick of each blade's first throw, equal in all three worlds
  const scales = (i: number): number => {
    if (i >= 120 && i < 150) return 0.1;
    if (i === 150) return 0.37; // a fractional first step of a new slow-down
    if (i >= 151 && i < 200) return 0.5;
    if (i >= 260 && i < 270) return 0.4;
    return 1;
  };
  it('held through 0.1×, a fractional step and 0.5×, then woken: clocks and the first throw identical to both controls', () => {
    const steps = 1300;
    // a 5 m pillar he stands on once he comes in: out of their reach, so they THROW (perchLevel's rule)
    const pillar = (): Solid => ({ id: 9921, box: box3(-1, 0, -13, 1, 5, -11), material: 'stone' }) as Solid;
    const out: Record<string, { rows: string[][]; firstThrow: Record<number, number>; held: number }> = {};
    for (const mode of ['full', 'thin', 'held'] as const) {
      HOLD_SWITCH.on = mode === 'held';
      try {
        const sp = [spawn(4571, at(0, 0, 0), PI, { groupId: 328 }), spawn(4572, at(3, 0, 0), PI, { groupId: 328 })];
        const w = mode === 'full' ? setup(sp, at(0, 0, 40), wideFlat([pillar()])) : setupActivated(sp, at(0, 0, 40), wideFlat([pillar()]));
        // a cooldown running when the hold begins (as after an earlier fight)
        for (const n of w.ninjas) (n as unknown as { throwCooldown: number; meleeRearm: number }).throwCooldown = 4.3;
        const firstThrow: Record<number, number> = {};
        w.sim.events.on('throw', (e) => {
          if (firstThrow[e.ownerId] === undefined) firstThrow[e.ownerId] = Math.round(w.sim.time * 1e6);
        });
        const rows: string[][] = [];
        for (let i = 0; i < steps; i++) {
          w.player.health.invuln = 5;
          // after the slow-downs he is up on the pillar 12 m in front of them (into sight and throwing range)
          if (i >= 420) w.player.pos = at(0, 5, -12); // (in front of them: they face −z)
          w.sim.step(emptyInput(), FIXED_DT * scales(i));
          rows.push(w.ninjas.map(snap));
        }
        out[mode] = { rows, firstThrow, held: squadFor(w.sim.physics, 328).heldSteps };
      } finally {
        HOLD_SWITCH.on = true;
      }
    }
    expect(out.held.held, 'held through the slow-down').toBeGreaterThan(150);
    expect(Object.keys(out.full.firstThrow).length, 'a blade threw once he came in').toBeGreaterThan(0);
    for (let i = 0; i < steps; i++) {
      const f = out.full.rows[i].join('|');
      if (out.thin.rows[i].join('|') !== f) expect(out.thin.rows[i], `tick ${i}: activation (hold off)`).toEqual(out.full.rows[i]);
      if (out.held.rows[i].join('|') !== f) expect(out.held.rows[i], `tick ${i}: held`).toEqual(out.full.rows[i]);
    }
    expect(out.held.firstThrow).toEqual(out.full.firstThrow);
    expect(out.thin.firstThrow).toEqual(out.full.firstThrow);
  });
});

// THE LEAD's TWO RULES on the enemies reviewer's re-read of 6974b6d6 / 4a1e579a (shared/support.ts)
describe('RULE 1: a member is supported for a hold only if EVERY footprint sample is carried by static ground', () => {
  const slab = (): Solid => ({ id: 9941, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' }) as Solid;
  it('half its footprint over a 4 m static slab\'s lip (centre on the lip): never held, identical to both controls', () => {
    const make = () => ({ spawns: [spawn(4701, at(3.0, 4, 0), PI, { groupId: 360 })], level: wideFlat([slab()]), player: at(0, 0, 40) });
    const r = runThree(make, 240, () => {}, 360);
    expect(r.heldSteps, 'never held').toBe(0);
    expectSame(r);
  });
  it('its centre 0.10 m PAST the lip (still standing on the footprint): never held, identical to both controls', () => {
    const make = () => ({ spawns: [spawn(4702, at(3.1, 4, 0), PI, { groupId: 361 })], level: wideFlat([slab()]), player: at(0, 0, 40) });
    const r = runThree(make, 240, () => {}, 361);
    expect(r.heldSteps, 'never held').toBe(0);
    expectSame(r);
  });
  it('a dynamic slab removed beside a narrow static rim it stands on: it does NOT enter hold on the removal', () => {
    const rim: Solid = { id: 9942, box: box3(2.8, 0, -3, 3.2, 4, 3), material: 'stone' } as Solid;
    const dyn: Solid = { id: 9943, box: box3(-3, 0, -3, 2.8, 4, 3), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(4703, at(2.95, 4, 0), PI, { groupId: 362 })], level: wideFlat([rim]), player: at(0, 0, 40) });
    const cut = 150;
    const r = runThree(make, 300, (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([dyn]);
      if (i === cut) w.sim.physics.setDynamicSolids([]);
    }, 362);
    expect(r.heldSteps, 'never held: on a dynamic slab, then on a rim with its footprint over the drop').toBe(0);
    expectSame(r);
  });
  for (const [name, solids, x, y] of [
    ['1 cm of its footprint over air (centred 0.34 m from a slab\'s edge)', [{ id: 9945, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' }], 2.66, 4],
    ['a 10 cm gap between two slabs under it', [{ id: 9946, box: box3(-3, 0, -3, 0.1, 4, 3), material: 'stone' }, { id: 9947, box: box3(0.2, 0, -3, 3, 4, 3), material: 'stone' }], 0, 4], // (centred at 0: the gap x 0.10…0.20 lies between the old sample columns)
    ['a 0.20 m step under it', [{ id: 9948, box: box3(-3, 0, -3, 0, 4, 3), material: 'stone' }, { id: 9949, box: box3(0, 0, -3, 3, 3.8, 3), material: 'stone' }], 0, 4],
  ] as const)
    it(`${name}: never held, identical to both controls`, () => {
      const make = () => ({ spawns: [spawn(4704, at(x, y, 0), PI, { groupId: 364 })], level: wideFlat(solids as unknown as Solid[]), player: at(0, 0, 40) });
      const r = runThree(make, 240, () => {}, 364);
      expect(r.heldSteps, 'never held').toBe(0);
      expectSame(r);
    });
  it('a flush seam between two slabs: held, identical to both controls', () => {
    const seam = [{ id: 9950, box: box3(-3, 0, -3, 0, 4, 3), material: 'stone' }, { id: 9951, box: box3(0, 0, -3, 3, 4, 3), material: 'stone' }] as unknown as Solid[];
    const make = () => ({ spawns: [spawn(4705, at(0, 4, 0), PI, { groupId: 367 })], level: wideFlat(seam), player: at(0, 0, 40) });
    const r = runThree(make, 240, () => {}, 367);
    expect(r.heldSteps, 'held').toBeGreaterThan(100);
    expectSame(r);
  });
  it('a blade swept across a slab\'s lip in 0.05 m steps: held only while its whole footprint square is on the slab', () => {
    const r9 = 0.35;
    for (let k = 0; k <= 20; k++) {
      const x = 2.4 + k * 0.05;
      const w = setupActivated([spawn(4710 + k, at(x, 4, 0), PI, { groupId: 370 + k })], at(0, 0, 40), wideFlat([slab()]));
      for (let i = 0; i < 120; i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
      }
      const n = w.ninjas[0];
      // carried: on the slab with the whole square on it, or (off it) on the flat ground with the square clear of it
      const carried = Math.abs(n.pos.y - 4) < 0.02 ? n.pos.x + r9 <= 3 + 1e-9 : Math.abs(n.pos.y) < 0.02 && n.pos.x - r9 >= 3 - 1e-9;
      const held = squadFor(w.sim.physics, 370 + k).heldSteps;
      expect(held > 0, `x ${x.toFixed(2)} (at ${n.pos.x.toFixed(3)}, ${n.pos.y.toFixed(3)}): carried ${carried}, held ${held}`).toBe(carried);
    }
  });
});

describe('RULE 2: a member does not sleep by distance across a change of the world under it', () => {
  it('a LIVING blade on a dynamic slab, he 130 m off: the slab removed, it falls on the same tick in all three modes', () => {
    const slab: Solid = { id: 9944, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const ys: Record<string, number[]> = {};
    for (const mode of ['full', 'thin', 'held'] as const) {
      HOLD_SWITCH.on = mode === 'held';
      try {
        const sp = [spawn(4731, at(0, 4, 0), PI, { groupId: 363 })];
        const w = mode === 'full' ? setup(sp, at(0, 0, 130), wideFlat()) : setupActivated(sp, at(0, 0, 130), wideFlat());
        const y: number[] = [];
        for (let i = 0; i < 410; i++) {
          if (i === 0) w.sim.physics.setDynamicSolids([slab]);
          if (i === 235) w.sim.physics.setDynamicSolids([]);
          w.step(emptyInput());
          y.push(w.ninjas[0].pos.y);
        }
        ys[mode] = y;
      } finally {
        HOLD_SWITCH.on = true;
      }
    }
    expect(ys.full[234]).toBeGreaterThan(3.9);
    expect(ys.full[300], 'it fell (full rate)').toBeLessThan(0.5);
    expect(ys.thin, 'activation, hold off: the same height every tick').toEqual(ys.full);
    expect(ys.held, 'activation, hold on: the same height every tick').toEqual(ys.full);
  });
});

describe('the reviewer\'s read of 94fe7cf8 (five points)', () => {
  it('a 0.60 / 0.36 cylinder (physics\' radius 0.36): a blade on it is never held, identical to both controls', () => {
    const cyl = [{ id: 9970, box: box3(-0.6, 0, -0.36, 0.6, 4, 0.36), material: 'wood', shape: 'cylinder' }] as unknown as Solid[];
    const make = () => ({ spawns: [spawn(4771, at(0, 4, 0), PI, { groupId: 390 })], level: wideFlat(cyl), player: at(0, 0, 40) });
    const r = runThree(make, 240, () => {}, 390);
    expect(r.heldSteps).toBe(0);
    expectSame(r);
  });
  it('an 8 mm STATIC slab added under a held blade: it is moved on the same tick in all three modes', () => {
    const make = () => ({ spawns: [spawn(4772, at(0, 0, 0), PI, { groupId: 391 }), spawn(4773, at(4, 0, 0), PI, { groupId: 391 })], level: wideFlat(), player: at(0, 0, 40) });
    const r = runThree(make, 300, (i, w) => {
      if (i === 235) w.sim.physics.addSolid({ id: 9971, box: box3(-1, 0, -1, 1, 0.008, 1), material: 'stone' } as Solid); // (a top within the band under the whole square)
    }, 391);
    expect(r.heldBy[234], 'held before the addition').toBeGreaterThan(0);
    expectSame(r);
  });
  it('the half-over-lip blade at 130 m: no distance sleep either (not supported) — its position every tick equals full rate', () => {
    const slab = [{ id: 9972, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' }] as unknown as Solid[];
    const ys: Record<string, string[]> = {};
    const upd: Record<string, number> = {};
    for (const mode of ['full', 'on'] as const) {
      const sp = [spawn(4774, at(3.0, 4, 0), PI, { groupId: 392 })];
      const w = mode === 'full' ? setup(sp, at(0, 0, 130), wideFlat(slab)) : setupActivated(sp, at(0, 0, 130), wideFlat(slab));
      const tr = trackUpdates(w);
      const out: string[] = [];
      for (let i = 0; i < 400; i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
        out.push(JSON.stringify([w.ninjas[0].pos, w.ninjas[0].view().animTime]));
      }
      ys[mode] = out;
      upd[mode] = tr.get(4774)!.updated.filter(Boolean).length;
    }
    expect(upd.on, 'updated every step (never asleep by distance)').toBe(400);
    expect(ys.on).toEqual(ys.full);
  });
  it('a dynamic push breaks a held squad at 130 m: its UNTOUCHED mate\'s published clock on the change frame equals full rate', () => {
    const rows: Record<string, string[]> = {};
    for (const mode of ['full', 'held'] as const) {
      const sp = [spawn(4775, at(0, 0, 0), PI, { groupId: 393 }), spawn(4776, at(6, 0, 0), PI, { groupId: 393 })];
      const w = mode === 'full' ? setup(sp, at(0, 0, 130), wideFlat()) : setupActivated(sp, at(0, 0, 130), wideFlat());
      const out: string[] = [];
      for (let i = 0; i < 300; i++) {
        w.player.health.invuln = 5;
        if (i === 235) w.sim.physics.setDynamicSolids([{ id: 9973, box: box3(-1, 0, 0.3, 1, 2, 0.6), material: 'wood' } as Solid]); // pushes 4775 only
        w.step(emptyInput());
        const m = w.ninjas.find((n) => n.id === 4776)!;
        out.push(JSON.stringify([m.pos, m.view().animTime, m.debug().awareness]));
      }
      rows[mode] = out;
    }
    expect(rows.held[234], 'the frame before').toBe(rows.full[234]);
    expect(rows.held[235], 'the change frame').toBe(rows.full[235]);
  });
});
