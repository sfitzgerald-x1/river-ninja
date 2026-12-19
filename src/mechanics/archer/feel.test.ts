// Archer FEEL, measured with the REAL player (createPlayer + createCombatKit): hit rates by player behaviour and range,
// the dodge and cut windows, the sidestep in the lock window, the run-straight-in / zig-zag / cover bots, and how fast a
// reached archer dies. Tables print (the delivery report quotes them); assertions hold the acceptance bounds.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ, Rng, yawOf } from '../../core/math';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel, solid, type Arena } from './testkit';

// heavy measurement loops: generous timeout under the full parallel suite (no wall-clock assertions)
vi.setConfig({ testTimeout: 120_000 });

const PI = Math.PI;
/** The brief's original lead fraction (reference only). */
const LITERAL_LEAD = 0.5;
/** Big seeded sweeps only with MEASURE=1 (load rule); the always-on run keeps a small subset. */
const MEASURE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MEASURE === '1';
const SEEDS = MEASURE ? 20 : 4;
const BOT_RUNS = MEASURE ? 20 : 5;
const RANGES = [12, 20, 28];
const pct = (h: number, n: number) => `${h}/${n} (${Math.round((100 * h) / Math.max(1, n))} %)`;

type Mode = 'stand' | 'walk' | 'run' | 'sprint';
const SPEED: Record<Mode, number> = { stand: 0, walk: 3.5, run: 8.5, sprint: 12.5 };

/**
 * One measured shot: the archer (alert) at `d` m straight ahead; the player moves ACROSS the line of fire (strafing
 * along x) at the given gait from before the lock until the arrow is gone. Returns whether the FIRST arrow hit.
 */
function crossing(d: number, mode: Mode, seed: number, lead: 'proposed' | 'spec' = 'proposed'): boolean | null {
  const rng = new Rng(seed * 7919 + 13);
  const dir = rng.chance(0.5) ? 1 : -1;
  const x0 = -dir * SPEED[mode] * rng.range(0.9, 1.5);
  const w = arena([archerSpawn(500 + seed, at(0, 0, d), PI)], at(x0, 0, 0));
  // the brief's literal rule, kept test-local as a reference (perceived velocity × flight × 0.5; nothing reads ARCHER.lead)
  if (lead === 'spec') w.archers[0].leadOverride = (c, v, flight) => ({ x: c.x + v.x * flight * LITERAL_LEAD, y: c.y, z: c.z + v.z * flight * LITERAL_LEAD });
  w.run(0.1);
  w.alertAll();
  const delay = rng.range(0, 0.4);
  const key: Action = dir > 0 ? 'left' : 'right'; // camera yaw 0: right = −x
  w.run(
    3,
    (t) => {
      if (mode === 'stand' || t < 0.1 + delay) return w.input();
      const i = w.input(mode === 'sprint' ? [key, 'sprint'] : [key]);
      if (mode === 'walk') i.move = { x: dir > 0 ? -0.45 : 0.45, y: 0 };
      return i;
    },
    () => w.releases().length > 0 && w.sim.time > (w.releases()[0].time as number) + ARCHER.arrowLife,
  );
  if (!w.releases().length) return null;
  const first = w.releases()[0].p.projectileId;
  const arrowIds = new Set([first]);
  return w.events('projectileImpact', (p) => arrowIds.has(p.projectileId) && p.onEntity === true).length > 0;
}

describe('hit rates by player behaviour and range (first arrow, crossing the line of fire)', () => {
  it('stand ≡ every shot; walk ≥ 80 %; run-strafe 30–70 % overall (MEASURE=1); sprint hit 10–70 % (20 seeds per cell with MEASURE=1, else 4)', () => {
    const rows: string[] = [];
    const total: Record<Mode, [number, number]> = { stand: [0, 0], walk: [0, 0], run: [0, 0], sprint: [0, 0] };
    for (const mode of ['stand', 'walk', 'run', 'sprint'] as Mode[]) {
      const cells: string[] = [];
      for (const d of RANGES) {
        let h = 0;
        let n = 0;
        for (let s = 0; s < SEEDS; s++) {
          const r = crossing(d, mode, s);
          if (r === null) continue;
          n++;
          if (r) h++;
        }
        total[mode][0] += h;
        total[mode][1] += n;
        cells.push(`${d} m ${pct(h, n)}`);
      }
      rows.push(`${mode.padEnd(6)} (${SPEED[mode]} m/s): ${cells.join(' · ')}`);
    }
    console.log(`ARCHER HIT RATES (lead: cap ${ARCHER_AI.leadSpeedCap} m/s, ±${ARCHER.leadJitter * 100} % jitter, over aimLock + flight)\n${rows.join('\n')}`);
    const rate = (m: Mode) => total[m][0] / total[m][1];
    expect(total.stand[0]).toBe(total.stand[1]);
    expect(rate('walk')).toBeGreaterThanOrEqual(0.8);
    if (MEASURE) {
      expect(rate('run')).toBeGreaterThanOrEqual(0.3);
      expect(rate('run')).toBeLessThanOrEqual(0.7);
    }
    // a sprint is led in full since the lead's aim ruling (ARCHER_AI.leadSpeedCap 13 m/s: a sprinter crossing an alert
    // archer's line is hit about one arrow in three — it was never hit under the 9 m/s cap); never most of the time
    expect(rate('sprint')).toBeGreaterThanOrEqual(0.1);
    expect(rate('sprint')).toBeLessThanOrEqual(0.7);
  });

  it.skipIf(!MEASURE)('reference (MEASURE=1): the brief’s literal lead (velocity × flight × 0.5) — printed for the tuning proposal', () => {
    const rows: string[] = [];
    for (const mode of ['walk', 'run', 'sprint'] as Mode[]) {
      const cells: string[] = [];
      for (const d of RANGES) {
        let h = 0;
        let n = 0;
        for (let s = 0; s < 10; s++) {
          const r = crossing(d, mode, s, 'spec');
          if (r === null) continue;
          n++;
          if (r) h++;
        }
        cells.push(`${d} m ${pct(h, n)}`);
      }
      rows.push(`${mode.padEnd(6)}: ${cells.join(' · ')}`);
    }
    console.log(`LITERAL LEAD (lead ${LITERAL_LEAD} × flight):\n${rows.join('\n')}`);
  });
});

/** The first arrow's impact step on a stationary player at `d` m (baseline), the release step and the arena factory. */
function baseline(d: number) {
  const make = () => {
    const w = arena([archerSpawn(560, at(0, 0, d), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    return w;
  };
  const w = make();
  let step = 0;
  let hitStep = -1;
  let relStep = -1;
  w.run(4, undefined, () => {
    step++;
    if (relStep < 0 && w.releases().length) relStep = step;
    if (w.arrowHits().length) {
      hitStep = step;
      return true;
    }
  });
  return { make, hitStep, relStep };
}

/** Replays the baseline with `act(step)` input, returns whether the first arrow hit and whether it was cut. */
function replay(make: () => Arena, act: (step: number, w: Arena) => ReturnType<Arena['input']>, steps: number) {
  const w = make();
  let step = 0;
  w.run(steps * FIXED_DT, () => act(++step, w));
  const first = w.releases()[0]?.p.projectileId;
  return { hit: w.arrowHits().length > 0, cut: w.events('deflect', (p) => p.targetId === first).length > 0, w };
}

describe('dodge and cut windows (real player, stationary until the press)', () => {
  it('a dodge roll pressed anywhere in a window of ≥ 8 frames before impact avoids the arrow (12 / 20 / 28 m)', () => {
    const lines: string[] = [];
    for (const d of RANGES) {
      const b = baseline(d);
      expect(b.hitStep).toBeGreaterThan(0);
      const ok: number[] = [];
      for (let k = 1; k <= 40; k++) {
        const press = b.hitStep - k;
        const r = replay(b.make, (s, w) => (s === press ? w.input([], ['dodge']) : s === press + 1 ? w.input([], [], ['dodge']) : w.input()), b.hitStep + 60);
        if (!r.hit) ok.push(k);
      }
      const lo = Math.min(...ok);
      const hi = Math.max(...ok);
      // the longest run of consecutive frames
      let best = 0;
      let run = 0;
      for (let k = 1; k <= 40; k++) {
        run = ok.includes(k) ? run + 1 : 0;
        best = Math.max(best, run);
      }
      lines.push(`${d} m: dodge pressed ${lo}–${hi} frames before impact avoids it (${best} consecutive frames, ${(best * FIXED_DT * 1000).toFixed(0)} ms); release → impact ${b.hitStep - b.relStep} frames`);
      expect(best).toBeGreaterThanOrEqual(8);
    }
    console.log(`DODGE WINDOWS\n${lines.join('\n')}`);
  });

  it('a sidestep started in the last 0.25 s before release (after the aim locked) avoids the arrow', () => {
    const lines: string[] = [];
    for (const d of RANGES) {
      let avoided = 0;
      const n = 6;
      for (let s = 0; s < n; s++) {
        const w = arena([archerSpawn(570 + s, at(0, 0, d), PI)], at(0, 0, 0));
        w.run(0.1);
        w.alertAll();
        const a = w.archers[0];
        let lockedFor = -1;
        const key: Action = s % 2 ? 'left' : 'right';
        w.run(4, () => {
          if (a.debug().locked) lockedFor++;
          // start the step 0–0.1 s after the lock (inside the 0.25 s window)
          return lockedFor >= (s % 3) * 3 || (lockedFor < 0 && w.releases().length) ? w.input([key]) : w.input();
        }, () => w.releases().length > 0 && w.sim.time > (w.releases()[0].time as number) + ARCHER.arrowLife);
        if (w.arrowHits().length === 0) avoided++;
      }
      lines.push(`${d} m: ${avoided}/${n}`);
      expect(avoided).toBe(n);
    }
    console.log(`SIDESTEP AFTER LOCK avoids: ${lines.join(' · ')}`);
  });

  it('the swipe cuts the arrow (the kit’s window) — press windows relative to the RELEASE event', () => {
    const lines: string[] = [];
    for (const d of RANGES) {
      const b = baseline(d);
      const ok: number[] = [];
      for (let k = -10; k <= b.hitStep - b.relStep; k++) {
        const press = b.relStep + k;
        const r = replay(b.make, (s, w) => (s === press ? w.input([], ['attack']) : s === press + 1 ? w.input([], [], ['attack']) : w.input()), b.hitStep + 40);
        if (r.cut && !r.hit) ok.push(k);
      }
      expect(ok.length).toBeGreaterThanOrEqual(4);
      const lo = Math.min(...ok);
      const hi = Math.max(...ok);
      lines.push(
        `${d} m: attack pressed ${(lo * FIXED_DT * 1000).toFixed(0)}–${(hi * FIXED_DT * 1000).toFixed(0)} ms after release cuts it (${ok.length} frames); impact at ${((b.hitStep - b.relStep) * FIXED_DT * 1000).toFixed(0)} ms; the telegraph starts ${(ARCHER.drawTelegraph * 1000).toFixed(0)} ms before release`,
      );
    }
    console.log(`CUT WINDOWS (relative to the release)\n${lines.join('\n')}`);
  });
});

/** Steer the real player toward `p` with sprint (+ a heading offset), camera-relative. */
function sprintAt(w: Arena, p: Vec3, offset = 0) {
  w.setCamera(yawOf({ x: p.x - w.player.pos.x, y: 0, z: p.z - w.player.pos.z }) + offset);
  return w.input(['forward', 'sprint']);
}

type Bot = 'straight' | 'zigzag' | 'cover';
function approach(bot: Bot, seed: number) {
  const rng = new Rng(seed * 104729 + 7);
  const ax = rng.range(-3, 3);
  const solids = bot === 'cover' ? [solid(box3(1.0, 0, 2, 1.6, 2.6, 21), 'stone', { tag: 'wall' })] : [];
  const archerAt = bot === 'cover' ? at(6 + rng.range(-0.5, 0.5), 0, 28) : at(ax, 0, 28);
  const w = arena([archerSpawn(580 + seed, archerAt, PI)], at(0, 0, 0), { level: flatLevel(solids) });
  w.run(0.1);
  w.alertAll();
  const a = w.archers[0];
  const period = rng.range(0.35, 0.55);
  const t0 = w.sim.time;
  let arrived = Infinity;
  w.run(
    9,
    (t) => {
      const el = t - t0;
      if (bot === 'zigzag') return sprintAt(w, a.pos, (Math.floor(el / period) % 2 ? 1 : -1) * (PI / 4));
      if (bot === 'cover' && w.player.pos.z < 20.5) return sprintAt(w, at(0, 0, 22)); // run up behind the wall first
      return sprintAt(w, a.pos);
    },
    () => {
      if (distXZ(w.player.pos, a.pos) < 2) {
        arrived = w.sim.time - t0;
        return true;
      }
    },
  );
  return { hits: w.arrowHits().length, arrived, w, a };
}

describe('discourages running straight in', () => {
  it('straight sprint from 28 m takes ≥ 1 arrow on ≥ 70 % of runs; zig-zag / cover arrive unhurt ≥ 80 %', () => {
    const lines: string[] = [];
    const res: Record<Bot, { hurt: number; n: number; times: number[] }> = { straight: { hurt: 0, n: 0, times: [] }, zigzag: { hurt: 0, n: 0, times: [] }, cover: { hurt: 0, n: 0, times: [] } };
    for (const bot of ['straight', 'zigzag', 'cover'] as Bot[]) {
      for (let s = 0; s < BOT_RUNS; s++) {
        const r = approach(bot, s);
        res[bot].n++;
        if (r.hits > 0) res[bot].hurt++;
        if (Number.isFinite(r.arrived)) res[bot].times.push(r.arrived);
      }
      const t = res[bot].times;
      const mean = t.reduce((x, y) => x + y, 0) / Math.max(1, t.length);
      lines.push(`${bot.padEnd(8)}: took ≥ 1 arrow ${pct(res[bot].hurt, res[bot].n)} · reached the archer ${t.length}/${res[bot].n} in ${mean.toFixed(2)} s mean`);
    }
    console.log(`APPROACH BOTS (sprint from 28 m)\n${lines.join('\n')}`);
    expect(res.straight.hurt / res.straight.n).toBeGreaterThanOrEqual(0.7);
    expect(1 - res.zigzag.hurt / res.zigzag.n).toBeGreaterThanOrEqual(0.8);
    expect(1 - res.cover.hurt / res.cover.n).toBeGreaterThanOrEqual(0.8);
  });

  it('once reached (sprint released, walked in), the archer flinches on every swipe and dies to a plain combo (swipes and time reported)', () => {
    const lines: string[] = [];
    for (let s = 0; s < (MEASURE ? 5 : 2); s++) {
      const { w, a } = approach('zigzag', s);
      // sprint released: walk the last metres so the first press is a plain swipe (not the sprint attack's push)
      w.run(0.35, () => {
        w.setCamera(yawOf({ x: a.pos.x - w.player.pos.x, y: 0, z: a.pos.z - w.player.pos.z }));
        return w.input(distXZ(w.player.pos, a.pos) > 1.6 ? ['forward'] : []);
      });
      let swipes = 0;
      const flinches: boolean[] = [];
      const t0 = w.sim.time;
      let k = 0;
      w.run(
        3,
        () => {
          k++;
          w.setCamera(yawOf({ x: a.pos.x - w.player.pos.x, y: 0, z: a.pos.z - w.player.pos.z }));
          if (k % 12 === 1) {
            swipes++;
            return w.input(distXZ(w.player.pos, a.pos) > 1.6 ? ['forward'] : [], ['attack']);
          }
          return w.input(distXZ(w.player.pos, a.pos) > 1.6 ? ['forward'] : []);
        },
        () => {
          const v = a.view();
          if (w.events('hit', (p) => p.targetId === a.id && p.kind === 'swipe').length > flinches.length) flinches.push(v.anim === 'hurt' || v.anim === 'stagger' || v.anim === 'dead');
          return !a.alive();
        },
      );
      const hits = w.events('hit', (p) => p.targetId === a.id && p.kind === 'swipe');
      lines.push(`seed ${s}: dead=${!a.alive()} after ${hits.length} swipe hits (${swipes} presses) in ${(w.sim.time - t0).toFixed(2)} s; flinched on every hit: ${flinches.every(Boolean)}`);
      expect(a.alive()).toBe(false);
      expect(flinches.every(Boolean)).toBe(true);
    }
    console.log(`REACHED ARCHER (HP ${ARCHER.hp})\n${lines.join('\n')}`);
  });
});
