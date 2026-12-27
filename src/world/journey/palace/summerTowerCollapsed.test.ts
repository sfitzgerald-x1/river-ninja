import { describe, it, expect } from 'vitest';
import type { Action } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { slideTopProblems, capExitProblems } from '../../slideTop';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { scriptedInput } from '../../../core/input';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';
import { summerCrowd } from './gardenWaves';
import { TOWER_PARTS } from './gardenTower';

describe('summer tower option B (collapsed ivy flanks)', () => {
  it('>= 95% single-jump hop success on both flanks (run & sprint, -30/0/+30 deg), 0 sliding back', () => {
    const L = buildJourney(1), ph = new PhysicsWorld(L), up = palaceLift(L);
    const sim = new Sim(L);
    const P = GARDEN_PLAN.tower.platforms;
    const blocks = GARDEN_PLAN.tower.collapsed;
    expect(L.solids.filter((s) => s.tag === TOWER_PARTS.collapse).length).toBe(6);

    // Check slideTop & capExit around the tower (zero tower problems)
    const st = slideTopProblems(L).filter((m) => m.includes('summer-tower'));
    const ce = capExitProblems(L, ph).filter((m) => m.includes('summer-tower'));
    expect(st).toEqual([]);
    expect(ce).toEqual([]);

    for (const flank of ['west', 'north'] as const) {
      let total = 0, upOk = 0, fellBack = 0;
      const flankBlocks = blocks.filter((b) => b.flank === flank);
      for (const blk of flankBlocks) {
        const platTop = P[blk.tier].top;
        let h1Ok = 0, h2Ok = 0, h1Tot = 0, h2Tot = 0;
        // Hop 1: floor/platform -> collapsed block (base -> blk.top, +1.75 m)
        // Hop 2: collapsed block -> platform above (blk.top -> platTop, +1.75 m)
        const bx = (blk.rect.x0 + blk.rect.x1) / 2, bz = (blk.rect.z0 + blk.rect.z1) / 2;
        const inwardYaw = flank === 'west' ? Math.PI / 2 : Math.PI; // +X for west flank, -Z for north flank
        const offsets = [-0.7, -0.35, 0, 0.35, 0.7];
        for (const off of offsets) {
          for (const sprint of [false, true]) {
            for (const deg of [-30, 0, 30]) {
              const yaw = inwardYaw + (deg * Math.PI) / 180;
              const fx = Math.sin(yaw), fz = Math.cos(yaw);
              // Approach aim point on the block's front face (Hop 1) and on the drum's rim above the block (Hop 2)
              const prev = blk.tier > 0 ? P[blk.tier - 1] : null;
              const aim1x = flank === 'west' ? blk.rect.x0 : bx + off;
              const aim1z = flank === 'west' ? bz + off : blk.rect.z1;
              // Step back along the approach ray while staying on the standable floor/terrace
              let d1 = 1.25;
              if (prev) {
                for (let t = 1.1; t >= 0.45; t -= 0.05) {
                  const tx = aim1x - fx * t, tz = aim1z - fz * t;
                  if (Math.hypot(tx - prev.at[0], tz - prev.at[1]) <= prev.r - 0.5) { d1 = t; break; }
                }
              }
              const aim2x = flank === 'west' ? blk.rect.x1 - 0.6 : bx + off * 0.6;
              const aim2z = flank === 'west' ? bz + off * 0.6 : blk.rect.z0 + 0.6;
              const d2 = 0.85;
              const hops = [
                { sx: aim1x - fx * d1, sy: blk.base, sz: aim1z - fz * d1, targetY: blk.top, edge: flank === 'west' ? blk.rect.x0 : blk.rect.z1 },
                { sx: aim2x - fx * d2, sy: blk.top, sz: aim2z - fz * d2, targetY: platTop, edge: flank === 'west' ? blk.rect.x1 - 0.6 : blk.rect.z0 + 0.6 },
              ];
              for (const [hi, hop] of hops.entries()) {
                total++;
                if (hi === 0) h1Tot++; else h2Tot++;
                const pl = createPlayer({ spawn: { x: hop.sx, y: hop.sy + up + 0.05, z: hop.sz }, yaw });
                sim.actors.length = 0;
                sim.add(pl);
                let reachedAt = -1, fell = false, jumped = false;
                for (let step = 0; step < 140; step++) {
                  const dist = flank === 'west' ? hop.edge - pl.pos.x : pl.pos.z - hop.edge;
                  const doJump = !jumped && (dist <= 0.95 || step === 10);
                  if (doJump) jumped = true;
                  const hold = step < 80 && reachedAt < 0;
                  const down: Action[] = [];
                  if (hold) down.push('forward');
                  if (hold && sprint) down.push('sprint');
                  if (jumped && step < 26) down.push('jump');
                  const pressed: Action[] = doJump ? ['jump'] : [];
                  sim.step(scriptedInput(down, pressed, [], yaw), 1 / 60);
                  if (reachedAt < 0 && step <= 85 && pl.pos.y >= hop.targetY + up - 0.12 && pl.motor.grounded) reachedAt = step / 60;
                  if (reachedAt >= 0 && pl.pos.y < hop.targetY + up - 0.4) { fell = true; break; }
                }
                if (reachedAt >= 0 && !fell) { upOk++; if (hi === 0) h1Ok++; else h2Ok++; }
                else {
                  if (fell) {
                    const slidBack = flank === 'west' ? pl.pos.x < hop.edge : pl.pos.z > hop.edge;
                    if (slidBack) fellBack++;
                  }
                }
              }
            }
          }
        }
        console.log(`  BLK ${blk.id}: hop1=${h1Ok}/${h1Tot}, hop2=${h2Ok}/${h2Tot}`);
      }
      const pct = ((100 * upOk) / total).toFixed(1);
      console.log(`FLANK ${flank.toUpperCase()}: ${upOk}/${total} (${pct}%) up, fellBack=${fellBack}`);
      expect(upOk / total, `${flank} flank >= 95%`).toBeGreaterThanOrEqual(0.95);
      expect(fellBack, `${flank} flank fellBack`).toBe(0);
    }

    // Continuous ground-to-top climb in one go from both flanks (aiming at each tier's block in turn)
    for (const flank of ['west', 'north'] as const) {
      const fBlocks = blocks.filter((b) => b.flank === flank);
      const sx = flank === 'west' ? 77.5 : 91.2;
      const sz = flank === 'west' ? 846.6 : 858.0;
      const pl = createPlayer({ spawn: { x: sx, y: 68.05 + up, z: sz }, yaw: flank === 'west' ? Math.PI / 2 : Math.PI });
      sim.actors.length = 0;
      sim.add(pl);
      let topAt = -1;
      for (let step = 0; step < 540; step++) {
        const py = pl.pos.y - up;
        const tier = py < 71.3 ? 0 : py < 74.8 ? 1 : 2;
        const blk = fBlocks[tier];
        // On the staggered north flank, step onto the L1/L2 terrace in front of N2/N3 before hopping up
        const needStage = flank === 'north' && tier === 1 && py < 72.0 && pl.pos.x > 88.8;
        const needStage2 = flank === 'north' && tier === 2 && py < 75.5 && pl.pos.x < 89.8;
        const tx = needStage ? 87.3 : needStage2 ? 91.1 : (flank === 'west' ? blk.rect.x1 + 1.0 : (blk.rect.x0 + blk.rect.x1) / 2);
        const tz = needStage ? 853.3 : needStage2 ? 852.6 : (flank === 'west' ? (blk.rect.z0 + blk.rect.z1) / 2 : blk.rect.z0 - 1.0);
        const yaw = Math.atan2(tx - pl.pos.x, tz - pl.pos.z);
        const wantJump = !needStage && !needStage2 && pl.motor.grounded && py < 78.3 && step % 8 === 0;
        const down: Action[] = ['forward', 'sprint'];
        const pressed: Action[] = wantJump ? ['jump'] : [];
        sim.step(scriptedInput(down, pressed, [], yaw), 1 / 60);
        if (pl.pos.y >= 78.4 + up && pl.motor.grounded) { topAt = step / 60; break; }
      }
      console.log(`FULL CLIMB ${flank.toUpperCase()}: reached 78.5 top in ${topAt.toFixed(2)} s`);
      expect(topAt, `${flank} full climb`).toBeGreaterThan(0);
      expect(topAt, `${flank} full climb <= 8 s`).toBeLessThanOrEqual(8);
    }
  });

  it('knight, guards, and archers stand within <= 2 cm of the solid under them (entrance, fight start, and leaps)', () => {
    const L = buildJourney(1), ph = new PhysicsWorld(L), up = palaceLift(L);
    const sc = summerCrowd(L)!;
    const topY = GARDEN_PLAN.tower.platforms[2].top;
    // Entrance frame 1 positions (mirroring src/game/gardenGroups.ts:1593-1600)
    const entrancePts = [
      { name: 'knight-start', x: 95.5, y: topY + up, z: 843.5 },
      { name: 'knight-edge', x: 88.4, y: topY + up, z: 847.9 },
      { name: 'guard-3222', x: 91.2, y: topY + up, z: 849.0 },
      { name: 'guard-3223-back', x: 94.2, y: topY + up, z: 841.6 },
      { name: 'guard-3223-edge', x: 86.6, y: topY + up, z: 845.0 },
      { name: 'fight-start-stand', ...sc.stand },
    ];
    for (const pt of entrancePts) {
      const gy = ph.groundHeight(pt.x, pt.z, pt.y + 1.5).y;
      expect(Math.abs(pt.y - gy), `${pt.name} feet vs solid`).toBeLessThanOrEqual(0.02);
    }
    for (const [i, lp] of sc.leaps.entries()) {
      expect(Math.abs(lp.low.y - ph.groundHeight(lp.low.x, lp.low.z, lp.low.y + 1.5).y), `leap ${i} low`).toBeLessThanOrEqual(0.02);
      expect(Math.abs(lp.high.y - ph.groundHeight(lp.high.x, lp.high.z, lp.high.y + 1.5).y), `leap ${i} high`).toBeLessThanOrEqual(0.02);
    }
    for (const [i, a] of GARDEN_PLAN.tower.archers.entries()) {
      const ay = a.top + up;
      expect(Math.abs(ay - ph.groundHeight(a.at[0], a.at[1], ay + 1.5).y), `archer ${i}`).toBeLessThanOrEqual(0.02);
    }
  });
});
