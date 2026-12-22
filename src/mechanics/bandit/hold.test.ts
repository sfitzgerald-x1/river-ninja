// SQUAD HOLD for the bandit grunt (the lead 0da80f55; the cell contract: enemies/squad.ts HoldMember, Squad.holdNow): a
// held cell is skipped by the Sim at any distance, and the grunt that wakes is the grunt that had updated every step.
// Every case runs the SAME scripted player twice — the full-rate Sim (no activation) and the activated Sim with squads
// held — and compares every bandit's whole state and view() on every tick.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { box3, Rng } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { HOLD_SWITCH, squadFor } from '../enemies/squad';
import type { BanditActor } from './bandit';
import { at, flatLevel, setup, spawn, type World } from './testkit';

const PI = Math.PI;

/** A flat level ±260 m (the dormant tier at 150 m). */
function wideFlat(): Level {
  const lv = flatLevel();
  lv.bounds = box3(-260, -30, -260, 260, 60, 260);
  lv.terrain = terrainFromFn(-260, -260, 2, 261, 261, () => 0);
  return lv;
}

/** Everything of a grunt that its next update reads, or the player / renderers see. */
function snap(b: BanditActor): string {
  const r = b as unknown as Record<string, unknown>;
  const keys = ['pos', 'vel', 'yaw', 'wantYaw', 'aware', 'action', 'meter', 'flourish', 'kdImmune', 'flinchImmune', 'cooldown', 'sinceSeen', 'seated', 'lurking', 'found', 'riseFrames', 'prevPlayerPos', 'playerId', 'seen', 'heard', 'anim', 'animTime', 'grounded', 'stim', 'shoutIn', 'lastKnown'];
  return JSON.stringify([b.id, ...keys.map((k) => r[k]), b.view()]);
}

type Script = (i: number, w: World) => Vec3;

function runPair(spawns: EnemySpawn[], start: Vec3, steps: number, script: Script, mid?: (i: number, w: World) => void) {
  const out = { full: [] as string[][], held: [] as string[][], heldSteps: 0 };
  for (const mode of ['full', 'held'] as const) {
    HOLD_SWITCH.on = mode === 'held';
    const w = setup(spawns.map((s) => ({ ...s })), start, wideFlat(), 0, { activation: mode === 'held', check: false });
    const rows: string[][] = [];
    for (let i = 0; i < steps; i++) {
      w.player.pos = { ...script(i, w) }; // (a copy: the player moves its own pos in place)
      w.player.vel = { x: 0, y: 0, z: 0 };
      (w.player as unknown as { health: { invuln: number } }).health.invuln = 5;
      mid?.(i, w);
      const DBG = (globalThis as { __HOLD_DBG?: [number, number] }).__HOLD_DBG;
      if (DBG && mode === 'held' && i >= DBG[0] && i <= DBG[1]) {
        const c = w.ctx();
        const bs = w.bandits();
        const sq = squadFor(w.sim.physics, (bs[0] as unknown as { groupId: number }).groupId);
        console.log(`[dbg] tick ${i} player (${w.player.pos.x.toFixed(2)},${w.player.pos.z.toFixed(2)}) box ${JSON.stringify(sq.wakeBox)} ` + bs.map((b) => `${b.id}:${String(b.canSleep?.(c))} aw ${(b as unknown as { aware: string }).aware} lurk ${(b as unknown as { lurking: boolean }).lurking} found ${(b as unknown as { found: boolean }).found} pos (${b.pos.x.toFixed(2)},${b.pos.z.toFixed(2)})`).join(' | '));
      }
      w.step(emptyInput());
      rows.push(w.bandits().map(snap));
    }
    out[mode] = rows;
    if (mode === 'held') {
      const seen = new Set<number>();
      for (const b of w.bandits()) {
        const g = (b as unknown as { groupId: number }).groupId;
        if (seen.has(g)) continue;
        seen.add(g);
        out.heldSteps += squadFor(w.sim.physics, g).heldSteps;
      }
    }
  }
  HOLD_SWITCH.on = true;
  return out;
}

function expectIdentical(r: ReturnType<typeof runPair>) {
  expect(r.heldSteps, 'the cell was actually held').toBeGreaterThan(0);
  for (let i = 0; i < r.full.length; i++)
    if (r.full[i].join('|') !== r.held[i].join('|')) {
      const KEYS = ['id', 'pos', 'vel', 'yaw', 'wantYaw', 'aware', 'action', 'meter', 'flourish', 'kdImmune', 'flinchImmune', 'cooldown', 'sinceSeen', 'seated', 'lurking', 'found', 'riseFrames', 'prevPlayerPos', 'playerId', 'seen', 'heard', 'anim', 'animTime', 'grounded', 'stim', 'shoutIn', 'lastKnown', 'view'];
      for (let k = 0; k < r.full[i].length; k++) {
        const f = JSON.parse(r.full[i][k] ?? 'null') as unknown[];
        const h = JSON.parse(r.held[i][k] ?? 'null') as unknown[];
        if (!f || !h) { console.log(`[bandit hold] tick ${i}: bandit #${k} missing`); continue; }
        const d = KEYS.map((n, j) => (JSON.stringify(f[j]) !== JSON.stringify(h[j]) ? `${n}: full ${JSON.stringify(f[j])?.slice(0, 200)} held ${JSON.stringify(h[j])?.slice(0, 200)}` : '')).filter(Boolean);
        if (d.length) console.log(`[bandit hold] tick ${i} bandit ${f[0]}: ${d.join(' ; ')}`);
      }
      expect(r.held[i], `tick ${i}`).toEqual(r.full[i]);
    }
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

describe('SQUAD HOLD (bandit): the grunt that wakes is the grunt that updated every step', () => {
  // a cell of three: a standing guard, a seated camp rester, and a lurker on a road trigger
  const road = { at: at(0, 0, -12), radius: 3 };
  const cell = (g: number): EnemySpawn[] => [
    spawn(5001, at(0, 0, 0), PI, { groupId: g }),
    spawn(5002, at(4, 0, 1), PI * 0.8, { groupId: g, rest: 'sit' }),
    spawn(5003, at(-5, 0, -2), PI, { groupId: g, ambush: road }),
  ];
  for (const [tier, d] of [
    ['dormant tier (150 m)', 150],
    ['thin tier (90 m)', 90],
    ['full tier (40 m, outside the wake box)', 40],
  ] as const)
    it(`held in the ${tier} for 12 s, then he walks in and stands beside them: every tick identical`, () => {
      const far = at(0, 0, d);
      const near = at(1, 0, 3);
      const r = runPair(cell(401), far, 20 / FIXED_DT, (i) => (i < 12 / FIXED_DT ? far : lerp(far, near, Math.min(1, (i - 12 / FIXED_DT) / (6 / FIXED_DT)))));
      console.log(`[bandit hold] ${tier}: held ${r.heldSteps} cell-steps`);
      expectIdentical(r);
    });

  it('he walks onto the ambush trigger from outside the wake box: the spring and the rise are identical', () => {
    const far = at(0, 0, -60);
    const r = runPair(cell(402), far, 16 / FIXED_DT, (i) => lerp(far, road.at, Math.min(1, i / (10 / FIXED_DT))));
    console.log(`[bandit hold] ambush spring: held ${r.heldSteps} cell-steps`);
    expectIdentical(r);
  });

  it("a STEALTH KILL on a member held until he came close: its view, the kill and the mates' reaction are identical", () => {
    const far = at(0, 0, 60);
    const behind = at(0, 0, 1.2); // the guard faces −z (yaw π): behind it is +z
    let killed = false;
    const r = runPair(
      cell(403),
      far,
      18 / FIXED_DT,
      (i) => lerp(far, behind, Math.min(1, i / (12 / FIXED_DT))),
      (i, w) => {
        if (i === Math.round(13 / FIXED_DT)) {
          const n = w.bandits().find((q) => q.id === 5001)!;
          deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: 999, knockback: 0 }));
          killed = true;
        }
      },
    );
    console.log(`[bandit hold] stealth kill: held ${r.heldSteps} cell-steps`);
    expect(killed).toBe(true);
    expectIdentical(r);
  });

  it('a player shuriken landing inside the wake box wakes the cell: every tick identical', () => {
    const stand = at(0, 0, 40);
    const r = runPair(cell(404), stand, 10 / FIXED_DT, () => stand, (i, w) => {
      if (i === Math.round(4 / FIXED_DT)) {
        w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 77001, pos: { x: 0, y: 1.4, z: 39 }, vel: { x: 0, y: 0, z: -18 } });
        w.sim.events.emit('projectileImpact', { projectileId: 77001, pos: { x: 1, y: 0.2, z: 3 }, onEntity: false } as never);
      }
    });
    console.log(`[bandit hold] shuriken in the box: held ${r.heldSteps} cell-steps`);
    expectIdentical(r);
  });

  // (b) DETECTION ON THE SAME TICK: 60 seeded approaches from outside the wake box — a walk (3.5 m/s), a sprint (9 m/s)
  // and a Phase run (a sprint with a 6 m blink every 1.2 s) from 60–150 m at a seeded bearing, up to the guard; every
  // tick identical, so every grunt's first awareness (and everything after it) lands on the same tick
  it('60 seeded approaches (walk, sprint, Phase): every grunt detects him on the same tick, every tick identical', () => {
    const modes = ['walk', 'sprint', 'phase'] as const;
    const firsts: string[] = [];
    let held = 0;
    const only = (globalThis as { __HOLD_SEED?: number }).__HOLD_SEED;
    for (let seed = only ?? 1; seed <= (only ?? 60); seed++) {
      const rng = new Rng(seed * 7919);
      const mode = modes[seed % 3];
      const bearing = rng.range(0, Math.PI * 2);
      const d0 = rng.range(60, 150);
      const start = at(Math.sin(bearing) * d0, 0, Math.cos(bearing) * d0);
      const goal = at(Math.sin(bearing) * 2, 0, Math.cos(bearing) * 2);
      const speed = mode === 'walk' ? 3.5 : 9;
      const pos = { ...start };
      const steps = Math.ceil((d0 / speed + 4) / FIXED_DT);
      const path: Vec3[] = [];
      for (let i = 0; i < steps; i++) {
        const dx = goal.x - pos.x;
        const dz = goal.z - pos.z;
        const l = Math.hypot(dx, dz);
        let mv = Math.min(l, speed * FIXED_DT);
        if (mode === 'phase' && i > 0 && i % Math.round(1.2 / FIXED_DT) === 0) mv = Math.min(l, mv + 6);
        if (l > 1e-9) {
          pos.x += (dx / l) * mv;
          pos.z += (dz / l) * mv;
        }
        path.push({ ...pos });
      }
      const r = runPair(cell(500 + seed), start, steps, (i) => path[i]);
      held += r.heldSteps;
      expectIdentical(r);
      // the tick each grunt first left 'unaware' (the same in both runs: the rows are identical)
      const first = [5001, 5002, 5003].map((id, k) => r.held.findIndex((row) => (JSON.parse(row[k]) as unknown[])[5] !== 'unaware'));
      firsts.push(`${seed}:${mode}:${first.join('/')}`);
    }
    const detected = firsts.filter((f) => f.split(':')[2].split('/').some((t) => t !== '-1')).length;
    console.log(`[bandit hold] 60 approaches: held ${held} cell-steps; ${detected} of 60 runs end with a grunt aware of him, each on the same tick in both runs; first-aware ticks (guard/rester/lurker) ${firsts.slice(0, 12).join(' ')} …`);
    expect(detected).toBeGreaterThan(10);
  });
});
