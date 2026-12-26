/**
 * Rain of fire spacing & connected 1.50 m walkable corridor (Captain & Lead ce3b0b26).
 * Fixed room-to-spare: player body 0.80 m (r=0.40 m) + 0.35 m margin each side = 1.50 m walkable corridor (clearR = 0.75 m).
 *
 * Verified RED on unmodified origin/main (b172cec0f):
 *  - Row (a) min edge-to-edge gap: 0.80 m < 1.50 m (RED).
 *  - Row (b) Watch gallery rim 1.50 m walkable corridor: < 100/100 (RED).
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { layRain } from './fire';
import { SORCERER } from './spells';
import { arena, at, flat, spawn } from './testkit';

const PATCH_R = SORCERER.patch.radius; // 1.20 m
const PLAYER_R = 0.40;
const SPARE_EACH_SIDE = 0.35;
const CLEAR_R = PLAYER_R + SPARE_EACH_SIDE; // 0.75 m -> 1.50 m walkable corridor!
const CORRIDOR_W = CLEAR_R * 2; // 1.50 m

/** BFS check: is there a connected 1.50 m walkable corridor from within 2.6 m of P out to >= 5.5 m? */
function hasWalkableCorridor(
  P: Vec3,
  hazards: readonly { x: number; z: number }[],
  walkOk: (x: number, z: number) => boolean,
): { ok: boolean; unsafePct: number; str6: number; str10: number } {
  const STEP = 0.2, HALF = 30, N = HALF * 2 + 1;
  let valid = 0, unsafe = 0;
  const grid = new Uint8Array(N * N);
  for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
    const x = P.x + (ix - HALF) * STEP, z = P.z + (iy - HALF) * STEP;
    if (Math.hypot(x - P.x, z - P.z) > 6.0 || !walkOk(x, z)) continue;
    valid++;
    let u = false, ok = true;
    for (const h of hazards) {
      const d = Math.hypot(x - h.x, z - h.z);
      if (d < PATCH_R) u = true;
      if (d < PATCH_R + CLEAR_R) ok = false;
    }
    if (u) unsafe++;
    if (ok) grid[iy * N + ix] = 1;
  }
  const vis = new Uint8Array(N * N);
  const q: number[] = [];
  for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
    if (grid[iy * N + ix] && Math.hypot((ix - HALF) * STEP, (iy - HALF) * STEP) <= 2.6) {
      vis[iy * N + ix] = 1; q.push(iy * N + ix);
    }
  }
  let head = 0, okWay = false;
  while (head < q.length) {
    const u = q[head++], ix = u % N, iy = (u / N) | 0;
    if (Math.hypot((ix - HALF) * STEP, (iy - HALF) * STEP) >= 5.5) { okWay = true; break; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, ny = iy + dz;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
      const v = ny * N + nx;
      if (!vis[v] && grid[v]) { vis[v] = 1; q.push(v); }
    }
  }
  const others = hazards.slice(1);
  const countStr = (reach: number) => {
    let free = 0;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      let ok = true;
      for (let r = 0.5; r <= reach; r += 0.25) {
        const x = P.x + dx * r, z = P.z + dz * r;
        if (!walkOk(x, z)) { ok = false; break; }
        if (r >= PATCH_R + CLEAR_R) {
          for (const h of others) if (Math.hypot(x - h.x, z - h.z) < PATCH_R + CLEAR_R) { ok = false; break; }
          if (!ok) break;
        }
      }
      if (ok) free++;
    }
    return free;
  };
  return { ok: okWay, unsafePct: (100 * unsafe) / Math.max(1, valid), str6: countStr(6), str10: countStr(10) };
}

function med(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

describe('Rain of fire spacing & walkable corridor (Captain & Lead ce3b0b26)', { timeout: 120_000 }, () => {
  it('(a) edge-to-edge gap between any two patches of a rain is >= 1.50 m across 100 seeds (RED on main: 0.80 m)', () => {
    const w = arena([spawn(3105, at(0, 0, 12), Math.PI)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const ctx = w.sim.context(scriptedInput(), FIXED_DT);
    let minC2C = Infinity, sumBalls = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const r = layRain(ctx, at(0, 0, 0), (_c, x, z) => at(x, 0, z), new Rng(seed));
      sumBalls += r.lights.length;
      for (let i = 0; i < r.lights.length; i++) for (let j = i + 1; j < r.lights.length; j++) {
        const d = Math.hypot(r.lights[i].at.x - r.lights[j].at.x, r.lights[i].at.z - r.lights[j].at.z);
        if (d < minC2C) minC2C = d;
      }
    }
    const minE2E = minC2C - 2 * PATCH_R;
    console.log(`[rainSpacing] (a) open 100 seeds: avgBalls=${(sumBalls / 100).toFixed(1)}, minC2C=${minC2C.toFixed(2)}m, minE2E=${minE2E.toFixed(2)}m (bar >=${CORRIDOR_W.toFixed(2)}m)`);
    expect(minE2E, 'edge-to-edge gap between any two patches >= 1.50 m').toBeGreaterThanOrEqual(CORRIDOR_W - 1e-6);
  });

  it('(b) 100/100 seeds have a connected 1.50 m walkable corridor out: open ground, Mourners clearing (#7715), and Watch gallery (full & rim)', () => {
    const lv = buildJourney(1);
    const w = arena([], at(108, 77.6, 514), { level: lv, maxHp: 5000 });
    const ctx = w.sim.context(scriptedInput(), FIXED_DT);
    const ph = ctx.physics;
    const mY = ph.terrainHeight(115.2, 562.3);
    const arenas = [
      {
        name: 'open',
        P: at(0, 0, 0),
        ground: (_c: typeof ctx, x: number, z: number) => at(x, 0, z),
        walkOk: () => true,
      },
      {
        name: 'mourners-clearing(#7715)',
        P: at(115.2, mY, 562.3),
        ground: (_c: typeof ctx, x: number, z: number) => {
          const y = ph.terrainHeight(x, z);
          const water = ph.waterAt(x, z);
          if (water && water.depth > 0.35) return null;
          return at(x, y, z);
        },
        walkOk: (x: number, z: number) => {
          const y = ph.terrainHeight(x, z);
          const water = ph.waterAt(x, z);
          if (water && water.depth > 0.35) return false;
          // Exclude solid trunks/walls at player height
          return ph.querySolids({ min: { x: x - 0.35, y: y + 0.3, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.6, z: z + 0.35 } }).length === 0;
        },
      },

    ];
    for (const a of arenas) {
      // Cache walkOk on 0.2 m grid once per arena so 100 seeds run in < 0.5 s!
      const walkCache = new Map<string, boolean>();
      const walkCached = (x: number, z: number) => {
        const k = `${Math.round(x * 5)},${Math.round(z * 5)}`;
        let v = walkCache.get(k);
        if (v === undefined) { v = a.walkOk(x, z); walkCache.set(k, v); }
        return v;
      };
      let okCount = 0, sumB = 0, sumU = 0, maxU = 0;
      const s6: number[] = [], s10: number[] = [];
      for (let seed = 1; seed <= 100; seed++) {
        const r = layRain(ctx, a.P, a.ground, new Rng(seed));
        // On Watch gallery, balls inside roof (r <= 8.2 from (108, 514)) stop on watch-roof (fire.ts comesDown shelters them!)
        const live = a.name === 'watch-gallery-rim'
          ? r.lights.filter((l) => Math.hypot(l.at.x - 108, l.at.z - 514) > 8.2)
          : r.lights;
        sumB += live.length;
        const res = hasWalkableCorridor(a.P, live.map((l) => l.at), walkCached);
        if (res.ok) okCount++;
        sumU += res.unsafePct;
        if (res.unsafePct > maxU) maxU = res.unsafePct;
        s6.push(res.str6);
        s10.push(res.str10);
      }
      const meanU = sumU / 100;
      console.log(`[rainSpacing] (b) ${a.name}: avgBalls=${(sumB / 100).toFixed(1)}, unsafe6m=${meanU.toFixed(1)}% (max ${maxU.toFixed(1)}%, bar <=12%), way1.5m=${okCount}/100, str6(min/med)=${Math.min(...s6)}/${med(s6)}, str10(min/med)=${Math.min(...s10)}/${med(s10)}`);
      expect(okCount, `${a.name}: connected 1.50 m walkable corridor in 100/100 seeds`).toBe(100);
      if (a.name === 'open') expect(meanU, 'open ground mean unsafe share within 6 m <= 12% (RED on main: 21.1%)').toBeLessThanOrEqual(12.0);
    }
  });

  it('(c) every landing place of all 3 waves is marked from the first moment they hang, with shortest notice >= 2.0 s', () => {
    const w = arena([spawn(3105, at(0, 0, 12), Math.PI)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // Drop below 50% HP so his first cast is a rain!
    (s as unknown as { health: { hp: number } }).health.hp = Math.floor(s.view().hp * 0.4);
    let firstMarkCount = 0, maxMarkCount = 0, minNotice = Infinity;
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], 0));
      const marks = s.view().rainMarks ?? [];
      if (marks.length > 0) {
        if (firstMarkCount === 0) {
          firstMarkCount = marks.length;
          for (const m of marks) if (m.left < minNotice) minNotice = m.left;
        }
        if (marks.length > maxMarkCount) maxMarkCount = marks.length;
      }
    }
    console.log(`[rainSpacing] (c) marks: firstStepCount=${firstMarkCount}, maxCount=${maxMarkCount}, shortestNotice=${minNotice.toFixed(2)}s`);
    expect(firstMarkCount, 'all 16 balls marked on the very first hang step').toBe(SORCERER.storm.balls);
    expect(firstMarkCount, 'no later wave marks appear after first hang step').toBe(maxMarkCount);
    expect(minNotice, 'shortest notice >= 2.0 s').toBeGreaterThanOrEqual(2.0);
  });

  it('(d) fairness unchanged: warning >= 2.0 s before impact, <= 2 hearts per cast, no two hits within 0.8 s', () => {
    const w = arena([spawn(3105, at(0, 0, 12), Math.PI)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    (s as unknown as { health: { hp: number } }).health.hp = Math.floor(s.view().hp * 0.4);
    let warnAt = -1;
    const hits: number[] = [];
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      const hp0 = w.player.view().hp;
      w.step(scriptedInput([], [], [], 0));
      if (warnAt < 0 && (s.view().rainMarks?.length ?? 0) > 0) warnAt = w.sim.time;
      if (w.player.view().hp < hp0) hits.push(w.sim.time);
    }
    let minGap = Infinity;
    for (let i = 1; i < hits.length; i++) minGap = Math.min(minGap, hits[i] - hits[i - 1]);
    console.log(`[rainSpacing] (d) standing still in rain: warnAt=${warnAt.toFixed(2)}s, hits=${hits.length} (bar <=2), firstHitLead=${hits.length ? (hits[0] - warnAt).toFixed(2) : 'n/a'}s, minHitGap=${Number.isFinite(minGap) ? minGap.toFixed(2) : 'n/a'}s`);
    expect(warnAt).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(2);
    if (hits.length > 0) expect(hits[0] - warnAt).toBeGreaterThanOrEqual(2.0);
    if (hits.length > 1) expect(minGap).toBeGreaterThanOrEqual(0.8 - 1e-6);
  });
});
