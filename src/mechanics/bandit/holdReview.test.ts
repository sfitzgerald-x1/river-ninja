// SQUAD HOLD (bandit) — the enemies reviewer's three findings on the cell contract (39c08c36), and the lead's cases for
// the grunt (c4865579). Every case runs the same scripted world THREE times: the full-rate Sim (no activation), the
// activated Sim with squad holding OFF, and the activated Sim with it ON (the player stands inside core's full-rate radius
// unless a case moves him, so the activated control is itself identical to the full-rate run); every grunt's whole
// state (view() included: its animation clock) must be identical on every tick in all three.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { Shuriken } from '../combat/shuriken';
import { HOLD_SWITCH, squadFor } from '../enemies/squad';
import type { BanditActor } from './bandit';
import { at, flatLevel, setup, spawn, type World } from './testkit';

const PI = Math.PI;

function wideFlat(solids: Solid[] = []): Level {
  const lv = flatLevel(solids);
  lv.bounds = box3(-200, -30, -200, 200, 60, 200);
  lv.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  return lv;
}

function snap(b: BanditActor): string {
  const r = b as unknown as Record<string, unknown>;
  const keys = ['pos', 'vel', 'yaw', 'wantYaw', 'aware', 'action', 'meter', 'flourish', 'kdImmune', 'flinchImmune', 'cooldown', 'sinceSeen', 'seated', 'lurking', 'found', 'riseFrames', 'rearm', 'prevPlayerPos', 'playerId', 'seen', 'heard', 'anim', 'animTime', 'grounded', 'stim', 'shoutIn', 'lastKnown', 'post'];
  return JSON.stringify([b.id, ...keys.map((k) => r[k]), b.view()]);
}

type Mode = 'full' | 'thin' | 'held';
interface Run {
  rows: Record<Mode, string[][]>;
  heldSteps: number;
  heldBy: number[];
  /** per mode, per tick: the first grunt's update() count (work actually done) */
  updates: Record<Mode, number[]>;
}

function runThree(make: () => { spawns: EnemySpawn[]; level: Level; player: Vec3 }, steps: number, script: (i: number, w: World) => void, watchGroup: number, dtAt: (i: number) => number = () => FIXED_DT): Run {
  const out: Run = { rows: { full: [], thin: [], held: [] }, heldSteps: 0, heldBy: [], updates: { full: [], thin: [], held: [] } };
  for (const mode of ['full', 'thin', 'held'] as Mode[]) {
    HOLD_SWITCH.on = mode === 'held';
    try {
      const m = make();
      const w = setup(m.spawns, m.player, m.level, 0, { activation: mode !== 'full', check: false });
      for (let i = 0; i < steps; i++) {
        if (w.player.alive()) (w.player as unknown as { health: { invuln: number } }).health.invuln = 5;
        script(i, w);
        w.step(emptyInput(), dtAt(i));
        out.rows[mode].push(w.bandits().map(snap));
        out.updates[mode].push((w.bandits()[0] as unknown as { updateCount: number }).updateCount);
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

/** The player dies this step (his own death: alive() false from now on). */
const kill = (w: World) => {
  const h = (w.player as unknown as { health: { hp: number; invuln: number } }).health;
  h.invuln = 0;
  h.hp = 0;
};

describe("SQUAD HOLD (bandit) review (1): a grunt's clocks advance exactly once per step, whatever the order", () => {
  for (const where of ['beside the cell (40 m, outside its box)', 'inside the cell (8 m)'] as const)
    for (const order of ['low id first', 'high id first'] as const)
      it(`the player DIES ${where} — ${order}: the stand-down (lurkers re-arm, the guard stands down) identical on every tick`, () => {
        const stand = where.startsWith('beside') ? at(0, 0, 40) : at(0, 0, 8);
        const make = () => {
          const road = { at: at(0, 0, -10), radius: 3 };
          const a = spawn(6001, at(0, 0, 0), PI, { groupId: 420, ambush: road });
          const b = spawn(6002, at(3, 0, 0), PI, { groupId: 420, ambush: road });
          const c = spawn(6003, at(-3, 0, 1), PI, { groupId: 420 });
          return { spawns: order === 'low id first' ? [a, b, c] : [c, b, a], level: wideFlat(), player: at(0, 0, 40) };
        };
        const walkIn = Math.round(2 / FIXED_DT);
        const die = Math.round(4 / FIXED_DT);
        const r = runThree(make, Math.round(8 / FIXED_DT), (i, w) => {
          if (i >= walkIn && i < die) {
            const f = Math.min(1, (i - walkIn) / (1.5 / FIXED_DT));
            Object.assign(w.player.pos, { x: 0, y: 0.001, z: 40 + (stand.z - 40) * f });
          }
          if (i === die) kill(w);
        }, 420);
        expect(r.heldBy[walkIn - 1], 'held before').toBeGreaterThan(0);
        expectSame(r);
      });

  for (const order of ['patrol first', 'patrol last'] as const)
    it(`a patrol (another group's bandit) walks inside a held grunt's touch radius — ${order}: identical on every tick`, () => {
      const make = () => {
        const cell = [spawn(6011, at(0, 0, 0), PI, { groupId: 421 }), spawn(6012, at(4, 0, 0), PI, { groupId: 421, rest: 'sit' })];
        const patrol = spawn(6010, at(-12, 0, 0.5), 0, { groupId: 422, patrol: [at(-12, 0, 0.5), at(12, 0, 0.5)] });
        return { spawns: order === 'patrol first' ? [patrol, ...cell] : [...cell, patrol], level: wideFlat(), player: at(0, 0, 40) };
      };
      const r = runThree(make, Math.round(20 / FIXED_DT), () => {}, 421);
      expect(r.heldSteps).toBeGreaterThan(0);
      expectSame(r);
    });
});

describe('SQUAD HOLD (bandit) review (2): a held grunt never stands on, or against, a support that can change without waking it', () => {
  it('a grunt on a 4 m DYNAMIC slab that is removed falls on the same tick as both controls (never held on it)', () => {
    const slab: Solid = { id: 9921, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(6021, at(0, 4, 0), PI, { groupId: 423 }), spawn(6022, at(10, 0, 0), PI, { groupId: 423 })], level: wideFlat(), player: at(0, 0, 40) });
    const cut = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(7 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab]);
      if (i === cut) w.sim.physics.setDynamicSolids([]);
    }, 423);
    expectSame(r);
    const y = (rows: string[][], k: number) => (JSON.parse(rows[k][0]) as [number, Vec3])[1].y;
    expect(y(r.rows.held, cut - 1)).toBeGreaterThan(3.9);
    expect(y(r.rows.held, cut + 30)).toBeLessThan(0.5);
  });

  it('a held cell BESIDE (not on) a bar that lifts stays held and identical to both controls', () => {
    const bar0: Solid = { id: 9922, box: box3(5, 0, -4, 6, 3, 4), material: 'wood' } as Solid;
    const bar1: Solid = { id: 9922, box: box3(5, 3.2, -4, 6, 6.2, 4), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(6031, at(0, 0, 0), PI, { groupId: 424 }), spawn(6032, at(2, 0, 1), PI, { groupId: 424 })], level: wideFlat(), player: at(0, 0, 40) });
    const lift = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(7 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([bar0]);
      if (i === lift) w.sim.physics.setDynamicSolids([bar1]);
    }, 424);
    expect(r.heldBy[lift - 1], 'held before the lift').toBeGreaterThan(0);
    expect(r.heldBy[lift], 'still held on the lift step').toBeGreaterThan(r.heldBy[lift - 1]);
    expectSame(r);
  });

  it('a bar that closes INTO a held grunt: not held that step, pushed on the same tick as both controls', () => {
    const open_: Solid = { id: 9923, box: box3(0.6, 0, -2, 1.6, 3, 2), material: 'wood' } as Solid;
    const shut: Solid = { id: 9923, box: box3(-0.2, 0, -2, 0.8, 3, 2), material: 'wood' } as Solid;
    const make = () => ({ spawns: [spawn(6041, at(0, 0, 0), PI, { groupId: 425 }), spawn(6042, at(-4, 0, 0), PI, { groupId: 425 })], level: wideFlat(), player: at(0, 0, 40) });
    const close = Math.round(4 / FIXED_DT);
    const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([open_]);
      if (i === close) w.sim.physics.setDynamicSolids([shut]);
    }, 425);
    expect(r.heldBy[close - 1], 'held before').toBeGreaterThan(0);
    expectSame(r);
  });
});

describe('SQUAD HOLD (bandit) review (3): a player projectile that can reach the box wakes the cell at the throw', () => {
  const throwAt = (w: World, from: Vec3, vel: Vec3) => {
    const ctx = w.ctx();
    const s = new Shuriken(ctx.nextId(), { ownerId: w.player.id, faction: 'player', pos: from, vel, damage: 1, hitKind: 'shuriken' } as never);
    ctx.spawnProjectile(s as never);
    w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: s.id, pos: { ...from }, vel: { ...vel } });
  };
  const wall = (): Solid => ({ id: 9931, box: box3(-6, 0, 5, 6, 30, 5.6), material: 'stone' }) as Solid;

  it('a LOBBED shuriken from a 19 m shelf entering the box from above: the cell wakes at the throw, every tick identical', () => {
    const make = () => ({ spawns: [spawn(6051, at(0, 0, 0), PI, { groupId: 426 }), spawn(6052, at(3, 0, 1), PI, { groupId: 426, rest: 'sit' })], level: wideFlat([wall()]), player: at(0, 18.2, 40) });
    const t = Math.round(3 / FIXED_DT);
    const r = runThree(make, Math.round(6 / FIXED_DT), (i, w) => {
      Object.assign(w.player.pos, at(0, 18.2, 40));
      if (i === t) throwAt(w, at(0, 19.0, 39), at(0, 0, -38));
    }, 426);
    expect(r.heldBy[t - 1], 'held before the throw').toBeGreaterThan(0);
    expect(r.heldBy[t], 'woken on the throw step').toBe(r.heldBy[t - 1]);
    expectSame(r);
  });
});

// THE LEAD's RULE (the bandit reviewer's blocker on a22783ee: a camp sitter woke into a visibly different breathing pose):
// A PASSIVE DRAWN CLOCK IS THE SAME IN ALL THREE MODES — full rate, dormant by DISTANCE, held. Each world: the player
// first stands 150 m off (beyond ACTIVATION.dormant: the activated control sleeps by distance; the held run is held),
// then 40 m off (the control at full rate; the held run still held), then walks in and wakes the cell; with and without
// hit-stop steps. Every grunt's view() (anim, animTime: what the camp seat's breathing reads) identical on every tick.
describe('SQUAD HOLD (bandit) (4): the passive drawn clock is the same at full rate, dormant by distance and held', () => {
  const cells: Record<string, () => EnemySpawn[]> = {
    'a camp sitter': () => [spawn(6061, at(0, 0, 0), PI, { groupId: 430, rest: 'sit' }), spawn(6062, at(3, 0, 1), PI, { groupId: 430, rest: 'sit' })],
    'a standing guard': () => [spawn(6071, at(0, 0, 0), PI, { groupId: 431 }), spawn(6072, at(3, 0, 1), PI, { groupId: 431 })],
    'a road lurker': () => [spawn(6081, at(0, 0, 0), PI, { groupId: 432, ambush: { at: at(0, 0, -10), radius: 3 } }), spawn(6082, at(3, 0, 0), PI, { groupId: 432, ambush: { at: at(0, 0, -10), radius: 3 } })],
  };
  const groups: Record<string, number> = { 'a camp sitter': 430, 'a standing guard': 431, 'a road lurker': 432 };
  const hitStops: Record<string, (i: number) => number> = {
    plain: () => FIXED_DT,
    'hit-stop 0.1x': (i) => (i % 40 >= 30 ? FIXED_DT * 0.1 : FIXED_DT),
    'hit-stop 0.5x': (i) => (i % 40 >= 30 ? FIXED_DT * 0.5 : FIXED_DT),
    // the enemies coder's 038a76dc case: 0.1x, a FRACTIONAL first step (0.37x) of a new slow-down, 0.5x steps, inside the
    // far (dormant / held) stretch, then again inside the 40 m stretch (held / full)
    'hit-stop 0.1x, 0.37x, 0.5x': (i) => {
      const k = i % 600;
      return FIXED_DT * (k >= 120 && k < 150 ? 0.1 : k === 150 ? 0.37 : k >= 151 && k < 200 ? 0.5 : k >= 260 && k < 270 ? 0.4 : 1);
    },
  };
  const far = Math.round(8 / FIXED_DT);
  const mid = Math.round(12 / FIXED_DT);
  const end = Math.round(17 / FIXED_DT);
  for (const [cell, spawns] of Object.entries(cells))
    for (const [hs, dtAt] of Object.entries(hitStops))
      it(`${cell}, ${hs}: 150 m (dormant / held) → 40 m (full / held) → walked in: view() identical on every tick`, () => {
        const make = () => ({ spawns: spawns(), level: wideFlat(), player: at(0, 0, 150) });
        const r = runThree(make, end, (i, w) => {
          const z = i < far ? 150 : i < mid ? 40 : Math.max(4, 40 - (36 * (i - mid)) / (3 / FIXED_DT));
          Object.assign(w.player.pos, { x: 0, y: 0.001, z });
        }, groups[cell], dtAt);
        // the activated control REALLY slept by distance through the far stretch; the held run was held there
        const slept = r.updates.thin[far - 1] - r.updates.thin[10];
        expect(slept, 'the control slept by distance').toBeLessThan(10);
        expect(r.heldBy[mid - 1], 'held').toBeGreaterThan(far / 2);
        const t = (rows: string[][], k: number) => (JSON.parse(rows[k][0]) as unknown[]).at(-1) as { anim: string; animTime: number };
        console.log(`[bandit hold clock] ${cell}, ${hs}: control updates over the far stretch ${slept}; held ${r.heldSteps} cell-steps; at tick ${mid - 1} ${t(r.rows.full, mid - 1).anim} ${t(r.rows.full, mid - 1).animTime.toFixed(4)} s in all three`);
        expectSame(r);
      });
});

// the enemies coder's 4a1e579a, the same two fixes for the grunt: (a) a held member's support is the highest ground under
// its FOOTPRINT (the physics' groundUnder rule), not under its centre — a grunt resting on a slope stands on its uphill
// corner, above the ground under its centre, so it could never hold; (b) canSleep asked outside the Sim (or twice) runs
// its held tick: its update in the same step must then return at once, or its clocks advance twice
describe('SQUAD HOLD (bandit) (5): a cell on a SLOPE holds; canSleep asked twice never advances a clock twice', () => {
  for (const [deg, g] of [[10, 440], [18, 441], [25, 442]] as const)
    it(`two grunts at rest on a ${deg}° slope (a guard and a sitter): held, identical to both controls on every tick`, () => {
      const k = Math.tan((deg * Math.PI) / 180);
      const make = () => ({
        spawns: [spawn(6091, at(-2, 0, 0), PI, { groupId: g }), spawn(6092, at(3, 0, 1), PI, { groupId: g, rest: 'sit' })],
        level: flatLevel([], [], (x, z) => k * (0.8 * x + 0.6 * z)),
        player: at(0, 0, 40),
      });
      const r = runThree(make, Math.round(8 / FIXED_DT), (_i, w) => {
        Object.assign(w.player.pos, { x: 0, y: w.sim.physics.groundHeight(0, 40, 100).y, z: 40 });
      }, g);
      expect(r.heldSteps, 'held on the slope').toBeGreaterThan(300);
      expectSame(r);
    });

  for (const act of [true, false])
    it(`canSleep asked twice before every step (activation ${act ? 'on' : 'off'}): every grunt's state as when only the Sim asks`, () => {
      const make = () => ({ spawns: [spawn(6101, at(0, 0, 0), PI, { groupId: 445 }), spawn(6102, at(3, 0, 1), PI, { groupId: 445, rest: 'sit' })], level: wideFlat(), player: at(0, 0, 40) });
      const rows = (ask: boolean) => {
        const m = make();
        const w = setup(m.spawns, m.player, m.level, 0, { activation: act, check: false });
        const out: string[][] = [];
        for (let i = 0; i < Math.round(6 / FIXED_DT); i++) {
          if (i === 240) Object.assign(w.player.pos, at(0, 0, 6)); // he walks in: the cell wakes
          if (ask) for (let n = 0; n < 2; n++) for (const b of w.bandits()) b.canSleep(w.ctx());
          w.step(emptyInput());
          out.push(w.bandits().map(snap));
        }
        return out;
      };
      const base = rows(false);
      const asked = rows(true);
      for (let i = 0; i < base.length; i++) if (asked[i].join('|') !== base[i].join('|')) expect(asked[i], `tick ${i}`).toEqual(base[i]);
    });
});
