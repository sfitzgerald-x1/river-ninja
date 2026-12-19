// LIP-SLIDE (the leg 3 slot line's finding, the lead's ruling): a wall-attached state resting on ground he cannot stand
// on lets go within ≈ 0.2 s — never a wall slide held at zero velocity while forward is held into the face. The fixture
// copies leg 3's entry lip: a level deck (y 0, z < 0), a 2.5 m-per-m lip down to a pit at −5 (z 0…2), the entry face
// along the slot (its running side at x 1.6) and the second face across it (from z 8); the 41 approach headings of the
// finding (5 of 41 stalled before).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { rig } from './testkit';

const LIP = (z: number) => (z < 0 ? 0 : z < 2 ? -2.5 * z : -5);
const faces = (climbable = false): Solid[] => [
  { id: 3101, box: box3(1.6, -6, -6, 2.8, 12, 50), material: 'stone', ...(climbable ? { climbable: true } : {}) },
  { id: 3102, box: box3(-2.8, -6, 8, -1.6, 12, 50), material: 'stone' },
];
const lipLevel =
  (solids: Solid[]) =>
  (l: Level): void => {
    l.terrain = terrainFromFn(-30, -30, 0.5, 121, 181, (_x, z) => LIP(z));
    l.rivers = [];
    l.zones = [];
    l.solids = solids;
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
const START = { x: 1.6 - 3.5, y: 0, z: -6.5 };
const AIM = { x: 1.6, z: 0.5 };
const BASE = Math.atan2(AIM.x - START.x, AIM.z - START.z);

describe('LIP-SLIDE: a wall slide on ground he cannot stand on lets go', () => {
  it('41 approach headings at the entry lip (± 0.1 rad): no wall slide held at zero velocity; each ends running on the face or down in the pit', () => {
    const stalls: string[] = [];
    let ran = 0;
    let down = 0;
    for (let i = 0; i <= 40; i++) {
      const yaw = BASE - 0.1 + i * 0.005;
      const r = rig(START, { yaw, level: lipLevel(faces()) });
      let still = 0;
      let worst = 0;
      let wallRun = false;
      for (let k = 0; k < 360; k++) {
        r.step({ yaw, down: ['forward', 'sprint'] });
        if (r.p.motor.mode === 'wallRun') {
          wallRun = true;
          break;
        }
        const v = Math.hypot(r.p.vel.x, r.p.vel.y, r.p.vel.z);
        still = r.p.motor.mode === 'wallSlide' && v < 0.05 ? still + 1 : 0;
        worst = Math.max(worst, still);
      }
      if (wallRun) ran++;
      else if (r.p.pos.y < -4) down++;
      if (worst * (1 / 60) > 0.3 || (!wallRun && r.p.pos.y > -4)) stalls.push(`yaw ${(yaw - BASE).toFixed(3)}: still ${(worst / 60).toFixed(2)} s in a wall slide, ended (${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)}) ${r.p.motor.mode}`);
    }
    console.log(`LIPSLIDE 41 headings: ${ran} ran on the face, ${down} went down into the pit, ${stalls.length} stalled`);
    expect(stalls).toEqual([]);
    expect(ran + down).toBe(41);
    // (the same 35 headings run on the face as before the fix: it changes only the 6 that stalled, now down in the pit)
    expect(ran).toBe(35);
  });

  it('a climb held DOWN onto the steep lip lets go instead of hanging there', () => {
    const r = rig({ x: 0.9, y: 0.5, z: 1 }, { yaw: Math.PI / 2, level: lipLevel(faces(true)) });
    let climbed = false;
    for (let k = 0; k < 60 && !climbed; k++) {
      r.step({ yaw: Math.PI / 2, down: ['forward'], pressed: k === 0 ? ['jump'] : [] });
      climbed = r.p.motor.mode === 'climb';
    }
    expect(climbed).toBe(true);
    let held = 0;
    let worst = 0;
    for (let k = 0; k < 240; k++) {
      r.step({ yaw: Math.PI / 2, down: ['back'] });
      const v = Math.hypot(r.p.vel.x, r.p.vel.y, r.p.vel.z);
      held = r.p.motor.mode === 'climb' && v < 0.05 ? held + 1 : 0;
      worst = Math.max(worst, held);
    }
    expect(worst / 60).toBeLessThan(0.3);
    expect(r.p.motor.mode).not.toBe('climb');
  });
});
