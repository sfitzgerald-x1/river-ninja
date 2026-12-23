// THE STANDING RULE: core/standing.ts is the motor's old rule, moved and not changed. The three old methods of motor.ts are frozen here, and
// core must give the very same results; and where core says he can stand, a real player does.
// STEPS (60 a second; at most): row 4 150 drops of 30 + 60 steps and 50 of one step = 13,700.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG, type Level, type TerrainData } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { behindEdge, footprintHeight, STAND_LIP_TOL, STAND_STEP, tooSteepToStand } from '../../core/standing';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { MOVE } from '../shared/tuning';
import { rig } from './testkit';

// ---- FROZEN: `footprintTerrain`, `steepTerrain` and `behindEdge` as they stood in motor.ts (`this.ctx.physics.terrain` is `t`, and LOCAL.steepLipTol
// is written out). Never to be changed along with core/standing.ts: they are what it is measured against.
const BODY_R = BODY_SIZE.player.radius;
const STEEP_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const OLD_LIP_TOL = 0.1;

function oldFootprintTerrain(t: Heightfield, x: number, z: number): number {
  const r = BODY_R * 0.9;
  return Math.max(t.height(x, z), t.height(x - r, z - r), t.height(x - r, z + r), t.height(x + r, z - r), t.height(x + r, z + r));
}

function oldSteepTerrain(t: Heightfield, x: number, z: number, n: Vec3, lim: number = STEEP_NY): boolean {
  if (n.y >= lim) return false;
  const h = Math.hypot(n.x, n.z);
  if (h < 1e-9) return true;
  if (oldBehindEdge(t, x, z, n, lim)) return false;
  const ux = x - (n.x / h) * BODY_R;
  const uz = z - (n.z / h) * BODY_R;
  if (t.normal(ux, uz).y < lim) return true;
  return Math.abs(t.height(ux, uz) - oldFootprintTerrain(t, x, z)) > OLD_LIP_TOL;
}

function oldBehindEdge(t: Heightfield, x: number, z: number, n: Vec3, lim: number): boolean {
  const r = BODY_R * 0.9;
  const reach = t.data.cellSize * 0.5, h = Math.hypot(n.x, n.z);
  if (reach <= r) return false;
  const c = t.height(x, z);
  for (let d = 0.25; d <= 1; d += 0.25) if (t.height(x - (n.x / h) * reach * d, z - (n.z / h) * reach * d) > c + MOVE.stepHeight) return false;
  const nw = t.height(x - r, z - r), ne = t.height(x + r, z - r), sw = t.height(x - r, z + r), se = t.height(x + r, z + r);
  if ((ne + se - nw - sw) * -n.x + (sw + se - nw - ne) * -n.z > 1e-6) return false;
  const grade = Math.sqrt(1 - lim * lim) / lim, side = 2 * r * grade, half = Math.SQRT2 * r * grade;
  return Math.max(Math.abs(nw - ne), Math.abs(sw - se), Math.abs(nw - sw), Math.abs(ne - se)) <= side &&
    Math.max(Math.abs(c - nw), Math.abs(c - ne), Math.abs(c - sw), Math.abs(c - se)) <= half;
}
// ---- end of the frozen copy

/** Every 12 m along `s`: a bank 12 m high (71.6°), then ground rising at 0.3 toward an edge, and there a cliff of 14.4 m. */
const terrace = (s: number): number => {
  const a = s - 12 * Math.floor(s / 12);
  return a < 4 ? 3 * a : 12 + 0.3 * (a - 4);
};
const HOLLOWS = [[-20, -20], [10, -14], [20, -26], [-8, 12], [16, 20], [-24, 28]];
/** Rough ground: terraces along x on the one half and (a little slanted) along z on the other, bumps, and funnels 5 m deep. */
const rough = (x: number, z: number): number => {
  let h = 0.5 * Math.sin(0.31 * x + 0.4) * Math.cos(0.27 * z) + 0.08 * Math.sin(1.9 * x + 0.7 * z) * Math.cos(1.3 * z - 0.5 * x);
  h += z < 0 ? terrace(x) : terrace(z + 0.04 * x);
  for (const [hx, hz] of HOLLOWS) h -= 5 * Math.max(0, 1 - Math.hypot(x - hx, z - hz) / 3.5);
  return h;
};
/** 72 × 72 m about the origin. */
const terrain = (cell: number): TerrainData => terrainFromFn(-36, -36, cell, 72 / cell + 1, 72 / cell + 1, rough);

/** 10,000 places, the same on every grid (three grids: 30,000); every twentieth is a vertex of the 2 m grid. */
const PLACES: { x: number; z: number }[] = [];
{
  const rng = new Rng(20);
  for (let i = 0; i < 10_000; i++) {
    const x = rng.range(-34, 34);
    const z = rng.range(-34, 34);
    PLACES.push(i % 20 === 0 ? { x: 2 * Math.floor(x / 2), z: 2 * Math.floor(z / 2) } : { x, z });
  }
}

const OUTCOMES = ['too steep', 'walkable by the normal', 'carried by behindEdge', 'carried by the lip exception'] as const;
type Outcome = (typeof OUTCOMES)[number];
/** What core says of this place, and why (at the default limit). */
function outcome(t: Heightfield, x: number, z: number): Outcome {
  const n = t.normal(x, z);
  if (tooSteepToStand(t, x, z, n)) return 'too steep';
  if (n.y >= STEEP_NY) return 'walkable by the normal';
  return behindEdge(t, x, z, n, STEEP_NY) ? 'carried by behindEdge' : 'carried by the lip exception';
}

/** The rough ground on the 2 m grid and nothing else in the level: no solid is near any place. */
const bare = (l: Level): void => {
  l.terrain = terrain(2);
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};

describe('THE STANDING RULE: core/standing.ts is what the motor had', () => {
  it('1. the measures are the motor’s', () => {
    expect(STAND_STEP).toBe(MOVE.stepHeight);
    expect(STAND_LIP_TOL).toBe(OLD_LIP_TOL);
  });

  it('2. 30,000 places on three grids: every result is the same, bit for bit', () => {
    const LIMITS = [STEEP_NY, Math.cos((55 * Math.PI) / 180)];
    const changed: string[] = [];
    let asked = 0;
    for (const cell of [0.5, 1, 2]) {
      const t = new Heightfield(terrain(cell));
      for (const { x, z } of PLACES) {
        asked++;
        const at = `${cell} m grid (${x}, ${z})`;
        const n = t.normal(x, z);
        const same = (what: string, was: number | boolean, is: number | boolean): void => {
          if (!Object.is(was, is)) changed.push(`${at}, ${what}: was ${was}, is ${is}`);
        };
        same('footprint', oldFootprintTerrain(t, x, z), footprintHeight(t, x, z));
        same('too steep, no limit given', oldSteepTerrain(t, x, z, n), tooSteepToStand(t, x, z, n));
        for (const lim of LIMITS) {
          same(`too steep, limit ${lim}`, oldSteepTerrain(t, x, z, n, lim), tooSteepToStand(t, x, z, n, lim));
          same(`behind an edge, limit ${lim}`, oldBehindEdge(t, x, z, n, lim), behindEdge(t, x, z, n, lim));
        }
      }
    }
    expect(asked).toBe(30_000);
    expect(changed).toEqual([]);
  });

  it('3. CONTROL: on the 2 m grid each outcome occurs at least 100 times', () => {
    const t = new Heightfield(terrain(2));
    const count = new Map<Outcome, number>();
    for (const { x, z } of PLACES) {
      const o = outcome(t, x, z);
      count.set(o, (count.get(o) ?? 0) + 1);
    }
    for (const o of OUTCOMES) expect(count.get(o) ?? 0, o).toBeGreaterThanOrEqual(100);
  });

  it('4. a real player dropped at 200 of them: where core says he can stand he is on his feet, and still there after 1 s', () => {
    const t = new Heightfield(terrain(2));
    // the first 50 of each outcome (the first 200 places would hardly have any behind an edge)
    const picked: { x: number; z: number; o: Outcome }[] = [];
    for (const o of OUTCOMES) picked.push(...PLACES.filter(({ x, z }) => outcome(t, x, z) === o).slice(0, 50).map((p) => ({ ...p, o })));
    expect(picked.length).toBe(200);
    const faults: string[] = [];
    let stood = 0;
    for (const { x, z, o } of picked) {
      const at = `(${x.toFixed(2)}, ${z.toFixed(2)}), ${o}`;
      const y = footprintHeight(t, x, z);
      const r = rig({ x, y: y + 0.5, z }, { settle: 1, level: bare });
      // (the motor has its world only after a step) his own two questions are core's
      const m = r.p.body as unknown as { footprintTerrain(x: number, z: number): number; steepTerrain(x: number, z: number, n: Vec3): boolean };
      const n = t.normal(x, z);
      const steep = tooSteepToStand(t, x, z, n);
      if (!Object.is(m.footprintTerrain(x, z), y) || m.steepTerrain(x, z, n) !== steep) faults.push(`${at}: the motor does not say what core says`);
      if (steep) continue;
      stood++;
      if (r.until(() => r.p.motor.grounded, {}, 30) < 0) {
        faults.push(`${at}: not on his feet after 0.5 s`);
        continue;
      }
      r.run(60);
      const off = Math.hypot(r.p.pos.x - x, r.p.pos.y - y, r.p.pos.z - z);
      if (!r.p.motor.grounded) faults.push(`${at}: off his feet after 1 s`);
      else if (off > 0.01) faults.push(`${at}: ${off.toFixed(3)} m away after 1 s`);
    }
    expect(faults).toEqual([]);
    expect(stood).toBeGreaterThan(50);
  });
});
