// RUN LINES (Level.runLines + Solid.runLineId): a curving fence built of short slideTop boxes (like the sakura camp's
// palisade) supports smooth wall-running along a polyline guide without allowing standing on top, ledge grabs, climbs,
// or chaining runs on the same curve.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

interface RunLineSpec {
  id: string;
  pts: readonly { x: number; z: number; topY: number }[];
  side: 1 | -1 | 'both';
}

/** Build a curving palisade of 0.5 m slideTop boxes along an arc of radius R centred at (-R, 0),
 *  from angle 0 (at x=0, z=0) to angle 0.85 rad (~17 m long), with the runnable side on the +X (outside) of the arc. */
function curvedFence(opts: { withLine?: boolean; side?: 1 | -1 | 'both'; blocker?: Solid } = {}) {
  const R = 20, thick = 0.3, half = thick / 2, h = 3.5;
  const pts: { x: number; z: number; topY: number }[] = [];
  const solids: Solid[] = [];
  const N = 34;
  for (let i = 0; i <= N; i++) {
    const a = (0.85 * i) / N;
    // curve bends in -X as z increases: centre at (-R, 0), point at (-R + R cos a, R sin a)
    const cx = -R + R * Math.cos(a), cz = R * Math.sin(a);
    // outward normal (+X at a=0): (cos a, sin a); place the runLine outside the AABB box corners (+0.50 m)
    pts.push({ x: cx + Math.cos(a) * 0.5, z: cz + Math.sin(a) * 0.5, topY: h });
    if (i > 0) {
      const a0 = (0.85 * (i - 1)) / N;
      const x0 = -R + R * Math.cos(a0), z0 = R * Math.sin(a0);
      const s = {
        id: 8000 + i,
        box: box3(Math.min(x0, cx) - half, -0.5, Math.min(z0, cz) - half, Math.max(x0, cx) + half, h, Math.max(z0, cz) + half),
        material: 'wood',
        tag: 'camp-watch-palisade',
        slideTop: true,
        ...(opts.withLine !== false ? { runLineId: 'fence-1' } : {}),
      } as Solid;
      solids.push(s);
    }
  }
  if (opts.blocker) solids.push(opts.blocker);
  // pts go in +Z (tangent = (-sin a, cos a)); left normal (-tz, tx) = (-cos a, -sin a) = inward; right normal = outward (+cos a, +sin a) → side = -1
  const line: RunLineSpec = { id: 'fence-1', pts, side: opts.side ?? -1 };
  const level = (l: Level) => {
    flatLevel(solids)(l);
    l.bounds = box3(-40, -10, -20, 40, 40, 40);
    if (opts.withLine !== false) (l as Level & { runLines?: RunLineSpec[] }).runLines = [line];
  };
  return { level, pts, solids };
}

describe('Level.runLines: curving palisade wall runs', () => {
  it('control: without runLineId, the curving slideTop fence of 0.5 m boxes starts 0 wall runs', () => {
    const { level } = curvedFence({ withLine: false });
    const r = rig({ x: 2.0, y: 0, z: 0 }, { yaw: -0.55, level });
    let ran = 0;
    for (let k = 0; k < 120; k++) {
      r.step(inp({ yaw: -0.55, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') ran++;
    }
    expect(ran).toBe(0);
  });

  it('from a ground sprint: starts on the curving fence and runs smoothly round the curve for ~1.1 s', () => {
    const { level } = curvedFence({ withLine: true });
    const r = rig({ x: 2.0, y: 0, z: 0 }, { yaw: -0.55, level });
    let ran = 0, runStartZ = 0, runEndZ = 0, ledgeOrClimb = 0;
    for (let k = 0; k < 140; k++) {
      r.step(inp({ yaw: -0.55, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      const m = r.p.body.mode;
      if (m === 'wallRun') {
        if (ran === 0) runStartZ = r.p.pos.z;
        ran++;
        runEndZ = r.p.pos.z;
      }
      if (m === 'ledgeHang' || m === 'mantle' || m === 'climb') ledgeOrClimb++;
    }
    expect(ran, 'wall-run ticks along the curve').toBeGreaterThanOrEqual(55); // ~0.9+ s out of 1.1 s
    expect(runEndZ - runStartZ, 'distance along the curve').toBeGreaterThan(8);
    expect(ledgeOrClimb, 'never grabs a ledge or climbs a slideTop fence').toBe(0);
  });

  it('from the far end (reverse direction): runs smoothly back along the curve', () => {
    const { level, pts } = curvedFence({ withLine: true });
    const end = pts[pts.length - 4];
    // Start outside the far end and sprint back along the curve (-Z / +X, angled slightly inward)
    const yaw = Math.atan2(0.35, -0.94);
    const r = rig({ x: end.x - 0.4, y: 0, z: end.z + 2.5 }, { yaw, level });
    let ran = 0, dist = 0, sx = 0, sz = 0;
    for (let k = 0; k < 140; k++) {
      r.step(inp({ yaw, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') {
        if (ran === 0) { sx = r.p.pos.x; sz = r.p.pos.z; }
        ran++;
        dist = Math.hypot(r.p.pos.x - sx, r.p.pos.z - sz);
      }
    }
    expect(ran, 'reverse wall-run ticks').toBeGreaterThanOrEqual(50);
    expect(dist, 'reverse distance along the curve').toBeGreaterThan(7);
  });

  it('from an airborne jump: catches the curve and kicks off along the outward normal, never chaining a second run on the same curve', () => {
    const { level } = curvedFence({ withLine: true });
    const r = rig({ x: 2.0, y: 0, z: 0 }, { yaw: -0.55, level });
    let ran1 = 0, kicked = false, kickDeltaX = 0, ran2 = 0;
    for (let k = 0; k < 160; k++) {
      const prevVx = r.p.vel.x;
      const jumpNow = k === 10 || (ran1 === 20 && !kicked);
      r.step(inp({ yaw: -0.55, down: ['forward', 'sprint'], pressed: jumpNow ? ['jump'] : [], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') {
        if (!kicked) ran1++;
        else ran2++;
      }
      if (jumpNow && ran1 === 20 && !kicked) {
        kicked = true;
        kickDeltaX = r.p.vel.x - prevVx;
      }
      if (kicked && r.p.body.grounded) break;
    }
    expect(ran1, 'airborne entry started a wall run').toBeGreaterThanOrEqual(20);
    expect(kickDeltaX, 'wall kick accelerated outward along +X').toBeGreaterThan(4);
    expect(ran2, 'same curve cannot grant a second run in the same airtime').toBe(0);
  });

  it('one-sided (side = -1): sprinting into the back side of the fence starts 0 wall runs', () => {
    const { level } = curvedFence({ withLine: true, side: -1 });
    // Start inside the curve (-X side) and sprint toward +X/+Z into the back face
    const r = rig({ x: -2.0, y: 0, z: 0 }, { yaw: 0.45, level });
    let ran = 0;
    for (let k = 0; k < 120; k++) {
      r.step(inp({ yaw: 0.45, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') ran++;
    }
    expect(ran).toBe(0);
  });

  it('a kick off a slideTop runLine gains the same height as a kick off a plain wall (real wall kick, not double jump)', () => {
    // Straight slideTop fence with a runLine vs an identical plain wall at x = 0, facing +X
    const slideWall = { id: 8901, box: box3(-0.3, -0.5, -2, 0, 4, 22), material: 'wood', tag: 'camp-watch-palisade', slideTop: true, runLineId: 'straight-1' } as Solid;
    const plainWall: Solid = { id: 8902, box: box3(-0.3, -0.5, -2, 0, 4, 22), material: 'wood', tag: 'fence' };
    const line: RunLineSpec = { id: 'straight-1', pts: [{ x: 0, z: -2, topY: 4 }, { x: 0, z: 22, topY: 4 }], side: -1 };
    const runKickPeak = (solids: Solid[], withLine: boolean) => {
      const level = (l: Level) => {
        flatLevel(solids)(l);
        l.bounds = box3(-30, -10, -20, 30, 40, 40);
        if (withLine) (l as Level & { runLines?: RunLineSpec[] }).runLines = [line];
      };
      const r = rig({ x: 2.0, y: 0, z: 0 }, { yaw: -0.45, level });
      let ran = 0, kicked = false, kickY0 = 0, peakY = 0, hadCue = false;
      for (let k = 0; k < 160; k++) {
        if (r.p.body.mode === 'wallRun' && (r.p.hud().affordances ?? []).includes('wallJump')) hadCue = true;
        const jumpNow = ran === 15 && !kicked;
        r.step(inp({ yaw: -0.45, down: ['forward', 'sprint'], pressed: jumpNow ? ['jump'] : [], held: { sprint: k * FIXED_DT } }));
        if (r.p.body.mode === 'wallRun') ran++;
        if (jumpNow) { kicked = true; kickY0 = r.p.pos.y; }
        if (kicked) peakY = Math.max(peakY, r.p.pos.y);
      }
      return { gain: peakY - kickY0, kicked, hadCue };
    };
    const onLine = runKickPeak([slideWall], true);
    const onPlain = runKickPeak([plainWall], false);
    expect(onLine.kicked).toBe(true);
    expect(onLine.hadCue, 'wallJump cue advertised on slideTop runLine').toBe(true);
    expect(Math.abs(onLine.gain - onPlain.gain), `line gain ${onLine.gain.toFixed(3)} vs plain ${onPlain.gain.toFixed(3)}`).toBeLessThan(0.15);
  });

  it('a wall placed across the curve stops the run cleanly instead of passing through it', () => {
    const blocker: Solid = { id: 8999, box: box3(-6, -0.5, 6.5, 4, 5, 7.2), material: 'stone' };
    const { level } = curvedFence({ withLine: true, blocker });
    const r = rig({ x: 2.0, y: 0, z: 0 }, { yaw: -0.55, level });
    let ran = 0, maxZ = -Infinity;
    for (let k = 0; k < 140; k++) {
      r.step(inp({ yaw: -0.55, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') ran++;
      maxZ = Math.max(maxZ, r.p.pos.z);
    }
    expect(ran, 'started running before the blocker').toBeGreaterThan(5);
    expect(maxZ, 'stopped before the blocking wall at z = 6.5').toBeLessThan(6.5);
  });
});
