// CORPSE HOLD (shared/corpse.ts) on the bandit grunt (and the King's henchmen: the same class): a settled corpse in an
// unchanged world is skipped by the Sim at any distance, its own dead step (update() minus the body step) advancing its
// clocks. Every case runs the same world THREE times — full rate (no activation), activation with corpse holding OFF,
// activation with it ON — and every bandit's whole state (view() included: its death clock, animation clock, hit flash)
// must be identical on every tick in all three. The player stands 30 m off (core's full-rate radius) unless a case moves
// him. (The enemies coder's corpseHold.test.ts, the shape copied.)
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, HitKind, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CORPSE_HOLD_SWITCH } from '../shared/corpse';
import { deliverHit, makeHit } from '../shared/damage';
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
  const keys = ['pos', 'vel', 'grounded', 'aware', 'action', 'deadTime', 'finishedHold', 'meter', 'sinceSeen', 'anim', 'animTime', 'flourish', 'cooldown', 'lastKnown', 'seated'];
  return JSON.stringify([b.id, b.alive(), b.corpseExpired(), (r['bodiesSeen'] as Set<number>).size, (r['health'] as { invuln: number }).invuln, ...keys.map((k) => r[k]), b.view()]);
}

type Mode = 'full' | 'off' | 'held';
interface Run {
  rows: Record<Mode, string[][]>;
  held: number;
  heldBy: number[];
  /** the held run, per tick: every bandit's update() count */
  updates: number[][];
}
const heldOf = (w: World) => w.bandits().reduce((s, b) => s + (b as unknown as { corpse: { heldSteps: number } }).corpse.heldSteps, 0);

function runThree(make: () => { spawns: EnemySpawn[]; level: Level; player: Vec3 }, steps: number, script: (i: number, w: World) => void, dt: (i: number) => number = () => FIXED_DT): Run {
  const out: Run = { rows: { full: [], off: [], held: [] }, held: 0, heldBy: [], updates: [] };
  for (const mode of ['full', 'off', 'held'] as Mode[]) {
    CORPSE_HOLD_SWITCH.on = mode === 'held';
    try {
      const m = make();
      const w = setup(m.spawns, m.player, m.level, 0, { activation: mode !== 'full', check: false });
      for (let i = 0; i < steps; i++) {
        if (w.player.alive()) (w.player as unknown as { health: { invuln: number } }).health.invuln = 5;
        script(i, w);
        w.step(emptyInput(), dt(i));
        out.rows[mode].push(w.bandits().map(snap));
        if (mode === 'held') {
          out.heldBy.push(heldOf(w));
          out.updates.push(w.bandits().map((b) => (b as unknown as { updateCount: number }).updateCount));
        }
      }
      if (mode === 'held') out.held = heldOf(w);
    } finally {
      CORPSE_HOLD_SWITCH.on = true;
    }
  }
  return out;
}

function expectSame(r: Run) {
  expect(r.held, 'a corpse was actually held').toBeGreaterThan(0);
  for (let i = 0; i < r.rows.full.length; i++) {
    const f = r.rows.full[i].join('|');
    if (r.rows.off[i].join('|') !== f) expect(r.rows.off[i], `tick ${i}: activation (corpse hold off) vs full rate`).toEqual(r.rows.full[i]);
    if (r.rows.held[i].join('|') !== f) expect(r.rows.held[i], `tick ${i}: corpse held vs full rate`).toEqual(r.rows.full[i]);
  }
}

const find = (w: World, id: number) => w.bandits().find((q) => q.id === id)!;
const kill = (w: World, id: number, kind: string, knockback = 0) => {
  const b = find(w, id);
  deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: kind as HitKind, damage: 999, knockback }));
};

describe('CORPSE HOLD (bandit): a held corpse is exactly the corpse that updated every step', () => {
  for (const kind of ['swipe', 'shuriken', 'assassination'] as const)
    it(`killed by ${kind}: every tick identical (its hit flash, its mate's reaction included)`, () => {
      const make = () => ({ spawns: [spawn(7001, at(0, 0, 0), PI, { groupId: 500 }), spawn(7002, at(4, 0, 0), PI, { groupId: 500 })], level: wideFlat(), player: at(0, 0, 30) });
      const r = runThree(make, 600, (i, w) => {
        if (i === 60) kill(w, 7001, kind);
      });
      expectSame(r);
    });

  it('killed on a 3 m ledge (a bandit corpse drops in place: no slide, no knockback): held on the ledge, every tick identical', () => {
    const ledge: Solid = { id: 9951, box: box3(-3, 0, -3, 3, 3, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(7011, at(2.6, 3, 0), PI, { groupId: 501 }), spawn(7012, at(12, 0, 0), PI, { groupId: 501 })], level: wideFlat([ledge]), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 60) kill(w, 7011, 'swipe', 8);
    });
    const y = (k: number) => (JSON.parse(r.rows.held[k][0]) as [number, boolean, boolean, number, number, Vec3])[5].y;
    expect(y(599)).toBeGreaterThan(2.9);
    expectSame(r);
  });

  it('killed on the fort rubble step (a 0.4 m step): settles on the step or at its foot, every tick identical', () => {
    const step: Solid = { id: 9952, box: box3(-1, 0, -3, 1, 0.4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(7021, at(0.8, 0.4, 0), PI, { groupId: 502 }), spawn(7022, at(8, 0, 0), PI, { groupId: 502 })], level: wideFlat([step]), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 60) kill(w, 7021, 'swipe', 4);
    });
    expectSame(r);
  });

  it('killed SEATED on a camp seat: every tick identical', () => {
    const make = () => ({ spawns: [spawn(7031, at(0, 0, 0), PI, { groupId: 503, rest: 'sit' }), spawn(7032, at(3, 0, 1), PI, { groupId: 503, rest: 'sit' })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 90) kill(w, 7031, 'assassination');
    });
    expectSame(r);
  });

  it('a FINISHER: the finished pose held in place (never held as a corpse), then the drop and only then held', () => {
    const make = () => ({ spawns: [spawn(7041, at(0, 0, 0), PI, { groupId: 504 }), spawn(7042, at(5, 0, 0), PI, { groupId: 504 })], level: wideFlat(), player: at(0, 0, 30) });
    const at0 = 60;
    const r = runThree(make, 600, (i, w) => {
      const b = find(w, 7041);
      if (i === at0) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 1, heavy: true, knockback: 0 })); // staggered: finishable
      if (i === at0 + 2) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'finisher' as HitKind, damage: 5, knockback: 0 }));
    });
    const fin = (k: number) => (JSON.parse(r.rows.held[k][0]) as unknown[])[11] as number; // finishedHold
    expect(fin(at0 + 3)).toBeGreaterThan(0);
    const firstHeld = r.heldBy.findIndex((h) => h > 0);
    expect(fin(firstHeld)).toBe(0);
    expectSame(r);
  });

  it('a corpse DISCOVERED LATE by a patrolling mate (its fresh-body window): the discovery on the same tick', () => {
    const make = () => ({
      spawns: [spawn(7051, at(0, 0, 0), PI, { groupId: 505 }), spawn(7052, at(-9, 0, 2), PI / 2, { groupId: 505, patrol: [at(-9, 0, 2), at(30, 0, 2)] })],
      level: wideFlat(),
      player: at(0, 0, 40),
    });
    const r = runThree(make, 900, (i, w) => {
      if (i === 30) kill(w, 7051, 'assassination');
    });
    const seen = (k: number) => (JSON.parse(r.rows.full[k][1]) as unknown[])[3] as number;
    expect(seen(899), 'the mate found the body').toBeGreaterThan(0);
    expectSame(r);
  });

  it('50 corpses in one place: every tick identical', () => {
    const make = () => ({ spawns: Array.from({ length: 50 }, (_, k) => spawn(7100 + k, at((k % 10) * 1.6 - 8, 0, Math.floor(k / 10) * 1.6), PI, { groupId: 506 + Math.floor(k / 5) })), level: wideFlat(), player: at(0, 0, 40) });
    const r = runThree(make, 400, (i, w) => {
      if (i === 20) for (let k = 0; k < 50; k++) kill(w, 7100 + k, 'shuriken');
    });
    expectSame(r);
  });

  for (const [label, dt] of [
    ['0.1x, a fractional 0.37x step, 0.5x', (i: number) => FIXED_DT * (i >= 200 && i < 230 ? 0.1 : i === 230 ? 0.37 : i >= 231 && i < 280 ? 0.5 : i >= 340 && i < 350 ? 0.4 : 1)],
  ] as const)
    it(`held corpses through hit-stop steps (${label}): every clock identical`, () => {
      const make = () => ({ spawns: [spawn(7201, at(0, 0, 0), PI, { groupId: 520 }), spawn(7202, at(3, 0, 0), PI, { groupId: 520 })], level: wideFlat(), player: at(0, 0, 30) });
      const r = runThree(make, 500, (i, w) => {
        if (i === 30) kill(w, 7201, 'swipe');
        if (i === 260) kill(w, 7202, 'swipe'); // a kill inside the slow-down: its flash and death clock under hit-stop
      }, dt);
      expectSame(r);
    });

  it('a corpse on a DYNAMIC slab that LOWERS and then is removed: it drops and falls on the same tick as both controls', () => {
    const slab = (y: number): Solid => ({ id: 9953, box: box3(-3, 0, -3, 3, y, 3), material: 'stone' }) as Solid;
    const make = () => ({ spawns: [spawn(7301, at(0, 2, 0), PI, { groupId: 521 }), spawn(7302, at(10, 0, 0), PI, { groupId: 521 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab(2)]);
      if (i === 60) kill(w, 7301, 'swipe');
      if (i === 300) w.sim.physics.setDynamicSolids([slab(1.5)]); // it lowers: the corpse drops onto it
      if (i === 450) w.sim.physics.setDynamicSolids([]); // removed
    });
    const y = (k: number) => (JSON.parse(r.rows.held[k][0]) as [number, boolean, boolean, number, number, Vec3])[5].y;
    expect(y(299)).toBeGreaterThan(1.9);
    expect(Math.abs(y(449) - 1.5)).toBeLessThan(0.05);
    expect(y(599)).toBeLessThan(0.1);
    expectSame(r);
  });

  it('the player dies and resumes at a shrine while corpses are held: every tick identical', () => {
    const make = () => ({ spawns: [spawn(7401, at(0, 0, 0), PI, { groupId: 522 }), spawn(7402, at(4, 0, 0), PI, { groupId: 522 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 600, (i, w) => {
      if (i === 30) kill(w, 7401, 'swipe');
      if (i === 300) w.sim.events.emit('playerDied', { pos: { ...w.player.pos } } as never);
      if (i === 360) w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as never);
    });
    expectSame(r);
  });

  // the lead's ruling (the reviewer's read, relayed by the enemies coder's 6974b6d6): a corpse is held exactly or fully
  // updated at ANY distance — no distance fallback for a dead body (a slab removed under a corpse 130 m off left it
  // hanging 4 m up for 94 ticks; a corpse killed from 30 m crossed the renderer's cutoff two ticks late)
  it('a corpse settled on a dynamic slab, the player 130 m off: the slab is removed and it falls on the same tick', () => {
    const slab: Solid = { id: 9961, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(7501, at(0, 4, 0), PI, { groupId: 530 }), spawn(7502, at(10, 0, 0), PI, { groupId: 530 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 900, (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([slab]);
      if (i === 30) {
        kill(w, 7501, 'swipe');
        kill(w, 7502, 'swipe'); // its mate too: a living, alerted mate would keep the group awake
      }
      if (i === 300) Object.assign(w.player.pos, at(0, 0, 130)); // he walks off: beyond the dormant range
      if (i === 600) w.sim.physics.setDynamicSolids([]);
    });
    const y = (k: number) => (JSON.parse(r.rows.full[k][0]) as [number, boolean, boolean, number, number, Vec3])[5].y;
    expect(y(599)).toBeGreaterThan(3.9);
    expect(y(899)).toBeLessThan(0.1);
    expectSame(r);
  });

  it('a corpse killed from 30 m, then the player sprints away beyond the dormant range: its death clock (the renderer cutoff) identical', () => {
    const make = () => ({ spawns: [spawn(7511, at(0, 0, 0), PI, { groupId: 531 }), spawn(7512, at(4, 0, 0), PI, { groupId: 531 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 900, (i, w) => {
      if (i === 30) {
        kill(w, 7511, 'shuriken');
        kill(w, 7512, 'shuriken');
      }
      if (i > 30) Object.assign(w.player.pos, at(0, 0, Math.min(170, 30 + (i - 30) * 0.15))); // 9 m/s away
    });
    expectSame(r);
  });

  it('a corpse dropping off a dynamic ledge 100 m away (the thin tier): it falls on the same tick, held only once settled', () => {
    const ledge: Solid = { id: 9962, box: box3(-3, 0, -3, 3, 3, 3), material: 'stone' } as Solid;
    const make = () => ({ spawns: [spawn(7521, at(0, 3, 0), PI, { groupId: 532 }), spawn(7522, at(12, 0, 0), PI, { groupId: 532 })], level: wideFlat(), player: at(0, 0, 30) });
    const r = runThree(make, 900, (i, w) => {
      if (i === 0) w.sim.physics.setDynamicSolids([ledge]);
      if (i === 30) {
        kill(w, 7521, 'swipe');
        kill(w, 7522, 'swipe');
      }
      if (i === 200) Object.assign(w.player.pos, at(0, 0, 100));
      if (i === 400) w.sim.physics.setDynamicSolids([{ ...ledge, box: box3(-3, 0, -3, 3, 1, 3) }]); // it sinks to 1 m
    });
    const y = (k: number) => (JSON.parse(r.rows.full[k][0]) as [number, boolean, boolean, number, number, Vec3])[5].y;
    expect(Math.abs(y(899) - 1)).toBeLessThan(0.05);
    expectSame(r);
  });

  // the lead (708e8823): a WHOLE group's corpses hold once the last member is dead — nothing at the group level keeps
  // them awake. A camp of three killed one by one, the player standing 20 m off: from 5 s after the last kill, over the
  // next 10 s, every corpse is held (no update() runs) and its view matches the full-rate game on every tick
  it('a camp of three killed one by one, the player 20 m off: 5 s after the last kill all three corpses hold (≈ 0 updates in 10 s), views identical', () => {
    const make = () => ({
      spawns: [spawn(7601, at(0, 0, 0), PI, { groupId: 540, rest: 'sit' }), spawn(7602, at(3, 0, 1), PI, { groupId: 540, rest: 'sit' }), spawn(7603, at(-3, 0, 1), PI, { groupId: 540 })],
      level: wideFlat(),
      player: at(0, 0, 20),
    });
    const last = 150;
    const from = last + 300;
    const to = from + 600;
    const r = runThree(make, to + 1, (i, w) => {
      if (i === 30) kill(w, 7601, 'shuriken');
      if (i === 90) kill(w, 7602, 'shuriken');
      if (i === last) kill(w, 7603, 'swipe');
    });
    const ups = r.updates[to].map((n, k) => n - r.updates[from][k]);
    console.log(`[corpse camp] updates per corpse over the 10 s from 5 s after the last kill: ${ups.join(', ')} (of 600 steps)`);
    for (const n of ups) expect(n).toBeLessThanOrEqual(1);
    expectSame(r);
  });
});
