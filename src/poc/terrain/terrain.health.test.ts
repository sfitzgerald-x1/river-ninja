// The landformed valley with the REAL player motor: the main route still completes, the declared terrain flow lines
// run at sprint, ≥ 40 escapes from gully / slot / hollow floors and terrace shelves reach the checkpoint-connected
// ground, and the physics step cost in the densest boulder field (printed; asserted only with RN_BENCH=1).
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildRiverValley, MAIN_ROUTE, valleySites } from '../../world';
import { BENCH } from '../../world/bench';
import { escapeAnalysis, LANDFORM_INFO, valleyLandforms, type FlowPoint } from '../../world/landforms';
import { driveRoute } from '../world/routeDriver';
import { driveFlow } from './flowDriver';

vi.setConfig({ testTimeout: 120_000 });

const level = buildRiverValley(1, { landforms: valleyLandforms });
const info = LANDFORM_INFO.get(level.terrain)!;

function fresh(): { sim: Sim; player: Player } {
  const lv = structuredClone(level);
  const sim = new Sim(lv);
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player };
}
const place = (sim: Sim, player: Player, x: number, z: number, toward?: { x: number; z: number }) => {
  const yaw = toward ? yawOf({ x: toward.x - x, y: 0, z: toward.z - z }) : 0;
  player.teleport({ x, y: sim.physics.groundHeight(x, z, 1e4).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT), yaw);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
};

describe('terrain health with the real player (seed 1, landforms on)', () => {
  it('the real player drives the whole main route: every leg, every checkpoint, no damage', () => {
    const { sim, player } = fresh();
    const r = driveRoute(sim, player, MAIN_ROUTE);
    console.log(`main route with landforms: ${r.legs}/${MAIN_ROUTE.length - 1} legs in ${(r.steps * FIXED_DT).toFixed(0)} s sim, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}${r.failure ? `; ${r.failure}` : ''}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
    expect(r.damage).toBe(0);
  }, 120000);

  it('≥ 5 terrain flow lines run at sprint (one per kind first): every leg reached, times printed', () => {
    const kinds = ['boulder-field', 'outcrop', 'terrace', 'log-bridge', 'stepping-stones', 'slot-ravine'];
    const ordered = [...info.lines].sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
    const done = new Set<string>();
    const ok: string[] = [];
    const failed: string[] = [];
    for (const line of ordered) {
      const { sim, player } = fresh();
      place(sim, player, line.points[0].x, line.points[0].z, line.points[1]);
      const r = driveFlow(sim, player, line.points as FlowPoint[]);
      const tag = `${line.name}: ${r.ok ? `${r.seconds.toFixed(2)} s, top speed ${r.topSpeed.toFixed(1)} m/s, modes ${r.modes.join('→')}` : `FAILED ${r.failure}`}`;
      console.log(`flow line — ${tag}`);
      if (r.ok) {
        ok.push(tag);
        done.add(line.kind);
      } else failed.push(tag);
    }
    console.log(`flow lines: ${ok.length}/${ordered.length} ran clean; kinds ${[...done].join(', ')}`);
    expect(ok.length).toBeGreaterThanOrEqual(5);
    expect(done.size).toBeGreaterThanOrEqual(4);
  }, 300000);

  it('≥ 40 real-actor escapes: dropped on reachable gully / slot / hollow floors and terrace shelves, the player follows the grid way out to the checkpoint-connected ground', () => {
    const e = escapeAnalysis(level, valleySites(), { drops: 0 });
    // floors first, then terrace-shelf drops near the riser rocks
    // places the player can actually get to (from the checkpoint-connected ground) and that are NOT on it already:
    // the floors first, then cells spread over the valley (every 7th column / row) whose way back needs a move — a drop,
    // a jump, a grab or a climb (the grid test covers every cell, reachable or not)
    const T = level.terrain;
    const needsMove = (x: number, z: number) => {
      const p = e.pathOut(x, z);
      return !!p && p.length >= 2 && p.length <= 60 && e.isReachable(x, z);
    };
    const starts = e.floorPoints.filter((p) => needsMove(p.x, p.z));
    for (let r = 3; r < T.rows - 3; r += 7)
      for (let c = 3 + (r % 5); c < T.cols - 3; c += 7) {
        const x = T.originX + c * T.cellSize;
        const z = T.originZ + r * T.cellSize;
        if (needsMove(x, z)) starts.push({ x, z, y: 0 });
      }
    // spread: every k-th candidate
    const stride = Math.max(1, Math.floor(starts.length / 48));
    const picked = starts.filter((_, k) => k % stride === 0);
    starts.length = 0;
    starts.push(...picked);
    let tried = 0;
    let escaped = 0;
    const stuck: string[] = [];
    for (const p of starts) {
      if (tried >= 48) break;
      const path = e.pathOut(p.x, p.z);
      if (!path || path.length < 2 || path.length > 80) continue;
      tried++;
      const { sim, player } = fresh();
      place(sim, player, p.x, p.z, path[1]);
      // thin the walk steps, keep every move change
      const pts: FlowPoint[] = [{ x: p.x, z: p.z }];
      path.forEach((s, k) => {
        const move = s.move === 'jumpUp' || s.move === 'climb' ? s.move : 'walk';
        if (move !== 'walk' || k % 2 === 1 || k === path.length - 1 || Math.abs(s.y - (path[k - 1]?.y ?? s.y)) > 0.5) pts.push({ x: s.x, z: s.z, move });
      });
      const r = driveFlow(sim, player, pts, { sprint: false, legTimeout: 8, arrive: 1.3 });
      if (r.ok) escaped++;
      else stuck.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)}): ${r.failure}`);
    }
    console.log(`real-actor escapes: ${escaped}/${tried}${stuck.length ? `; stuck: ${stuck.slice(0, 6).join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThanOrEqual(40);
    expect(escaped / tried).toBeGreaterThanOrEqual(0.9);
  }, 600000);

  it('physics step cost: the real player sprinting through the densest boulder field (p50 / p99 per sim step, printed)', () => {
    const rocks = level.solids.filter((s) => s.tag === 'rock' || s.tag === 'rapids-rock' || s.tag === 'stepping-stone');
    let best = { x: 0, z: 0, n: -1 };
    for (let x = -280; x < 250; x += 6)
      for (let z = -280; z < 250; z += 6) {
        let n = 0;
        for (const s of rocks) if (s.box.min.x >= x && s.box.max.x <= x + 30 && s.box.min.z >= z && s.box.max.z <= z + 30) n++;
        if (n > best.n) best = { x, z, n };
      }
    const { sim, player } = fresh();
    const solidsNear = sim.physics.querySolids(box3(best.x, -1e4, best.z, best.x + 30, 1e4, best.z + 30)).length;
    const times: number[] = [];
    const corners = [
      [best.x + 3, best.z + 3],
      [best.x + 27, best.z + 27],
      [best.x + 27, best.z + 3],
      [best.x + 3, best.z + 27],
    ];
    for (let lap = 0; lap < 6; lap++) {
      const [sx, sz] = corners[lap % 4];
      const [tx, tz] = corners[(lap + 1) % 4];
      place(sim, player, sx, sz, { x: tx, z: tz });
      for (let k = 0; k < 240; k++) {
        const i = emptyInput();
        const p = player.motor.pos;
        const yaw = yawOf({ x: tx - p.x, y: 0, z: tz - p.z });
        i.down.forward = true;
        i.down.sprint = true;
        i.held.sprint = 1;
        i.move = { x: 0, y: 1 };
        i.cameraYaw = yaw;
        if (k % 50 === 25) {
          i.pressed.jump = true;
          i.down.jump = true;
        }
        const t0 = performance.now();
        sim.step(i, FIXED_DT);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(times.length * 0.5)];
    const p99 = times[Math.floor(times.length * 0.99)];
    console.log(`physics step, densest boulder field (${best.n} rocks in 30 × 30 m at (${best.x}, ${best.z}), ${solidsNear} solids incl. trunks): p50 ${(p50 * 1000).toFixed(0)} µs, p99 ${(p99 * 1000).toFixed(0)} µs over ${times.length} real-player steps`);
    expect(times.length).toBe(1440);
    if (BENCH) expect(p99).toBeLessThan(4);
  }, 120000);
});
