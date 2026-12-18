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
import { ascent1ADraft } from '../../world/relief.draft';
// DRAFT: the structures coder's cut-1A points until layout v0.7 lands (then back to `ASCENT`)
const ASCENT = ascent1ADraft();
import { escapeAnalysis, LANDFORM_INFO, type FlowPoint } from '../../world/landforms';
import { buildAscentPreview, riverSide } from '../../world/relief';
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
    // CUT 1: the A1 river side — over the stones, up the step and the ledge, drop into the camp
    const rs = riverSide(ASCENT);
    if (rs) {
      const a1 = ASCENT.stops.find((q) => q.boss)!;
      lines.push({
        name: 'the A1 river side: stones → step → ledge → drop into the camp',
        kind: 'river-side',
        points: [
          { x: rs.cx + rs.hw + 5, z: rs.z },
          { x: rs.cx + rs.hw + 1.5, z: rs.z },
          ...[...rs.stones].sort((p1, p2) => p2.x - p1.x).map((st) => ({ x: st.x, z: st.z, move: 'jumpUp' as const })),
          { x: (rs.step.x0 + rs.step.x1) / 2, z: rs.z, move: 'jumpUp' as const },
          { x: (rs.ledge.x0 + rs.ledge.x1) / 2, z: rs.z, move: 'jumpUp' as const },
          { x: a1.pad!.x1 - 4, z: rs.z },
        ],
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
    if (rs) expect(kinds.has('river-side'), 'the A1 river side line').toBe(true);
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
    // + every point a reviewer / an earlier pass saw stall (fixtures: each must walk out or be returned by a hazard)
    const fixtures = [[-77, -153.8], [80, 34.6], [78.9, 35], [-26.7, 92.4], [-8.2, 94.2], [-18.2, -46.9], [78, 36], [92, 109], [-5, 40], [82, 42], [-24, 98], [-30, 112]];
    const stride = Math.max(1, Math.floor(starts.length / 48));
    const picked = [...fixtures.filter(([x, z]) => e.isReachable(x, z)).map(([x, z]) => ({ x, z, y: 0, fixture: true })), ...starts.filter((_, k) => k % stride === 0).slice(0, 48).map((q) => ({ ...q, fixture: false }))];
    let tried = 0;
    let escaped = 0;
    let firstTry = 0;
    const stuck: string[] = [];
    const replanned: string[] = [];
    // THE REAL MOTOR IS THE JUDGE: follow the grid's way out; when a leg stalls (the scripted driver meets a corner or
    // an edge case), plan again from where the body stands and go on — up to 4 plans; out = on the checkpoint-connected
    // ground (a plan of ≤ 1 step) or returned to safe ground by a hazard
    for (const p of picked) {
      const path0 = e.pathOut(p.x, p.z);
      if (!path0 || path0.length < 2 || path0.length > 120) continue;
      tried++;
      const { sim, player } = freshBare();
      place(sim, player, p.x, p.z, path0[1]);
      let out = false;
      let why = '';
      for (let plan = 0; plan < 4 && !out; plan++) {
        const at = player.motor.pos;
        const path = plan === 0 ? path0 : e.pathOut(at.x, at.z);
        if (!path || path.length <= 1) {
          out = !!path;
          if (!path) why = `no way out from (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)})`;
          break;
        }
        const pts: FlowPoint[] = [{ x: at.x, z: at.z }];
        path.forEach((st, k) => {
          const move = st.move === 'jumpUp' || st.move === 'climb' ? st.move : 'walk';
          // (a replan follows every vertex of the way, tightly: the first plan's every-other-vertex legs cut corners)
          if (plan > 0 || move !== 'walk' || k % 2 === 1 || k === path.length - 1 || Math.abs(st.y - (path[k - 1]?.y ?? st.y)) > 0.5) pts.push({ x: st.x, z: st.z, move });
        });
        const r = driveFlow(sim, player, pts, { sprint: false, legTimeout: 8, arrive: plan > 0 ? 0.7 : 1.3 });
        const now = player.motor.pos;
        const returned = Math.hypot(now.x - sp.x, now.z - sp.z) < 30 && Math.hypot(p.x - sp.x, p.z - sp.z) > 100;
        if (r.ok || returned) {
          out = true;
          if (returned) hazardReturns++;
          if (plan === 0) firstTry++;
          else replanned.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)}) after ${plan + 1} plans`);
        } else why = r.failure ?? '';
      }
      // still in: free movement as a player would try it — 24 headings, 3 s each of sprinting with a jump when the body
      // stops, each followed by a fresh plan from wherever it ends; out if any of those gets to the main ground
      if (!out) {
        for (let h = 0; h < 24 && !out; h++) {
          const yaw = (h / 24) * Math.PI * 2;
          let last = { ...player.motor.pos };
          for (let t = 0; t < 3; t += FIXED_DT) {
            const i = emptyInput();
            i.cameraYaw = yaw;
            i.move = { x: 0, y: 1 };
            i.down.forward = true;
            i.down.sprint = true;
            i.held.sprint = 1;
            const now = player.motor.pos;
            const stalled = Math.hypot(now.x - last.x, now.z - last.z) < 0.05;
            // (a body left hanging on a ledge whose mantle is blocked lets go: a player presses sneak there)
            if (player.motor.mode === 'ledgeHang') {
              i.pressed.sneak = true;
              i.down.sneak = true;
            } else if (stalled && player.motor.mode === 'ground') {
              i.pressed.jump = true;
              i.down.jump = true;
            }
            last = { ...now };
            sim.step(i, FIXED_DT);
          }
          const at = player.motor.pos;
          const path = e.pathOut(at.x, at.z);
          const returned = Math.hypot(at.x - sp.x, at.z - sp.z) < 30 && Math.hypot(p.x - sp.x, p.z - sp.z) > 100;
          if (returned || (path && path.length <= 1)) {
            out = true;
            replanned.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)}) by free movement`);
          } else if (path) {
            const pts: FlowPoint[] = [{ x: at.x, z: at.z }, ...path.map((st) => ({ x: st.x, z: st.z, move: (st.move === 'jumpUp' || st.move === 'climb' ? st.move : 'walk') as FlowPoint['move'] }))];
            if (driveFlow(sim, player, pts, { sprint: false, legTimeout: 6, arrive: 0.7 }).ok) {
              out = true;
              replanned.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)}) by free movement + a plan`);
            }
          }
        }
      }
      if (out) escaped++;
      else stuck.push(`(${p.x.toFixed(0)}, ${p.z.toFixed(0)})${p.fixture ? ' [fixture]' : ''}: ${why}`);
    }
    console.log(`ascent real-actor escapes: ${escaped}/${tried} (${firstTry} on the first plan, ${hazardReturns} by a hazard return; replanned: ${replanned.join(' · ') || '—'})${stuck.length ? `; STUCK: ${stuck.join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThanOrEqual(40);
    // every start — the fixtures included — walks out or is returned by a hazard
    expect(stuck, stuck.join(' | ')).toEqual([]);
  });
});
