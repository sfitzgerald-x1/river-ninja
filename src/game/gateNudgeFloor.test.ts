import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type Fort } from '../core/contract';
import { GATE_NUDGE_AXES, gateLineBoxes, nudgeAxis } from '../core/gates';
import { box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from '../world';

// The door-line rule's static guard (Mechanics Lead): at every fort of the shipped journey, from every point of every
// gate / ward footprint where a player's body overlaps the line with his centre inside the fort, the controller has an
// inward axis, and `minClear` along it ends on free space (at a corner where two strips meet, the first leg: off one
// strip without entering another; the controller re-picks the next leg each step) (no solid where his body would stand, no deep water). On a
// wall-top ward strip the axis may carry him off the wall's inner edge to the floor: that is fine. The real-motor
// proof (carried clear in time, at a 0.25 m sample) is the movement coder's.

const R = BODY_SIZE.player.radius; // the player's real body (m)
const H = BODY_SIZE.player.height;
const STEP = 0.25;

interface Miss {
  fort: string;
  x: number;
  z: number;
  why: string;
}

function checkFort(f: Fort, phys: PhysicsWorld, misses: Miss[]): number {
  const line = gateLineBoxes(f);
  const inside = f.sealInside ?? f.courtyard;
  let samples = 0;
  for (const box of line) {
    for (let x = box.min.x - R + STEP / 2; x < box.max.x + R; x += STEP)
      for (let z = box.min.z - R + STEP / 2; z < box.max.z + R; z += STEP) {
        if (x < inside.min.x || x > inside.max.x || z < inside.min.z || z > inside.max.z) continue;
        const g = phys.groundHeight(x, z, box.max.y + 2).y;
        if (!Number.isFinite(g)) continue;
        const b = box3(x - R, g, z - R, x + R, g + H, z + R);
        // only bodies actually on the line, and only where a body can stand (free at that height)
        if (!line.some((l) => b.min.x < l.max.x && b.max.x > l.min.x && b.min.z < l.max.z && b.max.z > l.min.z && b.min.y < l.max.y && b.max.y > l.min.y))
          continue;
        const lifted = box3(b.min.x, b.min.y + 0.05, b.min.z, b.max.x, b.max.y, b.max.z);
        if (!phys.isFree(lifted)) continue;
        samples++;
        const out = { d: 0 };
        const axis = nudgeAxis(f, b, line, 0, out); // static: no isFree, so the check below is independent
        if (axis < 0) {
          misses.push({ fort: f.name, x, z, why: 'no inward axis' });
          continue;
        }
        const [ax, az] = GATE_NUDGE_AXES[axis];
        const d = out.d;
        const dest = box3(b.min.x + ax * d, b.min.y + 0.35, b.min.z + az * d, b.max.x + ax * d, b.max.y, b.max.z + az * d);
        if (!phys.isFree(dest)) {
          misses.push({ fort: f.name, x, z, why: `blocked at minClear ${d.toFixed(2)} along ${ax},${az}` });
          continue;
        }
        const w = phys.waterAt(x + ax * d, z + az * d);
        if (w && w.depth > 1.0) misses.push({ fort: f.name, x, z, why: `deep water (${w.depth.toFixed(2)} m)` });
      }
  }
  return samples;
}

describe('door-line nudge: every axis leads to free floor (journey seed 1)', () => {
  it('at every gated fort, every standable point on the gate / ward line with the centre inside has a clear inward axis', () => {
    const level = buildJourney(1);
    const phys = new PhysicsWorld(level);
    const misses: Miss[] = [];
    const counts: Record<string, number> = {};
    for (const f of level.forts) {
      if (!f.gate && !f.wards?.length) continue;
      counts[f.name] = checkFort(f, phys, misses);
    }
    // every gated boss fort on the journey has line samples (the check is not vacuous). The King's ruined fort has
    // neither gate nor wards (nothing to hold), so the Empress, the Ronin and the Shogun are checked.
    expect(Object.keys(counts).length).toBeGreaterThanOrEqual(3);
    // On main the Empress's court has no `sealInside`: her gate and wards stand outside her courtyard, so no body on her
    // line has its centre inside and the nudge never applies there (her court's landing widens the box to her
    // footprint; this guard then covers her too). The Ronin's and the Shogun's lines must be sampled.
    for (const [name, n] of Object.entries(counts)) if (!/Empress/.test(name)) expect(n, name).toBeGreaterThan(0);
    expect(misses, JSON.stringify(misses.slice(0, 12))).toEqual([]);
  }, 180_000);
});
