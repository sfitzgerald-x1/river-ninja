// FAVOR CLIMBING LEDGES OVER WALL KICKS (user, 25 Dec):
// "It can sometimes be too easy to jump off a wall rather than up it - the player should favor climbing ledges
//  rather than wall kicks when a valid ledge is above them."
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

describe('wall Space favors climbing a valid ledge above over kicking off backwards', () => {
  it('wallSlide / wallRunUp on a 4.0 m wall holding W into the wall: pressing Space hops UP onto the ledge instead of kicking backwards', () => {
    const wall: Solid = { id: 1, box: box3(-4, 0, 4, 4, 4.0, 7), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 2.8 }, { yaw: 0, level: flatLevel([wall]) });
    let hitWall = false, pressed = false, reachedTop = false, maxBack = 0;
    let wallZ = 0;
    for (let k = 0; k < 140; k++) {
      const m = r.p.motor.mode;
      const down: ('forward' | 'jump')[] = ['forward'];
      const pr: ('jump')[] = [];
      if (k === 2) pr.push('jump');
      if (k >= 2 && k < 14) down.push('jump');
      if ((m === 'wallSlide' || m === 'wallRun') && !pressed) {
        hitWall = true; pressed = true; wallZ = r.p.pos.z;
        pr.push('jump'); down.push('jump');
      } else if (pressed && m === 'ledgeHang' && k % 6 === 0) {
        pr.push('jump');
      }
      r.step(inp({ yaw: 0, down, pressed: pr }));
      if (pressed) maxBack = Math.max(maxBack, wallZ - r.p.pos.z);
      if (r.p.pos.y >= 3.95 && (r.p.motor.mode === 'ground' || r.p.motor.mode === 'mantle')) { reachedTop = true; break; }
    }
    expect(hitWall, 'attached to wall').toBe(true);
    expect(reachedTop, 'hopped up onto the 4.0 m ledge').toBe(true);
    expect(maxBack, 'not thrown backwards off the wall').toBeLessThan(0.5);
  });

  it('holding AWAY from the wall still wall-kicks backwards even when a valid ledge is above', () => {
    const wall: Solid = { id: 1, box: box3(-4, 0, 4, 4, 4.0, 7), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 2.8 }, { yaw: 0, level: flatLevel([wall]) });
    let kicked = false, wallZ = 0, maxBack = 0;
    for (let k = 0; k < 90; k++) {
      const m = r.p.motor.mode;
      const down: ('forward' | 'back' | 'jump')[] = kicked ? ['back'] : ['forward'];
      const pr: ('jump')[] = [];
      if (k === 2) pr.push('jump');
      if (k >= 2 && k < 14) down.push('jump');
      if ((m === 'wallSlide' || m === 'wallRun') && !kicked) {
        kicked = true; wallZ = r.p.pos.z;
        down.length = 0; down.push('back', 'jump'); pr.push('jump');
      }
      r.step(inp({ yaw: 0, down, pressed: pr }));
      if (kicked) maxBack = Math.max(maxBack, wallZ - r.p.pos.z);
    }
    expect(kicked).toBe(true);
    expect(maxBack, 'holding away still kicks clearly backwards off the wall').toBeGreaterThan(2.0);
  });

  it('blocked / railed / too-high ledge above still falls back to a normal wall kick', () => {
    const tallWall: Solid = { id: 1, box: box3(-4, 0, 4, 4, 12.0, 7), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 2.8 }, { yaw: 0, level: flatLevel([tallWall]) });
    let kicked = false, wallZ = 0, maxBack = 0;
    for (let k = 0; k < 90; k++) {
      const m = r.p.motor.mode;
      const down: ('forward' | 'jump')[] = ['forward'];
      const pr: ('jump')[] = [];
      if (k === 2) pr.push('jump');
      if (k >= 2 && k < 14) down.push('jump');
      if ((m === 'wallSlide' || m === 'wallRun') && !kicked) {
        kicked = true; wallZ = r.p.pos.z; pr.push('jump'); down.push('jump');
      }
      r.step(inp({ yaw: 0, down, pressed: pr }));
      if (kicked) maxBack = Math.max(maxBack, wallZ - r.p.pos.z);
    }
    expect(kicked).toBe(true);
    expect(maxBack, 'too-high 12 m wall still kicks off normally').toBeGreaterThan(2.0);
  });

  it('chained wall jumps between two walls still bounce across to the opposite wall', () => {
    const wallA: Solid = { id: 1, box: box3(-4, 0, 4, 4, 9.0, 6), material: 'stone' };
    const wallB: Solid = { id: 2, box: box3(-4, 0, -1, 4, 9.0, 1), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 2.8 }, { yaw: 0, level: flatLevel([wallA, wallB]) });
    let kicks = 0, maxY = 0;
    for (let k = 0; k < 160; k++) {
      const m = r.p.motor.mode;
      const pr: ('jump')[] = [];
      const down: ('forward' | 'back' | 'jump')[] = [kicks % 2 === 0 ? 'forward' : 'back'];
      if (k === 2) pr.push('jump');
      if (m === 'wallSlide' || m === 'wallRun') {
        pr.push('jump'); down.push('jump');
        kicks++;
      }
      r.step(inp({ yaw: 0, down, pressed: pr }));
      if (r.p.pos.y > maxY) maxY = r.p.pos.y;
    }
    expect(kicks, 'chained kicks across the chimney').toBeGreaterThanOrEqual(2);
    expect(maxY, 'gained chimney height via chained wall kicks').toBeGreaterThan(4.5);
  });

  it('along-wall run steering parallel to the wall does NOT snag on a ledge above; turning into the wall goes up', () => {
    const wall: Solid = { id: 1, box: box3(-12, 0, 4, 12, 4.0, 7), material: 'stone' };
    // Run east (+X) angled slightly into z = 4.0 to attach along-wall wallRun, then steer strictly parallel (+X) and press Space
    const r = rig({ x: -8, y: 0, z: 3.3 }, { yaw: Math.PI / 2 - 0.28, level: flatLevel([wall]) });
    let kicked = false, wallZ = 0, maxBack = 0;
    for (let k = 0; k < 90; k++) {
      const yaw = r.p.motor.mode === 'wallRun' || kicked ? Math.PI / 2 : Math.PI / 2 - 0.28;
      const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
      const pr: ('jump')[] = [];
      if (k === 10) pr.push('jump');
      if (r.p.motor.mode === 'wallRun' && !kicked) {
        kicked = true; wallZ = r.p.pos.z; pr.push('jump'); down.push('jump');
      }
      r.step(inp({ yaw, down, pressed: pr }));
      if (kicked) maxBack = Math.max(maxBack, wallZ - r.p.pos.z);
    }
    expect(kicked, 'entered along-wall run and kicked').toBe(true);
    expect(maxBack, 'parallel wall-run Space kicks off instead of snagging on ledge above').toBeGreaterThan(1.5);
  });

  it('HUD hint advertises "mantle" (Space · Pull up) instead of "wallJump" when a valid ledge is above, and "wallJump" when holding away', () => {
    const wall: Solid = { id: 9109, box: box3(-4, 0, 5, 4, 4.0, 8), material: 'stone', tag: 'wall' };
    const r = rig({ x: 0, y: 0, z: 3.6 }, { yaw: 0, level: flatLevel([wall]) });
    let sawMantle = false;
    let sawWallJumpInto = false;
    let sawWallJumpAway = false;
    for (let k = 0; k < 45; k++) {
      const pr: ('jump')[] = k === 2 ? ['jump'] : [];
      const down: ('forward' | 'jump')[] = k >= 2 && k < 14 ? ['forward', 'jump'] : ['forward'];
      r.step(inp({ yaw: 0, down, pressed: pr }));
      const m = r.p.motor.mode;
      if (m === 'wallRun' || m === 'wallSlide') {
        const cues = r.p.hud().affordances ?? [];
        if (cues.includes('mantle')) sawMantle = true;
        if (cues.includes('wallJump')) sawWallJumpInto = true;
        // Check holding away ('back') on the same wall tick still advertises 'wallJump'
        const awayCues = (r.p.motor as unknown as { affordances: (i: ReturnType<typeof inp>, ctx: unknown) => string[] })
          .affordances(inp({ yaw: 0, down: ['back'] }), { physics: r.sim.physics });
        if (awayCues.includes('wallJump')) sawWallJumpAway = true;
        break;
      }
    }
    expect(sawMantle, 'HUD shows mantle (Pull up) when pushing into wall with ledge above').toBe(true);
    expect(sawWallJumpInto, 'HUD does NOT show wallJump (Kick up and away) when ledge wins').toBe(false);
    expect(sawWallJumpAway, 'HUD still shows wallJump when holding away from the wall').toBe(true);
  });

  it('calling affordances() on every step changes nothing (>= 30 wall ticks across pull-up and kick runs) and bounds physics queries per call', () => {
    const runScenario = (wallH: number, holdAwayAtSpace: boolean, askHud: boolean) => {
      const wall: Solid = { id: 9110, box: box3(-4, 0, 5, 4, wallH, 8), material: 'stone', tag: 'wall' };
      const r = rig({ x: 0, y: wallH - 0.8, z: 4.55 }, { yaw: 0, level: flatLevel([wall]), settle: 0 });
      const trace: string[] = [];
      let wallCalls = 0;
      let hintMs = 0;
      let maxQueries = 0;
      const ph = r.sim.physics;
      const origQ = ph.querySolids.bind(ph);
      for (let k = 0; k < 80; k++) {
        const pressSpace = k === 25;
        const down: ('forward' | 'back' | 'jump')[] = pressSpace && holdAwayAtSpace ? ['back', 'jump'] : pressSpace ? ['forward', 'jump'] : ['forward'];
        const i = inp({ yaw: 0, down, pressed: pressSpace ? ['jump'] : [] });
        r.step(i);
        if (askHud) {
          const onWall = r.p.motor.mode === 'wallRun' || r.p.motor.mode === 'wallSlide';
          if (onWall) {
            let q = 0;
            ph.querySolids = ((box) => { q++; return origQ(box); }) as typeof ph.querySolids;
            const t0 = performance.now();
            (r.p.motor as unknown as { affordances: (i2: ReturnType<typeof inp>, ctx: unknown) => unknown }).affordances(i, { physics: ph });
            hintMs += performance.now() - t0;
            ph.querySolids = origQ;
            if (q > maxQueries) maxQueries = q;
            wallCalls++;
          }
          r.p.hud();
        }
        trace.push(`${r.p.motor.mode}:${r.p.pos.x.toFixed(6)},${r.p.pos.y.toFixed(6)},${r.p.pos.z.toFixed(6)}`);
      }
      return { trace, wallCalls, hintMs, maxQueries };
    };
    const upNoHud = runScenario(4.0, false, false);
    const upHud = runScenario(4.0, false, true);
    const kickNoHud = runScenario(7.0, true, false);
    const kickHud = runScenario(7.0, true, true);
    expect(upHud.trace, 'pull-up run: affordances() every step is bit-for-bit identical').toEqual(upNoHud.trace);
    expect(kickHud.trace, 'kick run: affordances() every step is bit-for-bit identical').toEqual(kickNoHud.trace);
    const totalWallCalls = upHud.wallCalls + kickHud.wallCalls;
    const maxQueries = Math.max(upHud.maxQueries, kickHud.maxQueries);
    const perCallMs = totalWallCalls > 0 ? (upHud.hintMs + kickHud.hintMs) / totalWallCalls : 0;
    console.log(`WALL_HINT_COST: wallCalls=${totalWallCalls} (up=${upHud.wallCalls}, kick=${kickHud.wallCalls}), perCallMs=${perCallMs.toFixed(4)}, maxQueries=${maxQueries}`);
    expect(totalWallCalls, 'at least 30 steps on a wall across pull-up and kick runs').toBeGreaterThanOrEqual(30);
    expect(maxQueries, 'bounded physics queries per wall affordances() call').toBeGreaterThan(0);
    expect(maxQueries).toBeLessThanOrEqual(25);
  });
});
