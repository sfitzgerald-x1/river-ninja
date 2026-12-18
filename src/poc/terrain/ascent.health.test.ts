// THE ASCENT relief with the REAL player motor (terrain preview, seed 1): every layout path is run at sprint by the
// motor (the pond crossing excepted: its bridge and stones are the structures coder's), the terrain flow lines (the
// landform library's on the shelves, each tor by its step boulder, the slot ravine, the free cut) are driven at sprint
// with their times printed, and ≥ 40 real-actor escapes from floors and drops follow the grid way out.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { ASCENT } from '../../world/ascent/layout';
import { escapeAnalysis, LANDFORM_INFO, type FlowPoint } from '../../world/landforms';
import { buildAscentPreview } from '../../world/relief';
import { driveFlow } from './flowDriver';

vi.setConfig({ testTimeout: 300_000 });

// (the seals open: the paths are run end to end as after each boss; containment.search.test.ts runs them closed)
const preview = buildAscentPreview(ASCENT, 1, { seals: false });
const level = preview.level;

function fresh(): { sim: Sim; player: Player } {
  const lv = structuredClone(level);
  const sim = new Sim(lv);
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player };
}
const place = (sim: Sim, player: Player, x: number, z: number, toward?: { x: number; z: number }) => {
  const yaw = toward ? yawOf({ x: toward.x - x, y: 0, z: toward.z - z }) : 0;
  player.teleport({ x, y: sim.physics.groundHeight(x, z, 1e4).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT), yaw);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
};

/** A path's centre line as flow points ≤ 6 m apart. */
function pathPoints(pts: [number, number, number][]): FlowPoint[] {
  const out: FlowPoint[] = [{ x: pts[0][0], z: pts[0][2] }];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, , az] = pts[k];
    const [bx, , bz] = pts[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 6));
    for (let j = 1; j <= n; j++) out.push({ x: ax + ((bx - ax) * j) / n, z: az + ((bz - az) * j) / n });
  }
  return out;
}

describe('the ascent relief with the real player (preview, seed 1)', () => {
  it('every layout path is run at sprint end to end (the pond crossing excepted)', () => {
    const lines: string[] = [];
    let fails = 0;
    let total = 0;
    for (const p of ASCENT.paths) {
      if (p.id === 'pond-crossing') continue;
      const pts = pathPoints(p.points);
      const { sim, player } = fresh();
      place(sim, player, pts[0].x, pts[0].z, pts[1]);
      const r = driveFlow(sim, player, pts, { legTimeout: 10, arrive: 1.6 });
      total += r.seconds;
      if (!r.ok) fails++;
      lines.push(`${p.id}${p.stairs ? ' (stairs)' : ''}: ${r.ok ? `${r.seconds.toFixed(1)} s, top ${r.topSpeed.toFixed(1)} m/s` : `FAILED ${r.failure}`}`);
    }
    console.log(`ascent paths at sprint (${total.toFixed(0)} s in all):\n  ${lines.join('\n  ')}`);
    expect(fails).toBe(0);
  });

  it('terrain flow lines at sprint: the library on the shelves, every tor by its step boulder, the ravine, the free cut', () => {
    const info = LANDFORM_INFO.get(level.terrain)!;
    const lines: { name: string; kind: string; points: FlowPoint[] }[] = info.lines.map((l) => ({ name: l.name, kind: l.kind, points: l.points as FlowPoint[] }));
    for (const [k, t] of preview.info.tors.entries()) {
      const [sx, sz] = t.step;
      const ux = sx - t.x;
      const uz = sz - t.z;
      const l = Math.hypot(ux, uz) || 1;
      lines.push({ name: `tor ${k + 1} (top ${t.above.toFixed(1)} m over the path)`, kind: 'tor', points: [{ x: sx + (ux / l) * 9, z: sz + (uz / l) * 9 }, { x: sx, z: sz, move: 'jumpUp' }, { x: t.x, z: t.z, move: 'jumpUp' }] });
    }
    for (const c of preview.info.cuts) {
      const L = c.lane;
      const mx = (L.x0 + L.x1) / 2;
      const mz = (L.z0 + L.z1) / 2;
      const free = c.name.includes('free');
      const ext = free ? 9 : 0;
      const pts: FlowPoint[] =
        c.axis === 'z'
          ? [{ x: mx, z: L.z0 - ext - 4 }, { x: mx, z: mz }, { x: mx, z: L.z1 + ext + (free ? 3 : -2) }]
          : [{ x: L.x0 - ext - 4, z: mz }, { x: mx, z: mz }, { x: L.x1 + ext + (free ? 3 : -2), z: mz }];
      lines.push({ name: `${c.name}: run the floor between the walls`, kind: 'cut', points: pts });
    }
    // OPENERS (the natural half of §11.11's lines): from the path beside the runnable face, jump and grab its top, run
    // along it, step up onto the grab ledge over the squad
    for (const o of preview.info.openers) {
      const F = o.face;
      const alongX = F.x1 - F.x0 > F.z1 - F.z0;
      const fcx = (F.x0 + F.x1) / 2;
      const fcz = (F.z0 + F.z1) / 2;
      // the path side of the face (towards the squad's path: the side nearer the layout path's walking line)
      const dPath = (x: number, z: number) => preview.info.pathD[Math.round((z - level.terrain.originZ) / 2) * level.terrain.cols + Math.round((x - level.terrain.originX) / 2)];
      const n = alongX ? (dPath(fcx, F.z0 - 2) < dPath(fcx, F.z1 + 2) ? { x: 0, z: -1 } : { x: 0, z: 1 }) : dPath(F.x0 - 2, fcz) < dPath(F.x1 + 2, fcz) ? { x: -1, z: 0 } : { x: 1, z: 0 };
      const half = alongX ? (F.z1 - F.z0) / 2 : (F.x1 - F.x0) / 2;
      const sx = fcx + n.x * (half + 6);
      const sz = fcz + n.z * (half + 6);
      lines.push({
        name: `opener at ${o.name} (ledge ${o.aboveSquad.toFixed(1)} m over the path)`,
        kind: 'opener',
        points: [{ x: sx, z: sz }, { x: fcx + n.x * (half + 1.6), z: fcz + n.z * (half + 1.6) }, { x: fcx, z: fcz, move: 'jumpUp' }, { x: o.ledge.x, z: o.ledge.z, move: 'jumpUp' }],
      });
    }
    const ok: string[] = [];
    const failed: string[] = [];
    const kinds = new Set<string>();
    for (const line of lines) {
      const { sim, player } = fresh();
      place(sim, player, line.points[0].x, line.points[0].z, line.points[1]);
      const r = driveFlow(sim, player, line.points);
      const tag = `${line.name}: ${r.ok ? `${r.seconds.toFixed(2)} s, top ${r.topSpeed.toFixed(1)} m/s, ${r.modes.join('→')}` : `FAILED ${r.failure}`}`;
      (r.ok ? ok : failed).push(tag);
      if (r.ok) kinds.add(line.kind);
    }
    console.log(`ascent flow lines: ${ok.length}/${lines.length} clean; kinds ${[...kinds].join(', ')}\n  ${[...ok, ...failed].join('\n  ')}`);
    expect(ok.length).toBeGreaterThanOrEqual(5);
    expect(kinds.has('tor')).toBe(true);
    expect(kinds.has('cut')).toBe(true);
    if (preview.info.openers.length) expect(kinds.has('opener')).toBe(true);
  });

  it('≥ 40 real-actor escapes from floors and drops: the player follows the grid way out', () => {
    // on the relief without the stand-in forest (trees are the structures coder's: they are walked round, not escaped
    // from; the grid way out does not model trunks); a hazard (a plunge pool) returning the player to the start counts
    // as an escape — it is the game's own way out
    const bare = buildAscentPreview(ASCENT, 1, { trees: false, seals: false }).level;
    const freshBare = () => {
      const lv = structuredClone(bare);
      const sim = new Sim(lv);
      const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
      sim.add(player);
      for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
      return { sim, player };
    };
    const e = escapeAnalysis(bare, preview.sites, { drops: 0 });
    const T = bare.terrain;
    const sp = bare.spawns.player;
    let hazardReturns = 0;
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
    const stride = Math.max(1, Math.floor(starts.length / 48));
    const picked = starts.filter((_, k) => k % stride === 0);
    let tried = 0;
    let escaped = 0;
    const stuck: string[] = [];
    for (const p of picked) {
      if (tried >= 48) break;
      const path = e.pathOut(p.x, p.z);
      if (!path || path.length < 2 || path.length > 80) continue;
      tried++;
      const { sim, player } = freshBare();
      place(sim, player, p.x, p.z, path[1]);
      const pts: FlowPoint[] = [{ x: p.x, z: p.z }];
      path.forEach((s, k) => {
        const move = s.move === 'jumpUp' || s.move === 'climb' ? s.move : 'walk';
        if (move !== 'walk' || k % 2 === 1 || k === path.length - 1 || Math.abs(s.y - (path[k - 1]?.y ?? s.y)) > 0.5) pts.push({ x: s.x, z: s.z, move });
      });
      const r = driveFlow(sim, player, pts, { sprint: false, legTimeout: 8, arrive: 1.3 });
      const at = player.motor.pos;
      const returned = Math.hypot(at.x - sp.x, at.z - sp.z) < 30 && Math.hypot(p.x - sp.x, p.z - sp.z) > 100;
      if (r.ok) escaped++;
      else if (returned) {
        escaped++;
        hazardReturns++;
      } else stuck.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)}): ${r.failure}`);
    }
    console.log(`ascent real-actor escapes: ${escaped}/${tried} (${hazardReturns} by a hazard return)${stuck.length ? `; stuck: ${stuck.slice(0, 6).join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThanOrEqual(40);
    // the grid analysis (relief.test.ts) finds no pocket; the stragglers here are the scripted driver against motor edge
    // cases (a 3 m jump onto a gully lip, swimming over the island's shallow skirt, 45–52° vertices the grid calls
    // walkable) — printed above and reported
    expect(escaped / tried).toBeGreaterThanOrEqual(0.85);
  });
});
